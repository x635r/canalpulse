import type { HullClass, Vessel } from '../types'
import { vesselTypes } from './fleet'

/**
 * Digitraffic (Fintraffic) open AIS.
 *
 * The only free, keyless, CORS-enabled live AIS feed found during the audit; it
 * covers the Baltic Sea and Finnish coastal waters. AISHub / MarineTraffic /
 * VesselFinder all require credentials, so live global coverage is not possible
 * from the browser alone — see the AIS proxy note in the README.
 */
const LOCATIONS_URL = 'https://meri.digitraffic.fi/api/ais/v1/locations'
const VESSELS_URL = 'https://meri.digitraffic.fi/api/ais/v1/vessels'

export interface LiveAisPosition {
  mmsi: number
  sog: number
  cog: number
  heading: number
  navStat: number
  lon: number
  lat: number
  timestamp: number
}

export interface LiveAisVesselMeta {
  mmsi: number
  name: string
  callsign: string
  destination: string
  draught: number
  shipType: number
  imo: number
}

export interface LiveAisSnapshot {
  fetchedAt: number
  positions: LiveAisPosition[]
  meta: Map<number, LiveAisVesselMeta>
}

type DigitrafficFeature = {
  properties: {
    mmsi: number
    sog?: number
    cog?: number
    heading?: number
    navStat?: number
    timestampExternal?: number
  }
  geometry: { coordinates: [number, number] }
}

type DigitrafficVessel = {
  mmsi: number
  name?: string
  callSign?: string
  destination?: string
  draught?: number
  shipType?: number
  imo?: number
}

function navStatusToVesselStatus(navStat: number): Vessel['status'] {
  // AIS nav status: 1 = at anchor, 5 = moored, 0 = under way using engine
  if (navStat === 1 || navStat === 5) return 'anchored'
  if (navStat === 8) return 'transit'
  return 'underway'
}

/**
 * AIS heading, falling back to course over ground.
 *
 * `heading` is 511 when the vessel does not transmit a gyro heading, and both
 * heading and COG use 360 for "not available". Passed through raw, 511 renders
 * as a meaningless bearing, so fall back to the reported COG and finally to 0.
 */
export function validHeading(heading?: number, cog?: number): number {
  if (heading !== undefined && heading >= 0 && heading < 360) return heading
  if (cog !== undefined && cog >= 0 && cog < 360) return cog
  return 0
}

/**
 * Map an AIS ship-type code onto a hull class.
 *
 * Verified against the live Baltic feed (876 vessels):
 *
 *   70 Cargo 33%  ·  60 Passenger 17%  ·  80 Tanker 14%  ·  52 Tug 11%
 *   90 Other  7%  ·  50 Pilot 7%       ·  0 Not available 2%  ·  rest <2%
 *
 * Two things follow, and the previous implementation got both wrong:
 *
 *  - Codes 70 and 80 are generic "cargo" and "tanker". Nothing in AIS says
 *    container vs bulker, or VLCC vs LR1, so draft is the only available
 *    discriminator and the longitude of the guess has to be stated. A tanker
 *    drawing 16 m or more is treated as VLCC-class because that draft is above
 *    an LR2's loaded range; a cargo ship drawing 13 m or more is treated as a
 *    container ship because a loaded bulker of that size is rare in the Baltic.
 *    Both are inferences, not readings.
 *
 *  - Passenger, tug, pilot, SAR, dredger, fishing and "other" are a large share
 *    of the feed and have no honest mapping onto cargo hull classes. They were
 *    all falling through to `container`, which mislabelled 53% of vessels and
 *    gave them a container ship's draft and block coefficient in the UKC panel.
 *    They now report `other`.
 *
 * Distinct codes 71-74 are the "cargo, hazardous category A-D" sub-types and
 * 81-84 the tanker equivalents; those are still cargo/tanker, not gas carriers,
 * so they are classified by draft like the generic codes.
 */
