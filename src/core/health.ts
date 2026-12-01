import { compareText, validateThresholds } from './model.ts'
import type { Neuron, Snapshot, ThresholdOptions } from './model.ts'

export function gini(values: readonly (bigint | number | string)[]): number | null {
  const sorted = values.map(BigInt).sort((a, b) => a < b ? -1 : a > b ? 1 : 0)
  if (!sorted.length) return null
  if (sorted[0] < 0n) throw new RangeError('Gini requires nonnegative values.')
  let total = 0n
  let numerator = 0n
  for (const [i, value] of sorted.entries()) {
    // Each term adds its difference from all smaller sorted values.
    numerator += BigInt(i) * value - total
    total += value
  }
  return total === 0n ? 0 : Number(numerator) / Number(BigInt(sorted.length) * total)
}

export function nakamoto(values: readonly (bigint | number | string)[]): number | null {
  const sorted = values.map(BigInt).sort((a, b) => a > b ? -1 : a < b ? 1 : 0)
  if (sorted.at(-1)! < 0n) throw new RangeError('Nakamoto requires nonnegative stake.')
  const total = sorted.reduce((sum, value) => sum + value, 0n)
  if (total === 0n) return null
  let stake = 0n
  for (const [i, value] of sorted.entries()) {
    stake += value
    if (stake * 100n > total * 51n) return i + 1
  }
  return null
}

function staleValidators(validators: readonly Neuron[], height: number, threshold: number) {
  return validators.filter(neuron => height - neuron.lastUpdate > threshold)
}

function effectiveStake(neurons: readonly Neuron[]) {
  return neurons.reduce((sum, neuron) => sum + BigInt(neuron.stakeRao), 0n)
}

export function computeStaleSensitivity(snapshot: Snapshot, thresholds: readonly number[]) {
  const validators = snapshot.neurons.filter(neuron => neuron.validatorPermit)
  const total = effectiveStake(validators)
  return thresholds.map(staleThresholdBlocks => {
    const { staleBlocks } = validateThresholds({ staleThresholdBlocks })
    const stale = staleValidators(validators, snapshot.block.height, staleBlocks)
    const stake = effectiveStake(stale)
    return {
      staleThresholdBlocks, staleCount: stale.length,
      staleStakeRao: stake.toString(), validatorStakeRao: total.toString(),
      staleStakeRatio: total === 0n ? null : Number(stake) / Number(total),
    }
  })
}

export function diagnose(snapshot: Snapshot, options: number | ThresholdOptions = {}) {
  const staleBlocks = typeof options === 'number' ? options : validateThresholds(options).staleBlocks
  const validators = snapshot.neurons.filter(neuron => neuron.validatorPermit)
  const active = validators.filter(neuron => neuron.active)
  const stale = staleValidators(validators, snapshot.block.height, staleBlocks).map(neuron => ({
    uid: neuron.uid,
    hotkey: neuron.hotkey,
    active: neuron.active,
    lastUpdate: neuron.lastUpdate,
    blocksSinceUpdate: snapshot.block.height - neuron.lastUpdate,
  })).sort((a, b) => b.blocksSinceUpdate - a.blocksSinceUpdate || a.uid - b.uid || compareText(a.hotkey, b.hotkey))

  return {
    neurons: snapshot.neurons.length,
    permits: validators.length,
    activePermits: active.length,
    inactivePermits: validators.length - active.length,
    nakamoto: nakamoto(validators.map(neuron => neuron.stakeRao)),
    stakeGini: gini(snapshot.neurons.map(neuron => neuron.stakeRao)),
    emissionGini: gini(snapshot.neurons.map(neuron => neuron.emissionRao)),
    totalStakeRao: effectiveStake(snapshot.neurons).toString(),
    validatorStakeRao: effectiveStake(validators).toString(),
    stale,
  }
}
