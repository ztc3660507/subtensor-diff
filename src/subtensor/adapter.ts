import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import type { BlockRef, Network, Neuron, Snapshot, Weight } from '../core/model.ts'
import { UNIT_MAX } from '../core/model.ts'
import { ChainError, ENDPOINTS, GENESIS, ReadRpc } from './rpc.ts'
import { decodeWeights, littleU16, runtimeLayout, storagePrefix } from './scale.ts'

interface Header {
  number: string
  stateRoot: string
}

interface StorageChange {
  block: string
  changes: Array<[string, string | null]>
}

const layouts = new Map<string, Promise<ReturnType<typeof runtimeLayout>>>()
const pinnedLayout = new URL((import.meta.url.endsWith('.ts') ? '../../fixtures/' : '../../../fixtures/')
  + 'finney-runtime-497-v15.scale.gz', import.meta.url)
const pinnedLayoutHash = '7a03ac3e65dc4d0791ac954624350f741410176eb10a8c477fb3366f300d8ab4'
const timestampKey = storagePrefix('Timestamp', 'Now')
const hashPattern = /^0x[0-9a-f]{64}$/

function asHash(value: unknown, context: string): string {
  if (typeof value !== 'string' || !hashPattern.test(value)) throw new ChainError('Missing or invalid ' + context + '.')
  return value
}

function natural(value: unknown, label: string, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^(0x[0-9a-f]+|[0-9]+)$/i.test(value))) {
    throw new ChainError('Invalid numeric ' + label + ' in Subtensor response.')
  }
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < 0 || n > max) throw new ChainError('Invalid ' + label + ' in Subtensor response.')
  return n
}

function balance(value: unknown, label: string): string {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^(0x[0-9a-f]+|[0-9]+)$/i.test(value))) {
    throw new ChainError('Invalid ' + label + ' in Subtensor response.')
  }
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new ChainError('Lossy ' + label + ' response.')
  const amount = BigInt(value)
  if (amount < 0n || amount > 0xffff_ffff_ffff_ffffn) throw new ChainError('Invalid ' + label + ' balance.')
  return amount.toString()
}

function getField(row: Record<string, unknown>, key: string): unknown {
  const camel = key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
  return row[camel] ?? row[key]
}

function vector(row: Record<string, unknown>, key: string, size: number, optional = false): unknown[] | null {
  const items = getField(row, key)
  if (optional && (items == null || (Array.isArray(items) && !items.length))) return null
  if (!Array.isArray(items) || items.length !== size) throw new ChainError('Incomplete ' + key + ' vector in metagraph.')
  return items
}

function account(value: unknown): string {
  if (typeof value !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{47,49}$/.test(value)) {
    throw new ChainError('Invalid AccountId in metagraph.')
  }
  return value
}

function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new ChainError('Invalid boolean in metagraph.')
  return value
}

function nameFrom(value: unknown): string | null {
  const raw = typeof value === 'string' ? value : Array.isArray(value)
    ? Buffer.from(value.map(byte => natural(byte, 'subnet name byte', 255))).toString('utf8') : ''
  const text = raw.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, 80)
  return text || null
}

export function parseMetagraph(value: unknown, netuid: number, height: number) {
  if (value === null) throw new ChainError('Subnet ' + netuid + ' does not exist at block ' + height + '.', 404)
  if (typeof value !== 'object' || value === undefined) throw new ChainError('Invalid metagraph returned by Subtensor.')
  const row = value as Record<string, unknown>
  if (natural(getField(row, 'netuid'), 'netuid') !== netuid || natural(getField(row, 'block'), 'block') !== height) {
    throw new ChainError('Subtensor returned a metagraph for a different subnet or block.')
  }
  const size = natural(getField(row, 'num_uids'), 'num_uids', UNIT_MAX)
  const hotkeys = vector(row, 'hotkeys', size)!
  const coldkeys = vector(row, 'coldkeys', size)!
  const active = vector(row, 'active', size)!
  const permits = vector(row, 'validator_permit', size)!
  const lastUpdates = vector(row, 'last_update', size)!
  const registrations = vector(row, 'block_at_registration', size)!
  const total = vector(row, 'total_stake', size)!
  const alpha = vector(row, 'alpha_stake', size)!
  const tao = vector(row, 'tao_stake', size)!
  const emission = vector(row, 'emission', size)!
  const incentive = vector(row, 'incentives', size)!
  const consensus = vector(row, 'consensus', size)!
  const dividends = vector(row, 'dividends', size)!
  const rank = vector(row, 'rank', size, true)
  const trust = vector(row, 'trust', size, true)
  if (new Set(hotkeys).size !== size) throw new ChainError('Duplicate hotkeys in metagraph.')

  const neurons: Neuron[] = hotkeys.map((hotkey, uid) => ({
    uid,
    hotkey: account(hotkey),
    coldkey: account(coldkeys[uid]),
    active: bool(active[uid]),
    validatorPermit: bool(permits[uid]),
    lastUpdate: natural(lastUpdates[uid], 'last update', height),
    registeredAt: natural(registrations[uid], 'registration height', height),
    stakeRao: balance(total[uid], 'effective stake'),
    alphaStakeRao: balance(alpha[uid], 'alpha stake'),
    taoStakeRao: balance(tao[uid], 'TAO stake'),
    emissionRao: balance(emission[uid], 'emission'),
    incentive: natural(incentive[uid], 'incentive', UNIT_MAX),
    consensus: natural(consensus[uid], 'consensus', UNIT_MAX),
    dividends: natural(dividends[uid], 'dividends', UNIT_MAX),
    rank: rank ? natural(rank[uid], 'rank', UNIT_MAX) : null,
    trust: trust ? natural(trust[uid], 'miner trust', UNIT_MAX) : null,
    validatorTrust: null,
    weights: [],
  }))
  return {
    neurons,
    tempo: natural(getField(row, 'tempo'), 'tempo', UNIT_MAX),
    subnetName: nameFrom(getField(row, 'name')),
  }
}

