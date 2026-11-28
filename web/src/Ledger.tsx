import { ArrowDown, ArrowDownUp, ArrowLeft, ArrowRight, ArrowUp, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Comparison, LedgerRow } from '../../src/core/diff.ts'
import { SCORE_METRICS, scoreLabels } from '../../src/core/model.ts'
import type { ScoreMetric } from '../../src/core/model.ts'
import { compactKey, metricDelta, metricValue, tokenDelta, tone, whole } from './format.ts'

type Filter = 'all' | LedgerRow['status']
type SortKey = 'uid' | 'metric' | 'secondary' | 'stake'
type Direction = 'asc' | 'desc' | 'magnitude'
const perPage = 10
const getUid = (row: LedgerRow) => (row.after ?? row.before)!.uid

function magnitude(value: bigint) { return value < 0n ? -value : value }

function DeltaBar({ value, maximum }: { value: number | string | null; maximum: number }) {
  const delta = Number(value)
  const size = maximum ? Math.min(50, Math.abs(delta) / maximum * 50) : 0
  return <span className="delta-track" aria-hidden="true">
    {size > 0 && <span className={'delta-fill ' + (delta > 0 ? 'gain' : 'loss')}
      style={{ '--fill': Math.max(size, 2) + '%' } as CSSProperties} />}
  </span>
}

