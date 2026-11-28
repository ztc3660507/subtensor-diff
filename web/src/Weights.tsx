import { ArrowLeft, ArrowRight, ChevronDown, CircleHelp, Focus, Layers3 } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { SIMILARITY_NOTE } from '../../src/core/diff.ts'
import type { Comparison } from '../../src/core/diff.ts'
import type { ValidatorDrift, WeightAnalysis } from '../../src/core/weights.ts'
import { compactKey, signed, tone, whole } from './format.ts'

const pageSize = 9
const pairKey = (a: number, b: number) => Math.min(a, b) + ':' + Math.max(a, b)

function colorOf(score: number, minimum: number): string {
  score = (score - minimum) / (1 - minimum)
  const base = [33, 61, 83]
  const mid = [55, 119, 145]
  const high = [229, 151, 109]
  const section = score < 0.7 ? score / 0.7 : (score - 0.7) / 0.3
  const [from, to] = score < 0.7 ? [base, mid] : [mid, high]
  return 'rgb(' + from.map((value, index) => Math.round(value + (to[index] - value) * section)).join(', ') + ')'
}

function Changes({ selected }: { selected: ValidatorDrift }) {
  const [expanded, expand] = useState(false)
  if (!selected.changes.length) return <p className="muted">No target weights changed across these blocks.</p>
  const items = expanded ? selected.changes : selected.changes.slice(0, 5)
  return <>
    <div className="local-scroll" tabIndex={0} role="region" aria-label="Target UID weight changes">
      <table className="target-table">
        <thead><tr><th scope="col">Target UID</th><th scope="col">Raw A</th><th scope="col">Raw B</th><th scope="col">Share Δ</th></tr></thead>
        <tbody>{items.map(change => {
          const replaced = change.beforeTargetHotkey && change.afterTargetHotkey && change.beforeTargetHotkey !== change.afterTargetHotkey
          const target = [change.beforeTargetHotkey, change.afterTargetHotkey].filter(Boolean).join(' → ')
          return <tr key={change.targetUid}>
            <th scope="row" title={target}>{change.targetUid}{replaced && <small> Reused</small>}</th>
            <td>{whole(change.from)}</td><td>{whole(change.to)}</td>
            <td className={tone(change.shareDelta)} title={'Raw Δ ' + signed(change.delta, 0)}>{signed(change.shareDelta * 100)} pp</td>
          </tr>
        })}</tbody>
      </table>
    </div>
    {selected.changes.length > 5 && <button type="button" className="text-button target-more" aria-expanded={expanded} onClick={() => expand(!expanded)}>
      {expanded ? 'Show top five changes' : 'Show all ' + selected.changes.length + ' changes'} <ChevronDown size={13} />
    </button>}
  </>
}

