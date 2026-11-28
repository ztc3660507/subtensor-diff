import type { Neuron, Snapshot } from '../src/core/model.ts'
import { GENESIS } from '../src/subtensor/rpc.ts'

export function neuron(uid: number, values: Partial<Neuron> = {}): Neuron {
  return {
    uid, hotkey: 'hotkey' + uid, coldkey: 'coldkey' + uid, registeredAt: 1, active: false, validatorPermit: false,
    lastUpdate: 1, stakeRao: '100', alphaStakeRao: '100', taoStakeRao: '0', emissionRao: '0',
    rank: null, incentive: 0, dividends: 0, trust: null, validatorTrust: 0, consensus: 0, weights: [],
    ...values,
  }
}

export function snapshot(height: number, neurons: Neuron[], options: Partial<Snapshot> = {}): Snapshot {
  const hash = '0x' + height.toString(16).padStart(64, '0')
  return {
    schemaVersion: 1, network: 'finney', netuid: 1, mechanism: 0, subnetName: 'Test subnet', tempo: 100,
    weights: { status: 'available' },
    block: {
      height, hash, stateRoot: '0x' + '0'.repeat(64), genesisHash: GENESIS.finney, specVersion: 7,
      timestamp: '2026-11-28T12:00:00.000Z', capturedAt: '2026-11-28T12:00:05.000Z',
      endpoint: 'wss://entrypoint-finney.opentensor.ai:443', finalizedAt: { height, hash },
    },
    neurons, ...options,
  }
}
