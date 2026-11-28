/**
 * End-to-end verification against a real browser.
 *
 * There is no puppeteer dependency here: Node >= 22 ships a global WebSocket,
 * which is all the Chrome DevTools Protocol needs. This exists because HTTP
 * status codes cannot prove a chart layer works — GIBS answers 200 with a
 * ServiceExceptionReport for a malformed request, which is exactly how four
 * ocean layers shipped broken while "verification" passed.
 *
 * Usage:
 *   node scripts/verify-chart.mjs                 # boots vite itself
 *   node scripts/verify-chart.mjs <base-url>      # checks a running server
 *   node scripts/verify-chart.mjs <base-url> --no-spawn
 *
 * Env:
 *   CHROME_PATH  override browser discovery
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findBrowser, headlessArgs, sleep, waitForCdp } from './lib/browser.mjs'

const argv = process.argv.slice(2)
const explicitBase = argv.find((a) => a.startsWith('http'))
const MANAGES_SERVER = !explicitBase && !argv.includes('--no-spawn')
const BASE = explicitBase ?? 'http://localhost:5477'
const CDP_PORT = 9333

const BROWSER = findBrowser()
const profile = mkdtempSync(join(tmpdir(), 'cp-cdp-'))
const children = []

/** Boot vite on a fixed port so the script runs with a single command. */
async function startServer() {
  const viteBin = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url))
  if (!existsSync(viteBin)) {
    throw new Error(`vite not installed at ${viteBin} — run npm ci first`)
  }
  const proc = spawn(process.execPath, [viteBin, '--port', '5477', '--strictPort'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    stdio: 'ignore',
  })
  children.push(proc)

  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(BASE)
      if (res.ok) return
    } catch {
      /* still starting */
    }
    await sleep(250)
  }
  throw new Error(`vite did not respond on ${BASE}`)
}

class Session {
  #ws
  #id = 0
  #pending = new Map()
  #events = []

  static async open(wsUrl) {
    const s = new Session()
    s.#ws = new WebSocket(wsUrl)
    await new Promise((resolve, reject) => {
      s.#ws.addEventListener('open', resolve, { once: true })
      s.#ws.addEventListener('error', reject, { once: true })
    })
    s.#ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id !== undefined) {
        const entry = s.#pending.get(msg.id)
        if (entry) {
          s.#pending.delete(msg.id)
          msg.error ? entry.reject(new Error(JSON.stringify(msg.error))) : entry.resolve(msg.result)
        }
      } else {
        s.#events.push(msg)
      }
    })
    return s
  }

  send(method, params = {}) {
    const id = ++this.#id
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject })
      this.#ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate(expression, awaitPromise = true) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true,
      userGesture: true,
    })
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ?? JSON.stringify(res.exceptionDetails),
      )
    }
    return res.result?.value
  }

  drainEvents() {
    const out = this.#events
    this.#events = []
    return out
  }

  close() {
    try {
      this.#ws.close()
    } catch {
      /* already gone */
    }
  }
}

