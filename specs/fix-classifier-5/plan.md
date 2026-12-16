# fix-classifier-5

Base: `origin/v3-p4-models` (a7d3a9d9). Protected surface: the rules engine's classification
(`rules-engine/src/classify.rs`) and the arbiter's rating (`tervin-app/src/state.rs`). One Codex
review of the built diff (owner, 2026-12-10). Nothing here lowers a line that can write, delete,
run code or reach the network.

| Issue | Change |
|---|---|
| #528 | `rm` whose files come from its input (`xargs rm`, `find -exec rm {}`) is High, as `find -delete` is (the owner's decision of 2026-12-10). |
| #521 | Claude Code's `Glob`, `Grep` and `LS` are rated from their kind, a read of the directory and of a pattern that names files, as `Read` already is, not by their rendering read as a shell line. Writes stay as they are: the owner has not answered OWNER-BATCH's question on them. |
| #522 | Not changed. `gh release view` is High on the frozen reading at `c1a352a`, and spec 054 FR-022/FR-034 (D18, the owner's) let nothing rate below it but a recognised message body. Lowering it needs a floor exception from the owner. |
| #519 | Each row that is clearly reachable is raised to its expected level; the rest are listed in the hand-back. |
