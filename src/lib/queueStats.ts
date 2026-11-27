/**
 * Anchorage queue statistics derived from a chokepoint's wait matrix.
 *
 * The matrix (vessel type x dwell bucket) is the one place a queue count is
 * written down. `summary.queue`, `summary.avgWaitHours` and
 * `summary.maxWaitHours` used to be maintained by hand alongside it and had
 * drifted: Hormuz showed 57 hulls on the map but 54 in the summary, Gibraltar
 * 35 vs 38, Bab-el-Mandeb 38 vs 41. Three different numbers for the same
 * anchorage on one screen is worse than a single rough one, so everything now
 * derives from the matrix and can never disagree.
 *
 * Dwell buckets are [0-6H, 6-12H, 12-24H, 24H+]. The average uses each
 * bucket's midpoint, with the open-ended bucket represented by its 25-50H
 * planning range midpoint.
 */

import type { Chokepoint, VesselTypeId } from '../types'

const TYPE_ORDER: VesselTypeId[] = ['container', 'bulk', 'lng', 'vlcc']

/** Representative dwell for each bucket, hours. */
const BUCKET_MIDPOINTS = [3, 9, 18, 37]
/** Upper bound of each bucket, used for the "longest wait" readout. */
const BUCKET_UPPER_BOUNDS = [6, 12, 24, 50]

export interface QueueStats {
  /** Total hulls held at anchor, across all types and buckets. */
  total: number
  /** Count-weighted mean dwell, hours. */
  avgWaitHours: number
  /** Longest dwell bucket that actually holds a vessel, hours. */
  maxWaitHours: number
  /** Per-type totals, for the matrix row labels. */
  byType: Record<VesselTypeId, number>
}

export function queueStats(chokepoint: Chokepoint): QueueStats {
  let total = 0
  let weightedDwell = 0
  let longest = 0
  const byType = { container: 0, bulk: 0, lng: 0, vlcc: 0 } as Record<VesselTypeId, number>

  for (const type of TYPE_ORDER) {
    const buckets = chokepoint.queueMatrix[type]
    for (let index = 0; index < buckets.length; index += 1) {
      const count = buckets[index]
      if (count <= 0) continue
      total += count
      byType[type] += count
      weightedDwell += count * BUCKET_MIDPOINTS[index]
      longest = Math.max(longest, BUCKET_UPPER_BOUNDS[index])
    }
  }

  return {
    total,
    avgWaitHours: total > 0 ? weightedDwell / total : 0,
    maxWaitHours: longest,
    byType,
  }
}
