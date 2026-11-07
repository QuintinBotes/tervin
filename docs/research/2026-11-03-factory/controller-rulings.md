# Controller rulings for the rewrite, 2026-11-03

Binding on every writer and verifier. Each is derived from the owner's two requests, the
research under `research/`, and `goal.md`. Where a ruling overturns an earlier owner choice it
says so, and the final report lists it for the owner.

## The design

1. **Pixel authority is the repository copy** of `Tervin.dc.html` at `adfdf4a` (the zip the
   owner sent today is byte-identical). Cite design lines from *that* file; lines quoted in
   `docs/research/2026-09-19-design-parity.md` and the sdd lists are stale after `adfdf4a`.
2. **Computed-but-unbound values are design intent.** The design's script computes the legend,
   viewNote, the "live, 12m 48s so far" readout, Flagged only / Waiting only, Auto-follow and
   the node role/caption/meter text, and the markup never binds them (research/design-graph.md).
   The parity audit saw them rendered in the owner's live editor. Specs build them, cite the
   computing line, and the report records it as a design-file defect for the owner to fix in
   Claude Design (an unbound binding), not as a deviation.
3. **Overturned deliberate deviations, per the owner's "to the T, no exceptions":** the Board
   header's kicker and sub-line go (D:103-106); the Settings nav rail becomes the design's one
   stacked page of ten panels in the design's order; History is one interleaved list with
   Commit rows; a Thread-card click and a graph-node click select in place and open the dock's
   inspector sheet (they leave the surface today); the dock mounts on Board as well as
   Terminal; the Runs rows take the design's vocabulary (a run is a Thread; sealed Runs group
   by thread); every pixel drift in research/design-board-shell.md and design-terminal.md
   moves to the design's number. **Three overturn owner choices older than today and are
   flagged for the owner in the report, but written to the design now**: the five-tab row
   (design has none: D:521 TABS only dispatches chords; CLAUDE.md's "five carry `tab: true`"
   invariant and `shell.dom.test.tsx:263-286` change in the same commit); the rail is the
   design's ten with History and Debug reachable from the palette only (D:505-520; the
   twelve-surface list stays, the rail filter changes); the composer is the design's one 44px
   row with profile, role and isolation in the launch modal (D:256-263, D:414-456; the
   owner chose two rows on 2026-09-19).
4. **Design gaps, not deviations** (the design draws nothing): the New task sheet and the
   dispatch sources (only a toast at D:797 and a Launchpad row at D:1386), the merge queue's
   conflict and failure states, effort anywhere. The owning spec composes these from the
   component sheet and names them as design gaps for the owner to draw; it does not invent a
   new visual vocabulary.
5. **Honest data in the designed slot.** Where the design draws a figure nothing measures, the
   spec names the measurement (frames via `term.onRender` + rAF gaps over a named window;
   orphaned panes from the daemon's List/PaneStatus reply; docker observed through
   `isolation_probe`); where a drawn claim cannot be true, the same row draws the observed
   state or the absence sentence. Percent bars name their denominator in the row's meta.
   The one gradient-at-rest exception stays what 2b ruled: a proportion bar's fill
   (`GRADIENT_AT_REST_SELECTORS`), so D:1357's cost bar is legal.
6. **Rulings still standing** (not overturned by "to the T"): R1 (form A, no synthetic card
   gap), R4, R9 (`turnRunning` is ours), R17 (no collapse: the design's chevron is a control
   the grid cannot honour), R8 (tokens per turn, never an unmeasured rate; the design's six
   `tok/s` slots draw tokens-last-turn with the interval named, and a stall is time since the
   last event of any kind). These are the honesty rule, which goal.md item 5 keeps.

## Hosts