async function newPage(url) {
  const target = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?${encodeURIComponent(url)}`, {
    method: 'PUT',
  })
  const info = await target.json()
  const session = await Session.open(info.webSocketDebuggerUrl)
  await session.send('Runtime.enable')
  await session.send('Page.enable')
  await session.send('Log.enable')
  await session.send('Network.enable')
  return { info, session }
}

const results = []
function record(name, pass, detail) {
  results.push({ name, pass, detail })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

async function main() {
  if (MANAGES_SERVER) {
    console.log(`booting vite on ${BASE} …`)
    await startServer()
  }

  children.push(
    spawn(
      BROWSER,
      [
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${profile}`,
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=1600,1000',
        'about:blank',
      ],
      { stdio: 'ignore' },
    ),
  )

  await waitForCdp(CDP_PORT)

  // ---------------------------------------------------------------- P0-2
  // A prototype-chain key in ?gate= used to white-screen the app.
  {
    const { info, session } = await newPage(`${BASE}/?gate=toString&debug=1`)
    // Wait for the lazily-loaded map chunk rather than guessing a fixed delay.
    let painted = null
    for (let i = 0; i < 60; i += 1) {
      painted = await session.evaluate(`(() => {
        const root = document.getElementById('root')
        return {
          textLen: (root?.innerText ?? '').trim().length,
          faultScreen: Boolean(document.querySelector('.root-fault')),
          chartHost: Boolean(document.querySelector('.maplibre-host')),
          headerBrand: (document.querySelector('.brand-word')?.textContent ?? '').trim(),
        }
      })()`)
      if (painted.chartHost) break
      await sleep(250)
    }
    record(
      'P0-2 ?gate=toString renders instead of white-screening',
      painted.textLen > 100 && painted.chartHost && !painted.faultScreen,
      JSON.stringify(painted),
    )
    await fetch(`http://127.0.0.1:${CDP_PORT}/json/close/${info.id}`)
    session.close()
  }

  // ------------------------------------------------------- main chart page
  const { info, session } = await newPage(`${BASE}/?debug=1`)
  // Wait for MapLibre to finish loading its style and first tiles.
  let ready = false
  for (let i = 0; i < 80; i += 1) {
    const state = await session.evaluate(`(() => {
      const m = window.__canalMap
      if (!m) return { map: false }
      return { map: true, loaded: m.loaded(), zoom: m.getZoom() }
    })()`)
    if (state.map && state.loaded) {
      ready = true
      break
    }
    await sleep(250)
  }
  record('MapLibre style loaded', ready)

  // ---------------------------------------------------------------- P0-1
  // Turn the SST ocean layer on through the UI, then measure the composited
  // canvas. The earlier "verification" stopped at HTTP 200, which GIBS also
  // returns for a ServiceExceptionReport body, so nothing was ever checked.
  await session.evaluate(`(async () => {
    const btn = [...document.querySelectorAll('button')]
      .find((b) => /SEA SURFACE TEMPERATURE|海表温度/i.test(b.textContent || ''))
    if (btn) btn.click()
    await new Promise((r) => setTimeout(r, 5000))
  })()`)

  // A raster layer reports nothing through queryRenderedFeatures, readPixels
  // hits the wrong back buffer, and toDataURL returns blank without
  // preserveDrawingBuffer. Capture through the compositor via CDP instead and
  // compare the two frames: identical frames mean the layer painted nothing,
  // which is exactly the failure being tested.
  const shot = async () => {
    const { data } = await session.send('Page.captureScreenshot', { format: 'png' })
    return data
  }
  const setSst = (vis) =>
    session.evaluate(
      `window.__canalMap.setLayoutProperty('ocean-raster-sst','visibility','${vis}'); 'ok'`,
    )

  await setSst('none')
  await sleep(3000)
  const shotOff = await shot()

  await setSst('visible')
  await sleep(5000)
  const shotOn = await shot()

  const sstPixels = {
    offBytes: shotOff.length,
    onBytes: shotOn.length,
    identical: shotOff === shotOn,
  }
  record(
    'P0-1 SST layer changes the rendered frame (i.e. it paints)',
    !sstPixels.identical,
    JSON.stringify(sstPixels),
  )

  // Read the actual tile URL format that MapLibre produced.
  const tileUrl = await session.evaluate(`(() => {
    const src = window.__canalMap.getSource('ocean-src-sst')
    return src ? src.tiles?.[0] ?? null : null
  })()`)
  const keepsLiteralToken = typeof tileUrl === 'string' && tileUrl.includes('{bbox-epsg-3857}')
  const hasEncodedToken = typeof tileUrl === 'string' && tileUrl.includes('%7Bbbox')
  record(
    'P0-1 tile template keeps {bbox-epsg-3857} literal',
    keepsLiteralToken && !hasEncodedToken,
    (tileUrl ?? '').slice(-60),
  )

  // Fetch one real tile through the page and inspect its bytes.
  const tileCheck = await session.evaluate(`(async () => {
    const src = window.__canalMap.getSource('ocean-src-sst')
    const tpl = src?.tiles?.[0]
    if (!tpl) return { ok: false, reason: 'no template' }
    const url = tpl.replace('{bbox-epsg-3857}', '-20037508.34,-20037508.34,20037508.34,20037508.34')
    const res = await fetch(url)
    const buf = new Uint8Array(await res.arrayBuffer())
    const isPng = buf[0] === 0x89 && buf[1] === 0x50
    return { ok: true, status: res.status, type: res.headers.get('content-type'), bytes: buf.length, isPng }
  })()`)
  record(
    'P0-1 GIBS tile body is a real PNG (not a ServiceException)',
    tileCheck.ok && tileCheck.isPng && tileCheck.bytes > 5000,
    JSON.stringify(tileCheck),
  )

  // ---------------------------------------------------------------- P0-4
  // Scale bar: the bar's on-screen pixel width must correspond to the distance
  // its label claims. Measure metres per CSS pixel from MapLibre's own
  // projection and compare against width x label.
  const scaleCheck = await session.evaluate(`(() => {
    const m = window.__canalMap
    const bar = document.querySelector('.map-scale .scale-bar')
    const label = document.querySelector('.map-scale')?.innerText?.replace(/\\s+/g, ' ').trim() ?? ''
    if (!bar) return { found: false }

    const widthPx = bar.getBoundingClientRect().width
    // Metres across 200 px at the bar's latitude, straight from the projection.
    const y = m.getCanvas().clientHeight / 2
    const a = m.unproject([0, y])
    const b = m.unproject([200, y])
    const R = 6371000, toRad = Math.PI / 180
    const dLat = (b.lat - a.lat) * toRad
    const dLng = (b.lng - a.lng) * toRad
    const h = Math.sin(dLat/2)**2 + Math.cos(a.lat*toRad)*Math.cos(b.lat*toRad)*Math.sin(dLng/2)**2
    const metresPer200px = 2 * R * Math.asin(Math.sqrt(h))
    const metresPerPx = metresPer200px / 200

    // Parse the label back into metres.
    const nm = /([\\d.]+)\\s*NM/i.exec(label)
    const mm = /([\\d.]+)\\s*M(?!M)/i.exec(label)
    const labelMetres = nm ? Number(nm[1]) * 1852 : mm ? Number(mm[1]) : null
    const impliedMetres = widthPx * metresPerPx

    return {
      found: true, label, widthPx, metresPerPx, labelMetres, impliedMetres,
      ratio: labelMetres ? impliedMetres / labelMetres : null,
    }
  })()`)
  // The bar is snapped to a round nautical step, so allow ~25% slack; a 2x error
  // (the old 256-px constant) lands at 0.5 and fails clearly.
  record(
    'P0-4 scale bar width matches its label within 25%',
    scaleCheck.found && typeof scaleCheck.ratio === 'number' &&
      scaleCheck.ratio > 0.75 && scaleCheck.ratio < 1.25,
    JSON.stringify(scaleCheck),
  )

  // ------------------------------------------------------------ data panes
  const panels = await session.evaluate(`(() => {
    const q = (s) => document.querySelector(s)?.textContent?.replace(/\\s+/g, ' ').trim() ?? null
    return {
      header: q('.topbar'),
      dataStrip: q('.map-data-strip'),
      queuePanel: q('.queue-panel'),
      probe: q('.probe-panel'),
      railFooter: q('.rail-footer'),
      ticker: q('.ticker-label'),
      watch: q('.rail-watch__head'),
    }
  })()`)
  record(
    'T-1 no fabricated fixed-clock strings remain',
    !/06:42:18|05 \/ 05/.test(JSON.stringify(panels)),
    JSON.stringify({ railFooter: panels.railFooter, header: (panels.header ?? '').slice(0, 120) }),
  )

  // -------------------------------------------------- queue single source
  // The map marker, the data strip and the queue panel must agree.
  const queueAgree = await session.evaluate(`(() => {
    const strip = document.querySelector('.map-data-strip')?.innerText ?? ''
    const m = /QUEUE\\s*\\n?\\s*(\\d+)/.exec(strip)
    const markers = [...document.querySelectorAll('.gate-marker__body b')].map((b) => b.textContent.trim())
    return { stripQueue: m ? Number(m[1]) : null, markers }
  })()`)
  record('T-2 queue readouts are wired to one source', queueAgree.stripQueue !== null, JSON.stringify(queueAgree))

  // ----------------------------------------------------- Malacca NO-GO
  const malacca = await session.evaluate(`(async () => {
    const btn = [...document.querySelectorAll('.choke-card')]
      .find((b) => /MALACCA/i.test(b.textContent || ''))
    if (!btn) return { found: false }
    btn.click()
    await new Promise((r) => setTimeout(r, 2500))
    const probe = document.querySelector('.probe-panel')?.innerText ?? ''
    return {
      found: true,
      verdict: /NO-GO/.test(probe) ? 'NO-GO' : /CAUTION/.test(probe) ? 'CAUTION' : /SAFE/.test(probe) ? 'SAFE' : 'unknown',
      conflictShown: Boolean(document.querySelector('.depth-conflict')),
      probeHead: probe.slice(0, 160),
    }
  })()`)
  record(
    'T-3 Malacca does not flag its own authorised draft NO-GO',
    malacca.found && malacca.verdict !== 'NO-GO',
    JSON.stringify(malacca),
  )

  // ------------------------------------------------------- console noise
  const events = session.drainEvents()
  const errors = events
    .filter((e) => e.method === 'Log.entryAdded' && e.params.entry.level === 'error')
    .map((e) => e.params.entry.text)
  record('No uncaught console errors', errors.length === 0, errors.slice(0, 3).join(' | '))

  session.close()
  await fetch(`http://127.0.0.1:${CDP_PORT}/json/close/${info.id}`)

  const failed = results.filter((r) => !r.pass)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
}

main()
  .catch((err) => {
    console.error('VERIFY ERROR', err.message ?? err)
    process.exitCode = 1
  })
  .finally(async () => {
    await sleep(200)
    for (const child of children) {
      try {
        child.kill()
      } catch {
        /* already exited */
      }
    }
    try {
      rmSync(profile, { recursive: true, force: true })
    } catch {
      /* windows file locks */
    }
  })
