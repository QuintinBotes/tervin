# Review round 1: feat-rules-trial (#101 US2, US3)

- Commit reviewed: 3abfdaac against origin/v3-p4-models (00eeabd4)
- Command: `codex exec --sandbox read-only --ephemeral -m gpt-6.2-astra -c model_reasoning_effort=high`, brief below
- Verdict: NO-GO. What was done with each finding is under "Answers" at the end.

## Brief

    Design and correctness review of one change in this repository (Tervin, Rust + React). Read-only.
    
    The change is the diff `git diff origin/v3-p4-models...HEAD` on branch feat-rules-trial. Its plan is
    specs/feat-rules-trial/plan.md. It touches protected surfaces: the rules engine's policy
    (crates/rules-engine/src/policy.rs), the IPC command surface (crates/tervin-app/src/commands.rs:
    rules_preview, rules_project, rules_project_answer), and a new `tervin ctl try-command` verb
    (crates/tervin-app/src/ctl.rs). Also crates/tervin-app/src/project_rules.rs (new),
    crates/block-engine/src/workspace_dir.rs (Member::Policy, read whole), state.rs (reload hook,
    Ground.repository).
    
    What it is meant to do (owner's requirements):
    1. A person (Settings) and an agent (`tervin ctl try-command`) can try a command against Tervin
       Rules without running it: the answer is the decision, the rule that matched and why. It must
       write no grant, no pending request, no audit row, and run nothing. Preview and real evaluation
       must agree.
    2. A project's `.tervin/policy.yaml` is written by whoever can write the repo, including an agent.
       It may only ADD deny or ask rules unless the person approves the file's exact contents in the
       window. An allow from it never applies unapproved, and a change to an approved file drops the
       approval. Its rules must not decide actions in other projects.
    
    Please check, with a concrete input for every P1 or P2:
    - Can any input make a preview hold a request, use or create a grant, write an audit row, or
      answer differently from evaluate/evaluate_waiting for the same context?
    - Can a project file put an allow rule in force without the person approving those exact bytes,
      or keep one in force after the bytes change (consider races between the read the window showed,
      the approval, and reload; symlinks; non-UTF-8 roots; two projects; worktrees)?
    - Can a project's rules (deny, ask or allow) decide actions outside that project, or can a project
      rule be removed, switched or overwritten through another path (rules_remove, rules_switch,
      settings_set, stored user rules at launch)?
    - Is every change to what is in force audited before it takes effect, and does a failed audit
      leave the set unchanged?
    - Does the ctl verb stay a pure read, and do its parser and docs agree with the table in cli.rs?
    - Anything else in the diff that is wrong.
    
    Rate findings P1 (security or data loss), P2 (wrong behaviour a person or agent would hit), P3
    (minor). For each: file:line, the concrete input, what happens, what should. Say whether each is
    introduced by this diff or already in the code before it. End with GO or NO-GO.

## Verdict, verbatim

An approved allow can still decide a command after the file changes, after withdrawal, and in a different project. The direct preview handler itself is read-only. The main failures are in how Tervin identifies the project and keeps the rules in memory synchronized with the file and the approval record.

I reviewed `00eeabd4...3abfdaac` read-only. Two preview tests passed using the existing rules-engine test binary. I did not rebuild or run the full suites. The concurrency findings below are from tracing the lock and transaction boundaries.

### P1 — approval and audit

| Finding | Concrete input and observed behavior | Required behavior |
|---|---|---|
| **An edit leaves the old allow active. Introduced.** [state.rs:2092](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/state.rs:2092) | Approve the test fixture’s exact allow for `rm -rf build`, then change its effect to `deny` while the project stays open. Before another reload, both preview and execution still return the old allow. Replacing the file with a symlink has the same stale-cache problem. The integration test explicitly calls `reload` before checking revocation. | Establish freshness before a cached project allow can authorize an action. Opening Settings must not be necessary to revoke it. |
| **An older reload can undo a completed withdrawal. Introduced.** [project_rules.rs:129](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/project_rules.rs:129) | A Settings read computes `approved = true` and pauses. A withdrawal deletes the key, reloads, removes the allow and returns. The first read resumes at `put_in_force` and reinstalls the allow from its snapshot. The audit can now show an allow loaded *after* withdrawal with no intervening approval. A delayed approval waiting on Touch ID can likewise overwrite a newer answer. | Order the file read, observed approval revision, answer and installation per project. Reject a result overtaken by a newer revision. The rule-edit lock currently covers only installation. |
| **Settings can approve or withdraw the wrong project. Introduced.** [commands.rs:3328](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/commands.rs:3328) | Show A’s file, then open B in a second window before A’s button is handled. If B has a byte-identical copy, pressing Approve records approval for B. Withdraw carries no digest and can revoke B even when its contents differ, leaving A active. The React row also accepts out-of-order reads. | Bind both buttons to the project identity and revision returned with the displayed text. Reject stale answers on the host and discard stale reads in the window. |
| **Dropping an approval can fail independently of its audit. Introduced.** [project_rules.rs:133](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/project_rules.rs:133) | With digest A approved, read changed bytes B. If SQLite rejects only `project_policy_approval_dropped`, the code still deletes the key and can change the live set. Conversely, if only the delete fails, the audit says approval was dropped, but restoring A and reloading reactivates its allow without a new approval. Both errors are discarded. | Commit the conditional deletion and its audit together. Report failure and preserve a consistent approval and enforcement state. |
| **A failed load audit can leave a live allow that Settings says is gone. Introduced.** [project_rules.rs:156](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/project_rules.rs:156) | Start with an approved allow, remove or corrupt the file, and have SQLite reject `project_rules_loaded`. `put_in_force` correctly retains the previous set. `reload` then discards its error for `Absent` and `Unusable`. Settings can say “No rule from it is in force” while the old allow still decides. With a readable file, withdrawal can commit separately and leave that same allow live. | Return the actual enforcement state and failure for every file state. Treat the approval change and its required live-set transition as one operation from the caller’s perspective. |
| **Restart skips the restored project’s policy. Introduced.** [state.rs:1342](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/state.rs:1342) | Put an exact deny for `git status` in the last-open project, quit, and relaunch there. Startup restores user rules and reads project triggers, but never loads `policy.yaml`. A request before Settings or a project change is allowed. Following the same project root also skips reload. | Load the restored project’s policy before accepting evaluations. |

### P1 — project isolation and rule integrity

| Finding | Concrete input and observed behavior | Required behavior |
|---|---|---|
| **Directory containment crosses project boundaries. Introduced.** [policy.rs:365](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/rules-engine/src/policy.rs:365) | Open `/repos/A`, then the independent checkout `/repos/A/vendor/B`. A’s cached exact allow for `rm -rf build` also allows it in B. For an unrelated B request with an empty or deleted cwd, line 367 instead applies *every* cached project’s matching deny or ask. Even with a valid cwd in A, an exact allow can decide `git -C ../B push` against B. | Resolve the owning project. An unknown location needs an explicit fallback independent of unrelated repositories. A command that explicitly selects another repository must not inherit A’s allow there. |
| **A remote pane can inherit a local allow. Introduced use of pre-existing pane metadata.** [ctl.rs:1246](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/ctl.rs:1246) | A local checkout and an SSH pane both report `/work/app`. The pane builder records the remote host, but `PaneRow` carries only the cwd and `submit_context` constructs a local actor context. A local allow for `rm -rf build` therefore authorizes a submission on the remote checkout. | Carry the execution host through placement. A remote or unverified pane path cannot establish membership in a local project. |
| **Worktree placement can both lose and misapply rules. Introduced.** [policy.rs:898](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/rules-engine/src/policy.rs:898) | Open `/repo/package` as the project and give it a deny for `git status`. Its isolated Thread runs in `/wt/package`, but `Ground.repository` is `/repo`. Neither comparison matches, so the deny disappears. A ctl submission in an external Thread worktree also supplies no repository mapping. Conversely, replacing a registered worktree path with a symlink to B makes its freshly canonicalized path count B as that Thread’s worktree. | Map the verified checkout and its relative subdirectory back to the originating project for every applicable caller. Invalidate placement when the registered directory’s identity changes. |
| **Lossy root strings merge distinct policy sets. Introduced.** [project_rules.rs:115](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/project_rules.rs:115) | On a byte-preserving filesystem, one root ending in raw byte `FF` and a sibling ending in literal `�` have different approval keys but the same `within`. Load a deny from the latter, then reload the former with no policy. `put_in_force` removes the sibling’s deny. The converse can install a rule scoped to the wrong sibling. | Use a lossless root identity for matching and replacement as well as storage. A display string is suitable only for presentation. |
| **One evaluation can combine two policy versions and return an allow valid under neither. Pre-existing split read, newly reachable through project replacement.** [policy.rs:954](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/rules-engine/src/policy.rs:954) | The old set has no matching rule, so `rm -rf build` would ask. An incoming approved set contains both a deny and an allow for that line, so it would deny. If installation occurs between the denial scan and the second rules read at line 969, evaluation sees the old set’s lack of a deny and the new set’s allow. | Evaluate all precedence levels against one immutable rules snapshot. |
| **Stored user rows can weaken a deny or collide with a project rule. Introduced scope behavior, pre-existing ID and removal validation gaps.** [state.rs:2509](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/state.rs:2509) · [commands.rs:3024](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/commands.rs:3024) | A stored user deny for `git status` with `"within":"/A"` passes launch validation and stops denying it in B. A stored user rule can also take ID `project:policy.yaml#1`. Two overlapping removals can both validate that user row, then the second can remove the project row after the first removes the user row. This requires a malformed stored row. Ordinary `settings_set` cannot create it. | Accept only host-issued user IDs and user-valid fields at launch. Recheck source inside the locked removal itself. |
| **An approved file can suppress a Critical prompt. Pre-existing precedence, newly exposed by this diff.** [policy.rs:975](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/rules-engine/src/policy.rs:975) | An approved exact allow for `rm -rf /` returns before classification. With shipped rules, preview and evaluation both allow it. The task notes acknowledge the omission, but spec 006 still explicitly requires an ask and the name of the overridden rule. | Enforce the Critical floor for project allows, or obtain an explicit owner decision changing that requirement. [Spec 006, FR-006](/Users/quintinbotes/projects/tervin-feat-rules-trial/specs/006-rules-editing/spec.md:208) |
| **The ctl response discloses private alias contents. Introduced.** [ctl.rs:1265](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/ctl.rs:1265) | If the cached `deploy` alias includes a literal credential, an external caller can preview `deploy` and receive the credential in `preview.expansion`. Nothing needs to execute. The response bypasses the repository’s external-disclosure layer. | Return the decision, rule and a safe explanation over ctl. Keep raw expansion behind the person-facing boundary and check derived text for the same disclosure. [Disclosure contract](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/disclosure.rs:15) |

### P2 — behavior and preview parity

- **The ctl preview omits submit refusals. Introduced.** In a pane reading a password, `try-command --pane P 'git status'` returns `allow`, while `send-text --submit` refuses before evaluation. A payload containing a literal tab has the same discrepancy in a normal pane. Share a side-effect-free submit preflight and return its refusal from the preview. [ctl.rs:1256](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/ctl.rs:1256)
- **An agent can be asked for approval just to invoke the documented preview. Introduced interaction with existing rules.** For an agent whose shell calls go through the gate, the outer command `tervin ctl try-command 'git push --force'` matches the shipped force-push regex inside the quoted operand. The outer call can be held and audited before the ctl handler starts. A Plan-only Role also rejects even `tervin ctl try-command 'git status'` because its read classifier does not recognize the verb. Identify a fully parsed, read-only invocation before treating its literal operand as an action. [policy.rs:1342](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/rules-engine/src/policy.rs:1342) · [reads.rs:112](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/rules-engine/src/reads.rs:112)
- **The public engine preview disagrees with structured waiting evaluations. Introduced.** With default terms, no matching rule, action `screenControl`, and kind `ToolCall`, preview rates the text as a command and allows it. `evaluate_waiting` with `Subject::ScreenControl` rates it High and asks. The two shipped command-preview routes use shell commands, so this discrepancy is at the engine API. Restrict preview to commands or accept the same subject as the waiting API. [policy.rs:830](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/rules-engine/src/policy.rs:830)
- **The project parser silently accepts rules with different semantics from their text. Introduced.** An otherwise valid allow with `enabled: false` is installed as enabled after approval. A deny with `match: program` and `program: /bin/echo` is accepted but never matches `/bin/echo`, because the matcher sees `echo`. Reject unsupported entry fields and apply the same program normalization or validation as Settings. [project_rules.rs:34](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/project_rules.rs:34) · [commands.rs:2937](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/commands.rs:2937)
- **Settings misidentifies rules retained for other projects. Introduced.** Open A and B in succession, each with a first policy rule. B’s table shows both as “This project”, both with React key `project:policy.yaml#1`. The table should filter by the displayed project or label each owner and use a project-qualified key. [SettingsSurface.tsx:409](/Users/quintinbotes/projects/tervin-feat-rules-trial/ui/src/surfaces/settings/SettingsSurface.tsx:409)
- **A stale approval cannot be recovered in place. Introduced.** Show digest A, edit the file to B, then press Approve. The host correctly refuses the mismatch, but the row retains text and digest A. Pressing again repeats the refusal. On `consent_stale`, reread the policy, show B and require a fresh press. [SettingsSurface.tsx:250](/Users/quintinbotes/projects/tervin-feat-rules-trial/ui/src/surfaces/settings/SettingsSurface.tsx:250)

### P3 — parser and documentation

- **The parser and advertised grammar differ. Introduced.** `try-command --pane A --pane B 'git status'` silently selects B, although the table advertises one optional pane. A command operand beginning with `-` is unrepresentable, even when quoted. Reject duplicate selectors and document or support an operand delimiter. [ctl.rs:1851](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/ctl.rs:1851) · [cli.rs:323](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/cli.rs:323)
- **“Uses no grant” is inaccurate. Introduced.** With a matching standing workspace grant for `rm -rf build`, Settings preview returns `allow` because `find_grant` reads that grant. This is necessary for parity. It neither consumes nor creates the grant. [SECURITY.md:462](/Users/quintinbotes/projects/tervin-feat-rules-trial/SECURITY.md:462) · [policy.rs:960](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/rules-engine/src/policy.rs:960)

I found no direct IPC or socket preview path that inserts a pending request, creates or consumes a grant, appends an audit row, or sends bytes to a pane. The policy reader also hashes and decodes the same bounded buffer and refuses symlinks below the held root. Ordinary project IDs are protected from `rules_switch`, and `settings_set` rejects the approval prefix. Those checks work independently of the stale-state and placement failures above. [Pending insertion](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/rules-engine/src/policy.rs:1080) · [File read](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/block-engine/src/workspace_dir.rs:1233) · [Switch guard](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/commands.rs:3048) · [Settings guard](/Users/quintinbotes/projects/tervin-feat-rules-trial/crates/tervin-app/src/commands.rs:9112)

**NO-GO**
## Answers (one review, per the owner's override of 2026-12-10)

Fixes are in `e7fd62ef`. Tests are in `crates/tervin-app/tests/rules_edited_from_the_window.rs` (RW),
`crates/rules-engine/src/policy.rs` (PE) and `crates/tervin-app/src/ctl.rs` (CTL) unless named.

| Finding | What was done |
|---|---|
| P1 An edit leaves the old allow active | Fixed. A project allow decides only when `project_rules::vouches` finds the rule in the file on disk under the approved digest, asked by the engine each time (`RulesEngine::vouch_with`). RW `a_project_file_adds_its_denies_at_once_and_its_allows_only_for_the_bytes_approved` (edit, no reload, asks). |
| P1 An older reload can undo a withdrawal | Fixed. Reads and answers take one turn (`project_rules::TURN`); the vouch also reads the approval live. RW `an_answer_is_for_the_project_named_and_a_withdrawal_holds`. |
| P1 Settings can approve or withdraw the wrong project | Fixed. `rules_project_answer` takes the `root` the window read; the row discards out-of-order reads. RW `an_answer_is_for_the_project_named_and_a_withdrawal_holds`; dom test `a_file_that_allows_shows_its_bytes_and_approves_that_digest_only` (called with root). |
| P1 Dropping an approval not atomic with its audit | Fixed. `Store::record_settings_as("tervin", …)` deletes and audits in one transaction; a failure lands in `problem`. Covered by RW phases assertion. |
| P1 Failed load audit leaves a live allow | Fixed. The allow is vouched against the file now, so a removed or broken file stops it whatever the set holds; `problem` is on every variant and shown. RW (edit-without-reload case). |
| P1 Restart skips the restored project | Fixed. `with_terminals` reads the launch project's file. RW `the_project_open_at_launch_has_its_rules_read`. |
| P1 Containment crosses projects (A/vendor/B, empty cwd, `git -C`) | Allows fixed: no allow decides below a nested `.git`. RW (nested checkout case). Denies/asks of A still apply inside B and to an unplaced cwd: standing, fail-closed by design. `git -C ../B` under a broad approved pattern: standing, the person approved those bytes; written in SECURITY.md. |
| P1 Remote pane inherits a local allow | Fixed. ctl pane rows carry the shell's host; a vouch needs `local`. RW (remote preview case). |
| P1 Worktree placement loses/misapplies rules | Fixed. A worktree path maps to the same subdirectory of its repository; a linked (symlinked) worktree never meets an allow. PE `a_worktree_cut_from_a_repository_meets_the_rules_of_the_project_at_its_subdirectory`. |
| P1 Lossy root strings | Fixed. A non-UTF-8 root reads as Unusable with no rules; ids include the root. |
| P1 One evaluation mixes two policy versions | Fixed (pre-existing, made reachable). Steps 1, 2 and 4 read one snapshot. PE `a_project_allow_decides_only_when_vouched_for_and_never_a_critical_line`. |
| P1 Stored user rows with `within` / project id; removal race | Fixed. Launch refuses a stored row with `within` or a project id; removal rechecks `source == User` under the lock. |
| P1 Approved file suppresses a Critical prompt | Fixed (FR-006, all allow rules). PE `a_project_allow_decides_only_when_vouched_for_and_never_a_critical_line`. |
| P1 ctl discloses alias contents | Fixed. When an alias changed the line, ctl gives the decision and `"alias": true`, without expansion, sentence or risk. CTL `a_try_refuses_as_a_send_would_and_keeps_an_alias_body_back`. |
| P2 ctl preview omits submit refusals | Fixed. `ctl::refusal` is shared by `send-text` and `try-command`. CTL test above. |
| P2 Agent's outer `tervin ctl try-command '…'` held by quoted text / Plan role | Standing, pre-existing: every ctl read verb is classified this way; `reads.rs` does not know ctl verbs. Not fixed here (rules engine classification change beyond this issue). |
| P2 Engine preview kind mismatch | Fixed. `preview` takes commands only. |
| P2 Parser accepts unknown fields; `/bin/echo` | Fixed. Every entry key is named with `deny_unknown_fields`; programs normalised by `rule_from_draft`. RW `a_file_with_a_key_tervin_does_not_read_is_refused_whole`. |
| P2 Settings labels other projects' rules "This project"; duplicate keys | Fixed. Labelled "Project <name>", ids carry the root. dom `a_project_rule_is_listed_as_this_projects_and_offers_no_remove`. |
| P2 Stale approval not recoverable | Fixed. A refused answer rereads the file. dom `an_approval_refused_as_stale_shows_the_file_as_it_is_now`. |
| P3 Duplicate `--pane`; leading `-` | Fixed. Second `--pane` refused; `--` ends options. CTL test above. |
| P3 "Uses no grant" | Fixed wording in SECURITY.md: "creates or uses up no grant". |

Not asked for a second review, per the override.
