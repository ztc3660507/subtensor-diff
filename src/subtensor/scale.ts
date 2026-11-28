import { Metadata, TypeRegistry } from '@polkadot/types'
import { hexToU8a } from '@polkadot/util'
import { xxhashAsHex } from '@polkadot/util-crypto'
import { ChainError } from './rpc.ts'

export function storagePrefix(pallet: string, entry: string): string {
  return xxhashAsHex(pallet, 128) + xxhashAsHex(entry, 128).slice(2)
}

export function littleU16(value: number): string {
  const data = Buffer.alloc(2)
  data.writeUInt16LE(value)
  return data.toString('hex')
}

export function readCompactLength(bytes: Uint8Array, offset = 0): { length: number; next: number } {
  const first = bytes[offset]
  if (first === undefined) throw new ChainError('Truncated SCALE length.')
  const mode = first & 3
  if (mode === 3 || offset + (1 << mode) > bytes.length) {
    throw new ChainError('Unsupported SCALE length.')
  }
  const count = 1 << mode
  let value = 0
  for (let index = 0; index < count; index++) value += bytes[offset + index] * 2 ** (8 * index)
  return { length: Math.floor(value / 4), next: offset + count }
}

export function runtimeLayout(metadataResult: string) {
  const bytes = hexToU8a(metadataResult)
  if (bytes[0] !== 1) throw new ChainError('Block runtime does not expose portable metadata v15.')
  const { length, next } = readCompactLength(bytes, 1)
  if (next + length !== bytes.length) throw new ChainError('Truncated runtime metadata.')
  const registry = new TypeRegistry()
  const metadata = new Metadata(registry, bytes.subarray(next))
  registry.setLookup(metadata.asLatest.lookup)
  const { apis, pallets } = metadata.asLatest
  const api = apis.find(item => item.name.eq('SubnetInfoRuntimeApi'))
  const method = api?.methods.find(item => item.name.eq('get_metagraph'))
  if (!method) throw new ChainError('This block runtime does not expose get_metagraph.')
  const storage = pallets.find(item => item.name.eq('SubtensorModule'))?.storage.unwrapOrDefault()
  const weightMap = storage?.items.find(item => item.name.eq('Weights'))
  const trustMap = storage?.items.find(item => item.name.eq('ValidatorTrust'))

  return {
    decodeMetagraph(result: string): unknown {
      return registry.createTypeUnsafe(registry.createLookupType(method.output), [hexToU8a(result)], {
        isPedantic: true,
      }).toJSON()
    },
    weightsPrefix: weightMap?.type.isMap && [...weightMap.type.asMap.hashers].map(String).join(',') === 'Identity,Identity'
      ? storagePrefix(storage!.prefix.toString(), 'Weights') : null,
    trustStorageKey(netuid: number) {
      return trustMap?.type.isMap && [...trustMap.type.asMap.hashers].map(String).join(',') === 'Identity'
        ? storagePrefix(storage!.prefix.toString(), 'ValidatorTrust') + littleU16(netuid) : null
    },
    decodeTrust(result: string): unknown {
      return registry.createTypeUnsafe(registry.createLookupType(trustMap!.type.asMap.value), [hexToU8a(result)], {
        isPedantic: true,
      }).toJSON()
    },
  }
}

export function decodeWeights(result: string | null): Array<readonly [number, number]> {
  if (result === null) return []
  const bytes = Buffer.from(result.slice(2), 'hex')
  const { length, next } = readCompactLength(bytes)
  if (bytes.length !== next + 4 * length) throw new ChainError('The runtime weight row is not Vec<(u16, u16)>.')
  const weights: Array<readonly [number, number]> = []
  const seen = new Set<number>()
  for (let offset = next; offset < bytes.length; offset += 4) {
    const target = bytes.readUInt16LE(offset)
    const weight = bytes.readUInt16LE(offset + 2)
    if (seen.has(target)) throw new ChainError('The runtime weight row contains a duplicate target UID.')
    seen.add(target)
    if (weight) weights.push([target, weight])
  }
  return weights.sort((a, b) => a[0] - b[0])
}