async function headerAt(rpc: ReadRpc, hash: string) {
  const header = await rpc.call<Header | null>('chain_getHeader', [hash])
  if (!header) throw new ChainError('No block header was returned.', 404)
  return { height: natural(header.number, 'block height'), hash, stateRoot: asHash(header.stateRoot, 'state root') }
}

async function chainTip(rpc: ReadRpc, network: Network) {
  const [genesisHash, head] = await Promise.all([
    rpc.call<string>('chain_getBlockHash', [0]),
    rpc.call<string>('chain_getFinalizedHead'),
  ])
  if (genesisHash !== GENESIS[network]) throw new ChainError('Unexpected chain genesis for ' + network + '.')
  const { height, hash } = await headerAt(rpc, asHash(head, 'finalized head'))
  return { genesisHash, finalizedAt: { height, hash } }
}

function getLayout(rpc: ReadRpc, key: string, hash: string) {
  const cached = layouts.get(key)
  if (cached) return cached
  const remote = () => rpc.call<string>('state_call', ['Metadata_metadata_at_version', '0x0f000000', hash])
  // Finney spec 497 is pinned to the archive result captured at block 9,605,530.
  const metadata = key === 'finney:497' ? readFile(pinnedLayout).then(gzip => {
    const bytes = gunzipSync(gzip)
    if (createHash('sha256').update(bytes).digest('hex') !== pinnedLayoutHash) throw new Error('Metadata checksum mismatch.')
    return '0x' + bytes.toString('hex')
  }).catch(remote) : remote()
  const pending = metadata.then(runtimeLayout)
    .catch(error => {
      layouts.delete(key)
      throw error
    })
  if (layouts.size >= 8) layouts.delete(layouts.keys().next().value!)
  layouts.set(key, pending)
  return pending
}

function timestamp(raw: string | null) {
  if (!raw || !/^0x[0-9a-f]{16}$/i.test(raw)) throw new ChainError('Block timestamp unavailable.')
  const milliseconds = Number(Buffer.from(raw.slice(2), 'hex').readBigUInt64LE())
  if (!Number.isSafeInteger(milliseconds) || milliseconds > 8_640_000_000_000_000) {
    throw new ChainError('Invalid block timestamp.')
  }
  return new Date(milliseconds).toISOString()
}

async function readWeights(rpc: ReadRpc, hash: string, prefix: string | null, netuid: number, neurons: Neuron[]) {
  if (!prefix || netuid === 0) {
    return { status: 'unavailable', reason: netuid === 0
      ? 'Root weights target subnet IDs. This inspector compares subnet UID weights.'
      : 'The runtime does not expose the supported mechanism-0 weight storage layout.' } as const
  }
  const index = prefix + littleU16(netuid)
  const rows: Weight[][] = []
  try {
    for (let offset = 0; offset < neurons.length; offset += 64) {
      const keys = neurons.slice(offset, offset + 64).map(neuron => index + littleU16(neuron.uid))
      const response = await rpc.call<StorageChange[]>('state_queryStorageAt', [keys, hash])
      if (response.length !== 1 || response[0].block !== hash) throw new ChainError('Weight rows did not match the requested block.')
      const values = new Map(response[0].changes)
      for (const key of keys) {
        if (!values.has(key)) throw new ChainError('The RPC omitted one or more requested weight rows.')
        rows.push(decodeWeights(values.get(key)!))
      }
    }
    for (const [i, row] of rows.entries()) neurons[i].weights = row
    return { status: 'available' } as const
  } catch (error) {
    return { status: 'unavailable', reason: 'Finalized weight storage read failed. ' + message(error) } as const
  }
}

