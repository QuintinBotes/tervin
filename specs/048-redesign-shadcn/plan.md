# Implementation Plan: The interface redrawn on shadcn/ui

**Branch**: `048-redesign-shadcn` | **Date**: 2026-11-14 | **Spec**: [spec.md](spec.md)

**Input**: `specs/048-redesign-shadcn/spec.md`, the owner's brief `design/PROMPT.md`, and the design pack in `design/`. The pack is design data: it says what to build.

## Summary

The React front end moves from 9,161 lines of hand-written CSS and 24 home-made components to Tailwind v4 and shadcn/ui on Base UI primitives, in nine phases (0 to 8) after each of which the app runs and the gates pass. The old stylesheets and the new utilities share the page from phase 1 to phase 7, separated by CSS cascade layers, and the old system is deleted only in phase 8. The surface list goes from twelve to eight once, in phase 2, by mounting the existing Specs, Runs and Ledger components inside Board and History unchanged; later phases redraw them. No Tauri command is added, removed or reshaped. The default plan changes two lines of host configuration (`minWidth`, `backgroundColor` in `crates/tervin-app/tauri.conf.json`) and regenerates the icon files.

**Commits.** The brief says "Do not commit or push until I ask". Work happens on `048-redesign-shadcn`; each phase ends with its gates green and the tree uncommitted, and a commit is made only on the owner's word, phase by phase. A phase is not started on top of an uncommitted earlier one unless the owner says to carry on.

## Technical Context

**Language/Version**: TypeScript 6.0.3, React 19.2.8, Vite 8.2.2, Vitest 4.1.11 (root `package.json`, `pnpm@10.32.1`). Rust 1.82 MSRV, untouched except `tauri.conf.json` and `crates/tervin-app/icons/`.

