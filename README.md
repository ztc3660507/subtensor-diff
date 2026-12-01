# SubtensorDiff

SubtensorDiff compares two finalized Bittensor blocks and turns the difference into an incident report. Trace a recycled UID, find incentive and emission movers, and inspect the exact target weights behind a validator similarity signal. Live RPC and captured replay use the same analysis engine.

Built for the **2026 Bittensor Global Hackathon, Track 2 / Developer Tools & Infrastructure**. The CLI, Fastify API and local Workbench run on Node.js 24 and use public, read-only endpoints. No wallet, TAO, API key or paid service is required.

## Quick start

```sh
npm ci
npm run build
npm start
```

Open [the local Workbench](http://127.0.0.1:4173). It opens the captured Finney comparison by default. Select **Live RPC**, choose the network and subnet, and run **Compare finalized blocks**. Leave B blank for the latest finalized head. Leave A blank to start one subnet tempo earlier. Use **Thresholds** to change the cosine and staleness cutoffs. **Export report** downloads Markdown directly, with JSON and CSV available beside it.

Use `npm run dev` for Vite hot reload and the local Fastify API. `PORT` can change the default port.

### CLI

```sh
npm run subtensordiff -- demo
npm run subtensordiff -- replay --format md
npm run subtensordiff -- inspect --netuid 1 --network finney
npm run subtensordiff -- inspect --netuid 19 --block 9605896 --format json
npm run subtensordiff -- diff --netuid 19 --from 9598200 --to 9605896 --format table
npm run subtensordiff -- diff --netuid 19 --from 9598200 --to 9605896 --format csv --similarity 0.995 --stale-blocks 14400
```

The built entry point is `node dist/node/cli/index.js`. The package also defines a `subtensordiff` bin for a local npm link. `demo` probes all three endpoints and analyzes the capture. `replay` reads the two checksum-verified files and can run offline after installation. `diff` reads both blocks from the chain.

### Read-only HTTP API

| Route | Inputs | Response |
| --- | --- | --- |
| `GET /api/health` | None | Local server readiness and access mode |
| `GET /api/replay` | Optional `similarity`, `staleBlocks`, `format` | Captured comparison or download |
| `GET /api/inspect` | `netuid`, optional `network`, `block`, `staleBlocks` | Finalized snapshot and health |
| `GET /api/compare` | `netuid`, optional `network`, `from`, `to`, `similarity`, `staleBlocks`, `format` | Live comparison or download |

`network` accepts `finney` (default) or `testnet`. Each route that accepts `staleBlocks` also accepts the positive-integer override `staleThresholdBlocks`, which takes precedence when both are supplied. Export formats are `json`, `md` and `csv`. The local server binds to loopback. The browser uses the same-origin API and bundled fonts.

## Architecture

```mermaid
flowchart LR
    F["Public Finney / archive / testnet"]
    R["Read-only WebSocket RPC + SCALE metadata"]
    S["Finalized snapshots"]
    P["Finney replay files + SHA-256 manifest"]
    C["Deterministic core"]
    T["CLI"]
    A["Fastify API"]
    W["React Workbench"]
    E["Markdown / JSON / CSV"]
    F --> R --> S --> C
    S -. capture .-> P
    P --> C
    C --> T
    C --> A --> W
    C --> E
```

The adapter confirms genesis and checks the requested height against the endpoint’s finalized head. It pins the metagraph, weights, trust vector and timestamp to the canonical hash. Finney normally serves latest reads from the entrypoint and historical reads from the archive. The weight adapter reads mechanism 0. It uses portable SCALE metadata, with a checksum-verified local copy for Finney spec 497 to reduce startup transfer. The bundled copy was fetched at archive block 9,605,530 (hash `0x67e273269a0c1dfaadd221fe4c24ed0e1c6e19ae3529be00162f2c6983b380a0`). Recent runtimes that expose the same metagraph and storage interfaces can be decoded from metadata at the requested hash. [Subtensor runtime API](https://github.com/opentensor/subtensor/blob/main/runtime/src/lib.rs), [metagraph fields](https://github.com/opentensor/subtensor/blob/main/pallets/subtensor/src/rpc_info/metagraph.rs)

## Verified Finney replay

Both snapshots contain 256 UID rows from subnet **19 / blockmachine** and were read on November 28, 2026 through `wss://archive.chain.opentensor.ai:443`. The archive reported finalized heads **9,605,986** and **9,605,987** during the two reads. The runtime spec is **497**.

| Point | Block | Chain time (UTC) | Block hash | State root |
| --- | ---: | --- | --- | --- |
| A | 9,598,200 | 2026-11-27 12:27:48 | `0xeac588ead367cc2aaa3abd64098499cdc71d5c16509afb73ec11dff68e7c1ae5` | `0xde4ff4cf777b94c6d3a77c6a88121e73c46900d6c36a409d19803188c54cd63c` |
| B | 9,605,896 | 2026-11-28 14:07:00 | `0x0f544a2e520e5925a43437100ceefdb6c546738a2e6faec0bcb65fe43bc7c07d` | `0xc15e22893c1dd71c1b6919ffc998acc7da0991daf69ee1a31f64180c3381b494` |

Finney genesis is `0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03`. The smoke suite checks genesis and finalized heads on the Finney entrypoint, archive and testnet. It also reads **a fresh Finney metagraph and weight rows** for subnet 1 and rechecks every normalized neuron at the captured A block against the archive. Public RPC supplies the finality and state; the local SHA-256 manifest establishes integrity for the replay files.

The replay shows **UID 93 replaced**, nine active permitted validators with revealed weights, **28 / 36** pairs above or at the 0.99 cosine threshold, and one connected cluster. UID 20 has the largest share L1 drift at **0.2533**. Nakamoto is **2** at both blocks; block B stake and emission Gini are **0.9850** and **0.9465**. To follow the example, open **UID movers**, search **93**, then switch to **Validator weights** and inspect **UID 20**.

The two [capture checksums](fixtures/manifest.json) are checked before replay. To reproduce a fresh pair in a checkout, run `npm run capture -- 19 9598200 9605896`. Capture saves new immutable snapshot files and updates the replay manifest after both files are complete.

- **Stale-weight calibration.** At block B, the 720-block default flags 10/13 permits (69.3977% of permitted stake). Run `npm run subtensordiff -- replay --stale-blocks 7200 --format md` to see the four permits (2.0178%) older than one SN19 tempo, about 24 hours. [All five thresholds at both blocks](PROPOSAL.md#empirical-threshold-calibration-real-finney-subnet-19-snapshots-9598200--9605896)

## Interpretation

- The UID ledger uses hotkey and registration height to keep a reused slot from mixing two identities. A two-point comparison measures changes visible at the endpoints. Activity that began and ended within the interval can fall between them.
- Scores keep their raw chain u16 values in exports. The UI converts score changes to percentage points. Emission uses alpha rao, and stake changes are effective stake balance differences. A change can reflect staking, rewards or a changed chain weighting. Chain rank is preserved when present. The incentive rank shown in the ledger is computed from incentive at each anchor. Current Finney can omit miner trust and chain rank. Validator trust is read separately and labelled as such.
- L1 is the sum of absolute target-UID differences after scaling each revealed row to a total share of 1. Raw L1 and raw u16 reallocations are also retained. A target with a changed hotkey is marked as reused.
- The detector compares active permitted validators with nonempty revealed vectors at B. Cosine at or above the threshold adds an edge. Clusters are connected components, so membership can be transitive. Shared scoring, common targets or sparse vectors can produce similar directions. Review update timing, affected target UIDs and benchmark changes before attributing copying. [Bittensor weight-copying research](https://docs.learnbittensor.org/papers/BT_Weight_Copier-29May2024.pdf)
- Nakamoto counts the smallest set of permitted validators holding **strictly more than 51%** of permitted effective stake. Gini includes all registered UIDs and includes zero balances. Staleness counts permitted validators with `block_height - last_update > threshold`. The default is 720 blocks. Subnet 19 has a 7,200-block tempo; tune the threshold to the operator’s expected cadence.
- Pass `{ staleThresholdBlocks: 7200 }` to `compareSnapshots`, `diagnose`, or `replay` to override the default. The CLI accepts a positive integer for `--stale-blocks`. For a sweep, `computeStaleSensitivity(snapshot, [360, 720, 1440, 3600, 7200])` in `src/core/health.ts` returns counts, exact rao totals and the stale fraction of permitted stake. A zero stake denominator yields `null`.
- Some RPCs discard historical state, and older runtimes can lack the required metadata APIs. Errors identify the failed read. When metagraph data loads and weight storage is unavailable, the ledger and health remain available with an explicit weight coverage notice.

## Track 2 judging criteria

| Criterion | Weight | Evidence in SubtensorDiff |
| --- | ---: | --- |
| Problem relevance and significance | 10% | Reconstructs epoch-to-epoch changes across UID replacement, stale weight updates and emission shifts. |
| Practical utility and impact | 25% | The ledger and pair inspector tie an operator’s question to exact changed targets and a report they can hand off. |
| Technical execution and reliability | 25% | Finalized hash pinning, SCALE decoding, exact rao arithmetic, checksummed replay, tested analytics and a public RPC smoke suite. |
| Originality and differentiation | 10% | Combines identity-aware history, validator similarity and verifiable incident exports in one workflow. |
| Developer experience and ease of adoption | 15% | One local Web Workbench, consistent CLI flags, replay without a chain connection and no wallet setup. |
| Interoperability and extensibility | 15% | Shared TypeScript engine, native Substrate reads, Fastify API and machine-readable exports. |

[Official HackQuest judging and deadlines](https://www.hackquest.io/hackathons/2026-Bittensor-Global-Hackathon)

## Verification

```sh
npm test
npm run test:live
npm run build
npm audit --omit=dev
```

The offline test command covers health math, sparse vectors, UID reuse, exporters, validated RPC decoding and API endpoints. The live suite requires the public endpoints. Browser QA runs against the built Workbench with headless Chrome via `playwright-core` at 1440×900, 1920×1080 and 390×844.

```powershell
npm run qa:ui -- http://127.0.0.1:4173/ 'D:\Antigravity\Outputs\bittensor-subtensor-diff' 'C:\Program Files\Google\Chrome\Application\chrome.exe'
```

See [PROPOSAL.md](PROPOSAL.md) for the checkpoint pitch and final walkthrough.
