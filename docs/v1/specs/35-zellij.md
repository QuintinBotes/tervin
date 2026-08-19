# Spec 35 — Zellij, as deep as zellij allows

Owner request 2026-08-20, after tmux control mode landed. The bound is upstream and the
spec states it up front: zellij has no control-mode equivalent — no machine-readable
protocol that streams pane output and layout events the way `tmux -C` does — so the
window-becomes-tab mapping tmux got in 31.1 cannot exist for zellij until zellij ships
one. What zellij does have is a CLI (`zellij action`, `list-sessions`), KDL layout
files, and attach. Support means using all of that and saying exactly where it ends.

Already shipped, do not rebuild: discovery via `zellij list-sessions --no-formatting`
(session-manager/src/lib.rs:510) and attach as a connection kind (`Existing::Zellij`).

## Slices

### 35.1 — A capability that says what zellij support is
`capability_for` the way tmux_control has one: `Partial` when a zellij binary resolves,
its note naming what works (list, attach, the 35.2 verbs) and the upstream reason the
tab/split mapping does not; `Unsupported` with the install route when absent. The
COMPETITIVE-SPEC §"tmux and zellij" rows move from claim to citation.
*Exit:* the note is shown in Connections; the reason names zellij's missing protocol,
not a Tervin limitation.

### 35.2 — The verbs zellij does offer
From inside an attached zellij pane, Tervin's palette offers the actions zellij's CLI
can carry: new tab, new pane, rename, go-to — each shelling to `zellij action` against
the attached session, each through the same consent rules as every other sequence
(picker rule: nothing runs that was not asked for). Drive a real zellij in tests, the
way tmux_control drives a real tmux; absent binary returns early.
*Exit:* real-zellij tests round-trip at least new-tab and new-pane; a denied action is
actually denied.

### 35.3 — KDL layouts as an import
COMPETITIVE-SPEC names zellij's KDL layout files as the shareable artefact Tervin
lacks. Import one the way `.terminal` profiles import: parse the layout's pane tree
into a Tervin split arrangement for a new local tab (not an emulation of zellij — the
layout is geometry, and geometry is portable). Malformed KDL is a named refusal.
*Exit:* a real layout file from zellij's own docs imports into the pane tree; a
malformed one produces the sentence saying why not.

## Verification
```sh
cargo test --workspace --no-fail-fast && pnpm exec vitest run
```
Manual: attach to a real zellij session, run the verbs, import a layout.
