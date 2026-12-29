## Review of `f896f1d3`

The shared deny matcher and the lock protecting the final decision are sound for an existing request with a stable location. I found two paths where project scope gives the wrong answer, a race in the engine API, and several problems with how callers report the result.

### P1

**1. PRE-EXISTING — Project checks can execute despite a repository deny.**

`crates/tervin-app/src/gates.rs:563–573`, `crates/rules-engine/src/policy.rs:461–465`

Take a repository `/repos/app` and its Task worktree `/worktrees/t1`. Hold the configured check `rm -rf build`. While it waits, load a project rule denying `rm` under `/repos/app`, then approve the check.

`gates::allowed` supplies `worktree_root` and `project_root` but leaves `ground.repository` empty. Consequently `Stands::at` produces `Mapped::No`. The checkout is outside `/repos/app`, so the deny does not match. The check receives `Approved` and executes at `gates.rs:526`.

A fresh check has the same defect. An agent in that worktree gets the repository mapping and meets the deny.

**Fix:** Supply the repository root when constructing the check's context and discover both sets of project rules before its initial evaluation. Cover ordinary Task checks and merge-queue checks.

**2. PRE-EXISTING — A workflow can run in a different project from the one approved.**

`ui/src/lib/steprunner.ts:1066–1075,919–924`, `ui/src/components/TerminalPane.tsx:2652–2657`, `crates/tervin-app/src/commands.rs:2121–2128`

Hold `rm -rf build` in project A. While it waits, change the same shell's directory to project B through another client attached to the shell. B has an active project deny for `rm`. Approve the request.

The recheck correctly evaluates A. The runner checks only whether the pane remains observable, then submits the line in B. The host write does not validate the approved directory or host.

This is outside the plan's chosen decision boundary, but it defeats the protection at execution. The control socket already performs a stronger location check.

### P2

**3. INTRODUCED — Approving a remote request discovers local project rules.**

`crates/tervin-app/src/commands.rs:4367–4374,5053–5057`, `crates/tervin-app/src/project_rules.rs:393–424`

An SSH pane reports host `buildbox` and cwd `/work/app`. The Mac also has `/work/app/.tervin/policy.yaml`, containing a deny for `sudo`, which Tervin has never loaded.

A new remote `sudo` request skips local project discovery and waits. Approving it calls `project_rules::meet` unconditionally, loads the Mac's file, and refuses the remote command. It also installs that local policy in the engine.

The underlying matcher already permits loaded local restrictions to affect identically named remote paths. That part is **PRE-EXISTING**. Discovering them on approval is new.

**Fix:** Preserve the host when deciding whether to call `meet`, using the same placement rules as initial evaluation.

**4. INTRODUCED — `take` can approve a request it never checked.**

`crates/rules-engine/src/policy.rs:1515–1517,1636–1650,1657–1673`

A concrete engine-level interleaving:

1. `evaluate_waiting` hands its callback the ID of a held `rm -rf build` request.
2. The callback makes the ID available to another thread. A deny for `rm` comes into force.
3. That thread calls `resolve_held`. Its first pending lookup misses because insertion has not happened yet.
4. Evaluation inserts the request before the resolver acquires `pending.write()`.

`asked` is `None`, so no rules guard is acquired. The final `pending.remove` succeeds and returns an approval.

I found no shipped UI path exposing the generated ID that early. The public engine API nevertheless permits this interleaving. The analogous missing-request fallthrough in `resolve_request`, which could skip Touch ID if an ID were available early, is **PRE-EXISTING**.

**Fix:** Return `Unknown` immediately when an approval's initial lookup misses, at both layers.

**5. INTRODUCED — Rule refusals lose their Ledger attribution.**

`crates/tervin-app/src/commands.rs:5258–5267`, `crates/tervin-app/src/state.rs:4718–4746,4962–4972,5163–5167`, `crates/tervin-app/src/ledger.rs:396–400,420–438`

