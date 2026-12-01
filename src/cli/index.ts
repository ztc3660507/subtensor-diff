#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { compareSnapshots, SIMILARITY_NOTE } from '../core/diff.ts'
import type { Comparison } from '../core/diff.ts'
import { exportReport, scoreDelta, stableJson } from '../core/export.ts'
import { replay } from '../core/fixtures.ts'
import { diagnose } from '../core/health.ts'
import { SCORE_METRICS, scoreLabels, UNIT_MAX, validateThresholds } from '../core/model.ts'
import type { Snapshot } from '../core/model.ts'
import { decimal, integer, networkName } from '../core/options.ts'


const HELP = `SubtensorDiff | finalized Subtensor forensics

Usage
  subtensordiff inspect --netuid N [--network finney|testnet] [--block H]
  subtensordiff diff --netuid N --from H1 --to H2 [--network finney|testnet] [--format table|json|md|csv]
  subtensordiff replay [--format table|json|md|csv]
  subtensordiff demo

Options
  --similarity N    Active weight cosine threshold, 0 to 1 (default 0.99)
  --stale-blocks N  Alert above N blocks since a weight update (positive integer, default 720)
  --format json     For inspect, return the full snapshot and health as JSON
  --help            Show usage

Public RPC reads require no credentials or wallet. Replay uses the captured Finney pair.
`

const color = Boolean(process.stdout.isTTY) && process.env.NO_COLOR === undefined
const tint = (s: string, code: number) => color ? '\x1b[' + code + 'm' + s + '\x1b[0m' : s
const heading = (s: string) => tint(s, 36)
const number = (x: number) => x.toLocaleString('en-US')
const fixed = (x: number | null) => x === null ? '—' : x.toFixed(4)
const shorten = (key: string) => key.slice(0, 8) + '…' + key.slice(-6)
const log = (s = '') => console.log(s)

function table(columns: string[], rows: (string | number)[][]) {
  const widths = columns.map((title, i) => Math.max(title.length, ...rows.map(row => String(row[i]).length)))
  const line = (values: (string | number)[]) => values.map((value, i) => String(value).padEnd(widths[i])).join('   ').trimEnd()
  log(line(columns))
  log(widths.map(width => '─'.repeat(width)).join('───'))
  for (const row of rows) log(line(row))
}

function inspectTable(snapshot: Snapshot, staleBlocks: number) {
  const b = snapshot.block
  const health = diagnose(snapshot, staleBlocks)
  log(heading('SubtensorDiff   /   subnet ' + snapshot.netuid + '   /   ' + snapshot.network))
  if (snapshot.subnetName) log(snapshot.subnetName)
  log('Finalized #' + number(b.height) + '   ' + b.timestamp + '   runtime ' + b.specVersion)
  log('Hash        ' + b.hash)
  log('State root  ' + b.stateRoot)
  log('Endpoint    ' + b.endpoint)
  log()
  table(['UIDs', 'Active permits', 'Inactive permits', 'Stale (> ' + staleBlocks + ' blocks)', 'Nakamoto', 'Stake Gini', 'Emission Gini'], [
    [health.neurons, health.activePermits + '/' + health.permits, health.inactivePermits, health.stale.length,
      health.nakamoto ?? '—', fixed(health.stakeGini), fixed(health.emissionGini)],
  ])
  if (snapshot.weights.status === 'unavailable') log(snapshot.weights.reason)
  else log(snapshot.neurons.filter(row => row.weights.length > 0).length + ' revealed weight rows.')
}

