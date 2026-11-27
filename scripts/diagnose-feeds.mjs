/**
 * Diagnose which feed is failing on the deployed build.
 *
 * `FEEDS 04 / 05` only says that one of five did not report live; it does not
 * say which. This evaluates the actual panels and network log.
 *
 * Usage: node diagnose-feeds.mjs <base-url>
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = process.argv[2] ?? 'http://localhost:5477'
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const PORT = 9334
const profile = mkdtempSync(join(tmpdir(), 'cp-diag-'))

const edge = spawn(
  EDGE,
  [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--window-size=1600,1000',
    'about:blank',
  ],
  { stdio: 'ignore' },
)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitForCdp() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (res.ok) return await res.json()
    } catch {
      /* retry */
    }
    await sleep(250)
  }
  throw new Error('CDP did not come up')
}

const main = async () => {
  await waitForCdp()
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(`${BASE}/?debug=1`)}`, {
    method: 'PUT',
  })
  const info = await t.json()
  const ws = new WebSocket(info.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))

  let id = 0
  const pending = new Map()
  const net = []
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id !== undefined) {
      const p = pending.get(m.id)
      if (p) {
        pending.delete(m.id)
        p(m.result)
      }
    } else if (m.method === 'Network.responseReceived') {
      net.push({ url: m.params.response.url, status: m.params.response.status })
    } else if (m.method === 'Network.loadingFailed') {
      net.push({ url: '(failed)', status: 0, err: m.params.errorText })
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      net.push({ url: '(console)', status: 0, err: m.params.entry.text })
    }
  })
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const myId = ++id
      pending.set(myId, resolve)
      ws.send(JSON.stringify({ id: myId, method, params }))
    })

  await send('Network.enable')
  await send('Log.enable')
  await send('Runtime.enable')

  await sleep(14000)

  const evalIn = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
    return r?.result?.value
  }

  const ui = await evalIn(`(() => {
    const head = document.querySelector('.topbar-readout--feed')?.innerText?.replace(/\\s+/g,' ') ?? ''
    const panel = document.querySelector('.queue-panel')?.innerText?.replace(/\\s+/g,' ').slice(0,240) ?? ''
    const banner = document.querySelector('.fallback-banner')?.innerText?.replace(/\\s+/g,' ') ?? null
    return { head, panel, banner }
  })()`)

  const endpoints = net.filter((n) => /arcgis|digitraffic|open-meteo|ndbc|usgs|co-ops/i.test(n.url))
  const failures = net.filter((n) => n.status === 0 || n.status >= 400)

  console.log('=== UI ===')
  console.log('header :', ui.head)
  console.log('banner :', ui.banner)
  console.log('panel  :', ui.panel)
  console.log('\n=== upstream calls ===')
  for (const e of endpoints) console.log(' ', e.status, e.url.slice(0, 130))
  console.log('\n=== failures ===')
  for (const e of failures) console.log(' ', e.status, (e.err ?? '').slice(0, 90), '|', e.url.slice(0, 110))
  if (failures.length === 0) console.log('  none')

  ws.close()
  await fetch(`http://127.0.0.1:${PORT}/json/close/${info.id}`)
}

main()
  .catch((e) => console.error('DIAG ERROR', e))
  .finally(async () => {
    await sleep(150)
    edge.kill()
    try {
      rmSync(profile, { recursive: true, force: true })
    } catch {
      /* locked */
    }
  })
