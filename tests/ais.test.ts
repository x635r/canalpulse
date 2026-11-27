import { describe, expect, it } from 'vitest'
import { classify, validHeading } from '../src/data/liveAis'

/**
 * AIS field decoding.
 *
 * Type distribution measured against the live Baltic feed (876 vessels):
 * 70 Cargo 33%, 60 Passenger 17%, 80 Tanker 14%, 52 Tug 11%, 90 Other 7%,
 * 50 Pilot 7%, rest <2%. The old classifier turned everything outside 70-89
 * into `container`, i.e. 53% of the feed was mislabelled.
 */
describe('classify', () => {
  it('maps deep tankers to VLCC class', () => {
    expect(classify(80, 17)).toBe('vlcc')
  })

  it('maps shallow tankers to the gas/liquid class', () => {
    expect(classify(80, 8)).toBe('lng')
  })

  it('maps deep cargo to container', () => {
    expect(classify(70, 14)).toBe('container')
  })

  it('maps shallow cargo to bulk', () => {
    expect(classify(70, 7)).toBe('bulk')
  })

  it('does not label non-cargo traffic as container', () => {
    // These are the codes that made up the bulk of the misclassification:
    // passenger (60), tug (52), pilot (50), SAR (51), other (90), fishing (30).
    for (const code of [60, 52, 50, 51, 90, 30, 31, 33, 35, 37, 0]) {
      expect(classify(code, 12)).toBe('other')
    }
  })

  it('treats an unknown type as other rather than guessing cargo', () => {
    expect(classify(0, 25)).toBe('other')
  })
})

describe('validHeading', () => {
  it('passes a normal heading through', () => {
    expect(validHeading(90, 180)).toBe(90)
    expect(validHeading(359, 0)).toBe(359)
  })

  it('falls back to COG when heading is the 511 sentinel', () => {
    // 511 means "heading not available"; passed through raw it produced a
    // meaningless bearing instead of the vessel's actual course.
    expect(validHeading(511, 42)).toBe(42)
  })

  it('falls back to COG when heading is 360', () => {
    expect(validHeading(360, 87)).toBe(87)
  })

  it('falls back to COG when heading is absent', () => {
    expect(validHeading(undefined, 210)).toBe(210)
  })

  it('returns 0 when neither value is usable', () => {
    expect(validHeading(511, 360)).toBe(0)
    expect(validHeading(undefined, undefined)).toBe(0)
    expect(validHeading(-1, -1)).toBe(0)
  })
})
