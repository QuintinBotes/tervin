# Review round 1, read-only Codex (gpt-6.3-astra), of d5a41e72..46a0731e

Recorded unedited. The brief is `review-brief.md` in the builder's scratchpad; its text asked for a design and correctness review of the three protected surfaces in `plan.md`.

# Review of `d5a41e72..46a0731e`

**2 P1 findings, 6 P2 findings, 3 P3 findings.** The consent checks cover ordinary draft changes, but the destination, Rules context and issue identity have gaps that need fixing before merge.

## P1 — Must fix

### 1. GitHub can receive issues under a different owner or repository name than the sheet shows

**Introduced for issues. The underlying destination assumption already exists in the PR path.**

[`issues.rs:204–213`](crates/tervin-app/src/issues.rs#L204), [`issues.rs:375–384`](crates/tervin-app/src/issues.rs#L375), [`issues.rs:415–439`](crates/tervin-app/src/issues.rs#L415)

**Trigger:** `origin` names `old-org/private-project`. The repository has been transferred to `new-org/project`, and GitHub still redirects references to the old location.

Both reads derive the same string from local Git configuration. The sheet shows `old-org/private-project`, the comparison passes, and `gh issue create` resolves the repository remotely.

GitHub's [GraphQL schema](https://raw.githubusercontent.com/octokit/graphql-schema/main/schema.graphql) defaults `followRenames` to true. The CLI's [repository lookup](https://github.com/cli/cli/blob/trunk/api/queries_repo.go#L302-L337) uses that default, and [issue creation](https://github.com/cli/cli/blob/trunk/api/queries_issue.go#L309-L325) uses the resolved repository ID.

The returned URL parser also accepts any `https://github.com/` issue URL, so the discrepancy can go unreported.

**Fix:** Resolve the canonical owner, repository name and immutable repository ID before drawing the sheet. Bind consent to that identity and revalidate it before sending. Validate returned URLs against the destination too. A post-send URL check alone comes too late.

### 2. Switching projects during creation can bypass the original project's Rules

**Introduced for issues through a pre-existing defect in `permit`.**

[`work.rs:1463–1464`](crates/tervin-app/src/work.rs#L1463), [`work.rs:1205–1217`](crates/tervin-app/src/work.rs#L1205), [`issues.rs:368–395`](crates/tervin-app/src/issues.rs#L368)

**Trigger:** Project A has a project-scoped deny rule matching `gh issue create`. Project B has no such rule. Press Create in A, then switch the shared application project to B while the fresh GitHub listing is pending.

`Issues` retains A's root and destination. `expected_project` checks that captured root once. Later, `permit` obtains the **current** application root, B, for its Rules evaluation.

Project rules explicitly depend on the command's location in [`policy.rs:374–386`](crates/rules-engine/src/policy.rs#L374). A's denial can therefore stop applying while the command still writes to A's repository.

The same problem can occur between drafts in a batch.

**Fix:** Bind each permission evaluation to the captured, validated project. Refuse remaining creates when the active project changes, including while waiting for the issue mutex or GitHub.

## P2 — Real defects

### 3. A recorded issue number overrides both repository identity and title matching

**Introduced.**

[`issues.rs:297–315`](crates/tervin-app/src/issues.rs#L297), [`store.rs:3615–3623`](crates/tervin-work/src/store.rs#L3615)

**Trigger:** Import `001-demo/T012`. Read repository A, where issue `#9` is `[001] T012: Parse`. Change `origin` to repository B, where `#9` is `[002] T099: Unrelated` and `#42` is `[001] T012: Parse`.

The next read finds B's `#9` solely by number and overwrites the board's URL and state. It never considers `#42`.

If B has no `#9`, the old A link is retained anyway. A dependent draft can consequently say `Blocked by #9` in B.

The same defect applies when an existing issue is retitled to identify another Task.

There is an additional ordering problem. The fresh read inside `create` commits these changes **before** checking the displayed destination at line 375. A refused send can still corrupt the board linkage.

**Fix:** Scope issue records to repository identity, validate cached matches, and separate discovery from persistence so a refused destination cannot update the board.

### 4. One issue can be recorded against multiple Tasks

**Introduced. The ambiguity of the specified numeric key predates the implementation.**

[`issues.rs:94–98`](crates/tervin-app/src/issues.rs#L94), [`issues.rs:288–315`](crates/tervin-app/src/issues.rs#L288)

**Trigger:** Import `T012` and `T014` into `001-demo`. GitHub contains only:

```text
[001] T014: Replace the parser introduced by T012
```

Both Tasks match that title. Both receive the same issue number, and neither gets a draft.

Two other concrete collisions exist:

- `001-payments/T001` and `001-search/T001` share the numeric key. The existing parser explicitly supports distinct directories sharing a number in [`speckit.rs:644–650`](crates/block-engine/src/speckit.rs#L644).
- `[001] T012é` matches `T012` because the splitter treats non-ASCII letters as separators. That differs from the specified Unicode-aware whole-word boundary.

**Fix:** Prefer an unambiguous structured title prefix. Use the existing trailer to disambiguate feature directories and hold ambiguous matches for review. Prevent one discovered issue from silently satisfying several Tasks.

### 5. The 1,000-issue limit permits duplicate creation

**Introduced and acknowledged in the source.**

[`issues.rs:113–115`](crates/tervin-app/src/issues.rs#L113), [`issues.rs:259–269`](crates/tervin-app/src/issues.rs#L259), [`issues.rs:297–322`](crates/tervin-app/src/issues.rs#L297)

**Trigger:** A repository has 1,001 issues. The oldest is `[001] T012: Parse`, filed elsewhere. The local board has no recorded issue for T012.

Both the preview and fresh read miss it. Their drafts agree, and Create files a second issue.

An already recorded number beyond the limit is retained, preventing that particular duplicate, but its open/closed state can remain stale indefinitely.

The sheet reports the number read without explaining that deduplication may be incomplete.

**Fix:** Paginate the complete listing or perform a reliable additional lookup for unmatched Tasks. Refuse creation where completeness cannot be established.

The process-local mutex also cannot prevent another process or external writer from filing the same Task after the final listing.

### 6. The read command can update a different project's board

**Introduced.**

[`work.rs:1455–1482`](crates/tervin-app/src/work.rs#L1455), [`IssuesSheet.tsx:39–48`](ui/src/surfaces/specs/IssuesSheet.tsx#L39)

**Trigger:** Projects A and B both contain an imported `speckit:001-demo`. Open A's sheet while the active project changes to B before `issues()` captures the root.

The read IPC carries only `specId`. It can query B's GitHub repository and persist B's issue links on a request initiated for A. Cancelling the React effect only discards the response.

The eventual create command has an expected-project check, but the read already performed its network request and writes.

**Fix:** Give `speckit_issues` the same expected-project argument and validate it before discovery and persistence.

### 7. A profile's `SPECIFY_FEATURE` can conflict with the injected directory

**Introduced.**

[`work.rs:6625–6639`](crates/tervin-app/src/work.rs#L6625), [`.specify/scripts/bash/common.sh:79–85`](.specify/scripts/bash/common.sh#L79)

**Trigger:** Launch a Task belonging to `001-factory-pipeline` with a profile containing `SPECIFY_FEATURE=002-other`.

The guard checks `starts_with("SPECIFY_FEATURE_")`, missing the exact variable `SPECIFY_FEATURE`.

I reproduced the resulting conflict with the repository's own `check-prerequisites.sh --paths-only`:

```text
BRANCH: 002-other
FEATURE_DIR: …/specs/001-factory-pipeline
```

Spec-kit now reports two different feature identities for one Thread.

**Fix:** Include `SPECIFY_FEATURE` in the profile override check and add a resolver-level regression test.

### 8. A repository with no labels can prevent all issue creation

**Introduced.**

[`issues.rs:271–283`](crates/tervin-app/src/issues.rs#L271), [`pull_request.rs:184–190`](crates/tervin-app/src/pull_request.rs#L184)

**Trigger:** A GitHub repository has issues enabled and zero labels.

The CLI's [label-list implementation](https://github.com/cli/cli/blob/trunk/pkg/cmd/label/list.go#L102-L116) handles zero labels before its JSON exporter. Its [command error handler](https://github.com/cli/cli/blob/trunk/internal/ghcmd/cmd.go#L204-L209) returns success with no output in a non-terminal process.

`Gh::json` then tries to deserialize empty stdout. The sheet reports an error and offers no drafts, although the intended behavior is to omit unavailable labels.

The recording fixture misses this because it supplies JSON arrays.

**Fix:** Use a listing route with an explicit empty-array contract, or handle this specific successful empty-label response. Keep malformed issue listings fatal.

## P3 — Minor

| Finding | Location | Attribution |
|---|---|---|
| `line.line.trim()` removes indentation and trailing whitespace, so the issue body does not preserve the task line verbatim as US3 specifies. | [`issues.rs:44`](crates/tervin-app/src/issues.rs#L44) | Introduced |
| An absent repository or failed read can leave the dialog saying “Reading GitHub through gh.” alongside the final error. | [`IssuesSheet.tsx:82–88`](ui/src/surfaces/specs/IssuesSheet.tsx#L82) | Introduced |
| The schema comment still says “Ten since spec 038” immediately above version 11. | [`store.rs:40–58`](crates/tervin-work/src/store.rs#L40) | Newly stale |

## Checks that passed

| Surface | Assessment |
|---|---|
| Draft consent | The rendered titles, labels and bodies come from the same draft objects submitted by the button. The host compares the complete ordered draft vector and repository string against a fresh composition. I found no ordinary path that appends undisclosed draft content. |
| Send reachability | The only production caller found is the sheet's Create handler. No trigger, MCP tool, agent command, timer or control-socket route calls it. This relies on the existing trusted-window IPC model. The host does not independently authenticate a physical button press. |
| `gh` arguments | Safe against option injection from the repository fields examined. Titles start with the generated bracketed prefix. Label values come from constrained feature names, numeric story identifiers and `speckit`. Arguments are passed separately without a shell. The body goes exclusively through `--body-file -` and stdin. |
| Rules and Runs | Each attempted create calls `permit` and then `recorded_write`. The extraction preserves the existing PR recording behavior. The project-context defect above remains. |
| Board writes | Parameterized SQL, immediate transaction, schema-stamp guard and cascading Task foreign key are sound. The problem is which issue the caller chooses to persist. No Task status transition is made. |
| Schema step 11 | Correct creation order and idempotence. Fresh databases receive the table through the batch. Older databases receive it through the upgrade and the harmless repeated batch call. |
| Launch confinement | `feature_key` rejects separators and traversal components. The launch cwd is canonicalized and checked against the checkout. `CheckedDir` rejects links at both `specs` and the feature directory. Container launches skip injection. Existing profile `SPECIFY_FEATURE_*` values are preserved. |

The launch directory check establishes safety at validation time. The environment subsequently contains a pathname, so it cannot guarantee confinement after another process replaces a directory. Ambient environment inheritance also predates this diff.

## Verification scope

I read the full requested diff, surrounding implementations, specification and policy. I exercised the new schema SQL twice against in-memory copies of all 12 historical board fixtures, including both version-3 and version-6 shapes. The upsert, foreign-key checks and rollback passed for every fixture. `git diff --check` also passed.

This was a read-only review. I did not run the full Rust or UI suites, modify the repository, or create any GitHub issues.

**NO-GO**