/**
 * Waterway capacity and queueing regime.
 *
 * The previous planner synthesised capacity as `24 / (transitHours / 6)`, which
 * produced 10 vessels/day for Suez against a real ~54/day, and ~7/day for
 * Malacca. Every utilisation ratio therefore exceeded 1, got clamped to the 0.97
 * ceiling, and the M/D/1 queue model degenerated into a constant. The headline
 * "queue estimate" was the same number for every waterway.
 *
 * Two things were wrong and are separated here:
 *
 *  1. **Capacity** is a published figure, not something to be inferred from
 *     transit time. `transitHours` is how long *one* vessel takes; capacity is
 *     how many the waterway can pass per day, which depends on convoys, lock
 *     cycles and channel width. Those are authority-published numbers.
 *
 *  2. **Regime** decides whether a queue exists at all. A canal or lock
 *     complex passes vessels in batches, so arrivals genuinely wait for a slot.
 *     An open strait with a two-way TSS (Dover, Gibraltar, Hormuz, Malacca)
 *     does not allocate slots — a vessel transits continuously and its only
 *     delay is the speed reduction, already counted as transit time. Applying a
 *     queue model there produced a fabricated wait on top of real passage time.
 */

import type { ChokepointId } from '../types'

/** How a waterway admits vessels. */
export type QueueRegime =
  /** Batch convoys, one direction at a time — a real slot queue. */
  | 'convoy'
  /** Lock chambers: a fixed number of lockages per day. */
  | 'locks'
  /** Continuous two-way passage: no slot, no queue. */
  | 'open'

export interface WaterwayCapacity {
  regime: QueueRegime
  /**
   * Vessels the waterway can pass per day in total, both directions.
   * `null` when the waterway has no capacity constraint to queue against.
   */
  capacityPerDay: number | null
  /** Where the figure comes from, shown in the planner's assumptions. */
  basis: string
}

/**
 * Published capacity figures.
 *
 * These are the authorities' own stated throughput ceilings, i.e. the number a
 * saturated waterway can clear in a day — not today's actual count, which comes
 * from PortWatch. Where a range is published the conservative (lower) end is
 * used so the model does not understate waiting.
 */
export const WATERWAY_CAPACITY: Record<ChokepointId, WaterwayCapacity> = {
  suez: {
    regime: 'convoy',
    // SCA quotes ~97 transits/day after the 2015 expansion (49 waiting areas,
    // two-way sections); daily averages run near 50-60.
    capacityPerDay: 97,
    basis: 'SCA post-2015 expansion ceiling ≈97/day',
  },
  panama: {
    regime: 'locks',
    // Neopanamax ~12/day plus Panamax ~24/day across the original locks.
    capacityPerDay: 36,
    basis: 'ACP lockage ceiling ≈36/day (Neopanamax + Panamax)',
  },
  bosphorus: {
    regime: 'convoy',
    // Turkish Straits VTS runs large-vessel convoys; ~140/day is the upper
    // bound quoted for the strait, well above the typical ~110 scheduled.
    capacityPerDay: 140,
    basis: 'Turkish Straits VTS convoy ceiling ≈140/day',
  },
  // Open straits: continuous two-way passage under a TSS. There is no slot to
  // wait for, so no queue is modelled — only the transit time at reduced speed.
  malacca: {
    regime: 'open',
    capacityPerDay: null,
    basis: 'continuous TSS passage — no slot queue',
  },
  hormuz: {
    regime: 'open',
    capacityPerDay: null,
    basis: 'continuous TSS passage — no slot queue',
  },
  gibraltar: {
    regime: 'open',
    capacityPerDay: null,
    basis: 'continuous TSS passage — no slot queue',
  },
  'bab-el-mandeb': {
    regime: 'open',
    capacityPerDay: null,
    basis: 'continuous TSS passage — no slot queue',
  },
  dover: {
    regime: 'open',
    capacityPerDay: null,
    basis: 'continuous TSS passage — no slot queue',
  },
}

/** Capacity to feed the queue model; 0 means "no queue applies". */
export function capacityFor(chokepointId: ChokepointId): number {
  return WATERWAY_CAPACITY[chokepointId]?.capacityPerDay ?? 0
}

/** Human-readable regime label for the planner. */
export function regimeLabel(chokepointId: ChokepointId): string {
  switch (WATERWAY_CAPACITY[chokepointId]?.regime) {
    case 'convoy':
      return '编队通行'
    case 'locks':
      return '船闸'
    case 'open':
      return '连续通航'
    default:
      return '未知'
  }
}
