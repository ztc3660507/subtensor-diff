# SubtensorDiff

**2026 Bittensor Global Hackathon / Track 2 Developer Tools & Infrastructure**

## Proposal checkpoint / December 6, 2026 at 23:59 BJT

A subnet operator sees emissions shift after an epoch. To explain the change, they need to reconcile identities, activity, stake and revealed weights at two block heights. Doing that across explorer screens makes it easy to mistake a recycled UID for the same participant or to overlook a validator whose weights went stale.

SubtensorDiff turns two finalized Subtensor states into a reproducible incident record. It matches hotkeys and registration heights, measures incentive and emission shifts, ranks exact weight reallocations, and surfaces unusually similar validator directions. Operators can open any pair in the matrix and drill down to the raw weights. The incident report carries the block hashes, state roots and detection thresholds so another engineer can reproduce the finding.

**Checkpoint demo.** Open the captured Finney interval. Follow a changed UID, select a validator pair, inspect its target weight shifts, then download the Markdown report. Run the same interval through the CLI offline and compare the evidence. Switch to Live RPC for a fresh finalized read. Every action uses public chain access.

### Empirical Threshold Calibration (Real Finney Subnet 19 Snapshots `#9,598,200 → #9,605,896`)

Both finalized snapshots of **blockmachine** record a subnet tempo of **7,200 blocks**. The 720-block default is one tenth of that tempo. The hours below use the observed interval average of 12 seconds per block.

| Threshold (blocks) | SN19 tempos | Approx. hours | Stale permits at A | A stake share | Stale permits at B | B stake share |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 360 | 0.05 | 1.2 | 13/15 | 92.2684% | 11/13 | 92.2144% |
| 720 | 0.10 | 2.4 | 13/15 | 92.2684% | 10/13 | 69.3977% |
| 1,440 | 0.20 | 4.8 | 11/15 | 62.0800% | 9/13 | 61.9856% |
| 3,600 | 0.50 | 12 | 11/15 | 62.0800% | 9/13 | 61.9856% |
| 7,200 | 1.00 | 24 | 6/15 | 2.1882% | 4/13 | 2.0178% |

A permit is stale when `height - lastUpdate > threshold`. Each stake share divides the flagged permits’ effective stake by **all permitted effective stake at that block**, including inactive permits. The engine sums integer rao before rounding percentages for display.

At B, six of the ten permits flagged at 720 blocks were active and had updated since A. All four still flagged at 7,200 blocks were inactive and had the same last update at both anchors. An operator can keep 720 blocks as an early warning and use `--stale-blocks 7200` to page on gaps longer than roughly a day. That distinction avoids paging on six validators that demonstrably updated during this interval. Two snapshots alone cannot establish a normal update cadence. [Checksummed replay inputs](fixtures/manifest.json)

## Final submission / January 12, 2027 at 23:59 BJT

The local prototype has a Web Workbench, CLI, Fastify API, deterministic exports and real Finney replay data. For the final walkthrough, demonstrate the window that crosses a UID replacement, then use the block proofs to retrace the incident. Explain how shared benchmarks and sparse targets can produce high cosine values and what an operator should verify next.

**Adoption.** Start with subnet operators and validator engineers who already share incident findings in Discord or GitHub. The Markdown handoff fits that workflow, and JSON/CSV make the same evidence available to scripts and dashboards. After the hackathon, prioritize scheduled read-only comparisons and regression alerts based on operator feedback. A hosted team tier could cover retention and alert delivery while the local CLI and replay stay free.

[Official HackQuest track and schedule](https://www.hackquest.io/hackathons/2026-Bittensor-Global-Hackathon)