function WeightAnalysisView({ weights, threshold }: { weights: WeightAnalysis; threshold: number }) {
  const { drift, similarity } = weights
  const mapped = useMemo(() => new Map(similarity.pairs.map(pair => [pairKey(pair.a, pair.b), pair.score])), [similarity.pairs])
  const minimum = useMemo(() => Math.min(0.99, Math.floor(similarity.pairs.reduce((min, pair) =>
    Math.min(min, pair.score), 1) * 100) / 100), [similarity.pairs])
  const validators = useMemo(() => new Map(similarity.validators.map(row => [row.uid, row])), [similarity.validators])
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(0)
  const [peerUid, setPeerUid] = useState<number | null>(null)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const cluster = filter === 'all' ? undefined : similarity.clusters[Number(filter)]
  const groupIds = new Set(similarity.clusters.flatMap(row => row.members))
  const ordered = [...similarity.validators].sort((a, b) => Number(groupIds.has(b.uid)) - Number(groupIds.has(a.uid)) || a.uid - b.uid)
  const ids = cluster?.members ?? ordered.map(row => row.uid)
  const pages = Math.max(1, Math.ceil(ids.length / pageSize))
  const currentPage = Math.min(page, pages - 1)
  const visible = ids.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
  const picked = (selectedKey ? drift.find(row => row.hotkey === selectedKey) : undefined)
    ?? drift.find(row => row.afterUid !== null && visible.includes(row.afterUid)) ?? drift[0]
  const uid = picked?.afterUid ?? null
  const peers = uid === null ? [] : similarity.pairs.filter(pair => pair.a === uid || pair.b === uid)
    .map(pair => ({ score: pair.score, uid: pair.a === uid ? pair.b : pair.a }))
    .sort((a, b) => b.score - a.score || a.uid - b.uid)
  const peer = peers.find(row => row.uid === peerUid) ?? peers[0]

  function select(uid: number, peer: number | null = null) {
    const validator = validators.get(uid)
    if (validator) {
      setSelectedKey(validator.hotkey)
      setPeerUid(peer)
    }
  }

  return <div className="weights-layout">
    <div className="matrix-panel">
      <div className="matrix-header">
        <div><h3>Cosine similarity</h3><p>Revealed weights at block B</p></div>
        <span className={similarity.flaggedPairs ? 'pair-count flagged' : 'pair-count'}>
          <Focus size={14} />{whole(similarity.flaggedPairs)} flagged {similarity.flaggedPairs === 1 ? 'pair' : 'pairs'}
        </span>
      </div>
      {similarity.validators.length >= 2 ? <>
        <div className="matrix-controls">
          <label><Layers3 size={14} aria-hidden="true" /><select aria-label="Matrix validator cluster"
            value={cluster ? filter : 'all'} onChange={event => {
              const selected = event.target.value
              setFilter(selected)
              setPage(0)
              setSelectedKey(null)
              setPeerUid(null)
            }}>
            <option value="all">All {similarity.validators.length} validators</option>
            {similarity.clusters.map((group, index) => <option value={String(index)} key={group.members.join(',')}>
              Cluster {index + 1} / {group.members.length} validators
            </option>)}
          </select></label>
          {pages > 1 && <div className="matrix-paging" aria-label="Matrix pagination">
            <button type="button" aria-label="Previous matrix page" onClick={() => setPage(currentPage - 1)} disabled={!currentPage}><ArrowLeft size={15} /></button>
            <span>{currentPage + 1}/{pages}</span>
            <button type="button" aria-label="Next matrix page" onClick={() => setPage(currentPage + 1)} disabled={currentPage + 1 >= pages}><ArrowRight size={15} /></button>
          </div>}
        </div>
        <div className="matrix-grid" role="group" aria-label="Pairwise cosine matrix"
          style={{ '--columns': visible.length } as CSSProperties}>
          <span className="matrix-label corner" aria-hidden="true">UID</span>
          {visible.map(axis => <button key={axis} type="button" className={'matrix-label' + (peer?.uid === axis ? ' axis-active' : '')}
            aria-label={'Inspect column validator UID ' + axis} onClick={() => select(axis)}>{axis}</button>)}
          {visible.map(a => <Fragment key={a}>
            <button type="button" className={'matrix-label' + (uid === a ? ' axis-active' : '')}
              aria-label={'Inspect row validator UID ' + a} onClick={() => select(a)}>{a}</button>
            {visible.map(b => {
              const score = mapped.get(pairKey(a, b))
              const active = a === uid && b === peer?.uid
              if (a === b) return <span key={b} className="matrix-self" aria-hidden="true" />
              if (score === undefined) return <span key={b} className="matrix-self" aria-label="Unavailable similarity" />
              const flagged = score >= threshold
              const description = 'UID ' + a + ' and UID ' + b + ', cosine ' + score.toFixed(5) + (flagged ? ', flagged' : '')
              return <button key={b} type="button" className={'matrix-cell' + (flagged ? ' above-threshold' : '')}
                style={{ backgroundColor: colorOf(score, minimum) }} title={description} aria-pressed={active}
                aria-label={description} onClick={() => select(a, b)} />
            })}
          </Fragment>)}
        </div>
        <div className="matrix-legend" aria-label="Cosine color scale"><span>{minimum.toFixed(2)}</span><span className="legend-ramp" aria-hidden="true" /><span>1.00</span><span className="legend-flag">
          <i aria-hidden="true" /> ≥ {threshold.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}</span></div>
        {peer && uid !== null && <div className="matrix-readout"><span>UID {uid} <span className="axis-link">↔</span> {peer.uid}</span><strong>{peer.score.toFixed(5)}</strong>
          {peer.score >= threshold && <span className="flag-label">Above threshold</span>}</div>}
      </> : <p className="matrix-empty">At least two active permitted validators with revealed weights are needed for cosine comparisons.</p>}
      <details className="matrix-info">
        <summary><CircleHelp size={15} aria-hidden="true" /> Reading these signals <ChevronDown size={13} aria-hidden="true" /></summary>
        <p>{SIMILARITY_NOTE}</p>
        <p>The color scale starts at the lowest whole percent in this comparison.</p><p>A cluster is a group connected by above-threshold pairs. The pair count reflects actual edges. {similarity.zeroVectors} empty vectors excluded.</p>
        {cluster && <p>Selected cluster UIDs {cluster.members.join(', ')}. {cluster.edges} matching pairs with a peak of {cluster.peak.toFixed(5)}.</p>}
      </details>
    </div>
    <div className="validator-panel" aria-label="Selected validator details">
      <div className="inspector-heading">
        <div><h3>Validator inspector</h3><p>Weight changes by target UID</p></div>
      </div>
      {picked ? <>
        <div className="validator-selection">
          <label><span>Validator</span><select aria-label="Inspect validator" value={picked.hotkey}
            onChange={event => { setSelectedKey(event.target.value); setPeerUid(null) }}>
            {drift.map(row => <option key={row.hotkey} value={row.hotkey}>
              {'UID ' + (row.afterUid ?? row.beforeUid) + (row.afterUid === null ? ' (left)' : '') + ' / ' + compactKey(row.hotkey)}
            </option>)}
          </select></label>
          <div className="drift-value"><span>L1 drift</span><strong>{picked.l1.toFixed(4)}</strong></div>
        </div>
        <div className="raw-drift">
          <span title={picked.hotkey}>{compactKey(picked.hotkey)}</span>
          <span>Raw L1 {whole(picked.rawL1)}</span>
        </div>
        <div className="change-group">
          <h4>Target reallocations</h4>
          <Changes key={picked.hotkey} selected={picked} />
        </div>
        <div className="peer-group">
          <h4>Highest-similarity peers</h4>
          {peers.length ? <div className="peer-options">{peers.slice(0, 3).map(item => <button type="button" key={item.uid}
            aria-pressed={peer?.uid === item.uid} onClick={() => setPeerUid(item.uid)}>
            <span>UID {item.uid}</span><strong>{item.score.toFixed(4)}</strong>
          </button>)}</div> : <p className="muted">This validator has no eligible peer scores at block B.</p>}
        </div>
        <p className="inspector-note">L1 compares each row’s share of its total weight. Raw columns retain chain u16 values.</p>
      </> : <p className="muted">No validator permits or nonzero weight rows were recorded in this interval.</p>}
    </div>
  </div>
}

export function Weights({ report }: { report: Comparison }) {
  return <section id="weights" className="workbench-section" aria-labelledby="weights-heading">
    <div className="section-header"><h2 id="weights-heading">Validator weights</h2>
      {report.weights && <span>{report.weights.similarity.clusters.length} flagged {report.weights.similarity.clusters.length === 1 ? 'cluster' : 'clusters'}</span>}
    </div>
    {report.weights ? <WeightAnalysisView weights={report.weights} threshold={report.thresholds.similarity} />
      : <div className="partial-notice" role="status">
        <strong>Weight analysis unavailable</strong>
        <p>The finalized metagraph and UID ledger are available for this comparison.</p>
        {[report.before, report.after].map(point => point.weights.status === 'unavailable' && <p key={point.block.hash}>
          Block #{whole(point.block.height)}. {point.weights.reason}
        </p>)}
      </div>}
  </section>
}
