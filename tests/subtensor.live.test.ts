import { describe, expect, it } from 'vitest'
import { loadReplay } from '../src/core/fixtures.ts'
import { probeEndpoints, readSnapshot } from '../src/subtensor/adapter.ts'
import { GENESIS } from '../src/subtensor/rpc.ts'

describe('live public Subtensor reads', () => {
  it('checks finalized heads on Finney entrypoint, archive and testnet', async () => {
    const probes = await probeEndpoints()
    expect(probes).toHaveLength(3)
    for (const probe of probes) {
      expect(probe.ok, probe.endpoint + (probe.ok ? '' : ' ' + probe.error)).toBe(true)
      if (!probe.ok) continue
      expect(probe.genesisHash).toBe(GENESIS[probe.network])
      expect(probe.finalizedAt.height).toBeGreaterThan(0)
      expect(probe.finalizedAt.hash).toMatch(/^0x[0-9a-f]{64}$/)
      console.log(probe.endpoint, probe.finalizedAt.height, probe.finalizedAt.hash)
    }
  })

  it('reads a finalized live Finney metagraph with validator weights and balances', async () => {
    const s = await readSnapshot('finney', 1)
    expect(s.block.genesisHash).toBe(GENESIS.finney)
    expect(s.block.hash).toBe(s.block.finalizedAt.hash)
    expect(s.block.stateRoot).toMatch(/^0x[0-9a-f]{64}$/)
    expect(s.weights.status, JSON.stringify(s.weights)).toBe('available')
    expect(s.neurons.some(row => row.active && row.validatorPermit && row.weights.length > 0)).toBe(true)
    expect(s.neurons.some(row => BigInt(row.stakeRao) > 0 && row.validatorTrust !== null)).toBe(true)
    console.log('live Finney', s.block.height, s.block.hash, s.block.endpoint, s.neurons.length, 'UIDs')
  })

  it('re-reads the captured archived metagraph and matches every normalized neuron', async () => {
    const { before } = await loadReplay()
    const actual = await readSnapshot(before.network, before.netuid, before.block.height)
    expect(actual.block.hash).toBe(before.block.hash)
    expect(actual.block.stateRoot).toBe(before.block.stateRoot)
    expect(actual.weights.status).toBe('available')
    expect(actual.neurons).toEqual(before.neurons)
    console.log('archive replay anchor', actual.block.height, actual.block.hash, actual.block.endpoint)
  })
})