async function readValidatorTrust(rpc: ReadRpc, hash: string, layout: ReturnType<typeof runtimeLayout>, netuid: number, neurons: Neuron[]) {
  const storage = layout.trustStorageKey(netuid)
  if (!storage) return
  try {
    const scale = await rpc.call<string | null>('state_getStorage', [storage, hash])
    if (!scale) return
    const result = layout.decodeTrust(scale)
    if (!Array.isArray(result) || result.length !== neurons.length) return
    const validated = result.map(value => natural(value, 'validator trust', UNIT_MAX))
    for (const [i, value] of validated.entries()) neurons[i].validatorTrust = value
  } catch {
    // The metagraph and its other scores remain inspectable when this auxiliary vector is unavailable.
  }
}

async function readAt(endpoint: string, network: Network, netuid: number, height?: number): Promise<Snapshot> {
  const rpc = new ReadRpc(endpoint)
  try {
    const { genesisHash, finalizedAt } = await chainTip(rpc, network)
    if (height !== undefined && height > finalizedAt.height) {
      throw new ChainError('Block ' + height + ' is above finalized head ' + finalizedAt.height + '.', 422)
    }
    const hash = height === undefined || height === finalizedAt.height
      ? finalizedAt.hash : asHash(await rpc.call('chain_getBlockHash', [height]), 'canonical block hash')
    const [header, runtime, clock, graph] = await Promise.all([
      headerAt(rpc, hash),
      rpc.call<{ specVersion: number }>('state_getRuntimeVersion', [hash]),
      rpc.call<string | null>('state_getStorage', [timestampKey, hash]),
      rpc.call<string>('state_call', ['SubnetInfoRuntimeApi_get_metagraph', '0x' + littleU16(netuid), hash]),
    ])
    if (header.height !== (height ?? finalizedAt.height)) throw new ChainError('Canonical block height did not match the request.')
    const specVersion = natural(runtime.specVersion, 'runtime version')
    const layout = await getLayout(rpc, network + ':' + specVersion, hash)
    const metagraph = parseMetagraph(layout.decodeMetagraph(graph), netuid, header.height)
    const [weights] = await Promise.all([
      readWeights(rpc, hash, layout.weightsPrefix, netuid, metagraph.neurons),
      readValidatorTrust(rpc, hash, layout, netuid, metagraph.neurons),
    ])
    return {
      schemaVersion: 1,
      network,
      netuid,
      mechanism: 0,
      ...metagraph,
      block: { ...header, genesisHash, specVersion, timestamp: timestamp(clock), capturedAt: new Date().toISOString(), endpoint, finalizedAt },
      weights,
    }
  } finally {
    rpc.close()
  }
}

export async function readSnapshot(network: Network, netuid: number, height?: number): Promise<Snapshot> {
  if (!(network === 'finney' || network === 'testnet')) throw new ChainError('Use Finney or testnet.', 400)
  if (!Number.isInteger(netuid) || netuid < 0 || netuid > UNIT_MAX) throw new ChainError('Netuid must be 0–65535.', 400)
  if (height !== undefined && (!Number.isSafeInteger(height) || height < 0)) throw new ChainError('Block height must be a nonnegative integer.', 400)
  const choices = height === undefined ? ENDPOINTS[network] : [...ENDPOINTS[network]].reverse()
  const failures: string[] = []
  let partial: Snapshot | undefined
  for (const endpoint of choices) {
    try {
      const snapshot = await readAt(endpoint, network, netuid, partial?.block.height ?? height)
      if (snapshot.weights.status === 'available' || netuid === 0) return snapshot
      partial ??= snapshot
    } catch (error) {
      if (error instanceof ChainError && (error.status === 404 || error.status === 422)) throw error
      failures.push(new URL(endpoint).hostname + ': ' + message(error))
    }
  }
  if (partial) return partial
  throw new ChainError(failures.join(' / '), 502)
}

export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export interface Probe {
  network: Network
  endpoint: string
  genesisHash: string
  finalizedAt: BlockRef
  latencyMs: number
}

export async function probeEndpoints() {
  return Promise.all(Object.entries(ENDPOINTS).flatMap(([network, endpoints]) => endpoints.map(async endpoint => {
    const rpc = new ReadRpc(endpoint)
    const start = performance.now()
    try {
      const result: Probe = { network: network as Network, endpoint, ...await chainTip(rpc, network as Network),
        latencyMs: Math.round(performance.now() - start) }
      return { ...result, ok: true } as const
    } catch (error) {
      return { network, endpoint, ok: false, error: message(error) } as const
    } finally {
      rpc.close()
    }
  })))
}
