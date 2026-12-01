import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/server/app.ts'
import { SubnetService } from '../src/server/service.ts'
import { ChainError } from '../src/subtensor/rpc.ts'
import { loadReplay, replay } from '../src/core/fixtures.ts'
import { exportReport } from '../src/core/export.ts'
import { neuron, snapshot } from './support.ts'

const servers: FastifyInstance[] = []
function app(service?: SubnetService) {
  const instance = buildApp(service)
  servers.push(instance)
  return instance
}
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()))
})

describe('read-only API', () => {
  it('reports readiness and exposes read routes only', async () => {
    const server = app()
    expect((await server.inject('/api/health')).json()).toEqual({ status: 'ok', access: 'read-only' })
    expect((await server.inject({ method: 'POST', url: '/api/compare' })).statusCode).toBe(404)
  })

  it('serves the same captured interval without using the chain reader', async () => {
    const read = vi.fn(async () => { throw new Error('Replay called the network') })
    const response = await app(new SubnetService(read)).inject('/api/replay?similarity=0.91&staleBlocks=17')
    const body = response.json()
    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(body.source).toBe('replay')
    expect(body.comparison.thresholds).toEqual({ similarity: 0.91, staleBlocks: 17 })
    expect(body.comparison.before.block.height).toBeLessThan(body.comparison.after.block.height)
    expect(body.comparison.weights.similarity.validators.length).toBeGreaterThan(0)
    expect(read).not.toHaveBeenCalled()
  })

  it.each(['json', 'md', 'csv'] as const)('serves deterministic %s exports as attachments', async format => {
    const expected = await replay()
    const response = await app().inject('/api/replay?format=' + format)
    expect(response.statusCode).toBe(200)
    expect(response.headers['content-disposition']).toMatch(new RegExp('attachment.*\\.' + format + '"$'))
    expect(response.body).toBe(exportReport(expected, format))
    if (format === 'md') expect(response.body.length).toBeLessThanOrEqual(2000)
  })

  it('accepts the positive override on inspect and preserves the legacy zero cutoff', async () => {
    const { after } = await loadReplay()
    const server = app(new SubnetService(async () => after))
    const inspect = '/api/inspect?netuid=19&staleBlocks=0'
    expect((await server.inject(inspect)).json().health.stale).toHaveLength(13)
    expect((await server.inject(inspect + '&staleThresholdBlocks=7200')).json().health.stale).toHaveLength(4)
    expect((await server.inject(inspect + '&staleThresholdBlocks=0')).statusCode).toBe(400)
  })

  it('reads latest and anchored subnets with query validation and defaults to one tempo', async () => {
    const reader = vi.fn(async (network: 'finney' | 'testnet', netuid: number, h?: number) =>
      snapshot(h ?? 900, [neuron(0, { validatorPermit: true, active: true })], { network, netuid }))
    const server = app(new SubnetService(reader))
    const inspect = (await server.inject('/api/inspect?netuid=5&network=testnet&block=888')).json()
    expect(inspect.snapshot).toMatchObject({ netuid: 5, network: 'testnet', block: { height: 888 } })
    expect(inspect.health.activePermits).toBe(1)
    const diff = (await server.inject('/api/compare?netuid=5&network=testnet')).json()
    expect(diff.source).toBe('live')
    expect(diff.comparison.before.block.height).toBe(800)
    expect(diff.comparison.after.block.height).toBe(900)
    expect(reader.mock.calls).toEqual([['testnet', 5, 888], ['testnet', 5, undefined], ['testnet', 5, 800]])
  })

  it.each([
    '/api/inspect', '/api/inspect?netuid=65536', '/api/inspect?netuid=1&block=-1',
    '/api/inspect?netuid=1&network=wrong', '/api/inspect?netuid=1&netuid=2', '/api/compare?netuid=1&from=9&to=2',
    '/api/replay?similarity=1.1', '/api/replay?staleBlocks=-1', '/api/replay?format=pdf',
  ])('validates malformed requests %s without reading the chain', async url => {
    const read = vi.fn(async () => { throw new Error('Validation allowed a chain read') })
    const res = await app(new SubnetService(read)).inject(url)
    expect(res.statusCode).toBe(400)
    expect(res.json().error).toBeTruthy()
    expect(read).not.toHaveBeenCalled()
  })

  it('propagates upstream validation errors and keeps partial metagraphs visible', async () => {
    const failing = app(new SubnetService(async () => { throw new ChainError('Above finalized head.', 422) }))
    expect((await failing.inject('/api/inspect?netuid=1&block=123')).json()).toEqual({ error: 'Above finalized head.' })
    const partial = app(new SubnetService(async (_network, _netuid, height) => snapshot(height!, [neuron(0)],
      { weights: { status: 'unavailable', reason: 'Storage is unavailable.' } })))
    const res = await partial.inject('/api/compare?netuid=1&from=100&to=200')
    expect(res.statusCode).toBe(200)
    expect(res.json().comparison).toMatchObject({ weights: null, after: { weights: { status: 'unavailable' } } })
  })

  it('coalesces concurrent finalized reads and retries failed ones', async () => {
    const reader = vi.fn(async () => snapshot(100, [neuron(0)]))
    reader.mockRejectedValueOnce(new ChainError('Temporary RPC failure.'))
    const server = app(new SubnetService(reader))
    const [a, b] = await Promise.all([server.inject('/api/inspect?netuid=1'), server.inject('/api/inspect?netuid=1')])
    // Both callers complete. The failed entry is eligible for retry even when injection scheduling is sequential.
    expect([a.statusCode, b.statusCode]).toContain(502)
    expect((await server.inject('/api/inspect?netuid=1')).statusCode).toBe(200)
    const reads = reader.mock.calls.length
    await Promise.all([server.inject('/api/inspect?netuid=1'), server.inject('/api/inspect?netuid=1')])
    expect(reader.mock.calls).toHaveLength(reads)
  })

  it('checks real fixture hashes and completes a cold replay under one second', async () => {
    const start = performance.now()
    const report = await replay()
    expect(performance.now() - start).toBeLessThan(1000)
    const { before, after } = await loadReplay()
    expect(before.block.hash).not.toBe(after.block.hash)
    expect(after.block.finalizedAt.height).toBeGreaterThanOrEqual(after.block.height)
    expect(report.netuid).toBe(before.netuid)
  })
})
