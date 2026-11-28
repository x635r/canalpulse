/**
 * Shared browser discovery for the CDP-driven verification scripts.
 *
 * Kept in one place because the original scripts each hard-coded a Windows Edge
 * path, which meant nobody could run them on another machine. Resolution order:
 * CHROME_PATH env var, then the standard install locations for the platform,
 * then the first match on PATH.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

const PLATFORM_CANDIDATES = {
  win32: [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ],
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
    '/snap/bin/chromium',
  ],
}

const PATH_NAMES =
  process.platform === 'win32'
    ? ['chrome.exe', 'msedge.exe']
    : ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge', 'chrome']

function fromPath() {
  for (const name of PATH_NAMES) {
    try {
      const resolved = execFileSync(
        process.platform === 'win32' ? 'where' : 'which',
        [name],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      )
        .split(/\r?\n/)[0]
        .trim()
      if (resolved && existsSync(resolved)) return resolved
    } catch {
      /* not on PATH */
    }
  }
  return null
}

/** Absolute path to a Chromium-family browser, or throw with the paths tried. */
export function findBrowser() {
  const override = process.env.CHROME_PATH
  if (override) {
    if (!existsSync(override)) {
      throw new Error(`CHROME_PATH points at a missing file: ${override}`)
    }
    return override
  }

  const candidates = PLATFORM_CANDIDATES[process.platform] ?? PLATFORM_CANDIDATES.linux
  const found = candidates.find((path) => existsSync(path)) ?? fromPath()
  if (found) return found

  throw new Error(
    'No Chromium-family browser found. Install Chrome or Edge, or set CHROME_PATH.\n' +
      `Tried:\n  ${candidates.join('\n  ')}`,
  )
}

/** Arguments every headless run uses. */
export function headlessArgs(cdpPort, profileDir) {
  return [
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${profileDir}`,
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1600,1000',
    'about:blank',
  ]
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Poll until the CDP HTTP endpoint answers, then return its version info. */
export async function waitForCdp(port, attempts = 60) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (res.ok) return await res.json()
    } catch {
      /* not up yet */
    }
    await sleep(250)
  }
  throw new Error(`CDP did not answer on port ${port}`)
}
