import { Activity, ArrowRight, ChartNoAxesCombined, ChevronDown, CircleAlert, Database, Download, Grid3X3, ListFilter, Radio, Settings2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Comparison } from '../../src/core/diff.ts'
import { contentTypes, exportReport, reportFilename } from '../../src/core/export.ts'
import type { ExportFormat } from '../../src/core/export.ts'
import { DEFAULT_THRESHOLDS } from '../../src/core/model.ts'
import { Ledger } from './Ledger.tsx'
import { Overview } from './Overview.tsx'
import { Weights } from './Weights.tsx'

type Mode = 'replay' | 'live'
interface Data { source: Mode; comparison: Comparison }
interface Query { network: 'finney' | 'testnet'; netuid: string; from: string; to: string }
interface Inputs { similarity: string; staleBlocks: string }

const defaultQuery: Query = { network: 'finney', netuid: '', from: '', to: '' }
const defaultInputs: Inputs = { similarity: String(DEFAULT_THRESHOLDS.similarity), staleBlocks: String(DEFAULT_THRESHOLDS.staleBlocks) }
const links = [
  ['#overview', 'Overview', ChartNoAxesCombined],
  ['#weights', 'Validator weights', Grid3X3],
  ['#movers', 'UID movers', ListFilter],
] as const

function requestPath(source: Mode, thresholds: Inputs, query: Query) {
  const values = source === 'live' ? { ...thresholds, ...query } : thresholds
  const params = new URLSearchParams(Object.entries(values).filter(([, value]) => value !== ''))
  return (source === 'live' ? '/api/compare?' : '/api/replay?') + params.toString()
}

