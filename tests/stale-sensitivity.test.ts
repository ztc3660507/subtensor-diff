import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { compareSnapshots } from '../src/core/diff.ts'
import { markdownReport } from '../src/core/export.ts'
import { loadReplay } from '../src/core/fixtures.ts'
import { computeStaleSensitivity, diagnose } from '../src/core/health.ts'
import { neuron, snapshot } from './support.ts'

const thresholds = [360, 720, 1440, 3600, 7200]
const cli = fileURLToPath(new URL('../src/cli/index.ts', import.meta.url))

describe('stale-weight threshold calibration', () => {
  it('reproduces the permit counts and stake shares at both finalized SN19 blocks', async () => {
    const { before, after } = await loadReplay()
    for (const [point, counts, stakes, total] of [
      [before, [13, 13, 11, 11, 6], ['2350988050913487', '2350988050913487', '1581791529944660', '1581791529944660', '55754758308793'], '2547989183792898'],
      [after, [11, 10, 9, 9, 4], ['2351895424421959', '1769963092408408', '1580919049993028', '1580919049993028', '51462426658221'], '2550463801033449'],
    ] as const) {
      const sweep = computeStaleSensitivity(point, thresholds)
      expect(sweep.map(row => row.staleThresholdBlocks)).toEqual(thresholds)
      expect(sweep.map(row => row.staleCount)).toEqual(counts)
      expect(sweep.map(row => row.staleStakeRao)).toEqual(stakes)
      for (const [i, row] of sweep.entries()) {
        expect(row.validatorStakeRao).toBe(total)
        expect(row.staleStakeRatio).toBeCloseTo(Number(stakes[i]) / Number(total), 12)
      }
    }
  })

  it('uses 720 by default and honors the override in diff, inspect and the incident report', async () => {
    const { before, after } = await loadReplay()
    const baseline = compareSnapshots(before, after)
    expect(baseline.thresholds.staleBlocks).toBe(720)
    expect([baseline.health.before.stale.length, baseline.health.after.stale.length]).toEqual([13, 10])
    const options = { staleThresholdBlocks: 7200 }
    const report = compareSnapshots(before, after, options)
    expect([report.health.before.stale.length, report.health.after.stale.length]).toEqual([6, 4])
    expect(diagnose(after).stale).toEqual(baseline.health.after.stale)
    expect(diagnose(after, options).stale).toEqual(report.health.after.stale)
    expect(markdownReport(report)).toContain('Stale permits 6 → 4 (>7200 blocks, 1 tempo)')
    expect(markdownReport(baseline)).toContain('>720 blocks, 0.1 tempos')
  })

  it('uses a strict cutoff and reports an undefined share for zero permitted stake', () => {
    const point = snapshot(1000, [
      neuron(0, { validatorPermit: true, lastUpdate: 280, stakeRao: '0' }),
      neuron(1, { validatorPermit: true, lastUpdate: 279, stakeRao: '0' }),
      neuron(2, { stakeRao: '100' }),
    ])
    expect(computeStaleSensitivity(point, [720])[0]).toMatchObject({
      staleCount: 1, staleStakeRao: '0', validatorStakeRao: '0', staleStakeRatio: null,
    })
    for (const value of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => diagnose(point, { staleThresholdBlocks: value })).toThrow('positive whole number')
      expect(() => computeStaleSensitivity(point, [value])).toThrow('positive whole number')
    }
  })

  it('applies the CLI flag to the checksum-verified replay', () => {
    const result = spawnSync(process.execPath, [cli, 'replay', '--stale-blocks', '7200', '--format', 'md'], { encoding: 'utf8' })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('Stale permits 6 → 4 (>7200 blocks, 1 tempo)')
  })

  it.each(['0', '-1'])('rejects --stale-blocks %s at the CLI before reading the chain', value => {
    const result = spawnSync(process.execPath, [cli, 'inspect', '--netuid', '19', '--stale-blocks', value], { encoding: 'utf8' })
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(/SubtensorDiff: .*stale/i)
    expect(result.stdout).toBe('')
  })
})
