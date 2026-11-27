import { chokepoints } from '../data/chokepoints'

const extraBulletins = [
  'SCENARIO · 全部公告文本为静态编辑内容，未接入 NAVTEX / SCA / ACP 实时通告',
  'ARCHIVE · Ever Given / IMO 9811000 · grounded 23 MAR 2021 · 07:40 EGY',
  'NOTE · 船舶动作为本地情景推演；AIS 实时船位仅覆盖波罗的海',
]

/**
 * Bottom ticker.
 *
 * It is labelled `WIRE / 动态`, but every line is a hand-written string from
 * `chokepoints.ts` — no wire service is connected. The heading now says so, so
 * an operator cannot mistake it for a feed.
 */
export function FooterTicker() {
  const bulletins = [...chokepoints.map((entry) => `${entry.name} · ${entry.bulletin}`), ...extraBulletins]

  return (
    <footer className="ticker">
      <div className="ticker-label">
        <i />
        <span>NOTES / 静态说明</span>
      </div>
      <div className="ticker-track-wrap">
        <div className="ticker-track">
          {[...bulletins, ...bulletins].map((bulletin, index) => (
            <span key={`${bulletin}-${index}`}>
              <em>{String((index % bulletins.length) + 1).padStart(2, '0')}</em>
              {bulletin}
            </span>
          ))}
        </div>
      </div>
      <div className="ticker-meta">
        <span className="ticker-warning">NOT FOR NAVIGATION</span>
        <span>AIS REPLAY</span>
        <span>BATHY WMS</span>
        <span className="ticker-utc">UTC</span>
      </div>
    </footer>
  )
}
