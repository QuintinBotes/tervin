# The goal every spec is judged against

Written by the controller on 2026-11-03 from the owner's two requests of that day.

Tervin becomes the one app the owner works in, and it is "really amazing" rather than adequate:

1. **A correct, fast terminal first.** Nothing below may cost the terminal its invariants
   (`CLAUDE.md` "Load-bearing invariants").
2. **Three equal hosts.** Claude Code, Codex and Muse Code are first-class runtimes behind one
   `AgentRuntime` interface. Every action an agent takes is *gated* by Tervin Rules where the
   host offers a gate (Claude hooks deny/defer; Muse MSP `approval/request`; ACP
   `session/request_permission`; whatever Codex's app-server offers, if it offers one) and
   drawn as *observed* where it does not. No host is privileged in the core.
3. **The factory loop, driven from Tervin.** spec-kit spec → clarify → plan → tasks → GitHub
   issues → Board Tasks → deterministic, explained routing to a host → launch in a worktree or
   container → gates (observed tests, Warden, review-voice, circuit-breaker, Orbit verify,
   Unknot proof) → verdict → merge queue → PR. Every step on the card and in the Ledger with
   the observer named.
4. **The best of the owner's tools, natively.** review-voice, orbit, unknot, forge (ideas),
   warden, claude-plugins (incl. publish-guard), circuit-breaker, utopia, claude-stack each
   contribute their *best* capability as a Tervin experience — the thing a user would lose if
   the tool were only a CLI wrapped in a panel. stint is read-only and unmodified.
5. **The design to the T, no exceptions.** `docs/superpowers/specs/assets/claude-design/
   Tervin.dc.html` is the pixel authority (`Components.dc.html` for components). Every surface,
   panel, control, the launch modal, palette, dock and toasts — and *especially the orchestration
   graph*: its nodes, roles, clusters, flags, edges, Threads/Roles views, timeline scrubber,
   Live/Scrubbed states. Where the product deliberately deviated before, it now moves to the
   design. The one thing that is not a deviation: the *data* drawn in a designed slot is real —
   a designed panel shows the observed state, an absence sentence in the designed layout, or a
   named denominator, never a fabricated "Connected" or a bar nobody can measure. Where the
   design draws a number nothing measures today (frame rate, orphaned panes), the spec says how
   to measure it, not that it is dropped.
6. **The honesty rule and the consent rule are unchanged** (`CLAUDE.md`, `SECURITY.md`,
   `docs/EXTENSIBILITY.md`): no capability claimed unobserved, nothing leaves the machine
   unattached, no `allow` from a hook, no in-process plugins, every tool enters as a process,
   a CLI whose JSON Tervin draws, MCP, or `.tervin/` data.
7. **Specs are buildable.** Each spec's factual premises match the tree *today* (commit
   f4d0a10 plus `.superpowers/sdd/2026-09-19-design-fidelity/`), names the files it touches,
   and has a test a reader could write from it.
