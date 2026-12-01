export type Network = 'finney' | 'testnet'
export type Weight = readonly [targetUid: number, valueU16: number]

export interface BlockRef {
  height: number
  hash: string
}

export interface BlockProof extends BlockRef {
  stateRoot: string
  genesisHash: string
  specVersion: number
  timestamp: string
  capturedAt: string
  endpoint: string
  finalizedAt: BlockRef
}

export interface Neuron {
  uid: number
  hotkey: string
  coldkey: string
  registeredAt: number
  active: boolean
  validatorPermit: boolean
  lastUpdate: number
  stakeRao: string
  alphaStakeRao: string
  taoStakeRao: string
  emissionRao: string
  rank: number | null
  incentive: number
  dividends: number
  trust: number | null
  validatorTrust: number | null
  consensus: number
  weights: Weight[]
}

export interface Snapshot {
  schemaVersion: 1
  network: Network
  netuid: number
  mechanism: 0
  subnetName: string | null
  tempo: number
  block: BlockProof
  weights: { status: 'available' } | { status: 'unavailable'; reason: string }
  neurons: Neuron[]
}

export interface Thresholds {
  similarity: number
  staleBlocks: number
}

export interface ThresholdOptions extends Partial<Thresholds> {
  staleThresholdBlocks?: number
}

export const DEFAULT_THRESHOLDS: Thresholds = { similarity: 0.99, staleBlocks: 720 }

export const UNIT_MAX = 65_535
export const RAO_PER_TOKEN = 1_000_000_000

export const SCORE_METRICS = ['incentive', 'emission', 'dividends', 'trust', 'validatorTrust', 'consensus', 'rank'] as const
export type ScoreMetric = typeof SCORE_METRICS[number]

export const scoreLabels: Record<ScoreMetric, string> = {
  incentive: 'Incentive',
  emission: 'Emission',
  dividends: 'Dividends',
  trust: 'Miner trust',
  validatorTrust: 'Validator trust',
  consensus: 'Consensus',
  rank: 'Incentive rank',
}

export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export function validateThresholds({ staleThresholdBlocks, ...options }: ThresholdOptions = {}): Thresholds {
  const thresholds = { ...DEFAULT_THRESHOLDS, ...options }
  if (staleThresholdBlocks !== undefined) {
    if (!Number.isSafeInteger(staleThresholdBlocks) || staleThresholdBlocks <= 0) {
      throw new RangeError('Stale threshold must be a positive whole number.')
    }
    thresholds.staleBlocks = staleThresholdBlocks
  }
  if (!Number.isFinite(thresholds.similarity) || thresholds.similarity < 0 || thresholds.similarity > 1) {
    throw new RangeError('Similarity threshold must be between 0 and 1.')
  }
  if (!Number.isSafeInteger(thresholds.staleBlocks) || thresholds.staleBlocks < 0) {
    throw new RangeError('Stale threshold must be a nonnegative whole number.')
  }
  return thresholds
}
