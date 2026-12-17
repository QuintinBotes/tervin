# Review of the built diff (gpt-6.3-astra, read-only, one round)

Base e7888755, commits c7b592e5 (#719), 19168a50 (#720), 1566c794 (#721).

## Findings

**P1 — #720 misses changes to the runtime's effective sandbox.**  
*Pre-existing, incompletely addressed by this diff.*  
`ui/src/components/LaunchModal.tsx:181–184`, `crates/tervin-app/src/work.rs:5047–5061,6256`, `crates/agent-runtime/src/codex/app_server.rs:480–490`

Consider two previews with the same Codex profile ID, an `as_rules` Role with all six tool kinds, and Worktree isolation. The profile's configured permission mode changes from `read-only` to `workspace-write` between previews.

The runtime uses the new mode, but `LaunchProfile` does not expose it and the new comparison cannot detect it. Launch remains enabled. The host should expose the effective sandbox as part of the reviewed launch settings.

**P1 — #720 misses changes to container mounts within the same isolation tier.**  
*Pre-existing, incompletely addressed by this diff.*  
`ui/src/components/LaunchModal.tsx:181–184`, `crates/tervin-app/src/work.rs:4888–4900,5882–5897`

Consider consecutive Container previews where an extra `/data` mount changes from read-only to read-write. The tier, Role, prompt, tools and both compared notes remain identical.

The refreshed preview contains different mount permissions, but Launch remains enabled. Compare the effective mount configuration too. Use structured mount data that excludes the freshly generated worktree identifier, which legitimately changes between previews.

**P2 — An unrelated field edit clears an outstanding restrictions review.**  
*Introduced for restrictions by this diff, following an existing pattern for prompts and tools.*  
`ui/src/components/LaunchModal.tsx:183,210–217,337`

A refresh changes Reviewer from `plan` to `as_rules`. Launch correctly becomes disabled. The person edits the Branch field before pressing **Read the new restrictions**. `change()` clears `termsChanged`, and the next preview has a different draft key, so the comparison does not restore the hold.

Keep an outstanding review until it is acknowledged or the relevant restrictions return to the previously reviewed values.

**P3 — The permission-only regression test changes two inputs.**  
*Introduced by this diff.*  
`ui/src/components/launchmodal.dom.test.tsx:544–552`

The test changes both `permission` and `permission_note`. Removing the actual permission comparison would still leave this test passing. Add a case with `plan` → `ask` and an identical permission note, or both notes null.

## Other issue checks

**#719 — The reported argv case is fixed.** `["rg", "needle", "my dir"]` becomes `rg needle 'my dir'` through `shell_words::join`, reaches the arbiter as `execute`, and is classified as Shell. Mixed-type arrays and objects receive an invalid-parameters response. The existing distinction between human-only answers and policy answers is preserved.

Relevant code is at `crates/agent-runtime/src/acp/mod.rs:2110–2131,2209–2227` and `crates/tervin-app/src/state.rs:3386–3389,3973–3976,4074`.

One contract detail worth making explicit is that `command: null` continues to mean no command at `acp/mod.rs:2111`. That behavior predates the diff.

**#721 — Keeping the behavior is justified.** Both tools remain unclassified by Claude's tool-kind mapping (`crates/agent-runtime/src/claude/mod.rs:64–93`). A narrower Role refuses unclassified calls before Rules run (`crates/tervin-app/src/state.rs:3756–3788,4273–4287`).

Both names appearing in `CLAUDE_TOOLS_THAT_READ` is consistent with that behavior. That list belongs to the separate permission-level evaluation. Claude's native plan mode is passed independently through `--permission-mode` (`claude/mod.rs:674–679`), and `ExitPlanMode` represents a request to leave it (`claude/normalize.rs:1334–1345`). The editor note accurately describes the existing restriction. The plan-mode rationale applies specifically to `ExitPlanMode`.

## Verification

Reviewed all three commits against `e7888755` through `1566c794`. `git diff --check` passed. This was a read-only static review. I did not run the Rust or React test suites.

**NO-GO** — #719 and #721 look sound, but #720 does not yet satisfy the requirement to hold Launch for every widening of the effective sandbox.
## What was done

- P1 profile permission mode: `LaunchProfile.permission_mode` is sent, drawn on the runtime line, and compared across a refresh.
- P1 mounts: the mounts and the isolation detail are compared, with the worktree's per-preview id taken out.
- P2 an edit cleared the hold: an edit no longer clears it; only "Read the new restrictions" does.
- P3 the level-only test: added with identical notes (plan to ask). It passed before the fix too: the level was already compared, so it guards rather than reproduces.
