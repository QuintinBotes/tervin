# Review of `feat-publishing`

Reviewed both commits, `b40c06ed` and `05bc1dcb`, against merge base `65d80c6d`, starting with `specs/feat-publishing/plan.md`. I also read the installed GitHub CLI's command help and publish-guard 0.1.2's source.

**The decision composition is sound, but scan coverage and deadline enforcement have release-blocking defects.**

## P1 — Security or data loss

### 1. GitHub write classification is incomplete

**`crates/rules-engine/src/classify.rs:4092–4109, 4316–4345`**  
**Pre-existing classification gaps, unresolved by this diff.**

The installed `gh` 2.106.0 supports additional write operations that the new match table omits.

| Command | Operation |
|---|---|
| `gh pr update-branch 12` | Updates the PR branch |
| `gh issue transfer 12 owner/repo` | Transfers an issue |
| `gh repo fork owner/repo` | Creates a fork |
| `gh gist rename ID old.txt new.txt` | Renames a published file |
| `gh label clone owner/source` | Copies labels to another repository |

There is also an incorrect assumption that `-h` always means help. For `gh repo create` and `gh repo edit`, it means `--homepage`.

The new classifier needs command-specific option handling and a broader table of supported write verbs. Its current tests establish coverage of the listed examples, rather than the stated property of GitHub writes generally.

### 2. The classifier can discard a Publishing finding

**`crates/rules-engine/src/classify.rs:3285–3295, 3327–3329`**  
**Pre-existing aggregation behavior, newly consequential for scanning.**

`assess()` selects an entire assessment from competing readings according to level. It does not preserve categories found by another reading at the same or a lower level.

For example, consider the ordinary redirected command `git push>push.log`. The literal and shell-argument readings disagree about the subcommand. Both can produce High, while only the shell-argument reading recognizes the push.

The legacy floor has the same structural problem when it supersedes a newer assessment.

The new scanner depends on the surviving category. Preserve evidence of publishing independently of which assessment supplies the displayed level and reason.

### 3. Commit detection does not use the classifier's expanded commands

**`crates/tervin-app/src/publish_guard.rs:134–143`**  
**Introduced by this diff.**

For example, `env git commit -m docs` is a normal wrapped commit.

`inspect().commands` contains the original segments, constructed at `classify.rs:3613–3667`. The rules engine separately expands wrappers when assessing their effects. The new commit predicate examines only those original segments.

The scanner's own parser recognizes this wrapped commit. Tervin needs to use the same command expansion as its classifier when deciding whether a commit requires scanning.

### 4. A missing Node runtime is treated as an absent scanner

**`crates/tervin-app/src/publish_guard.rs:40–42`**  
**Introduced by this diff.**

Consider an installation where `publish-guard` resolves successfully but `node` does not. `Guard::locate()` returns `None`, the same result as an absent plugin.

It also collapses `Located::Unproven` into absence through `Located::path()` at `crates/tervin-core/src/binaries.rs:117–121`.

This contradicts both the fail-closed intent and the repository's explicit distinction between confirmed absence and failed discovery.

Return separate outcomes for absent, available and unavailable-to-run. Only confirmed plugin absence should take the ordinary no-scanner path.

### 5. The process deadline is not a bound on the scan

**`crates/tervin-app/src/publish_guard.rs:98–104`**  
**`crates/tervin-core/src/binaries.rs:791–795, 809–833`**  
**Introduced by choosing this existing helper for a deadline-sensitive caller.**

There are two independent problems.

- `run_bounded()` permits a second full `limit` while draining stdout after the direct child exits. Its own documentation explicitly acknowledges this.
- `feed.join()` has no deadline. Dropping `Command` releases Tervin's copy of the input reader, but cannot release a reader inherited by a descendant.

A scanner stand-in that starts background work retaining its pipes exposes both cases. A sufficiently large tool input can leave the feeding thread blocked beyond the hold.

This matters particularly for the older Claude hook, whose 3.5-second hold sits inside a five-second runtime timeout (`agent-runtime/src/claude/hooks.rs:70–88`).

Use a single absolute deadline covering the child, input delivery, output collection and cleanup. An incomplete exchange must produce a refusal.

### 6. The external scanner and Tervin disagree about supported GitHub commands

**`crates/tervin-app/src/publish_guard.rs:108, 116–127`**  
**External limitation inherited by the new integration.**

