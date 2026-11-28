import { compareText } from './model.ts'
import type { Neuron, Snapshot, Weight } from './model.ts'

export interface WeightChange {
  targetUid: number
  from: number
  to: number
  delta: number
  fromShare: number
  toShare: number
  shareDelta: number
  beforeTargetHotkey: string | null
  afterTargetHotkey: string | null
}

export interface ValidatorDrift {
  hotkey: string
  beforeUid: number | null
  afterUid: number | null
  l1: number
  rawL1: number
  changes: WeightChange[]
}

export interface SimilarityPair {
  a: number
  b: number
  score: number
}

export interface SimilarityValidator {
  uid: number
  hotkey: string
  targets: number
  lastUpdate: number
}

export interface WeightAnalysis {
  drift: ValidatorDrift[]
  similarity: {
    validators: SimilarityValidator[]
    pairs: SimilarityPair[]
    flaggedPairs: number
    clusters: Array<{ members: number[]; edges: number; peak: number }>
    zeroVectors: number
  }
}

function nonzero(weights: readonly Weight[]): Map<number, number> {
  return new Map(weights.filter(([, weight]) => weight > 0))
}

function cosine(a: Map<number, number>, b: Map<number, number>, divisor: number): number | null {
  if (divisor === 0) return null
  let dot = 0
  for (const [uid, weight] of a) dot += weight * (b.get(uid) ?? 0)
  return Math.min(1, dot / divisor)
}

function lengthSquared(row: Map<number, number>): number {
  return [...row.values()].reduce((sum, weight) => sum + weight ** 2, 0)
}

export function cosineSimilarity(a: readonly Weight[], b: readonly Weight[]): number | null {
  const first = nonzero(a)
  const second = nonzero(b)
  return cosine(first, second, Math.sqrt(lengthSquared(first) * lengthSquared(second)))
}

export function weightDrift(
  before: readonly Weight[],
  after: readonly Weight[],
  beforeTargets: ReadonlyMap<number, string> = new Map(),
  afterTargets: ReadonlyMap<number, string> = new Map(),
) {
  const a = nonzero(before)
  const b = nonzero(after)
  const fromTotal = [...a.values()].reduce((sum, value) => sum + value, 0)
  const toTotal = [...b.values()].reduce((sum, value) => sum + value, 0)
  const changes: WeightChange[] = []
  let rawL1 = 0
  let l1 = 0
  const targets = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x - y)
  const denominator = (fromTotal || 1) * (toTotal || 1)
  for (const targetUid of targets) {
    const from = a.get(targetUid) ?? 0
    const to = b.get(targetUid) ?? 0
    const delta = to - from
    const fromShare = fromTotal ? from / fromTotal : 0
    const toShare = toTotal ? to / toTotal : 0
    const shareDelta = (to * (fromTotal || 1) - from * (toTotal || 1)) / denominator
    const beforeTargetHotkey = beforeTargets.get(targetUid) ?? null
    const afterTargetHotkey = afterTargets.get(targetUid) ?? null
    if (delta || shareDelta || beforeTargetHotkey !== afterTargetHotkey) {
      changes.push({ targetUid, from, to, delta, fromShare, toShare, shareDelta, beforeTargetHotkey, afterTargetHotkey })
    }
    l1 += Math.abs(shareDelta)
    rawL1 += Math.abs(delta)
  }
  return {
    l1: Math.min(2, l1),
    rawL1,
    changes: changes.sort((x, y) => Math.abs(y.shareDelta) - Math.abs(x.shareDelta)
      || Math.abs(y.delta) - Math.abs(x.delta) || x.targetUid - y.targetUid),
  }
}

export function detectSimilarity(neurons: readonly Neuron[], threshold: number): WeightAnalysis['similarity'] {
  const eligible = neurons.filter(row => row.validatorPermit && row.active).sort((a, b) => a.uid - b.uid)
    .map(({ uid, hotkey, weights, lastUpdate }) => {
      const row = nonzero(weights)
      return { uid, hotkey, targets: row.size, lastUpdate, row, length: lengthSquared(row) }
    })
  const actors = eligible.filter(actor => actor.length > 0)
  const parents = actors.map((_, i) => i)
  const edges: Array<{ index: number; pair: SimilarityPair }> = []
  const pairs: SimilarityPair[] = []

  function root(index: number): number {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]]
      index = parents[index]
    }
    return index
  }

  for (const [i, a] of actors.entries()) {
    for (let j = i + 1; j < actors.length; j++) {
      const b = actors[j]
      const score = cosine(a.row, b.row, Math.sqrt(a.length * b.length))!
      const pair = { a: a.uid, b: b.uid, score }
      pairs.push(pair)
      if (score >= threshold) {
        parents[root(j)] = root(i)
        edges.push({ index: i, pair })
      }
    }
  }

  const groups = new Map<number, { members: number[]; edges: number; peak: number }>()
  for (const { index, pair } of edges) {
    const leader = root(index)
    const group = groups.get(leader) ?? { members: [], edges: 0, peak: 0 }
    group.edges++
    group.peak = Math.max(group.peak, pair.score)
    groups.set(leader, group)
  }
  for (const [i, actor] of actors.entries()) groups.get(root(i))?.members.push(actor.uid)
  const clusters = [...groups.values()].sort((a, b) => b.members.length - a.members.length
    || b.peak - a.peak || a.members[0] - b.members[0])

  return {
    validators: actors.map(({ uid, hotkey, targets, lastUpdate }) => ({ uid, hotkey, targets, lastUpdate })),
    pairs,
    flaggedPairs: edges.length,
    clusters,
    zeroVectors: eligible.length - actors.length,
  }
}

export function analyzeWeights(before: Snapshot, after: Snapshot, threshold: number): WeightAnalysis | null {
  if (before.weights.status !== 'available' || after.weights.status !== 'available') return null
  const a = new Map(before.neurons.map(neuron => [neuron.hotkey, neuron]))
  const b = new Map(after.neurons.map(neuron => [neuron.hotkey, neuron]))
  const validators = new Set([...before.neurons, ...after.neurons]
    .filter(neuron => neuron.validatorPermit || neuron.weights.some(([, weight]) => weight > 0))
    .map(neuron => neuron.hotkey))
  const beforeTargets = new Map(before.neurons.map(neuron => [neuron.uid, neuron.hotkey]))
  const afterTargets = new Map(after.neurons.map(neuron => [neuron.uid, neuron.hotkey]))
  const drift = [...validators].map(hotkey => {
    const first = a.get(hotkey)
    const second = b.get(hotkey)
    return {
      hotkey,
      beforeUid: first?.uid ?? null,
      afterUid: second?.uid ?? null,
      ...weightDrift(first?.weights ?? [], second?.weights ?? [], beforeTargets, afterTargets),
    }
  }).sort((x, y) => y.l1 - x.l1 || y.rawL1 - x.rawL1 || compareText(x.hotkey, y.hotkey))

  return { drift, similarity: detectSimilarity(after.neurons, threshold) }
}
