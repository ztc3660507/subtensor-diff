import { ArrowDownRight, ArrowRight, ArrowUpRight, ChevronDown, Clock3, Copy } from 'lucide-react'
import { useState } from 'react'
import type { Comparison } from '../../src/core/diff.ts'
import type { BlockProof } from '../../src/core/model.ts'
import { compactKey, signed, tokenDelta, utc, whole } from './format.ts'

function BlockPoint({ label, data }: { label: string; data: BlockProof }) {
  const [copied, setCopied] = useState(false)
  return <div className="block-point">
    <span className="block-label">{label}</span>
    <strong>#{whole(data.height)}</strong>
    <time className="block-time" dateTime={data.timestamp}>{utc(data.timestamp)}</time>
    <button className="hash-button" type="button" title={data.hash}
      aria-label={'Copy ' + label + ' hash'} onClick={async () => {
        try {
          await navigator.clipboard.writeText(data.hash)
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1600)
        } catch {
          setCopied(false)
        }
      }}><span>{copied ? 'Hash copied' : compactKey(data.hash)}</span><Copy size={12} aria-hidden="true" /></button>
  </div>
}

export function Overview({ report, source }: { report: Comparison; source: 'replay' | 'live' }) {
  const { before, after } = report.health
  const live = source === 'live'
  const reg = report.membership.registered.length
  const prune = report.membership.pruned.length
  const gap = report.after.block.height - report.before.block.height
  const stakeDiff = before.stakeGini !== null && after.stakeGini !== null ? after.stakeGini - before.stakeGini : null
  const points = [
    ['Nakamoto (>51%)', before.nakamoto, after.nakamoto],
    ['Stake Gini', before.stakeGini?.toFixed(4), after.stakeGini?.toFixed(4)],
    ['Emission Gini', before.emissionGini?.toFixed(4), after.emissionGini?.toFixed(4)],
    ['Active permits', before.activePermits, after.activePermits],
    ['Inactive permits', before.inactivePermits, after.inactivePermits],
    ['Stale permits', before.stale.length, after.stale.length],
  ]
  return <section id="overview" className="overview" aria-labelledby="subnet-heading">
    <div className="context"><span className="network-indicator" aria-hidden="true" />{report.network === 'finney' ? 'Finney mainnet' : 'Bittensor testnet'}
      <span className="context-divider" /><span>{live ? 'Live RPC' : 'Captured replay'}</span>
      <span className="mechanism">Mechanism {report.mechanism} weights</span>
    </div>
    <div className="overview-title">
      <h1 id="subnet-heading">Subnet {report.netuid}{report.after.subnetName && <><span className="title-slash"> / </span><span className="subnet-name">{report.after.subnetName}</span></>}</h1>
    </div>
    <div className="block-strip" aria-label="Finalized block interval">
      <BlockPoint key={report.before.block.hash} label="Block A" data={report.before.block} />
      <div className="interval">
        <div className="interval-line"><span /><ArrowRight size={14} aria-hidden="true" /></div>
        <span>{whole(gap)} blocks</span>
      </div>
      <BlockPoint key={report.after.block.hash} label="Block B" data={report.after.block} />
    </div>
    <dl className="metrics">
      <div className="metric">
        <dt>Nakamoto</dt><dd>{after.nakamoto ?? '—'}</dd><small>&gt;51% of permitted stake</small>
      </div>
      <div className="metric">
        <dt>Stake Gini</dt><dd>{after.stakeGini?.toFixed(3) ?? '—'}</dd>
        <small>{stakeDiff === null ? 'Unavailable' : signed(stakeDiff, 6) + ' from block A'}</small>
      </div>
      <div className="metric">
        <dt>Active permits</dt><dd>{after.activePermits}<span className="metric-denominator"> / {after.permits}</span></dd>
        <small>{after.inactivePermits} inactive</small>
      </div>
      <div className="metric">
        <dt>UID turnover</dt><dd className="turnover"><span className="positive"><ArrowUpRight size={18} aria-hidden="true" />{reg}</span>
          <span className="negative"><ArrowDownRight size={18} aria-hidden="true" />{prune}</span></dd>
        <small>Registered / pruned</small>
      </div>
      <div className={'metric stale-metric' + (after.stale.length ? ' has-stale' : '')}>
        <dt><Clock3 size={13} aria-hidden="true" />Stale weights</dt><dd>{after.stale.length}</dd>
        <small>Over {whole(report.thresholds.staleBlocks)} blocks</small>
      </div>
    </dl>
    <details className="health-details">
      <summary>Consensus &amp; liveness details <ChevronDown size={14} aria-hidden="true" /></summary>
      <div className="health-body">
        <table className="health-table">
          <thead><tr><th scope="col">Measure</th><th scope="col">Block A</th><th scope="col">Block B</th></tr></thead>
          <tbody>{points.map(([label, a, b]) => <tr key={label}><th scope="row">{label}</th><td>{a ?? '—'}</td><td>{b ?? '—'}</td></tr>)}</tbody>
        </table>
        <div className="health-notes">
          <h3>Effective stake movement</h3>
          <dl><div><dt>Increases</dt><dd className="positive">{tokenDelta(report.stake.increaseRao)}</dd></div>
          <div><dt>Decreases</dt><dd className="negative">{tokenDelta('-' + report.stake.decreaseRao)}</dd></div>
          <div><dt>Net</dt><dd>{tokenDelta(report.stake.netRao)}</dd></div></dl>
          <p>Balances use the chain’s effective stake at each block.</p>
          <h3>Stale at block B</h3>
          <p>Subnet tempo is {whole(report.after.tempo)} blocks. Set the threshold for this subnet’s update cadence.</p>
          {after.stale.length ? <ul>{after.stale.map(row => <li key={row.hotkey} title={row.hotkey}>
            UID {row.uid} last updated #{whole(row.lastUpdate)} <span>({whole(row.blocksSinceUpdate)} blocks ago)</span>
          </li>)}</ul> : <p>Every permitted validator is within the threshold.</p>}
        </div>
      </div>
    </details>
  </section>
}
