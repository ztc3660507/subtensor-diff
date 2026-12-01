import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { compareSnapshots } from './diff.ts'
import type { Snapshot, ThresholdOptions } from './model.ts'

export interface FixtureFile {
  file: string
  sha256: string
}

export interface FixtureManifest {
  schemaVersion: 1
  before: FixtureFile
  after: FixtureFile
}

const fixtureDir = new URL(import.meta.url.endsWith('.ts') ? '../../fixtures/' : '../../../fixtures/', import.meta.url)

async function readFixture({ file, sha256 }: FixtureFile): Promise<Snapshot> {
  if (!/^finney-sn\d+-\d+-[0-9a-f]{12}\.json$/.test(file)) throw new Error('Invalid replay fixture path.')
  const bytes = await readFile(new URL(file, fixtureDir))
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('Replay fixture checksum failed for ' + file + '.')
  const snapshot = JSON.parse(bytes.toString('utf8')) as Snapshot
  if (snapshot.schemaVersion !== 1 || snapshot.network !== 'finney' || snapshot.weights.status !== 'available') {
    throw new Error('Replay fixture schema or coverage is invalid.')
  }
  return snapshot
}

let captured: Promise<{ before: Snapshot; after: Snapshot }> | undefined

export async function loadReplay() {
  captured ??= (async () => {
    const manifest = JSON.parse(await readFile(new URL('manifest.json', fixtureDir), 'utf8')) as FixtureManifest
    if (manifest.schemaVersion !== 1) throw new Error('Unsupported replay manifest version.')
    const [before, after] = await Promise.all([readFixture(manifest.before), readFixture(manifest.after)])
    return { before, after }
  })().catch(error => {
    captured = undefined
    throw error
  })
  return captured
}

export async function replay(options: ThresholdOptions = {}) {
  const { before, after } = await loadReplay()
  return compareSnapshots(before, after, options)
}
