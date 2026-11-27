import { X } from 'lucide-react'
import type { Vessel } from '../types'
import { vesselTypes } from '../data/fleet'

/**
 * Card for a live AIS hull picked off the chart.
 *
 * The live layer is rendered as GeoJSON circles, so it had no DOM element to
 * attach a handler to and every live vessel was unclickable. The chart now
 * resolves a click to an MMSI and this card shows what is actually known.
 *
 * Fields AIS does not publish (DWT, owner, ETA) are marked unavailable rather
 * than filled from the sandbox fleet's generic per-type defaults, which would
 * make a 60 m pilot boat claim a 366 m container ship's dimensions.
 */
export function LiveVesselCard({
  vessel,
  onClose,
}: {
  vessel: Vessel
  onClose: () => void
}) {
  const meta = vesselTypes[vessel.type]
  const position = vessel.position
  const course = vessel.heading
  const compass = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][
    Math.round(course / 22.5) % 16
  ]

  return (
    <section className="live-vessel-card" aria-label="实时船舶详情">
      <header className="live-vessel-card__head">
        <span
          className="live-vessel-card__dot"
          style={{ background: meta.color }}
          aria-hidden="true"
        />
        <div>
          <strong>{vessel.name}</strong>
          <em>
            {meta.label} · MMSI {vessel.mmsi}
          </em>
        </div>
        <button type="button" onClick={onClose} aria-label="关闭">
          <X size={13} />
        </button>
      </header>

      <dl className="live-vessel-card__grid">
        <div>
          <dt>SOG</dt>
          <dd>{vessel.speed.toFixed(1)}<small>KN</small></dd>
        </div>
        <div>
          <dt>COURSE</dt>
          <dd>{course.toFixed(0)}<small>° {compass}</small></dd>
        </div>
        <div>
          <dt>DRAFT</dt>
          <dd>{vessel.draft.toFixed(1)}<small>M</small></dd>
        </div>
        <div>
          <dt>STATUS</dt>
          <dd className="is-text">
            {vessel.status === 'anchored' ? 'ANCHORED' : vessel.status === 'transit' ? 'IN TRANSIT' : 'UNDERWAY'}
          </dd>
        </div>
        <div>
          <dt>DEST</dt>
          <dd className="is-text">{vessel.destination}</dd>
        </div>
        <div>
          <dt>POSITION</dt>
          <dd className="is-text">
            {position ? `${position[1].toFixed(3)}°, ${position[0].toFixed(3)}°` : '—'}
          </dd>
        </div>
      </dl>

      <footer className="live-vessel-card__foot">
        <span className="live-vessel-card__tag">AIS LIVE</span>
        <em>Digitraffic · 芬兰湾/波罗的海 · 非全球覆盖 · DWT 与船东信息 AIS 不提供</em>
      </footer>
    </section>
  )
}
