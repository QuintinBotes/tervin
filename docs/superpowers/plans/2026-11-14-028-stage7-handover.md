# Spec 028 handover, after stage 7 (2026-11-14)

Branch `v3-p4-models`. Spec 028 is the handoff packet: what one agent hands the next, bounded,
saying who observed each fact, and never claiming more than Tervin saw. The full record of every
design decision and every review finding, with the test that holds each fix, is
`specs/028-handoff-packet/redesign.md`; this note is where to start reading it.

## Commit hashes

The branch's history was rewritten on 2026-11-14, before its first push, to take two private
strings out of it; every hash here and in the tracked docs is the new one. A hash quoted from
before then is translated in `docs/superpowers/plans/2026-11-14-history-rewrite-commit-map.md`.

## What is built

| Stage | Commits | What |
|---|---|---|
| Interface | `314db0c` | Revision 5 of the redesign: the packet is Tervin's record, never the webview's |
| 1 | `2797edb`, `a3642bc` | Tervin owns a prepared packet (snapshots) |
| 2 | `c11d0d5`, `1ed07f8`, `af00139` | `thread_handoff_send`: the exact bytes approved are the bytes sent |
| 3 | `2ab0a43`, `cadfb83` | Read-back trusts only the receipt |
| 4 | `3a0ef1b`, `82f82d8` | The handoff window |
| 5 | `fda73f3`, `40e2406`, `bdc08e6` | Every test line says who saw it; Tervin claims a kill only when it made one |
| 6 | `728367e`, `d3d6494` | A packet ends with `## Packet`, naming its format (`tervin.handoff/2`) |
| 7 | `56f9162`, `be48840` | US4: a Stint `stint.handoff/1` packet is read and shown as Stint's |

Stage 7 in one paragraph: `ContextBundle::from_stint` (`crates/agent-runtime/src/handoff.rs`)
reads a Stint packet against Stint's schema and examples, vendored from Stint commit 9a72d30 under
`crates/agent-runtime/tests/fixtures/stint/` (see `SOURCE`). Tervin recomputes the packet's hash in
Stint's canonical form, checked against packets sealed by Stint's own `canonical.ts`
(`sealed-by-stint.json`), and says whether it matched. Stint's verification is
`Observer::Foreign`, never Tervin's observation or the agent's report; a refusal by Stint's rules is
attributed to no gate on every hop; every Stint string is kept on one line. A pasted Stint
rendering is a prompt, not a Tervin briefing. Nothing in the app calls `from_stint` yet.

## Reviews of stage 7

- Codex reviewed the diff four times (NO-GO three times, then on one narrow case); every finding
  was fixed with a test that fails without it.
- The commit review of `56f9162` was done by a Claude reviewer standing in for Muse, whose quota
  was exhausted until 2026-11-16 00:00 UTC. NO-GO on one P1; it and the five lower findings are
  fixed in `be48840`.
- Codex reviewed `be48840`'s fixes and found one P1 (Unicode line separators) and one P2 (older
  briefings' literal U+23CE); both are fixed and tested in `be48840`, but **Codex has not yet
  confirmed those two fixes**. That is the first thing to do next.

## Verification at `be48840`

`cargo fmt --all --check`, `cargo clippy --workspace --all-targets` (no warnings), `pnpm lint` and
`pnpm typecheck` clean; `cargo test --workspace --no-fail-fast` 91 binaries, 2493 passed, 0
failed. `pnpm exec vitest run --maxWorkers=4` passed 375 files, 5368 tests on the tree before the
last two fixes, which change only Rust.

Two tests fail under heavy load and pass alone; both are recorded, neither is in code this spec
touches:

- `real_shells::a_nested_sh_still_reports_and_a_nested_zsh_does_not` (the nested `sh` had not drawn
  its prompt when the line was typed; 5 of 5 alone, twice).
- `specs.files.dom.test.tsx > offers_no_save_while_the_box_still_holds_what_the_file_holds` (16 of
  16 alone, five times, at a load average of about 16).

## Next steps

1. Codex confirming review of the two fixes at the end of `be48840` (`is_line_break`, and
   `encoded` in `absorb_briefing`); fix or record what it finds.
2. Muse's commit review of `56f9162` and `be48840` once its quota resets, or keep the Claude
   stand-in on record.
3. Run `pnpm exec vitest run --maxWorkers=4` once more on the final tree.

## Still open in spec 028

- **T043, the Orbit report**: blocked on spec 018's recorded `orbit.final/1` fixture. Do not start
  without it.
- **The handoff edge in the Fleet graph**: needs `from_thread` on the receipt or a `handoff.sent`
  event, which is a change to the shared event vocabulary (plan first, then an adversarial Codex
  review). `tasks.md` gives the edge to spec 010; deciding whether 028 or 010 builds it is the
  owner's call.
- **A caller for `from_stint`**: spec 025's route.
- **US3's ask of next and left-out list for Tervin's own packets**: replaced by the receipt in the
  redesign; `left_out` and `ask_of_next` exist only on a foreign packet (`ForeignPacket`), and
  move to the bundle if Tervin's own packets ever ask for them.

## Rules this work runs under

From `CLAUDE.md`: the honesty rule (Tervin never claims a capability or an observation it does not
have); test against the real thing; the full verification list above before calling work done; a
plan and an adversarial Codex review before changing the rules engine, the ledger seal, the SQLite
schema, the IPC command surface, the shell-integration hooks or the event vocabulary.
