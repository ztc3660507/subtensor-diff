import { describe, expect, it } from 'vitest'
import { analyzeWeights, cosineSimilarity, detectSimilarity, weightDrift } from '../src/core/weights.ts'
import { neuron, snapshot } from './support.ts'

describe('weight drift and anomaly detection', () => {
  it('reports exact raw changes and share L1 on the union of targets', () => {
    const diff = weightDrift([[7, 6], [9, 4]], [[7, 2], [8, 8]])
    expect(diff.rawL1).toBe(16)
    expect(diff.l1).toBeCloseTo(1.6)
    expect(diff.changes.map(row => [row.targetUid, row.delta])).toEqual([[8, 8], [7, -4], [9, -4]])
    expect(diff.changes[0]).toMatchObject({ from: 0, to: 8, fromShare: 0, toShare: 0.8 })
  })

  it('handles scalar rescaling, disjoint, appeared and empty vectors', () => {
    expect(weightDrift([[3, 7]], [[3, 99]])).toMatchObject({ l1: 0, rawL1: 92 })
    expect(weightDrift([[3, 7]], [[4, 7]])).toMatchObject({ l1: 2, rawL1: 14 })
    expect(weightDrift([], [[4, 7]])).toMatchObject({ l1: 1, rawL1: 7 })
    expect(weightDrift([], [])).toEqual({ l1: 0, rawL1: 0, changes: [] })
  })

  it('retains a recycled target identity even when the stored weight is unchanged', () => {
    const diff = weightDrift([[5, 50]], [[5, 50]], new Map([[5, 'OldKey']]), new Map([[5, 'NewKey']]))
    expect(diff.changes).toMatchObject([{ targetUid: 5, delta: 0, beforeTargetHotkey: 'OldKey', afterTargetHotkey: 'NewKey' }])
  })

  it('computes cosine for identical direction, orthogonal, and zero vectors', () => {
    expect(cosineSimilarity([[1, 4], [2, 3]], [[1, 8], [2, 6]])).toBe(1)
    expect(cosineSimilarity([[1, 4]], [[2, 3]])).toBe(0)
    expect(cosineSimilarity([[1, 4]], [[1, 3], [2, 4]])).toBeCloseTo(0.6)
    expect(cosineSimilarity([], [[1, 3]])).toBeNull()
  })

  it('finds connected clusters, reports actual edges and excludes ineligible vectors', () => {
    const permit = { active: true, validatorPermit: true }
    const input = [
      neuron(1, { ...permit, weights: [[1, 1000]] }),
      neuron(2, { ...permit, weights: [[1, 866], [2, 500]] }),
      neuron(3, { ...permit, weights: [[1, 500], [2, 866]] }),
      neuron(4, { ...permit }),
      neuron(5, { weights: [[1, 1000]], active: true }),
      neuron(6, { weights: [[1, 1000]], validatorPermit: true }),
    ]
    const lower = detectSimilarity(input, 0.85)
    expect(lower.validators.map(row => row.uid)).toEqual([1, 2, 3])
    expect(lower.pairs).toHaveLength(3)
    expect(lower.zeroVectors).toBe(1)
    expect(lower.flaggedPairs).toBe(2)
    expect(lower.clusters).toMatchObject([{ members: [1, 2, 3], edges: 2 }])
    expect(detectSimilarity(input, 0.99).clusters).toEqual([])
    expect(detectSimilarity([...input].reverse(), 0.85)).toEqual(lower)
  })

  it('includes departed validators and propagates partial availability', () => {
    const before = snapshot(10, [neuron(1, { validatorPermit: true, weights: [[0, 10]] })])
    const after = snapshot(20, [neuron(1, { hotkey: 'replacement' })])
    expect(analyzeWeights(before, after, 0.99)?.drift).toMatchObject([{ beforeUid: 1, afterUid: null, l1: 1 }])
    expect(analyzeWeights(before, { ...after, weights: { status: 'unavailable', reason: 'pruned state' } }, 0.99)).toBeNull()
  })
})