Hold an ACP command, add a matching deny, and approve. The agent is refused and the audit row correctly names Tervin and the rule. ACP reports `Delivery::Stopped`.

The resolver discarded the audit ID by converting the recording result to `bool`. The arbiter's `denied` cell therefore remains empty. The resulting refusal Run has no audit link, so History cannot show who refused it or why.

For adapters without delivery reporting, including Codex and Muse, this held-answer branch produces no refusal Run at all. An immediate rule denial does.

The existing distinction for a person's denial predates this change. Applying it to a rule's refusal is new.

**6. INTRODUCED — The sidecar says the person declined an approval and omits the refusal Run.**

`crates/tervin-app/src/sidecar.rs:841–853,967–969`

Use the existing `bin/marker.sh` sidecar fixture, hold it with an ask rule, add a matching deny, and approve.

The process correctly stays stopped. Its status says **“You declined it”** followed by the rule's explanation, although the person approved. The held branch also omits the `seal(... Refused, EnforcedDeny)` performed for an immediate rule denial.

Carry the refusal's provenance through `HeldAnswer` so callers can distinguish these cases.

### Other findings

- **INTRODUCED — P3.** A sheet answering in another workspace window drops the rule notice at `commands.rs:4972`. The originating runner stops safely but reports only the generic denial at `steprunner.ts:1077–1081`.
- **INTRODUCED — P3.** The documentation overstates the fingerprint guarantee at `docs/AGENTS.md:1113–1115`. A deny arriving during a prompt correctly stops approval, but the fingerprint has already been requested.
- **PRE-EXISTING — Scope limitation.** `project_rules.rs:398–418` skips roots already represented in the engine. Editing an existing policy file does not itself put the revised deny in force. A file first written during Touch ID also needs another discovery or reload. The final check covers rules actually installed by then.

### What holds

- **Matching.** Both evaluations use `denying`, including enabled status, first-match order, command versus control semantics, canonical placement and linked worktree mapping. Actor and host are retained, although neither independently filters deny patterns. Once-only restrictions remain enforced.
- **Ordering.** For an existing request, the rules read guard covers matching and removal. An installed deny cannot slip between those operations. I found no production approval route deliberately bypassing `resolve_held`.
- **Locks.** I found no unbounded lock cycle among rules, pending, grants, editing, recorder and holds. The preliminary pending read ends before acquiring rules. `meet_rules` queues its audit under the rules write guard without taking `editing`. Recorder shutdown introduces a bounded wait. One contention concern remains because pattern matching now runs under the global pending write guard.
- **Touch ID.** A matching pre-check consumes the request and carries the denial forward. Removing the rule afterwards cannot convert it into an unconfirmed approval. A rule installed during confirmation is checked again. Explicit denials and edits retain their previous semantics.
- **Delivery.** The audit actor, detail, watch event and returned `denied`, null command/origin, `recorded`, `reason` and `notice` fields are correct. The sheet displays the notice. Checks and socket waiters stop on denial. Current banners and menu-bar items offer denial and navigation only. The control socket's `answer` verb also refuses affirmative outcomes.

### Tests and verification

The added tests cover the principal sequential cases, including a deny arriving during Touch ID. They do not establish the full concurrency or caller claims.

- **INTRODUCED — Test gap.** `policy.rs:3141–3155` checks whether insertion finished before resolution began. It cannot detect a gap between matching and removal. The scope test also never supplies an allow rule or exercises worktree mapping.
- **PRE-EXISTING — Test defect.** `tests/factory_loop.rs:125–132` constructs `HeldAnswer` from the requested outcome and discards the actual engine result. It would release a check as approved even if the engine denied it.

Lint and typecheck passed. The focused Settings and step-runner suites passed all 65 tests. The full UI run had 6,861 passing, 123 failing and 33 skipped, including sandbox permission and timezone failures. Cargo could not acquire its build lock in the read-only sandbox, and the escalation request was rejected. Rust findings are therefore based on source and interleaving analysis. I reviewed the specified commit and checked subsequent worktree differences. No files were changed.

**NO-GO**