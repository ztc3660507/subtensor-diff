# SubtensorDiff

**2026 Bittensor Global Hackathon / Track 2 Developer Tools & Infrastructure**

## Proposal checkpoint / December 6, 2026 at 23:59 BJT

A subnet operator sees emissions shift after an epoch. To explain the change, they need to reconcile identities, activity, stake and revealed weights at two block heights. Doing that across explorer screens makes it easy to mistake a recycled UID for the same participant or to overlook a validator whose weights went stale.

SubtensorDiff turns two finalized Subtensor states into a reproducible incident record. It matches hotkeys and registration heights, measures incentive and emission shifts, ranks exact weight reallocations, and surfaces unusually similar validator directions. Operators can open any pair in the matrix and drill down to the raw weights. The incident report carries the block hashes, state roots and detection thresholds so another engineer can reproduce the finding.

**Checkpoint demo.** Open the captured Finney interval. Follow a changed UID, select a validator pair, inspect its target weight shifts, then download the Markdown report. Run the same interval through the CLI offline and compare the evidence. Switch to Live RPC for a fresh finalized read. Every action uses public chain access.

## Final submission / January 12, 2027 at 23:59 BJT

The local prototype has a Web Workbench, CLI, Fastify API, deterministic exports and real Finney replay data. For the final walkthrough, demonstrate the window that crosses a UID replacement, then use the block proofs to retrace the incident. Explain how shared benchmarks and sparse targets can produce high cosine values and what an operator should verify next.

**Adoption.** Start with subnet operators and validator engineers who already share incident findings in Discord or GitHub. The Markdown handoff fits that workflow, and JSON/CSV make the same evidence available to scripts and dashboards. After the hackathon, prioritize scheduled read-only comparisons and regression alerts based on operator feedback. A hosted team tier could cover retention and alert delivery while the local CLI and replay stay free.

[Official HackQuest track and schedule](https://www.hackquest.io/hackathons/2026-Bittensor-Global-Hackathon)