7. **Codex is gated through `codex app-server`** (new spec 027): one app-server child per
   Thread, `approvalPolicy: on-request`, `approvalsReviewer: user`, sandbox on; Rules
   Allow→`accept`, Deny→`decline`, Stop→`cancel`; never `acceptForSession` from a rule;
   `native_permission_bridge` Partial until the first answered request (Claude's pattern).
   `codex exec` stays for headless one-shots and is drawn observed. Every spec that said
   "Codex has no gate" cites 027 instead.
8. **Claude**: Tervin's hook sets `onFailure: "block"` (2.1.295+) so a timed-out hook denies;
   `defer` is used only in `-p` where it is honoured; `can_use_tool` is the runtime's own
   prompt and may answer allow (it runs after every runtime check), and the spec says that is
   why it differs from a hook `allow`. Register the events Tervin can use honestly:
   `WorktreeCreate`/`WorktreeRemove` (Tervin is the one worktree manager), `TaskCompleted`
   (exit 2 is a gate), `PermissionRequest`, `Stop`, `SubagentStart/Stop` (new spec 029).
   A mod on a consumer login can approve what a hook denied: the Ledger row says "denied by
   Tervin; the host may have let a mod overrule it" where `system/init` lists mods.
9. **Muse**: gate mode is `promptUnmatched` (never `denyUnmatched`, which never prompts, and
   never `allowAll`); `permissionProfile` is always set explicitly because the owner's host
   default is `:unrestricted`; approvals have no timeout and park the turn, so Tervin's sheet
   shows "waiting since" with no deadline; `MUSE_NO_AUTO_UPDATE=1` on every launch; the
   launcher self-updates so the schema fingerprint is read at every session start;
   `--trust-workspace` only after the user consented to the workspace's `.agents/`,
   `.muse/hooks.json` and AGENTS.md bytes. The echo provider may not issue tool calls; the
   gate test drives a fake MSP server over a real pipe (a hand-written JSON-RPC peer, the
   testing standard's "real protocol over a real pipe") and the real host behind
   `TERVIN_LIVE_MUSE=1`.
10. **Instruction files (spec 004 US5 is decided)**: Claude Code reads AGENTS.md only when no
    CLAUDE.md exists at or above cwd; Codex and Muse read AGENTS.md (Muse: AGENTS.md, then
    CLAUDE.md, first wins). So `CLAUDE.md` stays canonical and load-bearing (tests read it);
    `AGENTS.md` becomes a short pointer that says to read `CLAUDE.md` and carries only what
    differs per host (Codex and Muse specifics). The untracked find-and-replace AGENTS.md is
    deleted. `instructions.rs` stops reporting AGENTS.md as `Native` for Claude when a
    CLAUDE.md is present.
11. **Hooks across hosts**: one `hooks/hooks.json` in Claude's three-level shape, shell-form
    `command` only (no `args`), quoted `"${CLAUDE_PLUGIN_ROOT}"`, events inside the
    intersection all three accept. A Tervin-authored hook answers `deny` or nothing on Codex
    (`defer`/`ask` make Codex fail the hook and run the tool). Muse's precedence when a root
    Agent Plugins manifest and `.claude-plugin/` coexist is unverified and is the first task
    of spec 004. publish-guard ships no Agent Plugins manifest (it has no skills or MCP); it
    reaches Muse through the claude-compatible import once `args` is gone. unknot has a second
    fatal error ("Agent Definition inventory derivation failed closed") that spec 004 names.

## The factory

12. **Spec-kit facts** (research/speckit.md): tasks.md grammar `- [ ] T### [P]? [US#]? text`,
    ticks `[X]`, dependencies in prose and phase order; no YAML frontmatter; the GitHub skill
    titles issues `T001: text` and dedupes per repo on a bare T-id, which collides across
    features, so Tervin keys on (feature NNN, T-id) and titles `[NNN] T###: text`;
    `specify mcp` parses nothing; spec-kit has a native Muse integration writing the same
    `.agents/skills` Codex reads; `.tervin/specs` does not exist in this repository; Tervin's
    `spec_file.rs` is a different format, so spec 001 adds a second reader and says so.
13. **The Context Bundle gets a format** (new spec 028): bounded (a token ceiling with its
    reason), hashed, with ask-of-next, left-out, who observed each test line (reported vs
    observed), and the refusal attribution vocabulary mapped exactly (`TervinRules | Runtime |
    Unattributed`; Stint's `stint-rules` is foreign, never relabelled).
14. **One Open-question row** (D:1321-1322; its sub "the spec moves to approved" is false and
    is corrected) serves spec-kit `[NEEDS CLARIFICATION]` markers, `/speckit-clarify`, Orbit's
    pending questions, Utopia's review queue and Stint asks; answers land in a decision record
    in `tervin-work` (new spec 032).
15. **Tools enter as experiences** (research/best-of.md is binding on 018-026): Orbit's
    inquisition before launch; review-voice's feedback/explain/policy loop and its place in the
    merge queue; Unknot's provenance graph joined to `blast.rs` and the approval sheet; Warden
    coverage as the traceability test hop with one shared test-key derivation; the coordinator
    shows its pattern sentence and tool sets before launch; Utopia's at/as_of in spec
    authoring; the stack's verify-every-finding rule; circuit-breaker's slot, Block join and
    per-worktree state file.
16. **Utopia local** (spec 024): the sidecar is the answer: Tervin builds or is pointed at a
    `utopia-server` binary, launches it like the daemon with an explicit `UTOPIA_DATABASE_URL`,
    `UTOPIA_DATA_DIR` under Tervin's data dir, loopback bind, and a Homebrew `postgresql@17`
    + pgvector it never installs unasked; PG17 compatibility is an acceptance test (99
    migrations on PG17). In-process is refused (266 crates, MSRV 1.85, outbound HTTP the gate
    cannot see). Docker stays supported as "already running". See
    research/utopia-build-facts.md.

## Writing rules

17. No em-dashes anywhere in a spec (the repository's 2026-09 sweep). Use a comma, colon or a
    full stop.
18. No absolute paths under the home directory in a spec (they are published to GitHub and
    publish-guard refuses the username). Write `~/Projects/<repo>` or repository-relative.
19. Keep spec-kit's template skeleton: title line, Feature Branch/Created/Status/Input, then
    `## Context` (facts, each with a path:line or design line), `## Design authority` (the
    design lines this spec draws, and what each slot shows when empty), `## User Scenarios &
    Testing` (P1 first, each with an Independent Test and Given/When/Then), `## Requirements`
    (FR-/Key Entities), `## Success Criteria` (SC-), `## Assumptions`, `## Changes outside this
    repository` (if any), `## Decisions for the owner` (only real decisions; none is fine).
    Mark a decision `[NEEDS CLARIFICATION: ...]` inline where it blocks a requirement.
20. Every factual sentence is true of the tree at `f4d0a10` today; the premises reports list
    what was wrong. A spec that cannot be built from its own text and the files it names is
    not done.