**Primary Dependencies (new, all pinned exact, all unverified until T004)**: `tailwindcss` 4.x and `@tailwindcss/vite`; `@base-ui-components/react` (or `@base-ui/react`, whichever name shadcn's Base UI registry installs); `class-variance-authority`, `clsx`, `tailwind-merge`; `lucide-react`; `cmdk` (shadcn Command); `react-resizable-panels` (shadcn Resizable); `tw-animate-css` if shadcn init adds it; `@fontsource/inter`, `@fontsource/jetbrains-mono`. Removed in phase 8: `@fontsource/geist-sans`, `@fontsource/geist-mono`.

**Storage**: the appearance record under settings key `appearance` gains `theme`, `terminalColours` and `readouts`. Nothing else stored changes. No SQLite schema, no `SCHEMA_VERSION`.

**Testing**: `pnpm exec vitest run --maxWorkers=4`, `pnpm typecheck`, `pnpm lint`; `cargo test --workspace --no-fail-fast` in phases 1, 2 and 8 (icons, `tauri.conf.json`); `pnpm e2e` (WebdriverIO against the real window) at the end of phases 2, 3, 6 and 8. jsdom lays nothing out, so every claim about pixels is checked in the real window or recorded as not seen.

**Target Platform**: macOS.

**Constraints**: the honesty rule; `CLAUDE.md`'s load-bearing invariants; nothing fetched from a network host (CSP unchanged); no host change beyond the two configuration lines without a written plan and an adversarial Codex review.

**Scale/Scope**: about 95 of 366 test files touch the old system; twelve surfaces; about 35 components in `ui/src/components` that the design does not draw. Rough total 45 to 60 working days for one builder (table under "Phases").

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| Honesty | Pass with open items | "Observed" wording, no Stop on agents Tervin cannot stop, no control drawn that nothing saves (rules, questions, account), Usage says it is not built. Six screens ask for data the host does not give; each is listed under "Data the host does not provide" and drawn as an absence, not invented. |
| Real-thing testing | Pass | Terminal and approval behaviour is re-run in the real window (`tests/e2e/`); each phase records what was and was not seen. |
| Consent | Pass | No new route sends anything. The palette and pickers keep "fills the pane, does not run"; a launch from Board still composes a `LaunchConfig`. |
| Gate integrity | Pass with required review | The approval card changes how an answer is given. T039 writes the plan and requests the adversarial review before T047 to T050. |
| One list | Pass | `SURFACES` stays the only list; the icon map is typed on `Surface`. |
| Smallest change | Pass | Stock shadcn components; existing hooks (`useBoard`, `useAgents`, `useChanges`, `useRuns`, `useLedger`, `useHistory`) keep their logic and lose only their JSX; no router, no new store. |

## Spec claims checked against the tree

Verified by reading: `SURFACES` (`ui/src/App.tsx:333-362`); `ApprovalRequest` (`ui/src/lib/api.ts:452-489`); `no_chord_answers_a_pending_permission_request` (`ui/src/app.keybindings.dom.test.tsx:406`) and its reason in `ui/src/lib/strings.ts`; `Pane.threadId` and `paneWantsYou` (`ui/src/lib/store.ts:8159`); `minWidth` 1280, `titleBarStyle`, `backgroundColor` (`crates/tervin-app/tauri.conf.json:25-31`); no rule-saving command in `crates/tervin-app/src/lib.rs` or `commands.rs`; no question event in `crates/tervin-core/src/events.rs` (`ThreadState::AwaitingInput` exists in `thread.rs`).

Taken from three read-only inventories and not re-read line by line: the keymap table, the appearance record, the font and CSP facts, the test inventory, the per-surface command lists.

Found different from what the commission or `CLAUDE.md` says:

1. `TAB_SURFACES` and the top bar's tab row no longer exist (`App.tsx:317-321`). `CLAUDE.md`'s "Five carry `tab: true`" paragraph is stale; T021 corrects it in the commit that changes the list.
2. The pack has twelve screens, not fourteen (Main, TerminalSplit, Approval, ApprovalLight, Board, Agents, Review, Settings, Palette, Narrow, Wide, Logo).
3. `UNBUILT` holds one entry, Insights. Overview is built, in an untracked folder.
4. The status bar is not shell furniture: it is drawn by `TerminalSurface.tsx:245` under the well. It is removed in phase 3 with the pane header that replaces it, not in phase 2.
5. `.warden/requirements.yaml` already cites two `shell.dom.test.tsx` tests that no longer exist ("the two renderings of one list"). T021 fixes those keys while it is there.
6. `store.ts:1033` cites `shell/quietchrome.dom.test.tsx`, which does not exist.
7. Stop is not withheld because an agent is "external": it is withheld for a stored-only Thread and for a runtime whose `interrupt` capability is not `supported` (`ThreadPanel.tsx:2262`, `useThreads.ts:568`). Whether Tervin lists agents started outside it at all is unverified (T065).

## Phases

The commission proposed phases 0 to 7. Three changes, with reasons:

- **The surface list changes once, in phase 2, not in phases 2, 4 and 6.** `CLAUDE.md`, `README.md`, `docs.claudemd.test.ts`, `docs.readme.test.ts`, `app.keybindings.dom.test.tsx`, the icon map, `empty.dom.test.tsx` and `.warden/requirements.yaml` all count the list, so each change to it is one atomic commit across all of them. Phase 2 mounts today's `SpecsSurface` inside Board and today's `RunsSurface` and `LedgerSurface` inside History, unchanged; phases 4 and 6 redraw them. One atomic change, not three.
- **The status bar goes in phase 3.** See item 4 above.
- **A new phase 7 before removal.** About 35 components the design does not draw (overlays, the file explorer, the inspector, the graph dock, the quick window) read `--tervin-*` tokens and Glow components. They must be moved to the new tokens before `base.css` can be deleted, and that is a phase of its own. Removal and documents become phase 8.

| Phase | What | Size | Based on |
|---|---|---|---|
| 0 | Land today's pending work; branch | 0.5 day | 122 uncommitted paths; the owner's commit |
| 1 | Foundation: spike, Tailwind v4, shadcn on Base UI, tokens, fonts, logo, icons, the guard tests | 4 to 5 days | 16 tasks; `fonts.test.ts` and `motion.test.ts` rewrites; unknowns in T004 |
| 2 | The shell: eight surfaces, sidebar, waiting slot, problem row, More, palette, narrow rail, top bar removed | 7 to 9 days | `shell.dom.test.tsx` (17), `app.keybindings` (21), `empty.dom` (42), `columns.test.ts` (39), atomic document set |
| 3 | Terminal: tab strip, pane header, card styling, inline approval, xterm colours, status bar removed | 8 to 10 days | `TerminalPane.tsx` (about 7,300 lines), `blockcards.ts` (1,635), `StatusBar.tsx` (1,195, 59 tests), `ApprovalSheet.tsx` (877), a review round |
| 4 | Board with specs, Agents, the pinned panel | 5 to 7 days | `SpecsSurface.tsx` (1,771), `useBoard`, `useAgents`, `LaunchModal` |
| 5 | Review and DiffView | 4 to 5 days | `glow/DiffView.tsx` (161, 14 tests), `useChanges`, `useVerdict` |
| 6 | History, Diagnostics, Settings and Readouts, the theme setting | 6 to 8 days | nine settings section files, `appearanceFromStored`, `persistence.e2e.ts` |
| 7 | Everything the design does not draw | 5 to 8 days | about 35 components; Graph, Timeline, Chart and Sparkline leave `glow/` |
| 8 | Remove the glass theme; documents, Warden, baselines | 5 to 7 days | 8,350 CSS lines, 28 Glow test files, `DESIGN.md` (1,371), `COMPONENTS.md` (2,213) |

Sizes are estimates from file and test counts, not from a measured run of similar work here.

## How old and new share a page (phases 1 to 7)

- **Layers.** `ui/src/design/tailwind.css` declares `@layer theme, base, legacy, components, utilities;`, imports Tailwind, and imports `base.css`, `glow/glow.css` and the four surface stylesheets with `layer(legacy)`. Unlayered CSS would beat every utility, so a global `button {}` rule in `base.css` would restyle shadcn's Button; inside `legacy` it beats Tailwind's reset and loses to utilities. The design tests read the stylesheets as text and do not see how they are imported. Unverified until T004: that Vite 8 with `@tailwindcss/vite` keeps `layer()` on a CSS import, and that `fonts.test.ts`'s build test (`@font-face` before `:root`, the `url()` count) can be kept true.
- **Token names.** Old tokens are `--tervin-*`, `--h-*`, `--font-ui`, `--font-mono`, `--font-meta`. New ones are shadcn's (`--background`, `--radius`, ...) and Tailwind's theme (`--color-*`, `--font-sans`, `--font-mono`). One known collision: `--font-mono`, which `App.tsx:518` rewrites from the stored terminal font. T004 lists every collision; the default is that Tailwind's `--font-mono` is defined as `var(--tervin-font-mono)` so both read one value.
- **Theme class.** From phase 1 the root carries `dark` when the active chrome's `appearance` is dark, so new components follow the old picker. In phase 6 the direction reverses: the Theme setting is the source and the legacy chrome is derived (dark gives Glow, light gives Paper) for whatever still reads it. Graphite becomes unreachable in phase 6 and is deleted in phase 8.
- **Guard tests from day one.** `ui/src/design/theme.test.ts` and `ui/src/design/tailwind-usage.test.ts` (T007, T009) hold the brief's rules over new code from phase 1, so a rule never has a phase without a test. The old tests keep holding the old code until phase 8.

## T004, the spike, and its fallback

On a throwaway branch or worktree: install the pinned set; `npx shadcn@latest init` choosing the Base UI variant; add Sidebar, Command, Dialog, DropdownMenu, Tabs, Tooltip, Button, Badge, Card, Switch, Select, ToggleGroup, ScrollArea, Kbd, Resizable; add the `@/` alias to `tsconfig.json` and `vite.config.ts`; build both pages; run the full Vitest suite and `pnpm typecheck` and `pnpm lint`. Record in `specs/048-redesign-shadcn/spike.md`: exact versions; whether the CLI reached its registry and what it wrote; whether `components.json` works with `root: "ui"`; what each component imports (in particular whether Command pulls Radix through `cmdk`, and whether Sidebar pulls Sheet); the layer and token findings above; which existing tests went red and why; the built CSS size.

Fallbacks, in order:
1. A component whose Base UI variant does not exist or does not build: write that one by hand on the Base UI primitive in shadcn's file shape (`ui/src/components/ui/<name>.tsx`), and say so in `spike.md`.
2. The CLI cannot run here (network, `root: "ui"`): copy the component sources from the registry by hand at a recorded version.
3. `cmdk` drags in Radix: keep `ui/src/components/CommandPalette.tsx`'s own list and matching, draw it inside the Base UI Dialog with the design's markup, and record that the palette is not shadcn Command.
4. shadcn's Base UI variant as a whole does not build with React 19.2 and Vite 8: stop and ask the owner to choose between shadcn's Radix variant (the brief names Base UI, so this is a change to the brief) and hand-written components on Base UI with the same tokens. Phase 1 does not continue past T004 in that case.
5. Tailwind v4 does not build under Vite 8: stop; there is no fallback that keeps the brief.

## The twelve surfaces and where each goes

| Today (`App.tsx:333-362`) | New home | Phase | Reads (unchanged commands, `ui/src/lib/api.ts`) |
|---|---|---|---|
| Terminal, primary, ⌘1 | Terminal, primary, ⌘1 | 3 | `pty_*`, `blocks_query`, `thread_*` |
| Board, primary, ⌘2 | Board, primary, ⌘2 | 2 host, 4 redraw | `task_list`, `task_create`, `task_move`, `task_archive`, `task_delete`, `task_criteria_set`, `launch_preview`, `task_launch` |
| Agents, primary, ⌘3 | Agents, primary, ⌘3 | 4 | `rules_pending`, `rules_resolve`, `agents_overview`, `thread_stop`, `tasks_list` |
| Specs, primary, ⌘4 | Merged into Board: a "Spec" link on the card and a Specs view; no surface id | 2 mount, 4 redraw | `spec_list`, `spec_read`, `spec_save`, `spec_approve`, `spec_resolve_question`, `spec_validate`, `plan_read`, `plan_save`, `plan_gate_approve` |
| Review, primary, ⌘9 | Review, primary, ⌘4 | 5 | `thread_worktrees`, `git_diff`, `git_apply_hunks`, `review_attribution`, `gate_list`, `gate_answer`, `task_verdict` |
| Settings, primary, ⌘5 and ⌘, | Settings, under More, ⌘, | 6 | `settings_get`, `settings_set`, `rules_list`, `audit_recent`, `notification_settings*`, `agents_discovery`, `agents_save_profiles`, `agents_add_*`, `role_*`, `hotkey_*`, `quick_terminal_*`, `ctl_*`, `history_retention`, `shell_integration_install` |
| Overview, More, ⌘6 | Removed. Its reads stay in use elsewhere: `gate_list` (Review), `task_list` (Board), `ledger_recent` (History), `path_index_status` (Diagnostics) | 2 | none of its own |
| Runs, More, ⌘7 | History, Runs tab | 2 mount, 6 redraw | `run_list`, `run_trace`, `run_trace_markdown`, `ledger_verify` |
| Insights, More, ⌘8, not built | Usage, under More, says it is not built | 2 | none |
| Ledger, More, ⌘0 | History, Decisions tab; the seal check opens from the palette and from the tab | 2 mount, 6 redraw | `ledger_recent`, `ledger_verify` |
| History, More, ⇧⌘8 | History, under More: Commands tab (`BlocksPanel`); prompt search from the palette | 2 host, 6 redraw | `blocks_query`, `block_tags_all`, `block_hosts_all`, `prompts_search` |
| Debug, More, ⇧⌘9 | Diagnostics, under More | 2 rename, 6 redraw | `blocks_query`, `path_index_status`, `toolchain`, store log lines |

No stored data is dropped: every command above is still called, with the same arguments, after its surface moves. `ipc.registered.test.ts` requires every registered command to keep an `invoke()` caller, so a phase that deletes the last caller of a command goes red; the fix is to keep the caller, never to remove the command.

Surface ids: `insights` becomes `usage` and `debug` becomes `diagnostics`, with a rename map applied to stored key overrides (the shape of `RENAMED_PALETTES` in `themes.ts`). `overview`, `specs`, `runs` and `ledger` leave the `Surface` union; a stored override naming them stays an orphan, as `mergeBindings` already allows.

## What the top bar and status bar carry, and where it goes

| Today | Where it goes | Phase |
|---|---|---|
| `waiting-announcement` live region (`TopBar.tsx:171-178`) | Inside `WaitingBlock`, mounted in both sidebar widths | 2 |
| `finished-announcement` live region (`TopBar.tsx:185-192`) | A hidden region in `Shell.tsx` | 2 |
| Wordmark button, "Search commands" pill | Sidebar head (logo, "Tervin"); Search row with its chord | 2 |
| `Bell` panel (`bellItems`): approvals, waiting Threads | The waiting slot | 2 |
| `Bell`: log error count | Problem row | 2 |
| `Bell`: Blocks finished out of sight | The tab marker and the live region; no panel | 2 |
| `HealthDot`: daemon lost | Problem row, always. A healthy daemon is said only in Diagnostics | 2 |
| `GitChip` (project branch, dirty mark, click to Review) | Each pane header's branch; the dirty count is Review's nav number | 3 |
| `DefaultAgentChip` and ⇧⌘P | The pane header's agent slot and "Start agent" on Agents open the same profile menu; the chord opens it over the focused pane | 2 interim, 3 |
| `Identity`: git user, project name | Settings, Account | 2 interim under More, 6 |
| `Identity` menu: Settings, Keyboard reference, Log, Docs, Releases, Issues, version | Settings and Diagnostics are in More; Keyboard reference is a palette row; Docs, Releases, Issues and the version are rows in Settings, Advanced | 2 interim under More, 6 |
| `TokenSparkline` | A readout, off by default | 2 hidden behind `quietChrome`, 6 |
| `StatusBar`: tool versions, model, cost and tokens, disclosure, machine load | Readouts, in the pane header when on | 3 behind `quietChrome`, 6 |
| `StatusBar`: shell, directory, isolation, transport, permission mode, Thread state | Pane header | 3 |
| `StatusBar`: remote connecting or disconnected | The pane's own strip (unchanged) and the problem row | 3 |
| `StatusBar`: "no Blocks", "Blocks not drawn" | Problem row | 3 |
| `StatusBar`: input broadcast on, key prefix pending | A worded badge in the pane header, always shown: they change where typing goes | 3 |
| `StatusBar`: git ahead, behind, operation | Pane header, beside the branch | 3 |
| `StatusBar`: agents running and waiting, background tasks | The waiting slot; Agents; Diagnostics for background tasks (a count, no total) | 3 |
| `StatusBar`: return link, inspector toggle and its `role="status"` refusal | The pinned-panel toggle in the tab strip; the refusal becomes a notice in `ToastHost` | 3, 4 |
| `SupervisorLostStrip`, `ConnectionStrip`, `ControlModeEndedStrip` in the pane | Stay in the pane, restyled | 3 |

## Keyboard

`ui/src/lib/keymap.ts` stays data. Every change is a default; a stored override wins.

| Chord | Today | After | Note |
|---|---|---|---|
| ⌘1, ⌘2, ⌘3 | Terminal, Board, Agents | same | |
| ⌘4 | `surface.specs` | `surface.review` | Collision with any custom binding on ⌘4, reported by `Keymap.conflicts` |
| ⌘9 | `surface.review` | unbound | |
| ⌘5 | `surface.settings` | unbound | ⌘, stays |
| ⌘6, ⌘7, ⌘8, ⌘0, ⇧⌘8, ⇧⌘9 | Overview, Runs, Insights, Ledger, History, Debug | unbound | `surface.history`, `surface.usage`, `surface.diagnostics` exist with no default chord; Decision 7 |
| ⌘K | `palette.open` globally, `terminal.clear` in a pane | `palette.open` everywhere | `terminal.clear` moves to ⇧⌘K (free today). Decision 6. ⌃L still clears in the shell and is never bound |
| ⌘, | `settings.open` | same | |
| ⌘↵ | `composer.send` in the composer | plus `approval.allowOnce` in the new `approval` context | The composer is not drawn while its Thread waits (the design draws "`<agent>` is paused until you answer."), so both never apply to one pane. ⇧⌘↵ `pane.zoom` is untouched |
| ⌘. | `agent.stop` globally | plus `approval.deny` in the `approval` context | The context is checked first, so ⌘. denies while a request is drawn in the focused pane and stops otherwise. This is the collision most likely to surprise: T039 reviews it |
| ⇧⌘A | `agent.approve`, status `none` | removed from the table | Its reason string is rewritten |
| Esc | `overlay.close` in overlays; reaches the pane otherwise | plus `agent.interrupt` in the composer, native mode only | In `composerMode: "vim"` or `"emacs"` Esc belongs to the editor and the hint names ⌘. instead. Esc in a terminal pane still reaches `vim` |
| ⌘B | `inspector.toggle` | toggles the pinned Agents panel | shadcn's Sidebar ships its own ⌘B listener on `window`; T025 deletes it from the vendored file, because a chord outside `keymap.ts` breaks "unhandled keys reach the terminal" |
| ⌘T, ⌘D, ⌘W, ⌘P, ⇧⌘P, ⌥⌘U | new pane, split right, close pane, palette (previous), agent profile, next waiting pane | same | The palette draws ⌘T beside "New tab": the design's label is corrected to the action the chord runs (`pane.new`), or `tab.new` is drawn with ⇧⌘N |

Terminal programs: no default uses Control, `matchesChord` rejects an event with an extra Control, and `reservedByTerminal` is unchanged. The four `the keys a custom binding set does not get to take` tests stay as they are.

## Invariants: which phase could break each, and what holds it

| Invariant (`CLAUDE.md`) | Phase at risk | Held by |
|---|---|---|
| Per-frame state does not live in React | 3 (cards, pane header, elapsed timers) | Option A keeps cards as decorations. New rule in `tailwind-usage.test.ts`: no component under `ui/src/terminal` subscribes to output. Elapsed time ticks once a second from one clock, not per frame |
| Terminal bytes never become JSON | 3 | Untouched: no change to `pty_*` or `TerminalPane`'s write path. `tests/e2e/terminal-pane.e2e.ts` |
| Panes are a tree | 3 | `PaneTree.tsx` keeps its own split and dividers; shadcn Resizable is used for the pinned panel only. `resize.e2e.ts`, `app.layout.dom.test.tsx` |
| Terminal outside `Suspense`, never unmounted | 2 | `app.codesplit.test.ts` (updated for eight surfaces), `app.codesplit.dom.test.tsx` unchanged |
| One list of surfaces | 2 | `app.keybindings.dom.test.tsx` (rewritten: every surface has an action and a status; four have a default chord), the icon map typed `Record<Surface, ...>`, `empty.dom.test.tsx` |
| Renderer fallback | 1, 3 | `lib/renderer.test.ts`, `app.renderer.dom.test.tsx` unchanged; the fatal overlay in `main.tsx` is restyled in phase 7 and keeps its button |
| Unhandled keys reach the terminal | 2, 3 | `app.keybindings.dom.test.tsx`; the vendored Sidebar's listener removed (T025); Base UI Dialog and Command must not trap keys while closed (a DOM test in T031) |
| Overlays take the keyboard | 3 | `overlayOpen()` stays the single guard. The inline card is not an overlay and takes no focus; the dialog for a request with no pane stays inside `overlayOpen()`. `plain_return_with_an_approval_pending_answers_nothing` |
| A picker fills the pane | 2, 7 | `tests/e2e/pickers.e2e.ts`; `steprunner` stays the only file that appends a carriage return (existing source scan) |
| A lost connection is not an exit | 2, 3 | Problem-row wording test: `a_lost_supervisor_is_a_problem_and_never_an_exit`; `SupervisorLostStrip` tests unchanged |
| A pane says live only on its own evidence | 3 | Pane header tests keep the restore line per pane |
| PATH resolution is one implementation | 6 | Agent tools reads `agents_discovery`; `a_tool_tervin_could_not_check_does_not_read_not_found` keeps `Unproven` apart from `NotInstalled` |
| Never present an observation as a gate | 3, 4, 5, 6 | `a_request_tervin_cannot_stop_says_observed_and_offers_no_allow`, `an_observed_agent_has_no_stop_button_and_says_why`, a wording scan that "approved" never renders beside a non-interceptable request |
| A count with no denominator | 4, 5, 6 | No Progress component is added to `ui/src/components/ui`; `tailwind-usage.test.ts` fails on `role="progressbar"`. "File 1 of 9" is a position in a known list, not progress |
| Guided's sentence is an `Option` | 3 | The card draws `risk.reasons` when present and nothing when absent; it never writes a reason of its own |

## The brief's rules and where each is enforced

| Rule in the brief | Enforced today | After |
|---|---|---|
| Terminal is its own surface and the darkest in the dark theme | `chrome.test.ts`, `well.test.ts`, `app.well.dom.test.tsx` | `theme.test.ts`: `the_terminal_is_the_darkest_colour_the_dark_theme_writes` (phase 1); the three old tests retire in phase 8 |
| Primary for buttons, focus, the active item; glow only on something running; no glass, no decorative gradient | `chrome.test.ts`: `a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector` | `tailwind-usage.test.ts`: `the_live_tokens_are_read_only_under_a_live_selector`, `nothing_blurs_a_backdrop_and_nothing_draws_a_gradient_but_the_logo` |
| Attention colour for waiting and nothing else | new | `tailwind-usage.test.ts`: `the_attention_colour_is_read_by_the_waiting_components_and_no_other_file` |
| Never state by colour alone | `dots.test.ts`, `pill.dom`, `app.zones.dom`, `accessibility.dom` | `StateGlyph` is the only way a state is drawn and its test requires a glyph and a word for every state; `accessibility.dom.test.tsx` kept; diff signs tested in `DiffView` |
| No emoji, chat bubbles, icons in coloured circles | `emoji.test.ts`, `prose.test.ts`, `wording.test.ts`, `emdash.test.ts` | kept, with their file globs widened to `ui/src/components/ui` and `ui/src/design/tervin` |
| No looping animation unless running; reduced motion | `motion.test.ts`, `accessibility.dom.test.tsx` | `motion.test.ts` extended in phase 1 to class strings (`animate-*` only beside a live selector, each with a `motion-reduce` stop) and kept over the old CSS until phase 8 |
| No progress bar with an invented end | `progress_is_a_count_that_no_bar_can_be_drawn_from` (Rust) | kept, plus the `progressbar` scan |
| Plain, exact wording | `wording.test.ts`, `prose.test.ts` | kept; the design's strings go into `ui/src/lib/strings.ts` |
| "Observed", never "approved"; no Stop on an agent Tervin cannot stop | `approval.observed`, `inbox.observed`, `threads.kebab.reason.*` | the tests named under "Invariants" |
| Text never under 12px | `type-floor.test.ts` holds 10.5px | `tailwind-usage.test.ts`: `no_class_sets_text_below_twelve_pixels` from phase 1; `type-floor.test.ts` retires in phase 8 |

## Test inventory: rewritten or retired, and what replaces the guarantee

New files: `ui/src/design/theme.test.ts` (token values equal the design pack; darkest terminal; contrast per theme through `design/contrast.ts`), `ui/src/design/tailwind-usage.test.ts` (source scans listed above, plus: no colour literal or arbitrary colour value in any `.tsx` or class string outside `theme.css`), `ui/src/app.themeswitch.dom.test.tsx`.

| Test | Guarantee today | Disposition | Phase |
|---|---|---|---|
| `design/design-doc.test.ts` (30) | `DESIGN.md` numbers equal the code | Keyboard table updated in 2; rewritten against the new `DESIGN.md`, `theme.css` and `keymap.ts` | 2, 8 |
| `design/components.test.ts` (48) | Six heights, five corners, no colour literal, `COMPONENTS.md` counts | Retired; colour-literal rule moves to `tailwind-usage.test.ts`; geometry is shadcn's size variants and one `--radius`, held by `theme.test.ts` | 8 |
| `design/chrome.test.ts` (11) | Darkest well; glow only when live; three chromes | Retired; both rules already held by the new tests since phase 1 | 8 |
| `design/token-values.test.ts` (17) | Token literals | Retired; `theme.test.ts` | 8 |
| `design/motion.test.ts` (19) | Ceiling 400ms; loops only live; reduced motion | Extended in 1, old-CSS half dropped in 8. Kept | 1, 8 |
| `design/columns.test.ts` (39) | Fixed columns fit at minimum width in the real font | Top-bar and rail rows rewritten for 64 and 256 and the new minimum in 2; status-bar rows become pane-header rows in 3; font metrics move to Inter and JetBrains Mono in 8 | 2, 3, 8 |
| `design/fonts.test.ts` (12) | Only bundled faces; nothing fetched | Rewritten in 1 to require Inter and JetBrains Mono beside Geist, and in 8 without Geist. `names Inter and JetBrains Mono nowhere at all` is inverted. The no-network claim is kept | 1, 8 |
| `design/type-floor.test.ts` (5) | 10.5px floor | Retired; 12px rule in `tailwind-usage.test.ts` | 8 |
| `design/contrast.test.ts` (49), `contrast.composited.test.ts` (6) | WCAG contrast per chrome | Theme rows added in 1; chrome rows removed in 8 | 1, 8 |
| `design/accent`, `geometry`, `overlays`, `surface-vocabulary`, `terminal-surfaces`, `well`, `tokens`, `review`, `bell-pulse`, `dim`, `glyphs`, `dots` | Rules over `base.css` and Glow | Retired with the code they read; `dots` becomes the `StateGlyph` test in 1 | 8 (1) |
| `design/emoji`, `emdash`, `wording`, `prose`, `test-counts`, `docs-consistency` | Copy and document rules | Kept; globs widened | 1 |
| `design/theme-file.test.ts`, `themes.custom.test.ts` | Terminal palette files | Kept (Decision 8) | none |
| `design/themes.dom.test.ts`, `app.chromeswitch.dom.test.tsx` | A chrome switch writes properties only | Rewritten as `app.themeswitch.dom.test.tsx` | 6 |
| `design/glow/*.dom.test.tsx` (24 files) and `reachable`, `exit-timing` | Each Glow component's states | Each retired when its last reader leaves; `graph-layout.test.ts`, `graph.dom`, `timeline.dom`, `chart.dom`, `sparkline.dom` move with their components in 7 | 2 to 8 |
| `shell/shell.dom.test.tsx` (17) | 56px bar, rail 64 or 220, six plus six | Rewritten: sidebar 256 or 64, waiting slot, four places, Search, More, no top bar | 2 |
| `shell/statusbar.dom.test.tsx` (59) | Status bar content | Split by content: pane-header tests (3), problem-row tests (3), readout tests (6); the file is deleted with `StatusBar.tsx` | 3, 6 |
| `shell/bell.dom`, `healthdot.dom`, `gitchip.dom`, `agentchip.dom`, `identity.dom`, `identity.noopener.dom`, `tokensparkline.dom`, `shell/reachable.test.ts` | Each chip's behaviour | Moved with the behaviour: waiting slot and problem row (2), pane header (3), Settings (6); `identity.noopener` kept for the links in Advanced | 2, 3, 6 |
| `components/empty.dom.test.tsx` (42) | Every empty state has one route; unbuilt surfaces say so | `UNBUILT` entry renamed `usage` in 2; its site table updated in every phase that moves an empty state | 2 to 7 |
| `components/accessibility.dom.test.tsx` (36) | Names, no nested controls, announcements, focus kept in dialogs, reduced motion | Kept and extended for each new surface; dialog focus cases move to Base UI Dialog | 2 to 7 |
| `app.codesplit.test.ts` (6), `app.codesplit.dom.test.tsx` (2) | Lazy surfaces; Board in the entry chunk; React's `Suspense` behaviour | Lazy list updated in 2; the React reading is untouched | 2 |
| `app.keybindings.dom.test.tsx` (21) | Chords, one list, no answer chord | Surface tests rewritten in 2; `no_chord_answers_a_pending_permission_request` replaced in 3 by the three approval-key tests | 2, 3 |
| `app.attention.dom.test.tsx` (12), `app.zones.dom.test.tsx` (23), `app.panehead.dom.test.tsx` (17), `app.well.dom`, `app.layout.dom`, `app.density.dom` | Rings, tab markers, zones, pane head | Rewritten against the tab strip and pane header; the non-colour mark and the unchanged row count stay as claims | 3 |
| `lib/docs.claudemd.test.ts`, `docs.readme.test.ts`, `docs.chords.test.ts` | Documents count surfaces and spell chords | Move with T021 in one commit | 2 |
| `lib/docs.references.test.ts`, `docs.citations.test.ts` | Theme count; every document cited exists | Theme count in 6; document set in 8 | 6, 8 |
| `lib/exports.reachable.test.ts` | Every `lib` export has a reader | Kept; each phase removes exports its deletions orphan | every |
| `lib/ipc.registered.test.ts` | Every command has a caller | Kept, unedited (SC-001) | every |
| `lib/renderer.test.ts`, `app.renderer.dom.test.tsx` | Renderer fallback | Kept | none |
| `tests/e2e/shell-width.e2e.ts` (6) | Shell never wider than the window at 1280, 1440 | Rewritten for 900, 1000, 1280, 1600 | 2 |
| `tests/e2e/appearance.e2e.ts`, `visual.e2e.ts`, `baselines/` (14 PNG) | Pictures of Graphite and Paper bars | Comparison disabled by its own rules while the frame changes; new `dark/` and `light/` baselines accepted in 8 | 8 |
| `tests/e2e/persistence.e2e.ts` | What survives a relaunch | Theme and readouts added | 6 |
| `tests/e2e/well.e2e.ts` | Glass-well performance | Rewritten without glass, or retired with `docs/PERFORMANCE.md`'s section updated | 8 |
| `.warden/requirements.yaml`, `.warden/cuj/surfaces.yaml` | Requirements cite tests by name; the journey clicks rail buttons | Surface and navigation requirements and the journey's button names in 2; geometry, gradient and motion keys in 8 | 2, 8 |

## Stored settings

- **`appearance.chromeId` to `appearance.theme`** (phase 6, in `appearanceFromStored`, `store.ts:1264`): `themeSync: true` gives `system`; else `paper` gives `light`; `glow`, `graphite` or missing gives `dark`; any other string gives `dark` with a notice, replacing today's silent fall to Glow in `findChrome`. `chromeId` and `themeSync` are left in the stored record until phase 8 so a return to the old branch finds them.
- **`appearance.quietChrome` to `appearance.readouts`**: stored `false` gives all four readouts on; `true` or absent gives all off. `quietChrome` stops being read in phase 6.
- **`appearance.themeId`** (the terminal palette), **`customThemes`**, `fontFamily`, `fontSize`, `lineHeight` and every other field: unchanged.
- **`railExpanded`, `railMoreOpen`**: `railExpanded` is read as the person's choice above 1000px; below it the rail is forced and the stored value is not overwritten. `railMoreOpen` is no longer read (More is a menu).
- **`tabBarPosition`**, `explorerVisible`, `keyHints`, `inactivePaneDim`: still honoured; their controls move to Settings, Advanced.
- **`keybindings`, `keybindings.custom`**: read as today, with the two id renames.
- New UI-only keys through `settings_set`: `agentsPanelPinned`.

## Data the host does not provide

Each is drawn as an absence under the default. A host change for any of them needs its own written plan and an adversarial review, and its task is marked `[REVIEW]`.

1. **A pane's branch when the pane is outside the project** (`TerminalSplit.png`: `shop-api` and `shop-web` side by side). `git_status(path)` exists; whether it answers for a directory outside the project root is unverified and believed refused. Default: call it with the pane's directory and draw nothing on refusal. T042.
2. **Which pane a Thread-less approval belongs to.** `ApprovalRequest` has `cwd` and no pane or session id; a command Tervin classified in a pane has `thread_id: null`. Default: such a request is answered from the waiting slot, Agents and a dialog, never drawn in a guessed pane. Covered by T050; a host field would be a `[REVIEW]` change and is not planned.
3. **An agent's question and its answer options** (`Agents.png`, the Codex row). No question event exists (spec 003). Default: state and "Answer in terminal" only. T064.
4. **Rule editing and the five category switches** (`Settings.png`). `rules_list` reads; nothing saves (spec 006). Default: read-only table, controls not drawn. T088.
5. **Test results per change set** (`Review.png`, `Board.png`: "23 passed, 1 failed"). `TestSummary` is recorded per Block (`BlockSummary.tests`). Whether the last test Block of a Thread can be found through `blocks_query` filtered by agent is unverified (T075). If not, the line is absent.
6. **Agents started outside Tervin, as rows** (`Agents.png`, `aider`). Unverified whether any command lists them (T065). Today "observed" marks a Thread whose runtime cannot be gated. If none are listed, the row kind is not drawn and Settings' sentence about them stays.
7. **MCP server status** (`Wide.png`, the problem row's example). Unverified that the host reports it; the problem row lists only what FR-005 names.
8. **"Sign out" and an account email** (`Settings.png`). No account exists. Decision 13.
9. **"Export CSV" for decisions.** The Ledger has an Export today; its format is unverified (T091). The button is labelled with the format it writes.
10. **"Show 41 more lines" and an agent's steps as nested cards** (`Main.png`). Not possible on decorations; Decision 1, Option B.
11. **A sound when an agent waits**, **a Dock count switch**. `NotificationPrefs` has four switches (`long_command`, `approval`, `thread_end`, `program`) and `dock_badge_set` exists; a separate sound switch is unverified. Settings draws the switches that exist.

## Project Structure

### Documentation (this feature)

```text
specs/048-redesign-shadcn/
├── spec.md
├── plan.md              # this file
├── tasks.md
├── spike.md             # written by T004
├── review-approval.md   # written by T039
├── seen.md              # what was and was not seen in the real window, one section per phase
└── design/              # the owner's pack, read-only
```

### Source Code (repository root)

```text
components.json                     # NEW: shadcn config, aliases into ui/src
package.json, pnpm-lock.yaml        # new pinned dependencies
tsconfig.json, vite.config.ts       # "@/" alias; @tailwindcss/vite
ui/src/design/tailwind.css          # NEW: layer order, Tailwind import, legacy imports
ui/src/design/theme.css             # NEW: design/tervin-theme.css plus --add, --del, --scrim from the screens
ui/src/design/fonts.css             # Inter and JetBrains Mono added; Geist removed in phase 8
ui/src/design/theme.test.ts, tailwind-usage.test.ts   # NEW guard tests
ui/src/design/tervin/               # NEW: StateGlyph, WaitingBlock, ApprovalCard, DiffView (CommandCard is styling in ui/src/terminal)
ui/src/components/ui/               # NEW: stock shadcn components
ui/src/lib/utils.ts                 # NEW: cn()
ui/src/assets/tervin-logo.svg       # NEW: copied from the pack
ui/src/shell/                       # Sidebar.tsx, MoreMenu.tsx, ProblemRow.tsx, Announcements.tsx replace SurfaceRail, TopBar and the chips
ui/src/App.tsx, ui/src/lib/store.ts, ui/src/lib/keymap.ts, ui/src/lib/strings.ts
ui/src/surfaces/{terminal,board,agents,review,history,settings}/   # redrawn; hooks kept
ui/src/surfaces/diagnostics/        # renamed from debug/
ui/src/surfaces/{specs,runs,ledger}/  # components kept, mounted inside Board and History
ui/src/surfaces/overview/           # deleted (untracked today)
ui/src/terminal/blockcards.ts, BlockHeader.tsx   # restyled
ui/src/design/glow/, base.css, themes.ts (chromes)   # deleted in phase 8
crates/tervin-app/tauri.conf.json   # minWidth, backgroundColor
crates/tervin-app/icons/            # regenerated by `pnpm tauri icon`
docs/DESIGN.md, COMPONENTS.md, ACCESSIBILITY.md, INDICATION.md, PERFORMANCE.md, ARCHITECTURE.md
CLAUDE.md, README.md, .warden/, tests/e2e/
```

**Structure Decision**: stock components live where the shadcn CLI writes them (`ui/src/components/ui`), the five custom ones in `ui/src/design/tervin`, and the theme in `ui/src/design`, so `ui/src/design` stays the one place a colour may be written. Surface hooks keep every string and every call; only JSX and class names change.

## Risks

1. **The approval card is a new way to answer a gate.** A chord that answers the wrong request, or an answer given by a key meant for the terminal, runs a risky command. Mitigation: the `approval` context exists only for the request drawn in the focused pane; Return is never bound; a written plan and an adversarial review (T039) before any code; a real-window check.
2. **The stack is unproven here.** shadcn's Base UI variant, Tailwind v4 layers beside 8,350 lines of unlayered CSS, React 19.2 and Vite 8 have not been installed together in this repository. Everything after T004 depends on it, and fallback 4 stops the work.
3. **The design draws data the host does not have** (eleven items above), and the terminal screens assume Option B. Under the defaults `Main.png` cannot be matched: no folded output, no nested agent steps. The owner should see that before phase 3 is called done.

Also: the atomic document commits in phase 2 and phase 8 are large by construction; seven phases of two design systems on one page will show visual seams on surfaces not yet redrawn; about 95 test files change, and a retired test with no successor is how a rule is lost, which is what the inventory above is for.

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Two design systems in the tree for seven phases | The brief requires a running app after every phase and removal last | A single cut-over cannot be reviewed or run in between |
| A ninth phase | 35 undrawn components must leave the old tokens before deletion | Folding them into phase 8 hides a week of work inside "remove" |
