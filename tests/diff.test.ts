import { describe, expect, it } from 'vitest'
import { compareSnapshots } from '../src/core/diff.ts'
import { exportReport, stableJson } from '../src/core/export.ts'
import { validateThresholds } from '../src/core/model.ts'
import { neuron, snapshot } from './support.ts'

const before = snapshot(10, [
  neuron(1, { hotkey: 'Old1', stakeRao: '25', incentive: 400, dividends: 99 }),
  neuron(2, { hotkey: 'Keeps2', stakeRao: '9007199254740994', incentive: 200, validatorTrust: 10, consensus: 400 }),
  neuron(3, { hotkey: 'Keeps3', incentive: 300, trust: 50, emissionRao: '9007199254741020' }),
])
const after = snapshot(20, [
  neuron(1, { hotkey: 'New1', registeredAt: 15, stakeRao: '130', incentive: 300, dividends: 99 }),
  neuron(4, { hotkey: 'Keeps2', stakeRao: '9007199254740993', incentive: 500, validatorTrust: 20, consensus: 100, dividends: 80 }),
  neuron(3, { hotkey: 'Keeps3', incentive: 300, trust: 70, emissionRao: '9007199254741000' }),
])

describe('finalized interval ledger', () => {
  it('distinguishes a replaced UID from a surviving hotkey whose UID moved', () => {
    const result = compareSnapshots(before, after)
    expect(result.membership.registered).toMatchObject([{ hotkey: 'New1', before: null, after: { uid: 1 } }])
    expect(result.membership.pruned).toMatchObject([{ hotkey: 'Old1', before: { uid: 1 }, after: null }])
    expect(result.ledger.find(row => row.hotkey === 'Keeps2')).toMatchObject({
      status: 'retained', before: { uid: 2 }, after: { uid: 4 }, stakeDeltaRao: '-1',
      metrics: {
        rank: { delta: 2 }, incentive: { delta: 300 }, consensus: { delta: -300 }, validatorTrust: { delta: 10 },
        dividends: { delta: 80 }, trust: { delta: null },
      },
    })
    expect(result.stake).toMatchObject({ increaseRao: '130', decreaseRao: '26', netRao: '104' })
  })

  it('treats a new registeredAt as a distinct generation of the same hotkey', () => {
    const result = compareSnapshots(snapshot(10, [neuron(1)]), snapshot(20, [neuron(1, { registeredAt: 12 })]))
    expect(result.ledger).toHaveLength(2)
    expect(result.membership.pruned[0].hotkey).toBe(result.membership.registered[0].hotkey)
  })

  it('ranks ties consistently and preserves exact emission movements', () => {
    const report = compareSnapshots(before, after)
    const row = report.ledger.find(row => row.hotkey === 'Keeps3')!
    expect(row.metrics.rank).toEqual({ before: 2, after: 2, delta: 0 })
    expect(row.metrics.emission.delta).toBe('-20')
    expect(report.movers.trust.up[0].hotkey).toBe('Keeps3')
    expect(report.movers.consensus.down[0].hotkey).toBe('Keeps2')
    expect(report.movers.emission.down[0].hotkey).toBe('Keeps3')
  })

  it('rejects reversed, cross-subnet, and cross-chain comparisons and invalid thresholds', () => {
    expect(() => compareSnapshots(after, before)).toThrow('precede')
    expect(() => compareSnapshots(before, { ...after, netuid: 2 })).toThrow('same network')
    expect(() => compareSnapshots(before, { ...after, block: { ...after.block, genesisHash: 'x' } })).toThrow('same network')
    expect(() => validateThresholds({ similarity: 1.01 })).toThrow('between')
    expect(() => validateThresholds({ staleBlocks: -1 })).toThrow('nonnegative')
  })

  it('exports byte-identical JSON, Markdown and CSV regardless of input iteration order', () => {
    const results = [compareSnapshots(before, after),
      compareSnapshots({ ...before, neurons: [...before.neurons].reverse() }, { ...after, neurons: [...after.neurons].reverse() })]
    for (const format of ['json', 'md', 'csv'] as const) expect(exportReport(results[0], format)).toBe(exportReport(results[1], format))
    expect(exportReport(results[0], 'md')).toContain('before attributing copying')
    expect(exportReport(results[0], 'csv')).toMatch(/neuron,finney,1,10,20,pruned,1,,Old1,,stakeRao,25,,-25,\r\n/)
    expect(JSON.parse(exportReport(results[0], 'json')).stake.netRao).toBe('104')
    expect(stableJson({ y: 1, x: 2 })).toBe(stableJson({ x: 2, y: 1 }))
  })

  it('preserves partial state in report and Markdown', () => {
    const report = compareSnapshots(before, { ...after, weights: { status: 'unavailable', reason: 'RPC timed out.' } })
    expect(report.weights).toBeNull()
    expect(exportReport(report, 'md')).toContain('#20 RPC timed out.')
  })
})
