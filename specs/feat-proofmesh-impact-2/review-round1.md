# Design and correctness review

Reviewed `git diff ede17f17..01ef37b7`, including both commits, the previous three-round review, the revised plan, and Proofmesh’s actual query implementations.

**The branch still has release-blocking correctness issues.** The SHA-256 comparison and waiter registration are substantial improvements. The remaining problems include cross-project attribution, incorrect deletion claims, misleading hunk placement, spoofable verdicts, and resource contention with approval delivery.

I found no direct path from a Proofmesh verdict into Rules’ decision. The owner’s stronger requirement that approval delivery must remain independent of Proofmesh is not yet satisfied.

## P1 — Project identity, confinement and approval delivery

### 1. The repository listing can still select another project's graph

**P1 · Pre-existing parser, newly exposed by both commands.**

[proofmesh.rs:295–299](crates/tervin-app/src/proofmesh.rs#L295), [proofmesh.rs:326–341](crates/tervin-app/src/proofmesh.rs#L326) · Proofmesh [cli/main.ts:534](../proofmesh/packages/proofmesh/src/cli/main.ts#L534), [meshstore/catalog.ts:134–143](../proofmesh/packages/proofmesh/src/meshstore/catalog.ts#L134)

The parser splits a human-readable listing into lines and fields. Proofmesh prints repository names and roots without escaping them. Its registration code accepts a supplied display name verbatim.

Concrete input:

- Open unregistered repository `/work/app`.
- Register `/work/other` with display name `"demo  /work/app\ncontinued"`.
- Give both repositories an identical `src/auth.rs`, with different callers elsewhere.

The listing begins with:

```text
repo_B  demo  /work/app
continued  /work/other
```

`repository_at` selects `repo_B` for `/work/app`. The repository-ID check subsequently confirms the incorrectly selected ID. The file hash also matches. The approval can show the other project's callers and tests without a mismatch warning.

The earlier trust-suffix example involving two existing directories is fixed in this base. The underlying serialization ambiguity remains.

**Fix:** Use Proofmesh’s structured `list_repositories` response, which already carries `id`, `root` and `root_exists` at [query/tools.ts:323–331](../proofmesh/packages/proofmesh/src/query/tools.ts#L323). Require an exact, unique root match.

### 2. Approval impact can read outside its recorded checkout

**P1 · Introduced by #342.**

[impact.rs:279–284](crates/tervin-app/src/impact.rs#L279), [impact.rs:499–510](crates/tervin-app/src/impact.rs#L499), [impact.rs:516–528](crates/tervin-app/src/impact.rs#L516)

The code canonicalizes the parent directory, checks containment, constructs a pathname, and subsequently opens it. `O_NOFOLLOW` protects only the final component.

Concrete input:

1. The held edit names `/work/task/src/auth.rs`.
2. The parent resolves to `/work/task/src` and passes containment.
3. Before `open`, another process replaces `src` with a symlink to `/work/private`.
4. `/work/private/auth.rs` is a regular file.

Tervin reads and hashes the outside file and searches its contents for the supplied replacement text. The 1 MiB cap limits the amount read. It does not preserve confinement.

There is also a non-racing variant. Replace the recorded worktree root itself with a symlink to another checkout before the lookup. Both `place.root.canonicalize()` and the file's parent then agree on the replacement location, while `place.repo` can still select the original repository's graph.

**Fix:** Anchor reads to a verified directory handle for the recorded checkout, refuse a replaced root, and walk components without following links. Preserve confinement through the actual read.

### 3. Review can escape its checked root through Git repository discovery

**P1 · Pre-existing Git helper and confinement pattern, newly used by #344.**

[commands.rs:3229–3236](crates/tervin-app/src/commands.rs#L3229), [commands.rs:13828–13859](crates/tervin-app/src/commands.rs#L13828), [git-service/lib.rs:714–724](crates/git-service/src/lib.rs#L714)

`confined_to_project` checks `dir`. The command subsequently operates on `repo`, without checking that the discovered repository is the intended authorized tree.

A particularly concrete case involves two distinct sibling repositories with paths `/work/app` and `/work/app `, the latter ending in a literal space. Open the latter. `git rev-parse --show-toplevel` returns its pathname with the trailing space, and `repo_root()` calls `.trim()`. The returned path is `/work/app`.

`review_deletions("src/pay.ts", null)` consequently reads the other checkout's diff and queries its Proofmesh graph.

Opening a deliberately narrower project directory inside a larger repository also permits a request for a sibling file through the discovered repository root.

**Fix:** Preserve Git pathnames exactly, removing only the output terminator. Validate the resolved repository and requested file against the authorized tree before reading the diff. The existing `git_diff` route deserves the same correction.

### 4. Proofmesh lookups can occupy the workers needed to answer approvals

**P1 · Introduced by the new commands interacting with an existing shared worker pool.**

[impact.rs:259–284](crates/tervin-app/src/impact.rs#L259), [commands.rs:309–316](crates/tervin-app/src/commands.rs#L309), [commands.rs:3229–3246](crates/tervin-app/src/commands.rs#L3229), [commands.rs:3764–3766](crates/tervin-app/src/commands.rs#L3764)

The earlier implementation's four-permit bound is gone. Both commands can submit blocking jobs without an admission limit. `rules_resolve` uses the same Tokio blocking pool.

Concrete input:

- Keep an approval pending.
- Repeatedly request its impact while its checkout is on a stalled filesystem, or issue concurrent deletion checks against a stalled repository.
- Fill the blocking worker pool and then press Deny.

The decision job queues behind advisory work. Timing out `impact::of` does not stop an already running `spawn_blocking` job. Review does not even start its 15-second deadline until after the Git work finishes.

Git's existing deadline is five minutes per invocation at [git-service/lib.rs:232](crates/git-service/src/lib.rs#L232). A timed-out UI query can therefore continue consuming resources after the person has answered.

**Fix:** Bound advisory work before submission, coalesce duplicate requests, and preserve independent execution capacity for approval delivery. Apply deadlines to the underlying work, including Git.

This is the most important unresolved owner-principle violation.

## P2 — Incorrect attribution and misleading claims

### 5. A multiline function can still be attributed to an edit of its neighbour

**P2 · Introduced by #342.**

[impact.rs:406–421](crates/tervin-app/src/impact.rs#L406) · Proofmesh [query/symbol-at.ts:15–17](../proofmesh/packages/proofmesh/src/query/symbol-at.ts#L15)

Consider this exact indexed file:

```ts
function charge() {
} function refund() {
  return 2;
}
```

The edit replaces `refund` with `reversePayment` on line 2.

`charge` spans lines 1–2. `refund` spans lines 2–4. Proofmesh chooses the narrower span, `charge`. Neither declaration is a single-line declaration, so the new `alone` check accepts it.

I ran Proofmesh’s actual `innermost` implementation with these spans. It selected `charge`.

The sheet can consequently show `charge`’s callers and tests for an edit that leaves it untouched. The file hash and LCS are both correct.

**Fix:** Require unambiguous attribution of the changed characters, or fall back to file-wide impact on potentially shared declaration boundaries.

### 6. The replacement extractor accepts coordinates unrelated to the actual edit

**P2 · Introduced by #342.**

[impact.rs:95–120](crates/tervin-app/src/impact.rs#L95), [impact.rs:130–157](crates/tervin-app/src/impact.rs#L130)

The extractor prefers an `edits` array whenever one exists, regardless of the tool. It also treats every occurrence of an old string as changed.

Concrete input:

```json
{
  "file_path": "/work/app/pay.ts",
  "old_string": "charge(card)",
  "new_string": "charge(token)",
  "edits": [
    {
      "old_string": "refund(card)",
      "new_string": "refund(token)"
    }
  ]
}
```

Give this input to `Edit`, with the two calls inside separate multiline functions. The extractor chooses `refund` even though the ordinary `Edit` replacement fields describe `charge`.

A `Write` or Muse `fileAccess` carrying incidental replacement fields can likewise acquire function-specific attribution without establishing that those fields describe its effect.

Separately, a single replacement of `return false;` in a file containing that text in two functions is attributed to both, without checking replacement multiplicity.

**Fix:** Interpret only the authoritative fields for each runtime and tool. Require a unique match unless the operation explicitly replaces every match. Use file-wide scope for ambiguous or sequential edits whose positions cannot be established.

### 7. A changed function is reported as deleted

**P2 · Introduced by #344.**

[deletions.rs:140–192](crates/tervin-app/src/deletions.rs#L140), [commands.rs:3237–3244](crates/tervin-app/src/commands.rs#L3237)

Concrete diff:

```diff
-export function parse(s) { return s.trim() }
+export function parse(s) { return s.trim().toLowerCase() }
```

The original declaration occupies one line. Its entire original span was removed, and its original evidence text occurs in that removed line. Both checks succeed.

The command never examines the added side of the change. Review can say that the hunk deletes `parse` and list the places still using it. The function remains present, with the same identity and a changed implementation.

Moving a declaration within the file has the same problem.

**Fix:** Establish that the declaration is absent from the resulting file before calling it deleted. Where that cannot be established, describe the removed definition as a change and avoid claiming the symbol is gone.

### 8. Substring evidence can match the wrong declaration or snapshot

**P2 · Introduced by #344.**

[deletions.rs:181–192](crates/tervin-app/src/deletions.rs#L181) · Proofmesh [query/tools.ts:3112–3124](../proofmesh/packages/proofmesh/src/query/tools.ts#L3112)

The declaration check is:

```rust
taken.join("\n").contains(theirs.trim_end())
```

Concrete input:

- Proofmesh indexed `function parse() { return 1 }` on line 12.
- The current committed file contains `// function parse() { return 1 }` on line 12.
- The working change removes that comment.

The original declaration’s evidence is a substring of the comment. The code proceeds to verify and display a deletion of `parse`, even though the committed file contained no declaration there.

Proofmesh also explicitly supports declaration spans containing only a name, as documented in [query/tools.ts:2833](../proofmesh/packages/proofmesh/src/query/tools.ts#L2833). Those make substring matching weaker still.

**Fix:** Compare the indexed object's hash to the actual old-side file bytes and verify the evidence identity and span. Treat an unverified old side as uncertain.

### 9. Review attaches deletion checks to the wrong hunks

**P2 · Introduced by #344.**

[useChanges.ts:182–185](ui/src/surfaces/review/useChanges.ts#L182), [useChanges.ts:452–455](ui/src/surfaces/review/useChanges.ts#L452), [Review.tsx:63–69](ui/src/design/tervin/Review.tsx#L63)

**The hunk attachment is incorrect.** The host checks HEAD against the working tree. Review preferentially draws the index against the working tree.

Concrete input:

1. Delete `parse()` at HEAD line 100 and stage that deletion.
2. Make an unrelated unstaged change to a comment at line 10.
3. Open the file in Review.

The deletion check correctly finds the HEAD deletion at line 100. The displayed unstaged diff contains only the comment change. Because no hunk contains line 100, `deletionNotes` attaches the declaration's warning to the first hunk.

The person sees a warning about deleting `parse()` above Accept and Reject controls that affect only the comment.

There are two further problems:

- `holds()` includes context lines and gives insertion-only hunks a synthetic one-line range.
- The host recomputes the diff independently, so a change between rendering and checking can attach a fresh answer to an older displayed hunk.

**Fix:** Bind each check to the same diff mode and hunk digest as the displayed change. Match actual removed rows. Show unmatched or staged-only results separately at file level. Never fall back to an arbitrary hunk.

### 10. A refuted unused claim can be displayed as zero users

**P2 · Introduced by #344.**

[deletions.rs:202–235](crates/tervin-app/src/deletions.rs#L202), [Review.tsx:83–90](ui/src/design/tervin/Review.tsx#L83) · Proofmesh [query/claims.ts:105–119](../proofmesh/packages/proofmesh/src/query/claims.ts#L105)

Take a private function called only by a unit test. Proofmesh’s `unusedClaim` explicitly returns a failed semantic check with detail `"Only test code uses it."` and `assertions: []`.

That produces a `refuted` verdict with no dependency evidence. Tervin sets `used = sites.len()` and renders:

> Proofmesh, reading commit 01234567: 0 places use parse, which this deletes:

The verdict establishes that the unused claim was refuted. The evidence array is not a count of all users. Proofmesh also limits the underlying assertion query to `maxRows`, whose default is 100.

**Fix:** Preserve the semantic detail, distinguish unknown counts from zero, and describe evidence as identified sites. A refuted verdict with no enumerated sites must still communicate that Proofmesh found a use.

### 11. The timeline verdict chip can be forged by another MCP server or plain prose

**P2 · Introduced by #344.**

[normalize.rs:1407–1416](crates/agent-runtime/src/claude/normalize.rs#L1407), [normalize.rs:2084–2096](crates/agent-runtime/src/claude/normalize.rs#L2084), [ThreadPanel.tsx:3195–3199](ui/src/components/ThreadPanel.tsx#L3195)

These inputs both produce a Proofmesh attribution:

| Tool | Returned content |
|---|---|
| `mcp__unrelated__verify_claim` | `{"data":{"verdict":"supported"}}` |
| `mcp__unrelated__verify_claim` | `Proofmesh verdict: supported` |

The first passes the Rust extractor. The second fails JSON parsing, falls back to `first_line`, and passes the UI's summary regex.

Neither layer excludes a failed tool invocation with `is_error: true`.

The resulting Tervin-owned badge says **“checked by Proofmesh: supported”** without establishing that Proofmesh checked anything.

**Fix:** Carry a typed verdict and its provenance separately from `output_summary`. Restrict it to a recognized Proofmesh integration, successful calls and a valid response envelope. Where origin cannot be established, attribute the claim to the reporting agent.

## P2 — Input bounds and hold lifetime

### 12. Agent-controlled path sizes bypass the replacement budget

**P2 · Introduced by #342; whole-list pending lookup already existed elsewhere.**

[impact.rs:84–120](crates/tervin-app/src/impact.rs#L84), [state.rs:3259–3260](crates/tervin-app/src/state.rs#L3259), [state.rs:3531–3545](crates/tervin-app/src/state.rs#L3531), [commands.rs:3184–3188](crates/tervin-app/src/commands.rs#L3184)

The 64 KiB replacement-text limit is correctly applied before copying that text. There is no corresponding limit on the file path or supplied `cwd`.

Concrete input: an ACP `edit` with a 16 MiB `path` and a tiny replacement. This fits the existing 32 MiB frame limit at [acp/mod.rs:79](crates/agent-runtime/src/acp/mod.rs#L79).

The new code:

- Constructs a large `PathBuf` before Rules evaluates the request, including requests Rules will answer automatically.
- Retains the path in the waiter.
- Clones it while holding the same mutex used by `Holds::release`.

The IPC additionally clones and sorts every pending request to obtain one Thread ID. With 10,000 pending requests, this is unnecessary work, including cloning under the pending-set read lock that resolution must acquire for writing. See [policy.rs:1219–1227](crates/rules-engine/src/policy.rs#L1219) and [policy.rs:1125–1133](crates/rules-engine/src/policy.rs#L1125).

**Fix:** Bound the complete edit metadata before materializing it. Construct it only for a held request. Use immutable shared metadata and ID-based lookup so approval delivery never waits for a large metadata copy.

### 13. Expired and abandoned holds retain their edit payloads

**P2 · Pre-existing waiter retention, newly enlarged by #342.**

[state.rs:3194–3208](crates/tervin-app/src/state.rs#L3194), [state.rs:3244–3248](crates/tervin-app/src/state.rs#L3244), [state.rs:3658–3660](crates/tervin-app/src/state.rs#L3658), [state.rs:3681–3710](crates/tervin-app/src/state.rs#L3681)

`stop_waiting` takes the sender but leaves the edit intact. `Holds::edit` also returns it without checking whether the sender is live.

Concrete input: allow 10,000 Claude edit hooks carrying 64 KiB of replaced text each to expire without answering them. The pending entries retain approximately 625 MiB of replacement text alone, plus paths and allocation overhead.

The existing design deliberately retains a record so a later answer can report that it went unheard. That does not require retaining the complete original and replacement source.

**Fix:** Clear edit metadata when waiting ends, while preserving the minimal state needed to report late answers. Ensure every withdrawal path removes or retires its waiter.

### 14. Proofmesh’s byte ceiling does not bound the work induced by an answer

**P2 · Introduced by #344's processing of answers.**

[proofmesh.rs:434–450](crates/tervin-app/src/proofmesh.rs#L434), [deletions.rs:142–164](crates/tervin-app/src/deletions.rs#L142), [deletions.rs:218–228](crates/tervin-app/src/deletions.rs#L218)

The transport's existing 1 MiB ceiling works. The consumer trusts the number and span of returned rows.

Concrete input:

- A diff removes 100,000 consecutive lines.
- `get_symbols_at` returns 8,000 distinct IDs, each claiming a declaration spanning lines 1–100,000 of that file.

I measured an equivalent JSON results array at 838,891 bytes. It fits the transport limit.

The code performs up to 800 million map membership checks and approximately 32 million duplicate-ID comparisons before truncating to ten declarations. It performs this work synchronously on the async worker. The surrounding timeout cannot interrupt that loop.

Separately, a `read_evidence` response with 50,000 minimal site records fits under 1 MiB. Although only 20 IDs were requested, every returned record is collected and forwarded to the UI.

The host also collects the complete removed-line map before applying its 100-line query limit at [commands.rs:3237–3244](crates/tervin-app/src/commands.rs#L3237).

**Fix:** Validate response cardinality and requested identities before processing. Bound span work, retained diff bytes, candidate declarations and returned locations at consumption time. Apply the limit before expensive loops and allocations.

### 15. The Claude verdict normalizer parses an entire large tool result

**P2 · Introduced by #344.**

[normalize.rs:2084–2096](crates/agent-runtime/src/claude/normalize.rs#L2084), [claude/mod.rs:67](crates/agent-runtime/src/claude/mod.rs#L67)

A matching tool can return a JSON document containing a small `data.verdict` and a 20 MiB array of short values in another property. The result fits Claude's 32 MiB frame limit.

The new extractor deserializes the entire document into a `serde_json::Value` tree. Millions of small JSON elements can consume hundreds of megabytes during normalization, before producing a four-word verdict.

The separate Proofmesh child's 1 MiB transport bound does not apply to this route.

**Fix:** Apply a modest content-size ceiling before parsing, and deserialize a narrow response type that ignores unrelated fields without materializing their values.

## P3 — Precision of the displayed answer

### 16. Inference and search-limit wording can still misstate the answer

**P3 · Introduced by #342.**

[impact.rs:426–449](crates/tervin-app/src/impact.rs#L426), [EditImpact.tsx:98–113](ui/src/design/tervin/EditImpact.tsx#L98) · Proofmesh [query/tools.ts:2398–2406](../proofmesh/packages/proofmesh/src/query/tools.ts#L2398)

Two concrete inputs demonstrate this:

- One observed executing test and one inferred `import_only` row. Proofmesh's `by_basis` counts both rows, while Tervin's displayed total counts only executing tests. The sheet describes the observed executing test as potentially inferred.
- An inferred test count with `stopped_by: "max_depth"`. The UI chooses the inferred wording ahead of `at_least`, losing the lower-bound qualification. A stopped search with zero results likewise receives the ordinary zero-result wording.

**Fix:** Carry inference for the executing subset separately and compose uncertainty and search-limit wording independently.

## What the revision genuinely fixes

| Previous concern | Verdict at this HEAD |
|---|---|
| Approval lookup follows the currently open project | Fixed for the ordinary project-switch case. It uses the Thread's recorded placement. |
| Dirty file passes timestamp and commit checks | Fixed for a correctly identified file with matching evidence. The byte comparison is materially stronger. |
| Approval lookup invokes Git and can fetch objects | Fixed in `impact.rs`. |
| Unchanged function between two changed functions | Fixed for ordinary exact LCS matches. Shared declaration boundaries remain problematic. |
| Muse's conflicting `file_path` overrides `path` | Fixed. The authoritative Muse field is used. |
| Replacement copied before its size check | Fixed for replacement text. Paths remain unbounded. |
| Earlier ACP early-answer registration race | Already fixed before `ede17f17`. The current `before_held` callback registers the waiter before publication at [policy.rs:1085–1095](crates/rules-engine/src/policy.rs#L1085). |
| Proofmesh determines Allow or Deny | No direct decision dependency found. Resource contention remains. |
| Late impact response moves approval controls | The reserved space and two-line clamp address the original case. |

## Verification

- **17 focused DOM tests passed** across the approval impact, deletion review and claim timeline suites.
- Executed Proofmesh's actual symbol-selection implementation to confirm the multiline boundary counterexample.
- Checked the actual Proofmesh query and claim implementations, including evidence contents, test-only verdicts, pagination, limits and repository listing.
- Compared the hold and resolution paths against `ede17f17`.
- The Rust and desktop end-to-end suites were not run. The workspace is read-only and contains no existing Rust test binaries. The remaining counterexamples are source-level findings, not claims of end-to-end reproduction.

The worktree remains unchanged.

The release blockers are repository identity, confinement through the actual read, and protecting approval delivery from advisory work. I would also require the false-deletion, hunk-attachment and verdict-provenance findings to be corrected before exposing these answers to users.

**NO-GO**