I reproduced an inconsistency in publish-guard 0.1.2 using a synthetic protected owner and a synthetic term, without contacting GitHub. Equivalent PR comment commands with different placements of the repository-selection option produced different scanner decisions.

The plugin's command parser at `lib/claude.mjs:314–343` also has a different supported-verb list from Tervin's classifier.

Tervin correctly interprets an empty successful answer according to the agreed protocol. The problem is that the protocol cannot distinguish a clean scan from an operation the plugin did not recognize.

This requires an upstream compatibility fix or an explicit indication of scan coverage. The integration tests should cover the accepted GitHub command forms against the real plugin.

## P2 — Wrong behavior a person encounters

### 7. A read-only GitHub command now rises to High

**`crates/rules-engine/src/classify.rs:4335–4339`**  
**Introduced by this diff.**

`gh issue develop --list 123` lists linked branches. The installed CLI explicitly documents this as a listing operation.

The new unconditional `issue develop` arm classifies it as Publishing and High. Handle the listing mode separately, including its short option.

### 8. Plain text in a here-document can now trigger Publishing

**`crates/rules-engine/src/classify.rs:3285–3295, 4328`**  
**Introduced by the new findings interacting with the existing parser.**

```sh
cat <<'DOC'
gh pr create --fill
DOC
```

This prints documentation. The ordinary splitter nevertheless presents the body line as a command. The Bash reading removes it, but the higher assessment wins.

The new tests cover quoted grep patterns and echo arguments, which do behave correctly. They do not establish that literal here-document bodies remain unaffected.

### 9. Scanner discovery can block the async arbiter beyond its hold

**`crates/tervin-app/src/state.rs:3845–3865`**  
**Introduced by this diff.**

The lookup runs synchronously before `spawn_blocking`. `binaries::locate()` calls `login_search_path()` even before checking inherited PATH, and the login-shell probe has a ten-second timeout (`binaries.rs:58, 244–250, 430–448`).

A cold lookup with a slow login shell can consume the entire shorter Claude hold while occupying a Tokio worker.

The remaining-budget calculation itself is correct at the instant it runs. The blocking-pool queue delay afterwards is also unaccounted for.

Move discovery off the worker and carry an absolute deadline through discovery and execution.

### 10. Two existing local execution routes remain outside the scan

**`crates/tervin-app/src/gates.rs:393–400`**  
**`crates/tervin-app/src/work.rs:1197–1213`**  
**Pre-existing routes, omitted from this integration.**

A project check whose command is `git push` reaches `evaluate_waiting()` directly. The Review window's PR creation reaches `evaluate()` through `work::permit()` at `pull_request.rs:1181`, then supplies the PR body separately at line 1187.

Neither invokes publish-guard.

The branch plan explicitly names two scanner callers, so this is a design coverage gap against the broader SC-001 promise. It is separate from the deliberately deferred `tervin ctl` route. In particular, scanning the rendered Review command alone would not establish coverage of its separately supplied body.

### 11. Scanner failures can be attributed to a scanner verdict that never occurred

**`crates/tervin-app/src/state.rs:3865–3871, 3907–3913`**  
**`crates/tervin-app/src/commands.rs:3954–3957, 4018`**  
**Introduced by this diff.**

With 900 ms remaining, `Guard::check()` refuses immediately without starting the plugin. Both callers nevertheless assign publish-guard as the decision authority. The same attribution occurs for process startup and unreadable-output failures.

A genuine plugin refusal and Tervin's own refusal because it could not complete a scan should be distinguishable in the audit record.

## P3 — Minor

### 12. Audit detail retains the complete scanner report

**`crates/tervin-app/src/state.rs:3907–3909`**  
**`crates/tervin-app/src/commands.rs:4021`**  
**Introduced by this diff.**

Spec 026, lines 219–220, requires the redacted **first line** as `detail`. Both callers store the complete reason.

The real plugin returns a multiline report containing excerpts and remediation instructions. Keep the full reason for the requester and record the specified first line in the audit row.

### 13. The exact one-second budget boundary is inconsistent

**`crates/tervin-app/src/publish_guard.rs:77–79, 95`**  
**Introduced by this diff.**

A budget of exactly `Duration::from_secs(1)` produces an internal budget of zero. The plugin interprets zero as its 90-second default at `lib/claude.mjs:936`.

The outer timeout still applies, but this contradicts the plugin's intended early refusal and spec 026's one-second edge case. Refuse when no positive internal budget remains.

