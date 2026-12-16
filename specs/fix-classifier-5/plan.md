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

## Review round 1 (NO-GO), and what was done

1. `--user` in `TAKES_A_VALUE_FIRST` lowered `xargs -I X kubectl --user X create …`: taken out; `printf 'get pods' | xargs kubectl --user demo` stays left.
2. The quote-aware scan back lost `A=it\'s B+=x rm`: either reading's assignment is kept.
3. `<<-` with a tab after a joined line: tabs are stripped from the joined line, as bash does.
4. A search's grant took the pattern's path: it is the directory again (#606); Grep's pattern is read as a name too, so `.env` in it asks as before.
5. The extra `env -S` readings spent the line's budget: they spend a copy.
6. `node < script.js` was still Low: the redirection among the words as written counts.
7. `node --check -` asked: a syntax check, a lint or a version question reads no code.
8. A literal `#` comment holding `$` asked: comments are skipped, and an expansion in one no longer asks, so `gh api graphql -f "query=#$document"` is left.
P3: the #519 test now asks for each level exactly.
