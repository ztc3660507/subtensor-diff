import Fastify from 'fastify'
import type { FastifyReply } from 'fastify'
import { diagnose } from '../core/health.ts'
import { DEFAULT_THRESHOLDS, UNIT_MAX, validateThresholds } from '../core/model.ts'
import { decimal, integer, networkName } from '../core/options.ts'
import { contentTypes, EXPORT_FORMATS, exportReport, reportFilename } from '../core/export.ts'
import type { ExportFormat } from '../core/export.ts'
import type { Comparison } from '../core/diff.ts'
import { ChainError } from '../subtensor/rpc.ts'
import { SubnetService } from './service.ts'

type Query = Record<string, unknown>

function optionalBlock(value: unknown, label: string) {
  return value === undefined ? undefined : integer(value, label)
}

function thresholds(query: Query) {
  return validateThresholds({
    similarity: query.similarity === undefined ? DEFAULT_THRESHOLDS.similarity : decimal(query.similarity, 'Similarity'),
    staleBlocks: query.staleBlocks === undefined ? DEFAULT_THRESHOLDS.staleBlocks : integer(query.staleBlocks, 'Stale threshold'),
    staleThresholdBlocks: optionalBlock(query.staleThresholdBlocks, 'Stale threshold'),
  })
}

function format(value: unknown): ExportFormat | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || !(EXPORT_FORMATS as readonly string[]).includes(value)) {
    throw new RangeError('Export format must be json, md or csv.')
  }
  return value as ExportFormat
}

function result(reply: FastifyReply, source: 'replay' | 'live', comparison: Comparison, exportFormat?: ExportFormat) {
  if (!exportFormat) return { source, comparison }
  return reply.header('Content-Disposition', 'attachment; filename="' + reportFilename(comparison, exportFormat) + '"')
    .type(contentTypes[exportFormat]).send(exportReport(comparison, exportFormat))
}

export function buildApp(service = new SubnetService()) {
  const app = Fastify()
  app.setErrorHandler((error, request, reply) => {
    const problem = error instanceof Error ? error : new Error(String(error))
    const status = problem instanceof ChainError ? problem.status : problem instanceof RangeError ? 400 : 500
    if (status === 500) request.log.error(problem)
    return reply.code(status).send({ error: status === 500 ? 'An internal error prevented this read.' : problem.message })
  })

  app.addHook('onRequest', async (request, reply) => {
    if (request.url.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff')
    }
  })

  app.get('/api/health', async () => ({ status: 'ok', access: 'read-only' }))

  app.get<{ Querystring: Query }>('/api/replay', async (request, reply) => {
    const output = format(request.query.format)
    return result(reply, 'replay', await service.replay(thresholds(request.query)), output)
  })

  app.get<{ Querystring: Query }>('/api/inspect', async ({ query }) => {
    const options = thresholds(query)
    const snapshot = await service.inspect(networkName(query.network), integer(query.netuid, 'Netuid', UNIT_MAX),
      optionalBlock(query.block, 'Block height'))
    return { source: 'live', snapshot, health: diagnose(snapshot, options.staleBlocks) }
  })

  app.get<{ Querystring: Query }>('/api/compare', async ({ query }, reply) => {
    const output = format(query.format)
    const report = await service.compare(networkName(query.network), integer(query.netuid, 'Netuid', UNIT_MAX),
      optionalBlock(query.from, 'Block A'), optionalBlock(query.to, 'Block B'), thresholds(query))
    return result(reply, 'live', report, output)
  })

  return app
}