function diffTable(report: Comparison) {
  const a = report.before.block
  const b = report.after.block
  const ha = report.health.before
  const hb = report.health.after
  log(heading('SubtensorDiff   /   subnet ' + report.netuid + '   /   ' + report.network))
  if (report.after.subnetName) log(report.after.subnetName)
  log('Finalized #' + number(a.height) + ' → #' + number(b.height) + '   (' + number(b.height - a.height) + ' blocks)')
  log('A  ' + a.hash + '  ' + a.timestamp)
  log('B  ' + b.hash + '  ' + b.timestamp)
  log()
  log(heading('Consensus & liveness'))
  table(['Metric', 'Block A', 'Block B'], [
    ['Nakamoto (>51% permitted stake)', ha.nakamoto ?? '—', hb.nakamoto ?? '—'],
    ['Stake Gini', fixed(ha.stakeGini), fixed(hb.stakeGini)],
    ['Emission Gini', fixed(ha.emissionGini), fixed(hb.emissionGini)],
    ['Active permits', ha.activePermits + '/' + ha.permits, hb.activePermits + '/' + hb.permits],
    ['Inactive permits', ha.inactivePermits, hb.inactivePermits],
    ['Stale (> ' + report.thresholds.staleBlocks + ' blocks)', ha.stale.length, hb.stale.length],
  ])
  log(report.membership.registered.length + ' registered / ' + report.membership.pruned.length + ' pruned')
  log('Effective stake deltas (rao)   +' + report.stake.increaseRao + '   −' + report.stake.decreaseRao
    + '   net ' + report.stake.netRao)
  log()
  log(heading('UID movers'))
  table(['Metric', 'Largest increase', 'Largest decrease'], SCORE_METRICS.map(metric => {
    const label = metric === 'emission' ? 'Emission (alpha rao)' : scoreLabels[metric]
    const lines = [report.movers[metric].up[0], report.movers[metric].down[0]].map(row => row
      ? 'UID ' + (row.after ?? row.before)!.uid + '  ' + scoreDelta(metric, row.metrics[metric].delta) : '—')
    return [label, ...lines]
  }))
  log()
  log(heading('Validator weight analysis'))
  if (!report.weights) {
    for (const point of [report.before, report.after]) {
      if (point.weights.status === 'unavailable') log('#' + point.block.height + ' ' + point.weights.reason)
    }
    return
  }
  const { similarity, drift } = report.weights
  log(similarity.validators.length + ' active, permitted nonempty vectors  /  '
    + similarity.flaggedPairs + ' pairs and ' + similarity.clusters.length + (similarity.clusters.length === 1 ? ' cluster' : ' clusters')
    + ' at cosine ≥ ' + report.thresholds.similarity)
  for (const cluster of similarity.clusters.slice(0, 5)) log('  UIDs ' + cluster.members.join(', ')
    + '  |  ' + cluster.edges + ' pairs  |  peak ' + cluster.peak.toFixed(4))
  if (drift.length) table(['Validator', 'UID at B', 'L1 drift', 'Largest target shift (share pp)'],
    drift.slice(0, 6).map(row => {
      const target = row.changes[0]
      return [shorten(row.hotkey), row.afterUid ?? '—', row.l1.toFixed(4),
        target ? 'UID ' + target.targetUid + '  ' + (target.shareDelta * 100).toFixed(3) : '—']
    }))
  log(SIMILARITY_NOTE)
}

async function run() {
  const [command, ...args] = process.argv.slice(2)
  if (!command || command === '--help' || command === '-h') {
    process.stdout.write(HELP)
    return
  }
  const { values } = parseArgs({ args, options: {
    netuid: { type: 'string' },
    network: { type: 'string' },
    block: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    format: { type: 'string' },
    similarity: { type: 'string' },
    'stale-blocks': { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  } })
  if (values.help) {
    process.stdout.write(HELP)
    return
  }
  const current = validateThresholds({
    ...(values.similarity === undefined ? {} : { similarity: decimal(values.similarity, 'Similarity') }),
    ...(values['stale-blocks'] === undefined ? {} : { staleThresholdBlocks: integer(values['stale-blocks'], 'Stale threshold') }),
  })
  const format = values.format ?? 'table'
  if (format !== 'table' && format !== 'json' && format !== 'md' && format !== 'csv') {
    throw new RangeError('Format must be table, json, md or csv.')
  }
  const output = (report: Comparison) => format === 'table' ? diffTable(report) : process.stdout.write(exportReport(report, format))
  switch (command) {
    case 'inspect': {
      const { readSnapshot } = await import('../subtensor/adapter.ts')
      if (format !== 'table' && format !== 'json') throw new RangeError('Inspect supports table and json.')
      const snapshot = await readSnapshot(networkName(values.network), integer(values.netuid, 'Netuid', UNIT_MAX),
        values.block === undefined ? undefined : integer(values.block, 'Block height'))
      if (format === 'table') inspectTable(snapshot, current.staleBlocks)
      else process.stdout.write(stableJson({ snapshot, health: diagnose(snapshot, current.staleBlocks) }))
      break
    }
    case 'diff': {
      const { readSnapshot } = await import('../subtensor/adapter.ts')
      const from = integer(values.from, 'Block A')
      const to = integer(values.to, 'Block B')
      if (from >= to) throw new RangeError('Block A must precede block B.')
      const network = networkName(values.network)
      const netuid = integer(values.netuid, 'Netuid', UNIT_MAX)
      const [a, b] = await Promise.all([readSnapshot(network, netuid, from), readSnapshot(network, netuid, to)])
      output(compareSnapshots(a, b, current))
      break
    }
    case 'replay':
      output(await replay(current))
      break
    case 'demo': {
      const { probeEndpoints } = await import('../subtensor/adapter.ts')
      log(heading('Checking public read-only Subtensor endpoints…'))
      const [probes, report] = await Promise.all([probeEndpoints(), replay(current)])
      for (const probe of probes) {
        const origin = new URL(probe.endpoint).hostname
        log(probe.ok
          ? tint('OK', 32) + '   ' + origin + '   finalized #' + number(probe.finalizedAt.height) + '   ' + probe.latencyMs + ' ms'
          : tint('Unavailable', 33) + '   ' + origin + '   ' + probe.error)
      }
      log()
      log(heading('Captured Finney replay'))
      diffTable(report)
      break
    }
    default: throw new RangeError('Unknown command "' + command + '". See --help.')
  }
}

run().catch(error => {
  console.error('SubtensorDiff:', error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