function downloads(report: Comparison, format: ExportFormat) {
  const bytes = new Blob([exportReport(report, format)], { type: contentTypes[format] })
  const url = URL.createObjectURL(bytes)
  const link = document.createElement('a')
  link.href = url
  link.download = reportFilename(report, format)
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function Workbench() {
  const [data, setData] = useState<Data | null>(null)
  const [pending, setPending] = useState<Mode | null>('replay')
  const [error, setError] = useState<string | null>(null)
  const [selection, setSelection] = useState<Mode>('replay')
  const [query, setQuery] = useState<Query>(defaultQuery)
  const [inputs, setInputs] = useState<Inputs>(defaultInputs)
  const [activeAnchor, setActiveAnchor] = useState(() => window.location.hash || '#overview')
  const [exported, setExported] = useState('')
  const requestRef = useRef<AbortController | null>(null)
  const exportMenu = useRef<HTMLDetailsElement>(null)
  const exportTimer = useRef<number | undefined>(undefined)

  const requestData = useCallback(async (mode: Mode, current: Inputs, target: Query) => {
    requestRef.current?.abort()
    const abort = new AbortController()
    requestRef.current = abort
    setPending(mode)
    setError(null)
    setExported('')
    try {
      const response = await fetch(requestPath(mode, current, target), { signal: abort.signal })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error ?? 'The read failed with HTTP ' + response.status + '.')
      if (requestRef.current === abort) setData(payload as Data)
    } catch (problem) {
      if (!abort.signal.aborted) setError(problem instanceof Error ? problem.message : 'The API did not respond.')
    } finally {
      if (requestRef.current === abort) {
        requestRef.current = null
        setPending(null)
      }
    }
  }, [])

  useEffect(() => {
    void requestData('replay', defaultInputs, defaultQuery)
    const onHash = () => setActiveAnchor(window.location.hash || '#overview')
    window.addEventListener('hashchange', onHash)
    return () => {
      requestRef.current?.abort()
      window.removeEventListener('hashchange', onHash)
      window.clearTimeout(exportTimer.current)
    }
  }, [requestData])

  function useReplay() {
    setSelection('replay')
    if (data?.source !== 'replay' || pending || error) {
      void requestData('replay', data ? {
        similarity: String(data.comparison.thresholds.similarity),
        staleBlocks: String(data.comparison.thresholds.staleBlocks),
      } : defaultInputs, defaultQuery)
    }
  }

  function applyInputs(event: FormEvent) {
    event.preventDefault()
    if (data?.source === 'live') {
      const report = data.comparison
      void requestData('live', inputs, { network: report.network, netuid: String(report.netuid),
        from: String(report.before.block.height), to: String(report.after.block.height) })
    } else {
      void requestData('replay', inputs, defaultQuery)
    }
  }

  function save(format: ExportFormat) {
    if (!data) return
    downloads(data.comparison, format)
    if (exportMenu.current) exportMenu.current.open = false
    setExported(format === 'md' ? 'Markdown downloaded' : format.toUpperCase() + ' downloaded')
    window.clearTimeout(exportTimer.current)
    exportTimer.current = window.setTimeout(() => setExported(''), 2400)
  }

  const dataset = data?.comparison
  return <>
    <a className="skip-link" href="#main">Skip to workbench</a>
    <header className="masthead">
      <a className="wordmark" href="#overview" aria-label="SubtensorDiff overview">
        <span className="brand-symbol"><Activity size={22} strokeWidth={2} aria-hidden="true" /></span><strong>SubtensorDiff</strong>
      </a>
      <span className="mast-context">Subnet forensics</span>
      <div className="mast-actions">
        <span className="read-only"><span aria-hidden="true" />Read-only</span>
        <div className="export-wrap">
          <button className="button primary export-main" disabled={!data} type="button"
            aria-label="Export Markdown incident report" onClick={() => save('md')}><Download size={16} aria-hidden="true" /><span>Export report</span></button>
          <details ref={exportMenu} className={'export-menu' + (!data ? ' disabled-menu' : '')} onKeyDown={event => {
            if (event.key === 'Escape' && exportMenu.current) {
              exportMenu.current.open = false
              exportMenu.current.querySelector('summary')?.focus()
            }
          }}>
            <summary aria-label="More report formats" aria-disabled={!data} onClick={event => { if (!data) event.preventDefault() }}><ChevronDown size={15} /></summary>
            <div className="export-options"><button type="button" onClick={() => save('md')}>Markdown incident report</button>
              <button type="button" onClick={() => save('json')}>JSON evidence</button>
              <button type="button" onClick={() => save('csv')}>CSV ledger</button></div>
          </details>
        </div>
      </div>
    </header>
    <div className="layout">
      <aside className="sidebar" aria-label="Workbench controls">
        <div className="side-inner">
          <section className="source-controls" aria-labelledby="source-heading">
            <h2 id="source-heading">Data source</h2>
            <div className="segmented" role="group" aria-label="Data source">
              <button type="button" onClick={useReplay} aria-pressed={selection === 'replay'}><Database size={14} aria-hidden="true" /> Replay</button>
              <button type="button" onClick={() => {
                if (query.netuid === '') setQuery({ ...query, netuid: String(dataset?.netuid ?? 1) })
                setSelection('live')
              }} aria-pressed={selection === 'live'}><Radio size={14} aria-hidden="true" /> Live RPC</button>
            </div>
            {selection === 'replay' ? <p className="source-note">Captured finalized Finney blocks. Available offline.</p>
              : <form className="live-form" onSubmit={event => {
                event.preventDefault()
                void requestData('live', inputs, query)
              }}>
                <label>Network<select value={query.network} onChange={event => setQuery({ ...query, network: event.target.value as Query['network'] })}>
                  <option value="finney">Finney mainnet</option><option value="testnet">Bittensor testnet</option>
                </select></label>
                <label>Subnet ID<input inputMode="numeric" pattern="[0-9]+" value={query.netuid} required
                  onChange={event => setQuery({ ...query, netuid: event.target.value })} /></label>
                <label>Block A<input inputMode="numeric" pattern="[0-9]+" placeholder="One tempo earlier" value={query.from}
                  onChange={event => setQuery({ ...query, from: event.target.value })} /></label>
                <label>Block B<input inputMode="numeric" pattern="[0-9]+" placeholder="Latest finalized" value={query.to}
                  onChange={event => setQuery({ ...query, to: event.target.value })} /></label>
                <button className="button primary live-submit" type="submit" disabled={pending === 'live'}>Compare finalized blocks <ArrowRight size={15} aria-hidden="true" /></button>
              </form>}
          </section>
          <nav className="workbench-nav" aria-label="Workbench sections">
            {links.map(([href, name, Icon]) => <a href={href} key={href} aria-current={activeAnchor === href ? 'location' : undefined}>
              <Icon size={17} aria-hidden="true" /><span>{name}</span></a>)}
          </nav>
          <details className="thresholds">
            <summary><Settings2 size={16} aria-hidden="true" />Thresholds<ChevronDown size={15} aria-hidden="true" /></summary>
            <form onSubmit={applyInputs}>
              <label>Cosine similarity<input required inputMode="decimal" type="number" min="0" max="1" step="any"
                value={inputs.similarity} onChange={event => setInputs({ ...inputs, similarity: event.target.value })} /></label>
              <label>Stale after blocks<input required inputMode="numeric" type="number" min="0" step="1"
                value={inputs.staleBlocks} onChange={event => setInputs({ ...inputs, staleBlocks: event.target.value })} /></label>
              <button className="button secondary" type="submit" disabled={Boolean(pending)}>Apply thresholds</button>
            </form>
          </details>
        </div>
      </aside>
      <main id="main" className="workspace">
        {pending && <div className="work-notice loading" role="status"><span className="spinner" aria-hidden="true" />
          <span>{pending === 'live' ? 'Reading finalized blocks from Subtensor…' : 'Loading captured blocks…'}</span>
          <button type="button" className="text-button" onClick={() => { requestRef.current?.abort(); setPending(null) }}>Cancel</button>
        </div>}
        {error && <div className="work-notice failure" role="alert"><CircleAlert size={18} aria-hidden="true" />
          <div><strong>Comparison could not load</strong><p>{error}</p></div>
          <button type="button" className="button secondary" onClick={useReplay}>Open replay</button>
        </div>}
        {data && dataset ? <>
          <Overview report={dataset} source={data.source} />
          <Weights key={dataset.before.block.hash + dataset.after.block.hash} report={dataset} />
          <Ledger key={dataset.before.block.hash + dataset.after.block.hash} report={dataset} />
        </> : !pending && !error ? <div className="work-notice"><p>Choose a data source to open a comparison.</p>
          <button type="button" className="button secondary" onClick={useReplay}>Open replay</button></div> : null}
      </main>
    </div>
    <div className={'download-toast' + (exported ? ' visible' : '')} role="status">{exported}</div>
  </>
}
