# Quickstart: validating the decision record

Prerequisites: `pnpm install --frozen-lockfile`; Rust toolchain per `CLAUDE.md`; `git` and
`/usr/bin/python3` on PATH (the ACP fake needs Python). Shapes are in [data-model.md](data-model.md)
and [contracts/](contracts/).

## US1 (shippable alone)

```sh
cargo test -p tervin-work -- a_board_written_at_schema_five
cargo test -p tervin-app --test decisions
cargo test -p tervin-app --test spec_files_and_review_state --test spec_paths_and_identity
cargo test -p tervin-app --lib -- approval_interleaving a_question_resolution
pnpm exec vitest run --maxWorkers=4 ui/src/lib/decisions.sources.test.ts ui/src/surfaces/specs ui/src/surfaces/board ui/src/components/empty.dom.test.tsx
```

Expected: a `.tervin/specs/glow-chrome.md` with two Open questions lists 2; one Resolve writes one
`decisions` row (`tervin-spec`, `person`, empty name), the file is byte-identical, the Spec reads
`Clarifying`, the summary and the card say 1; a stale digest, a blank answer and a second answer each
write nothing; a schema-5 file with one board-answered question opens at the new version with one
`decisions` row and the same `Resolved:` text; the launch modal's prompt carries `Decisions:`.

Manual, in `pnpm app` on a scratch project: resolve one of two questions; the toast reads
"Question resolved. 1 still open." and the Board card's amber line reads "1 open question on
glow-chrome".

## US2 (after 001 US1)

```sh
cargo test -p tervin-app --test decisions -- speckit
git status --short specs/   # unchanged after opening the Specs surface
```

Expected: Resolve leaves `git diff` empty; Save adds only `## Clarifications`, a blank line,
`### Session <today>`, a blank line and one bullet; a stale `file_sha256` is refused.

## US3 (after 018 FR-001)

```sh
cargo test -p tervin-app --test decisions -- orbit
```

Expected: the fake `orbit` sees `-` and `--json` in argv, the answer on stdin and no `--by`; exit 5
writes nothing and draws Orbit's line; an `Unproven` binary draws no rows.

## US4 and US5 (after 018 FR-004, 024, 025, 003, 027)

```sh
cargo test -p tervin-app --test decisions -- clarify agent
```

## Before calling it done

```sh
pnpm exec vitest run --maxWorkers=4
cargo test --workspace --no-fail-fast
pnpm lint
pnpm typecheck
cargo fmt && cargo clippy
```
