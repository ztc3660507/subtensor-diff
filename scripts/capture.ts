import { createHash, randomUUID } from 'node:crypto'
import { rename, unlink, writeFile } from 'node:fs/promises'
import { compareSnapshots } from '../src/core/diff.ts'
import { stableJson } from '../src/core/export.ts'
import type { FixtureFile, FixtureManifest } from '../src/core/fixtures.ts'
import type { Snapshot } from '../src/core/model.ts'
import { integer } from '../src/core/options.ts'
import { readSnapshot } from '../src/subtensor/adapter.ts'

const dir = new URL('../fixtures/', import.meta.url)

async function save(snapshot: Snapshot): Promise<FixtureFile> {
  const content = stableJson(snapshot)
  const sha256 = createHash('sha256').update(content).digest('hex')
  const file = ['finney', 'sn' + snapshot.netuid, snapshot.block.height, sha256.slice(0, 12)].join('-') + '.json'
  await writeFile(new URL(file, dir), content, { flag: 'wx' }).catch(error => {
    if (error.code !== 'EEXIST') throw error
  })
  return { file, sha256 }
}

const [net, a, b] = process.argv.slice(2)
const netuid = integer(net, 'Netuid', 65_535)
const from = integer(a, 'Block A')
const to = integer(b, 'Block B')
if (from >= to) throw new RangeError('Block A must precede block B.')

const before = await readSnapshot('finney', netuid, from)
console.error('Read finalized block #' + before.block.height + ' from ' + before.block.endpoint)
const after = await readSnapshot('finney', netuid, to)
const report = compareSnapshots(before, after)
if (!report.weights) throw new Error('Both captured blocks require complete weight coverage. '
  + [before, after].map(snapshot => snapshot.weights.status === 'unavailable' ? snapshot.weights.reason : '').join(' '))
if (!report.weights.similarity.validators.length) throw new Error('Choose a subnet with active revealed weight rows.')

const files = await Promise.all([save(before), save(after)])
const manifest: FixtureManifest = { schemaVersion: 1, before: files[0], after: files[1] }
const pending = new URL('manifest-' + randomUUID() + '.tmp', dir)
try {
  await writeFile(pending, stableJson(manifest), { flag: 'wx' })
  await rename(pending, new URL('manifest.json', dir))
} finally {
  await unlink(pending).catch(() => undefined)
}
console.log(stableJson({
  netuid, subnetName: after.subnetName, weights: report.weights.similarity.validators.length,
  flags: report.weights.similarity.flaggedPairs, clusters: report.weights.similarity.clusters.length,
  registered: report.membership.registered.length, pruned: report.membership.pruned.length,
  a: before.block, b: after.block, files,
}))
