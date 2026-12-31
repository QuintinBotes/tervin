# Muse as an agent in the app (#98)

What blocked it was a live run, now done: `specs/003-muse-runtime/research.md` R12. This plan builds
T012, T024 and T045 of spec 003 and closes T002 and T020.

## What changes

1. **T012, registration.** `RuntimeRegistry::with_forms` registers
   `MuseRuntime::new().with_gating_profile(":ask-me")` with the arbiter, after Codex. The id is a
   constant beside the adapter, whose comment says what was seen: one refused shell command, on 1.5.5.
   Bound to it: `FAMILIES`, `AGENT_NAMES`, the probe count, the offered profile, and every sentence that
   said Muse is not registered.
2. **What registration switches on, and must not.** Until now a Muse profile was refused everywhere
   because no adapter answered to it. Three doors open with it:
   - *A container.* The Muse adapter does not remove the container its docker client starts, and no
     Muse was seen asking from inside one. `container_hold` refuses it, as it does Claude Code.
   - *A host.* There the CLI's own prompts are the only gate, and Muse's default profile lets an AI
     answer them. The preview refuses it.
   - *Another program named `muse`.* The offer to add a profile is made only where discovery read Muse
     Code's own version line.
3. **The bridge.** It starts Partial and rises for one session, on a decision Muse credits to Tervin's
   own command. That is unchanged. The drift that keeps it Partial now reads the version as well as the
   schema, because the profile was seen to ask on 1.5.5 only.
4. **T023's button**, "Read Muse's models", on the Meta row in Settings, with FR-005's sentence beside
   it, so a Thread's launch has a model to offer. No new command: `runtime_read_models` exists. (This
   point first said the button also makes a Muse Task launchable. It does not: the Board refuses a
   runtime whose termination was not observed, and that refusal stays. See the review.)
5. **T024.** `input_tokens` is `inputTokens` minus `cachedTokens`, only where the host's own
   `promptTokens` equals `inputTokens`, which is what R12 recorded, and no cache write is reported.
   Anything else stays absent.
6. **T045.** No judge settled first in the one request seen. The panel says that, and that the judge
   still can.
7. **Project trust.** T029 to T031 are not in this change. `--trust-workspace` stays refused, and the
   Thread panel and `docs/AGENTS.md` say that a project's own skills, rules, hooks and MCP servers are not
   loaded, and why.

## What does not change

The rules engine, the audit, the answer mapping, the IPC command list, any SQLite schema. T037 to T040,
T043 and T044 stay open. Nothing here starts a real Muse.

## Checks

`cargo test -p agent-runtime` for Muse, the registry, profiles, isolation and models; `tervin-app`'s
`capability_surface`, `task_launch` and lib tests; the Settings and consistency tests in vitest; lint,
typecheck, clippy on both crates. One read-only Codex review of the diff, in `review-round1.md`.
