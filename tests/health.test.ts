import { describe, expect, it } from 'vitest'
import { diagnose, gini, nakamoto } from '../src/core/health.ts'
import { neuron, snapshot } from './support.ts'

describe('stake and distribution health', () => {
  it('handles no observations, all zeros, and uniform stakes', () => {
    expect(gini([])).toBeNull()
    expect(gini([0, 0])).toBe(0)
    expect(gini([7, 7, 7])).toBe(0)
    expect(gini([7])).toBe(0)
    expect(nakamoto([])).toBeNull()
    expect(nakamoto([0, 0])).toBeNull()
  })

  it('computes the finite-population Gini and is invariant to scale and order', () => {
    expect(gini([0, 0, 0, 100])).toBe(0.75)
    expect(gini([3, 1, 2])).toBeCloseTo(2 / 9)
    expect(gini([2n * 10n ** 21n, 3n * 10n ** 21n, 10n ** 21n])).toBeCloseTo(2 / 9)
    expect(gini([1, 1, 9])!).toBeGreaterThan(gini([3, 3, 5])!)
  })

  it('uses strictly more than 51% and exact balances', () => {
    expect(nakamoto(['5100000000000000000', '4900000000000000000'])).toBe(2)
    expect(nakamoto(['5100000000000000001', '4899999999999999999'])).toBe(1)
    expect(nakamoto([1, 1, 1, 1])).toBe(3)
    expect(nakamoto([1, 90, 9])).toBe(1)
    expect(() => nakamoto([3, -1])).toThrow('nonnegative')
    expect(() => gini([3, -1])).toThrow('nonnegative')
  })

  it('counts inactive permits, uses a strict stale threshold, and excludes non-permits from Nakamoto', () => {
    const check = diagnose(snapshot(1000, [
      neuron(1, { active: true, validatorPermit: true, lastUpdate: 281, stakeRao: '51' }),
      neuron(2, { validatorPermit: true, lastUpdate: 280, stakeRao: '49' }),
      neuron(3, { active: true, validatorPermit: true, lastUpdate: 279, stakeRao: '0' }),
      neuron(4, { stakeRao: '10' }),
      neuron(5, { stakeRao: '1000000', emissionRao: '10' }),
    ]), 720)
    expect(check).toMatchObject({ permits: 3, activePermits: 2, inactivePermits: 1, nakamoto: 2, emissionGini: 0.8 })
    expect(check.stale).toMatchObject([{ uid: 3, blocksSinceUpdate: 721 }])
  })
})
