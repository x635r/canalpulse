/**
 * Diagnose which upstream feed is failing.
 *
 * The header shows `FEEDS 03 / 04`, which says how many sources answered but
 * not which one did not. This scripts the browser, records every network call,
 * and dumps the panels that would show a degraded state — so "one feed is down"
 * can be attributed to a specific upstream instead of guessed at.
 *
 * Usage:
 *   node scripts/diagnose-feeds.mjs                          # local dev
 *   node scripts/diagnose-feeds.mjs https://canalpulse.pages.dev
 *   node scripts/diagnose-feeds.mjs <url> --no-spawn
 *
 * Env:
 *   CHROME_PATH  override browser discovery
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findBrowser, headlessArgs, sleep, waitForCdp } from './lib/browser.mjs'

const argv = process.argv.slice(2)
const BASE = argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5477'
const CDP_PORT = 9334
const profile = mkdtempSync(join(tmpdir(), 'cp-diag-'))
const children = []

const UPSTREAM = /arcgis|digitraffic|open-meteo|ndbc|usgs|tidesandcurrents|gibs|emodnet|gebco|openseamap/i

async function main() {
  children.push(spawn(findBrowser(), headlessArgs(CDP_PORT, profile), { stdio: 'ignore' }))
  await waitForCdp(CDP_PORT)

  const target = await fetch(
    `http://127.0.0.1:${CDP_PORT}/json/new?${encodeURIComponent(`${BASE}/?debug=1`)}`,
    { method: 'PUT' },
  )
  const info = await target.json()
  const ws = new WebSocket(info.webSocketDebuggerUrl)
  await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }))

  let id = 0
  const pending = new Map()
  const net = []

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id !== undefined) {
      const resolve = pending.get(msg.id)
      if (resolve) {
        pending.delete(msg.id)
        resolve(msg.result)
      }
      return
    }
    switch (msg.method) {
      case 'Network.responseReceived':
        net.push({ url: msg.params.response.url, status: msg.params.response.status })
        break
      case 'Network.loadingFailed':
        net.push({ url: '(request failed)', status: 0, err: msg.params.errorText })
        break
      case 'Log.entryAdded':
        if (msg.params.entry.level === 'error') {
          net.push({ url: '(console)', status: 0, err: msg.params.entry.text })
        }
        break
      default:
        break
    }
  })

  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const messageId = ++id
      pending.set(messageId, resolve)
      ws.send(JSON.stringify({ id: messageId, method, params }))
    })

  await send('Network.enable')
  await send('Log.enable')
  await send('Runtime.enable')

  // Long enough for every poller to fire at least once (AIS is 60 s but opt-in).
  await sleep(15000)

  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    return res?.result?.value
  }

  const ui = await evaluate(`(() => {
    const text = (sel) => document.querySelector(sel)?.innerText?.replace(/\\s+/g, ' ').trim() ?? null
    return {
      header: text('.topbar-readout--feed'),
      banner: text('.fallback-banner'),
      queuePanel: text('.queue-panel')?.slice(0, 220) ?? null,
      tidePanel: text('.tide-panel')?.slice(0, 160) ?? null,
      railFooter: text('.rail-footer'),
    }
  })()`)

  const upstream = net.filter((entry) => UPSTREAM.test(entry.url))
  const failures = net.filter((entry) => entry.status === 0 || entry.status >= 400)

  console.log('=== UI state ===')
  console.log('feeds   :', ui.header)
  console.log('banner  :', ui.banner)
  console.log('queue   :', ui.queuePanel)
  console.log('tide    :', ui.tidePanel)
  console.log('footer  :', ui.railFooter)
  console.log('\n=== upstream calls ===')
  if (upstream.length === 0) console.log('  none observed')
  for (const entry of upstream) console.log(' ', String(entry.status).padStart(3), entry.url.slice(0, 132))
  console.log('\n=== failures ===')
  if (failures.length === 0) console.log('  none')
  for (const entry of failures) {
    console.log(' ', String(entry.status).padStart(3), (entry.err ?? '').slice(0, 88), '|', entry.url.slice(0, 110))
  }

  ws.close()
  await fetch(`http://127.0.0.1:${CDP_PORT}/json/close/${info.id}`)
}

main()
  .catch((err) => {
    console.error('DIAG ERROR', err.message ?? err)
    process.exitCode = 1
  })
  .finally(async () => {
    await sleep(150)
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