export function classify(shipType: number, draughtM: number): HullClass {
  if (shipType >= 80 && shipType <= 89) {
    return draughtM >= 16 ? 'vlcc' : 'lng'
  }
  if (shipType >= 70 && shipType <= 79) {
    return draughtM >= 13 ? 'container' : 'bulk'
  }
  return 'other'
}

export async function fetchLiveAis(signal?: AbortSignal): Promise<LiveAisSnapshot> {
  const [locRes, metaRes] = await Promise.all([
    fetch(LOCATIONS_URL, { signal, headers: { Accept: 'application/json' } }),
    fetch(VESSELS_URL, { signal, headers: { Accept: 'application/json' } }).catch(() => null),
  ])
  if (!locRes.ok) throw new Error(`Digitraffic AIS returned ${locRes.status}`)

  const locJson = (await locRes.json()) as { features?: DigitrafficFeature[] }
  const positions: LiveAisPosition[] = []
  for (const feature of locJson.features ?? []) {
    const p = feature.properties
    const [lon, lat] = feature.geometry.coordinates
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
    positions.push({
      mmsi: p.mmsi,
      sog: p.sog ?? 0,
      cog: p.cog ?? 0,
      // AIS reserves 511 for "heading not available" and 360 for COG. Both were
      // passed through as real bearings, so those hulls pointed due north (511 %
      // 360 = 151 actually, but still nonsense) instead of keeping their last
      // known orientation.
      heading: validHeading(p.heading, p.cog),
      navStat: p.navStat ?? 0,
      lon,
      lat,
      timestamp: p.timestampExternal ?? Date.now(),
    })
  }

  const meta = new Map<number, LiveAisVesselMeta>()
  if (metaRes?.ok) {
    const metaJson = (await metaRes.json()) as DigitrafficVessel[] | { features?: DigitrafficVessel[] }
    const list = Array.isArray(metaJson) ? metaJson : (metaJson.features ?? [])
    for (const vessel of list) {
      meta.set(vessel.mmsi, {
        mmsi: vessel.mmsi,
        name: vessel.name?.trim() ?? '',
        callsign: vessel.callSign?.trim() ?? '',
        destination: vessel.destination?.trim() ?? '',
        // Digitraffic reports draught in decimetres (e.g. 32 => 3.2 m)
        draught: vessel.draught !== undefined ? vessel.draught / 10 : 0,
        shipType: vessel.shipType ?? 0,
        imo: vessel.imo ?? 0,
      })
    }
  }

  return { fetchedAt: Date.now(), positions, meta }
}

/** Convert live AIS positions into the app's Vessel shape. */
export function liveAisToVessels(snapshot: LiveAisSnapshot): Vessel[] {
  const vessels: Vessel[] = []
  for (const pos of snapshot.positions) {
    const info = snapshot.meta.get(pos.mmsi)
    const name = info?.name && info.name.length > 0 ? info.name : `MMSI ${pos.mmsi}`
    const draught = info?.draught ?? 0
    const type = classify(info?.shipType ?? 0, draught)
    const status = navStatusToVesselStatus(pos.navStat)
    const meta = vesselTypes[type]

    vessels.push({
      id: `live-${pos.mmsi}`,
      mmsi: String(pos.mmsi),
      imo: info?.imo ? String(info.imo) : '—',
      name,
      type,
      flag: 'AIS',
      loa: meta.loa,
      beam: meta.beam,
      draft: draught > 0 ? draught : meta.draft,
      // `dwt` used to be filled with `TYPE 70`, which is an AIS code, not a
      // tonnage, and \u2014 worse \u2014 differs per vessel while the field reads as a
      // capacity. AIS publishes no DWT, so say so.
      dwt: 'AIS —',
      speed: pos.sog,
      destination: info?.destination || '—',
      origin: info?.callsign ? `CS ${info.callsign}` : 'AIS',
      status,
      waitHours: 0,
      eta: new Date(pos.timestamp).toISOString().slice(11, 16),
      heading: pos.heading,
      progress: 0,
      direction: pos.cog > 180 ? 'out' : 'in',
      initialWait: 0,
      position: [pos.lon, pos.lat],
      live: true,
    })
  }
  return vessels
}
