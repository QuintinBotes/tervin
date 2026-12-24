# fix-security-15: Codex review (gpt-6.3-astra), of the built diff at 6ac2e8a4

**NO-GO.** #653 looks correct. #625 and #626 have remaining policy correctness issues, including regressions introduced by this change.

## Findings

### P1 — Registration can leave a permission request without either worktree entry

**Introduced by #625.** [state.rs:1759](crates/tervin-app/src/state.rs#L1759), [commands.rs:6662](crates/tervin-app/src/commands.rs#L6662)

`ground_for` reads the two maps independently. Inserting into `worktrees` before removing from `placing` is insufficient because this interleaving is possible.

1. The arbiter reads `worktrees` and finds nothing.
2. Registration inserts the worktree and removes its `placing` entry.
3. The arbiter reads `placing` and finds nothing.

A concrete input is an ACP permission request for `pwd`, denied by an uncommitted repository policy, sent alongside the successful `session/new` response. ACP handles requests in separate Tokio tasks, so registration can overlap the lookup. Without repository ground, the classifier allows `pwd`.

The underlying missing-policy behavior predates the change. The two-map handover introduces this particular race. Hold the `worktrees` read guard through the fallback lookup, or use one registry with a registration state.

### P1 — Window evaluation can apply a local repository allow to a remote pane

**Introduced by #626 for worktree-scoped allows.** [commands.rs:3528](crates/tervin-app/src/commands.rs#L3528), [steprunner.ts:1003](ui/src/lib/steprunner.ts#L1003), [TerminalPane.tsx:5395](ui/src/components/TerminalPane.tsx#L5395)

The window supplies a cwd without a host. Both action constructors assume `local`. The terminal deliberately ignores remote cwd updates, leaving the previous local directory in the store.

Consider a registered worktree whose repository has an approved exact allow for `rm -rf build`, as in the existing policy tests. A pane starts there and connects to an SSH host with working shell integration. A workflow step submitted there can now inherit the local repository's allow.

Previously the worktree did not supply that repository allow. The stale cwd and missing host already existed.

Use the backend pane's actual host and cwd for evaluation, following `ctl::submit_context`, and verify them again before submission. The same issue affects successive workflow steps that change directory.

### P1 — Mapping to the repository drops checkout-local restrictions

**Introduced by #626 on the window route and #625 during launch.** [project_rules.rs:372](crates/tervin-app/src/project_rules.rs#L372), [project_rules.rs:403](crates/tervin-app/src/project_rules.rs#L403)

`meet` discovers policies from one location. Once a repository mapping exists, it walks the mapped repository location exclusively.

Consider a registered worktree containing a nested checkout `vendor`, with its own `.tervin/policy.yaml` denying `pwd`. The original repository has no corresponding policy. Assuming that nested policy has not previously been loaded, a window trigger in `vendor` previously discovered the deny. With this change, it can receive an allow.

The same applies to a restrictive policy present only in the worktree's checked-out revision. The engine can enforce both locations through `speaks_at`, but discovery must load both sets of restrictions.

This behavior already existed for registered agents and ctl. The change extends it to additional routes.

### P1 — Board placement uses the preview path instead of the validated checkout

**Existing gap incompletely fixed by #625.** [work.rs:5874](crates/tervin-app/src/work.rs#L5874), [work.rs:6607](crates/tervin-app/src/work.rs#L6607)

`attempt_launch` obtains and canonicalizes the actual worktree. The new closure reconstructs another `ThreadWorktree` from `prepared.view.worktree`.

For example, with Tervin's worktrees directory symlinked to another volume, the launch cwd is canonical while the provisional root uses the symlink spelling. `project_rules::place_of` fails its `strip_prefix`. An early `pwd` request misses an uncommitted repository deny if that repository's policy has not already been loaded.

Pass the validated worktree into the launch closure and reuse it for registration.

### P3 — Provisional placement cleanup is cancellation-sensitive

**Introduced by #625.** [commands.rs:6529](crates/tervin-app/src/commands.rs#L6529), [commands.rs:7021](crates/tervin-app/src/commands.rs#L7021)

The explicit error paths clean up `placing`, but dropping a launch future during an await does not. A scoped cleanup guard would make ownership clearer and cover cancellation.

I found no ordinary production path where such a leftover entry demonstrably changes a later decision, so I would keep this P3.

## Other checks

- **#653 passes review.** Both held-line checks and both held-key checks compare the original host and cwd. Window-only acts appropriately retain their separate checks.
- **Launch coverage.** Composer, handoff, Board and explicit resume reach the changed paths. I found no additional production adapter launch route requiring provisional registration.
- **Confinement.** The new map does not widen filesystem confinement.
- **Normal cleanup.** Explicit launch failures, resume-mode refusals and successful registration remove provisional entries.
- **Actor semantics.** `ground_at` does not turn a person or trigger into an agent or give them a Thread-scoped grant. Correctly placed local repository rules and workspace grants are consistent with the existing engine design.

The added tests cover the principal reported examples. They do not cover concurrent registration, canonical-path disagreement, checkout-local restrictions or remote window evaluation. This was a read-only source review. I did not run the Rust tests.

**NO-GO**

## What was done

- P1 race between `worktrees` and `placing` (introduced): fixed. `ground_for` reads both under the `worktrees` read guard, and registration inserts into `worktrees` before it removes from `placing`. No deterministic test: the window is between two lock acquisitions.
- P1 remote pane through the window (not fixed, read as pre-existing): the window's `rules_evaluate` carries no host and a stale cwd for a pane that ssh'd away; a pane at the repository's own root already meets that repository's approved allows the same way. #626 asks that a worktree line stand where its repository does, and this is that behaviour on top of the existing hostless window evaluation. To file: pass the pane's host to `rules_evaluate` (input: a worktree or repository pane that ssh's to a host with shell integration, then a workflow step whose line the repository's approved allow covers; expected: the allow does not speak).
- P1 checkout-local restrictions dropped by the mapping: fixed. `project_rules::meet` walks the checkout's own place as well as the mapped repository place. Test `a_checkout_inside_a_worktree_keeps_its_own_denies` (failed before).
- P1 board placement spelling: fixed where it bites, in `meet`'s mapping, which now canonicalises the worktree root as the engine does (this also covered a registered worktree named through a link). Test `a_worktree_named_through_a_link_meets_its_repositorys_rules` (failed before).
- P3 cancellation leaves a `placing` entry: not fixed; the reviewer found no path where a leftover changes a later decision (the key is a fresh Thread id).
