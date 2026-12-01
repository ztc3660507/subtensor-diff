import { compareSnapshots } from '../core/diff.ts'
import { replay } from '../core/fixtures.ts'
import type { Network, Snapshot, ThresholdOptions } from '../core/model.ts'
import { readSnapshot } from '../subtensor/adapter.ts'

export type SnapshotReader = typeof readSnapshot

export class SubnetService {
  private reader: SnapshotReader
  private cached = new Map<string, { until: number; snapshot: Promise<Snapshot> }>()

  constructor(reader: SnapshotReader = readSnapshot) {
    this.reader = reader
  }

  inspect(network: Network, netuid: number, height?: number): Promise<Snapshot> {
    const key = [network, netuid, height ?? 'latest'].join(':')
    const entry = this.cached.get(key)
    if (entry && entry.until > Date.now()) return entry.snapshot
    if (this.cached.size >= 32) this.cached.delete(this.cached.keys().next().value!)
    const pending = { until: Infinity, snapshot: this.reader(network, netuid, height) }
    this.cached.set(key, pending)
    pending.snapshot.then(snapshot => {
      const brief = height === undefined || snapshot.weights.status === 'unavailable'
      pending.until = Date.now() + (brief ? 5_000 : 300_000)
      if (height === undefined && !this.cached.has([network, netuid, snapshot.block.height].join(':')) && this.cached.size < 32) {
        this.cached.set([network, netuid, snapshot.block.height].join(':'), pending)
      }
    }, () => {
      if (this.cached.get(key) === pending) this.cached.delete(key)
    })
    return pending.snapshot
  }

  async compare(network: Network, netuid: number, from: number | undefined, to: number | undefined, options: ThresholdOptions = {}) {
    if (from !== undefined && to !== undefined && from >= to) throw new RangeError('Block A must precede block B.')
    if (from !== undefined && to !== undefined) {
      const [a, b] = await Promise.all([this.inspect(network, netuid, from), this.inspect(network, netuid, to)])
      return compareSnapshots(a, b, options)
    }
    const b = await this.inspect(network, netuid, to)
    const start = from ?? Math.max(0, b.block.height - Math.max(1, b.tempo))
    if (start >= b.block.height) throw new RangeError('Block A must precede block B.')
    return compareSnapshots(await this.inspect(network, netuid, start), b, options)
  }

  replay(options: ThresholdOptions = {}) {
    return replay(options)
  }
}
