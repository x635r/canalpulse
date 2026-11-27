import { describe, expect, it } from 'vitest'
import { chokepoints } from '../src/data/chokepoints'
import { networkTotals } from '../src/data/chokepoints'
import { queueStats } from '../src/lib/queueStats'
import { depthEnvelope } from '../src/lib/nautical'

/**
 * Data-consistency invariants.
 *
 * These would have caught three of the reported defects that shipped: the same
 * queue count disagreeing across panels, the app declaring its own authorised
 * draft NO-GO, and densities/limits drifting out of sync with the matrix.
 */
describe('queue consistency', () => {
  it('every gate derives a positive queue from its matrix', () => {
    for (const gate of chokepoints) {
      expect(queueStats(gate).total).toBeGreaterThan(0)
    }
  })

  it('the network total equals the sum of per-gate derived totals', () => {
    const sum = chokepoints.reduce((total, gate) => total + queueStats(gate).total, 0)
    expect(networkTotals.queue).toBe(sum)
  })

  it('per-type totals add up to the overall total', () => {
    for (const gate of chokepoints) {
      const stats = queueStats(gate)
      const byType = Object.values(stats.byType).reduce((a, b) => a + b, 0)
      expect(byType).toBe(stats.total)
    }
  })

  it('mean dwell sits between the shortest and longest bucket', () => {
    for (const gate of chokepoints) {
      const stats = queueStats(gate)
      expect(stats.avgWaitHours).toBeGreaterThanOrEqual(3)
      expect(stats.avgWaitHours).toBeLessThanOrEqual(37)
      expect(stats.maxWaitHours).toBeGreaterThanOrEqual(stats.avgWaitHours)
    }
  })
})

describe('depth envelope', () => {
  it('reports the maximum draft the charted depth and UKC policy allow', () => {
    const env = depthEnvelope({
      chartDepth: 24,
      authorizedDraft: 20.1,
      minUkc: 3.2,
      tidalAllowance: 0.45,
    })
    expect(env.maxDraft).toBeCloseTo(24 + 0.45 - 3.2, 6)
    expect(env.conflict).toBe(false)
  })

  it('flags a published draft that exceeds its own depth model', () => {
    // Malacca published 23.8 m while charted depth + tide - minimum UKC only
    // allows 22.65 m, so the app judged its own authorised draft NO-GO.
    const env = depthEnvelope({
      chartDepth: 25,
      authorizedDraft: 23.8,
      minUkc: 3.5,
      tidalAllowance: 1.15,
    })
    expect(env.maxDraft).toBeCloseTo(22.65, 6)
    expect(env.conflict).toBe(true)
    expect(env.excess).toBeCloseTo(1.15, 6)
  })

  it('does not treat sub-decimetre differences as a conflict', () => {
    const env = depthEnvelope({
      chartDepth: 20,
      authorizedDraft: 16.4,
      minUkc: 3.6,
      tidalAllowance: 0,
    })
    expect(env.conflict).toBe(false)
  })
})
