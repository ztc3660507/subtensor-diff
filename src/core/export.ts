import { SIMILARITY_NOTE } from './diff.ts'
import type { Comparison, LedgerRow } from './diff.ts'
import { compareText, SCORE_METRICS, scoreLabels, UNIT_MAX } from './model.ts'
import type { ScoreMetric } from './model.ts'

export const EXPORT_FORMATS = ['json', 'md', 'csv'] as const
export type ExportFormat = typeof EXPORT_FORMATS[number]

export const contentTypes: Record<ExportFormat, string> = {
  json: 'application/json; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
}

export function stableJson(value: unknown, space = 2): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => compareText(a, b)))
  }, space) + '\n'
}

export function reportFilename(report: Comparison, format: ExportFormat) {
  return ['subtensordiff', report.network, 'sn' + report.netuid, report.before.block.height, report.after.block.height].join('-') + '.' + format
}

function fixed(value: number | null, digits = 4) {
  return value === null ? 'Unavailable' : value.toFixed(digits)
}

function signed(value: number | string) {
  return Number(value) > 0 ? '+' + value : String(value)
}

export function scoreDelta(metric: ScoreMetric, value: number | string | null) {
  if (value === null) return '—'
  if (metric === 'emission' || metric === 'rank') return signed(value)
  return signed((100 * Number(value) / UNIT_MAX).toFixed(3)) + ' pp'
}

const inlineCode = (value: string) => '`' + value + '`'

function tempoCount(blocks: number, tempo: number) {
  if (tempo === 0) return 'tempo unavailable'
  const ratio = blocks / tempo
  const count = Number(ratio.toFixed(4)) === ratio ? String(ratio) : blocks + '/' + tempo
  return count + (ratio === 1 ? ' tempo' : ' tempos')
}

export function markdownReport(report: Comparison): string {
  const a = report.before.block
  const b = report.after.block
  const ha = report.health.before
  const hb = report.health.after
  const blocks = report.thresholds.staleBlocks
  const tempoA = tempoCount(blocks, report.before.tempo)
  const tempoB = tempoCount(blocks, report.after.tempo)
  const metric = (key: ScoreMetric) => {
    const { up, down } = report.movers[key]
    const movers = [up[0], down[0]].filter(Boolean)
      .map(row => 'UID ' + (row.after ?? row.before)!.uid + ' ' + scoreDelta(key, row.metrics[key].delta))
    const label = key === 'emission' ? 'Emission (alpha rao)' : scoreLabels[key]
    return label + ' ' + (movers.join(' / ')
      || (report.ledger.some(row => row.metrics[key].delta !== null) ? 'steady' : 'unavailable'))
  }
  const uidList = (rows: LedgerRow[]) => rows.slice(0, 3).map(row => (row.after ?? row.before)!.uid).join(', ')
    + (rows.length > 3 ? ', …' : '')
  const action = (name: string, rows: LedgerRow[]) => rows.length + ' ' + name + (rows.length ? ' (UID ' + uidList(rows) + ')' : '')
  const lines = [
    '# SubtensorDiff incident report',
    '',
    '**' + report.network + ' subnet ' + report.netuid + '** / mechanism ' + report.mechanism,
    '- A **#' + a.height + '** ' + a.timestamp,
    '  Hash ' + inlineCode(a.hash) + ', root ' + inlineCode(a.stateRoot),
    '- B **#' + b.height + '** ' + b.timestamp,
    '  Hash ' + inlineCode(b.hash) + ', root ' + inlineCode(b.stateRoot),
    '',
    '**Health A → B**',
    '- Nakamoto (>51%) ' + (ha.nakamoto ?? '—') + ' → ' + (hb.nakamoto ?? '—')
      + '. Stake Gini ' + fixed(ha.stakeGini) + ' → ' + fixed(hb.stakeGini)
      + '. Emission Gini ' + fixed(ha.emissionGini) + ' → ' + fixed(hb.emissionGini) + '.',
    '- Active permits ' + ha.activePermits + '/' + ha.permits + ' → ' + hb.activePermits + '/' + hb.permits
      + '. Stale permits ' + ha.stale.length + ' → ' + hb.stale.length + ' (>' + blocks + ' blocks, '
      + (tempoA === tempoB ? tempoA : 'A: ' + tempoA + ', B: ' + tempoB) + ').',
    '- ' + action('registered', report.membership.registered) + ' / ' + action('pruned', report.membership.pruned) + '.',
    '- Effective stake (rao) increased by ' + report.stake.increaseRao + ', decreased by ' + report.stake.decreaseRao
      + ', net ' + signed(report.stake.netRao) + '.',
    '',
    '**Top UID movers**',
    ...SCORE_METRICS.map(key => '- ' + metric(key)),
    '',
    '**Validator weights**',
  ]
  if (!report.weights) {
    lines.push('Weight analysis is unavailable for this interval.')
    for (const point of [report.before, report.after]) {
      if (point.weights.status === 'unavailable') {
        lines.push('- #' + point.block.height + ' ' + point.weights.reason.replace(/[\r\n]+/g, ' ').slice(0, 100))
      }
    }
  } else {
    const { drift, similarity } = report.weights
    const top = drift[0]
    const target = top?.changes[0]
    lines.push(similarity.flaggedPairs + '/' + similarity.pairs.length + ' pairs at cosine ≥ '
      + report.thresholds.similarity + '. ' + similarity.clusters.length
      + (similarity.clusters.length === 1 ? ' cluster' : ' clusters') + ' across '
      + similarity.validators.length + ' active vectors.')
    if (top && target) {
      lines.push('Top share L1 ' + top.l1.toFixed(4) + ' at validator UID ' + (top.afterUid ?? top.beforeUid)
        + '. Target UID ' + target.targetUid + ' raw ' + target.from + ' → ' + target.to
        + ' (' + signed(target.delta) + ').')
    }
    lines.push('', SIMILARITY_NOTE)
  }
  return lines.join('\n') + '\n'
}