export function Ledger({ report }: { report: Comparison }) {
  const [metric, setMetric] = useState<ScoreMetric>('incentive')
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; direction: Direction }>({ key: 'metric', direction: 'magnitude' })
  const [page, setPage] = useState(0)
  const secondary = metric === 'emission' ? 'incentive' : 'emission'

  const rows = useMemo(() => {
    const search = query.trim().toLowerCase().replace(/^uid\s+/, '')
    const items = report.ledger.filter(row => {
      if (filter !== 'all' && row.status !== filter) return false
      if (!search) return true
      return /^\d+$/.test(search)
        ? row.before?.uid === Number(search) || row.after?.uid === Number(search)
        : row.hotkey.toLowerCase().includes(search)
    })
    const value = (row: LedgerRow) => sort.key === 'uid' ? getUid(row) : sort.key === 'stake' ? row.stakeDeltaRao
      : row.metrics[sort.key === 'metric' ? metric : secondary].delta
    return items.sort((a, b) => {
      const aValue = value(a)
      const bValue = value(b)
      if (aValue === null || bValue === null) return Number(aValue === null) - Number(bValue === null) || getUid(a) - getUid(b)
      const x = sort.direction === 'magnitude' ? magnitude(BigInt(aValue)) : BigInt(aValue)
      const y = sort.direction === 'magnitude' ? magnitude(BigInt(bValue)) : BigInt(bValue)
      if (x === y) return getUid(a) - getUid(b)
      return (x < y ? -1 : 1) * (sort.direction === 'asc' ? 1 : -1)
    })
  }, [report.ledger, filter, query, metric, secondary, sort])

  const maximum = useMemo(() => report.ledger.reduce((max, row) => Math.max(max, Math.abs(Number(row.metrics[metric].delta))), 0),
    [report.ledger, metric])
  const pages = Math.max(1, Math.ceil(rows.length / perPage))
  const current = Math.min(page, pages - 1)
  const canMeasure = report.ledger.some(row => row.metrics[metric].delta !== null)
  const filters: Array<[Filter, string, number]> = [
    ['all', 'All UIDs', report.ledger.length],
    ['registered', 'Registered', report.membership.registered.length],
    ['pruned', 'Pruned', report.membership.pruned.length],
  ]

  function sortable(label: string, key: SortKey) {
    const active = key === sort.key
    const Icon = !active || sort.direction === 'magnitude' ? ArrowDownUp : sort.direction === 'asc' ? ArrowUp : ArrowDown
    const order = !active ? 'none' : sort.direction === 'magnitude' ? 'other' : sort.direction === 'asc' ? 'ascending' : 'descending'
    return <th scope="col" aria-sort={order}><button type="button" onClick={() => {
      setSort({ key, direction: active && sort.direction === 'desc' ? 'asc' : key === 'uid' && !active ? 'asc' : 'desc' })
      setPage(0)
    }}>{label}<Icon size={13} aria-hidden="true" /></button></th>
  }

  return <section id="movers" className="workbench-section ledger" aria-labelledby="ledger-heading">
    <div className="section-header"><h2 id="ledger-heading">UID movers</h2><span>{whole(report.ledger.length)} identities across the interval</span></div>
    <div className="ledger-panel">
      <div className="ledger-toolbar">
        <div className="ledger-filters" role="group" aria-label="Registration status">
          {filters.map(([value, label, count]) => <button type="button" key={value} aria-pressed={filter === value}
            onClick={() => { setFilter(value); setPage(0) }}>{label}<span>{count}</span></button>)}
        </div>
        <div className="ledger-inputs">
          <label className="search"><Search size={16} aria-hidden="true" /><input aria-label="Search UID or hotkey" placeholder="Find UID or hotkey"
            value={query} onChange={event => { setQuery(event.target.value); setPage(0) }} />
            {query && <button type="button" aria-label="Clear UID search" onClick={() => { setQuery(''); setPage(0) }}><X size={15} /></button>}
          </label>
          <select aria-label="Score metric" value={metric} onChange={event => {
            setMetric(event.target.value as ScoreMetric)
            setSort({ key: 'metric', direction: 'magnitude' })
            setPage(0)
          }}>{SCORE_METRICS.map(key => <option value={key} key={key}>{scoreLabels[key]}</option>)}</select>
        </div>
      </div>
      {!canMeasure && <p className="ledger-notice" role="status">{scoreLabels[metric]} has no comparable values in these blocks.</p>}
      {rows.length ? <>
        <div className="local-scroll ledger-scroll" role="region" aria-label="Sortable UID movers table" tabIndex={0}>
          <table>
            <thead><tr>
              {sortable('UID / Hotkey', 'uid')}
              <th scope="col">Status</th>
              <th scope="col">{scoreLabels[metric]} A → B</th>
              {sortable(scoreLabels[metric] + ' Δ', 'metric')}
              {sortable(secondary === 'emission' ? 'Emission Δ (α)' : 'Incentive Δ', 'secondary')}
              {sortable('Effective stake Δ', 'stake')}
            </tr></thead>
            <tbody>{rows.slice(current * perPage, (current + 1) * perPage).map(row => {
              const score = row.metrics[metric]
              const uid = getUid(row)
              return <tr key={row.hotkey + ':' + (row.after ?? row.before)!.registeredAt}>
                <th scope="row"><span className="ledger-uid" aria-label={'UID ' + uid}>
                  {row.before && row.after && row.before.uid !== row.after.uid ? row.before.uid + ' → ' + row.after.uid : uid}
                  </span><span className="ledger-key" title={row.hotkey}>{compactKey(row.hotkey)}</span></th>
                <td><span className={'status-tag ' + row.status}>{row.status}</span></td>
                <td className="metric-values"><span>{metricValue(metric, score.before)}</span><ArrowRight size={13} aria-hidden="true" /><span>{metricValue(metric, score.after)}</span></td>
                <td className="delta-column"><div><DeltaBar value={score.delta} maximum={maximum} /><span className={tone(score.delta)}>{metricDelta(metric, score.delta)}</span></div></td>
                <td className={tone(row.metrics[secondary].delta)}>{metricDelta(secondary, row.metrics[secondary].delta)}</td>
                <td className={tone(row.stakeDeltaRao)} title={row.stakeDeltaRao + ' rao'}>{tokenDelta(row.stakeDeltaRao)}</td>
              </tr>
            })}</tbody>
          </table>
        </div>
        <div className="ledger-footer"><span>{whole(current * perPage + 1)}–{whole(Math.min(rows.length, (current + 1) * perPage))} of {whole(rows.length)}</span>
          <div><button className="icon-button" type="button" aria-label="Previous UID page" onClick={() => setPage(current - 1)} disabled={!current}><ArrowLeft size={16} /></button>
            <button className="icon-button" type="button" aria-label="Next UID page" onClick={() => setPage(current + 1)} disabled={current + 1 >= pages}><ArrowRight size={16} /></button></div>
        </div>
      </> : <div className="ledger-empty" role="status"><strong>No UIDs match these filters</strong>
        <p>Search another UID or hotkey, or clear the registration filter.</p>
        <button type="button" className="button secondary" onClick={() => { setQuery(''); setFilter('all'); setPage(0) }}>Clear filters</button>
      </div>}
    </div>
  </section>
}
