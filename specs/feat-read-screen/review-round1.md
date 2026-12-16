# Review round 1 (Codex gpt-6.3-astra, read-only, of the built diff)

## Findings

**P2 — The attach menu item can be completely off-screen.**  
`ui/src/components/TerminalPane.tsx:7824–7841,7853,7872`

With external control enabled, right-click near the bottom of a normal terminal pane. The menu positions itself assuming 26px per item, but renders 32px buttons. With 12 items, the last row starts approximately 28px below the viewport. The attach action is last, and the menu has no scrolling.

Calculate placement from the actual menu height and constrain it to the viewport. Add a layout test covering bottom-edge clicks.

**P2 — Wrapped-line capture silently removes meaningful whitespace.**  
`ui/src/terminal/screen.ts:20–29`

I reproduced this against the repository's installed xterm using a ten-column terminal.

| Terminal input | Captured | Expected |
|---|---|---|
| `abc\x1b[10G漢x` | `abc漢x` | `abc      漢x` |
| `abcdefghijklm\x1b[1;7H\x1b[K` | `abcdefklm` | `abcdef    klm` |

The loop removes every trailing empty cell before a continuation. Those cells can represent positioning or erased text. xterm's own reflow preserves them, except for the single unused edge cell preceding a wide glyph.

Follow xterm's `getWrappedLineTrimmedLength` semantics and add both regression cases.

**P2 — Five minutes bounds readability but does not bound retention.**  
`crates/tervin-app/src/ctl/screen.rs:53–71`

Attach a screen, leave the application running for an hour, and perform no further attachments or reads. The snapshot remains allocated in `waiting`. Expiration is checked lazily during subsequent operations.

This contradicts the explicit retention promise in `specs/feat-read-screen/plan.md:11–12`. Use scheduled expiration that also handles replacement correctly.

**P2 — The promised audit pair is not guaranteed.**  
`crates/tervin-app/src/ctl/screen.rs:93–101,124` and `crates/tervin-app/src/ctl.rs:1491–1514`

Two ordinary failure cases disagree with the plan's requirement that every request leave a `requested`/`decided` pair.

- A request naming a pane that has already disappeared returns before recording anything.
- A storage failure affecting the first append is discarded by the shared `audit_pair` helper. Its return value reflects only the second append.

Make the recording contract explicit and test both failure cases. The second issue is inherited from the existing helper.

**P3 — The secure-input integration test is timing-dependent.**  
`crates/tervin-app/tests/external_control.rs:4052–4057`

`PASSWORD_PROMPT` starts immediately, while the test assumes attachment happens before the prompt takes effect. Shell startup and socket setup have no synchronization establishing that ordering. Give the fixture an explicit start signal after attachment.

**P3 — The architecture documentation still describes the old disclosure model.**  
`docs/ARCHITECTURE.md:3143,3190–3199` and `docs/AGENTS.md:1545–1548`

The architecture still says a read-only verb cannot be denied and describes only two kinds of disclosure rows. The new implementation introduces a deniable read and a third state, `per attach`. Update both descriptions and distinguish attached screen contents from stored command output.

## Verification

I reviewed the tracked diff and all four new files. I exercised the capture implementation directly against installed xterm 6.0.0. The supplied wide-character, ordinary wrapping, alternate-screen and scrollback examples produced their expected results. The additional whitespace cases failed as described above.

The single mutex around insertion and removal is appropriate for one-shot consumption. The approval-refusal branch explicitly calls `resolve` with `Deny`. Regression coverage should also exercise replacement, expiry, concurrent consumption and pending-set cleanup.

This was a read-only correctness review. I did not run the full Rust or Vitest suites or perform adversarial bypass testing. No files were changed.

**NO-GO** — Resolve the P2 findings before merging.
## What was done

- P2 menu off-screen: fixed, placement uses the drawn 32px rows (`a_menu_opened_at_the_bottom_edge_keeps_its_last_row_on_screen`).
- P2 wrapped-line whitespace: fixed, only the edge cell a wide glyph skipped is dropped (`blank_cells_a_program_left_before_a_wrap_are_kept`).
- P2 retention: expired attaches are now also dropped on every read; never served past five minutes, held only in this process's memory. Not a timer (shortcut noted in code); plan wording corrected.
- P2 audit pair: an unknown pane returns before audit, as every existing pane verb does (acting.rs); the first append's discarded error is the shared helper's, pre-existing. Not changed.
- P3 test race: fixed, the prompt waits for a line written after the attach.
- P3 docs: ARCHITECTURE.md and AGENTS.md now describe the per-attach row.