## What checks out

- **Git push switch.** The new finding uses `git.push`, which `policy.rs:1677` already lists. The filter at `classify.rs:3427–3434` removes both the new finding and D38's push-specific unread reason. Independent findings remain effective.
- **Push levels.** D38 already rates recognized pushes High. I compared all 83 changed entries in fixture 054. Every level is unchanged. The new finding itself cannot lower a Critical finding.
- **Decision ordering.** Both new caller branches construct `Decision::Deny` directly on a recognized refusal. Otherwise, they invoke the original Rules evaluation. I found no direct conversion of a scanner refusal into an allow, or a scanner-generated allow overriding Rules.
- **Successful scanner responses.** An explicit deny takes precedence over exit status and notices. A successful empty answer or no-config notice leaves Rules in control.
- **Genuine denial authority.** Canonicalizing the linked executable and reading its manifest is correct for the checked-out plugin layout. Its manifest identifies version `0.1.2`. Ordinary Rules decisions retain `tervin` as authority.
- **Scope.** Remote `evaluate_action_on` calls and the absence of audit rows for `Asker::Person` follow the existing design.

## Verification

`git diff --check` passed. I checked the changed fixtures, the installed GitHub CLI's documented command forms, and the real plugin's decision function with synthetic inputs.

I could not run the Rust suites. The read-only sandbox prevented Cargo from opening its build lock, and the escalation requests failed. The Rust findings above are therefore source-review findings, not claims of passing or failing executed Rust tests.

**NO-GO**
---

## Resolutions (builder, 2026-12-16)

The one review the owner's rule allows. Each finding, and what was done:

1. P1 (pre-existing, says the review) gh writes missing: fixed anyway. `pr update-branch`, `issue transfer|lock|unlock|pin|unpin`, `repo fork`, `gist rename`, `label clone` now ask as Publishing; `-h` is help except to `repo create|edit`, where it is `--homepage` (that half was introduced by the new `repo create|edit` arms). Tests in `a_gh_pull_request_opened_and_gh_api_with_a_writing_method_are_publishing`.
2. P1 `git push>push.log` keeps High without the category: fixed for the scan. `rules_engine::publishes_or_commits` reads all three of the classifier's readings, so the scan runs; the reported assessment is unchanged (aggregation is pre-existing). Test `a_publish_or_a_commit_is_found_in_every_reading_and_text_about_one_is_not`.
3. P1 `env git commit` not scanned (introduced): fixed by the same function, which reads the expanded segments and git's own subcommand reading.
4. P1 `node` missing treated as no plugin (introduced): fixed; publish-guard found and `node` not refuses with `NO_NODE`. A PATH that could not be read is still taken as no plugin: refusing every push on a machine that has none would get in the person's way.
5. P1 the deadline (introduced): fixed. The run gets half the budget, so `run_bounded`'s second wait for a held pipe fits inside it; the stdin feeder is no longer joined. Test in `a_scan_past_its_budget_denies_with_the_terminal_sentence` (a descendant left holding the pipe).
6. P1 publish-guard's own parser disagrees with Tervin's on some forms: external, in publish-guard 0.1.2; not fixable here. Listed for the coordinator.
7. P2 `gh issue develop --list` rose (introduced): fixed, `--list`/`-l` reads.
8. P2 a here-document body read as a command: pre-existing parse (on the base, `cat <<'DOC'\ngh pr merge 1\nDOC` is already High); the change adds verbs to what it misreads. Not fixed; listed.
9. P2 discovery on the async worker (introduced): fixed; `locate` runs on the blocking thread, and the budget is an absolute deadline counted from before the thread is waited for.
10. P2 project checks (`gates.rs`) and Review's own create (`work::permit`) are not scanned: pre-existing routes outside FR-002's two callers. Not built; Review's create sends its body on stdin, which publish-guard refuses as piped, so it needs its own design.
11. P2 Tervin's own refusals attributed to publish-guard (introduced): fixed; `Refusal.authority` is `tervin` when the check did not finish. Test `a_check_that_did_not_finish_is_tervins_refusal_and_not_the_plugins`.
12. P3 audit detail is the whole report (introduced): fixed, the first line in both callers; the agent still reads all of it.
13. P3 exactly one second (introduced): fixed; under 1.5 s of hold nothing is started. Tested at 900 ms and 1 s.