type CsvValue = string | number | null

function csvCell(cell: CsvValue) {
  const value = cell === null ? '' : String(cell)
  return /[",\n\r]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value
}

export function csvReport(report: Comparison): string {
  const lines: CsvValue[][] = [[
    'section', 'network', 'netuid', 'block_a', 'block_b', 'status', 'uid_a', 'uid_b', 'hotkey',
    'peer_or_target_uid', 'metric', 'before', 'after', 'delta', 'detail',
  ]]
  function row(section: string, status: string, uidA: number | null, uidB: number | null, hotkey: string,
    peer: number | null, metric: string, before: CsvValue, after: CsvValue, delta: CsvValue, detail = '') {
    lines.push([section, report.network, report.netuid, report.before.block.height, report.after.block.height,
      status, uidA, uidB, hotkey, peer, metric, before, after, delta, detail])
  }
  for (const key of ['nakamoto', 'stakeGini', 'emissionGini', 'permits', 'activePermits', 'inactivePermits', 'totalStakeRao'] as const) {
    row('health', '', null, null, '', null, key, report.health.before[key], report.health.after[key], null)
  }
  for (const [index, point] of [report.before, report.after].entries()) {
    for (const [metric, value] of Object.entries(point.block).sort(([a], [b]) => compareText(a, b))
      .filter(([, entry]) => typeof entry !== 'object')) {
      row('provenance', index ? 'B' : 'A', null, null, '', null, metric, index ? null : String(value), index ? String(value) : null, null)
    }
  }
  for (const neuron of report.ledger) {
    const a = neuron.before?.uid ?? null
    const b = neuron.after?.uid ?? null
    for (const metric of SCORE_METRICS) {
      const score = neuron.metrics[metric]
      row('neuron', neuron.status, a, b, neuron.hotkey, null, metric, score.before, score.after, score.delta)
    }
    for (const [key, delta] of [
      ['stakeRao', 'stakeDeltaRao'], ['alphaStakeRao', 'alphaStakeDeltaRao'], ['taoStakeRao', 'taoStakeDeltaRao'],
    ] as const) {
      row('neuron', neuron.status, a, b, neuron.hotkey, null,
        key, neuron.before?.[key] ?? null, neuron.after?.[key] ?? null, neuron[delta])
    }
  }
  for (const stale of report.health.after.stale) {
    row('liveness', stale.active ? 'active' : 'inactive', null, stale.uid, stale.hotkey, null, 'blocksSinceUpdate',
      null, stale.blocksSinceUpdate, null, 'Last update #' + stale.lastUpdate)
  }
  for (const validator of report.weights?.drift ?? []) {
    row('weight', '', validator.beforeUid, validator.afterUid, validator.hotkey, null, 'l1Share', null, null, validator.l1)
    for (const change of validator.changes) {
      const target = change.beforeTargetHotkey !== change.afterTargetHotkey
        ? (change.beforeTargetHotkey ?? '') + ' -> ' + (change.afterTargetHotkey ?? '') : ''
      row('weight', '', validator.beforeUid, validator.afterUid, validator.hotkey, change.targetUid,
        'rawU16', change.from, change.to, change.delta, target)
    }
  }
  for (const pair of report.weights?.similarity.pairs ?? []) {
    row('similarity', pair.score >= report.thresholds.similarity ? 'flagged' : '', null, pair.a, '',
      pair.b, 'cosine', null, pair.score, null)
  }
  return lines.map(values => values.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function exportReport(report: Comparison, format: ExportFormat): string {
  switch (format) {
    case 'json': return stableJson(report)
    case 'md': return markdownReport(report)
    case 'csv': return csvReport(report)
  }
}
