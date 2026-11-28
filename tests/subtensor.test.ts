import { describe, expect, it } from 'vitest'
import { parseMetagraph } from '../src/subtensor/adapter.ts'
import { decodeWeights, littleU16, readCompactLength, storagePrefix } from '../src/subtensor/scale.ts'

const hotkey = '5CXzzHm1PJaiqLLEucFiwCJwJ4Dp5z7pVQvHNPRwyYGxmBk1'
const coldkey = '5EAF9Tf35mfpw1UoqPJ8Dbf4Fhx1PZBosqJf28cmhThq5kJm'
const metagraph = {
  netuid: 1, block: 90, numUids: 1, tempo: 99, name: [65, 112, 101, 120],
  hotkeys: [hotkey], coldkeys: [coldkey], active: [true], validatorPermit: [true],
  lastUpdate: [60], blockAtRegistration: [20], totalStake: ['0x20000000000003'],
  alphaStake: ['9007199254740994'], taoStake: [1], emission: [2], incentives: [200],
  consensus: [300], dividends: [0], rank: [], trust: [],
}

describe('Subtensor SCALE and identity validation', () => {
  it('handles SCALE lengths and checks storage key encoding', () => {
    expect(readCompactLength(Uint8Array.of(8))).toEqual({ length: 2, next: 1 })
    expect(readCompactLength(Uint8Array.of(1, 4))).toEqual({ length: 256, next: 2 })
    expect(littleU16(258)).toBe('0201')
    expect(storagePrefix('SubtensorModule', 'Weights')).toBe('0x658faa385070e074c85bf6b568cf0555a1e7036061f484bc3048a64b64e35ec4')
    expect(() => readCompactLength(Uint8Array.of(1))).toThrow('Unsupported')
  })

  it('decodes a nonzero sorted sparse row and rejects incomplete or duplicate rows', () => {
    expect(decodeWeights('0x0c100001000000ffff02000000')).toEqual([[0, 65535], [16, 1]])
    expect(decodeWeights(null)).toEqual([])
    expect(() => decodeWeights('0x04')).toThrow('not Vec')
    expect(() => decodeWeights('0x080200010002000200')).toThrow('duplicate')
  })

  it('preserves u64 precision and models unavailable deprecated scores', () => {
    expect(parseMetagraph(metagraph, 1, 90)).toMatchObject({ subnetName: 'Apex', tempo: 99, neurons: [{
      uid: 0, hotkey, coldkey, stakeRao: '9007199254740995', alphaStakeRao: '9007199254740994',
      consensus: 300, trust: null, rank: null, validatorTrust: null,
    }] })
  })

  it('fails on unknown subnets, unpinned responses and truncated vectors', () => {
    expect(() => parseMetagraph(null, 1, 90)).toThrow('does not exist')
    expect(() => parseMetagraph(metagraph, 1, 89)).toThrow('different')
    expect(() => parseMetagraph({ ...metagraph, emission: [] }, 1, 90)).toThrow('Incomplete emission')
    expect(() => parseMetagraph({ ...metagraph, lastUpdate: [999] }, 1, 90)).toThrow('Invalid last update')
  })
})
