import { diagnose } from './health.ts'
import { compareText, SCORE_METRICS, validateThresholds } from './model.ts'
import type { Neuron, ScoreMetric, Snapshot, ThresholdOptions } from './model.ts'
import { analyzeWeights } from './weights.ts'

type LedgerStatus = 'retained' | 'registered' | 'pruned'

export interface ScoreChange {
  before: number | string | null
  after: number | string | null
  delta: number | string | null
}

export type LedgerNeuron = Omit<Neuron, 'weights'> & { incentiveRank: number }

export interface LedgerRow {
  hotkey: string
  status: LedgerStatus
  before: LedgerNeuron | null
  after: LedgerNeuron | null
  stakeDeltaRao: string
  alphaStakeDeltaRao: string
  taoStakeDeltaRao: string
  metrics: Record<ScoreMetric, ScoreChange>
}

function ranked(neurons: readonly Neuron[]): LedgerNeuron[] {
  const byIncentive = [...neurons].sort((a, b) => b.incentive - a.incentive || a.uid - b.uid)
  let incentiveRank = 0
  return byIncentive.map(({ weights: _weights, ...neuron }, index) => {
    if (!index || neuron.incentive !== byIncentive[index - 1].incentive) incentiveRank = index + 1
    return { ...neuron, incentiveRank }
  })
}

function measure(metric: ScoreMetric, neuron: LedgerNeuron | null): number | string | null {
  if (!neuron) return null
  if (metric === 'emission') return neuron.emissionRao
  if (metric === 'rank') return neuron.incentiveRank
  return neuron[metric]
}

function scoreChanges(before: LedgerNeuron | null, after: LedgerNeuron | null): LedgerRow['metrics'] {
  return Object.fromEntries(SCORE_METRICS.map(metric => {
    const a = measure(metric, before)
    const b = measure(metric, after)
    const delta = a === null || b === null ? null : metric === 'emission'
      ? (BigInt(b) - BigInt(a)).toString()
      : metric === 'rank' ? Number(a) - Number(b) : Number(b) - Number(a)
    return [metric, { before: a, after: b, delta }]
  })) as LedgerRow['metrics']
}

function ledger(before: Snapshot, after: Snapshot): LedgerRow[] {
  const identity = (neuron: LedgerNeuron) => neuron.hotkey + ':' + neuron.registeredAt
  const a = new Map(ranked(before.neurons).map(neuron => [identity(neuron), neuron]))
  const b = new Map(ranked(after.neurons).map(neuron => [identity(neuron), neuron]))
  const rows = [...new Set([...a.keys(), ...b.keys()])].map(key => {
    const first = a.get(key) ?? null
    const last = b.get(key) ?? null
    return {
      hotkey: (last ?? first)!.hotkey,
      status: first ? last ? 'retained' : 'pruned' : 'registered',
      before: first,
      after: last,
      stakeDeltaRao: (BigInt(last?.stakeRao ?? 0) - BigInt(first?.stakeRao ?? 0)).toString(),
      alphaStakeDeltaRao: (BigInt(last?.alphaStakeRao ?? 0) - BigInt(first?.alphaStakeRao ?? 0)).toString(),
      taoStakeDeltaRao: (BigInt(last?.taoStakeRao ?? 0) - BigInt(first?.taoStakeRao ?? 0)).toString(),
      metrics: scoreChanges(first, last),
    } satisfies LedgerRow
  })
  return rows.sort((x, y) => (x.after ?? x.before)!.uid - (y.after ?? y.before)!.uid
    || compareText(x.status, y.status) || compareText(x.hotkey, y.hotkey))
}

function extrema<T>(rows: readonly T[], read: (row: T) => bigint) {
  const scored = rows.map(row => ({ row, value: read(row) })).filter(({ value }) => value !== 0n)
  scored.sort((a, b) => a.value > b.value ? -1 : a.value < b.value ? 1 : 0)
  return {
    up: scored.filter(({ value }) => value > 0n).slice(0, 5).map(({ row }) => row),
    down: scored.filter(({ value }) => value < 0n).reverse().slice(0, 5).map(({ row }) => row),
  }
}

function meta(snapshot: Snapshot) {
  return {
    block: snapshot.block,
    subnetName: snapshot.subnetName,
    tempo: snapshot.tempo,
    weights: snapshot.weights,
  }
}

export function compareSnapshots(before: Snapshot, after: Snapshot, options: ThresholdOptions = {}) {
  if (before.network !== after.network || before.netuid !== after.netuid || before.mechanism !== after.mechanism
    || before.block.genesisHash !== after.block.genesisHash) {
    throw new RangeError('Snapshots must belong to the same network, subnet and mechanism.')
  }
  if (before.block.height >= after.block.height) throw new RangeError('Block A must precede block B.')
  const thresholds = validateThresholds(options)
  const rows = ledger(before, after)
  const stake = { up: 0n, down: 0n }
  for (const row of rows) {
    const delta = BigInt(row.stakeDeltaRao)
    if (delta > 0n) stake.up += delta
    else stake.down -= delta
  }
  const movers = Object.fromEntries(SCORE_METRICS.map(metric => [
    metric, extrema(rows, row => BigInt(row.metrics[metric].delta ?? 0)),
  ])) as Record<ScoreMetric, { up: LedgerRow[]; down: LedgerRow[] }>

  return {
    schemaVersion: 1,
    netuid: after.netuid,
    network: after.network,
    mechanism: after.mechanism,
    before: meta(before),
    after: meta(after),
    thresholds,
    health: { before: diagnose(before, thresholds.staleBlocks), after: diagnose(after, thresholds.staleBlocks) },
    membership: {
      registered: rows.filter(row => row.status === 'registered'),
      pruned: rows.filter(row => row.status === 'pruned'),
    },
    ledger: rows,
    movers,
    stake: {
      increaseRao: stake.up.toString(),
      decreaseRao: stake.down.toString(),
      netRao: (stake.up - stake.down).toString(),
      movers: extrema(rows, row => BigInt(row.stakeDeltaRao)),
    },
    weights: analyzeWeights(before, after, thresholds.similarity),
  }
}

export type Comparison = ReturnType<typeof compareSnapshots>

export const SIMILARITY_NOTE = 'Cosine measures overlap in revealed weight direction. Shared scoring inputs, sparse targets or common defaults can tighten a cluster. Review update timing, targets and benchmark changes before attributing copying.'
