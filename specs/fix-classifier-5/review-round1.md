# Design and correctness review

Reviewed `a7d3a9d9..4a3a15ac` on `fix-classifier-5`, including all four requested files and the downstream permission checks.

**I found five P1 regressions and three P2 findings.** The most serious problems are lost command readings, broader allow coverage, and a standing approval that can cross search directories.

## P1 — Blocking regressions

### 1. `--user` can lower a network write and broaden allow coverage

**Introduced by `4a3a15ac` · #519**

```sh
xargs -I X kubectl --user X create namespace demo
```

With a valid Kubernetes username supplied on stdin.

| Before | After | Expected |
|---|---|---|
| High | Low | High |

In [classify.rs:1738–1778](crates/rules-engine/src/classify.rs#L1738), `input_decides` previously treated `X` as the first non-option word. Since it was the replacement marker, the command received `execution.unread`.

Adding `--user` to `TAKES_A_VALUE_FIRST` makes the scanner skip `X` and select `create`. That word is fixed, and `create` is absent from the deployment check at [classify.rs:3346](crates/rules-engine/src/classify.rs#L3346). No other reading restores High.

This also broadens an allow rule matching `^(xargs|kubectl) `. Previously the Bash expansion was unread, preventing coverage. Now both the wrapper and child match and pass [policy.rs:239–266](crates/rules-engine/src/policy.rs#L239).

**Fix:** Retain both interpretations of the option for risk assessment and require allow coverage under both.

### 2. Escaped quotes can hide a destructive command behind `+=`

**Introduced by `4a3a15ac` · #519**

```sh
:; A=it\'s B+=x rm -rf build
```

| Before | After | Expected |
|---|---|---|
| High | Low | High |

The new reverse quote scan in [classify.rs:957–987](crates/rules-engine/src/classify.rs#L957) does not account for escaped quotes.

- Previously, the scan identified `A=it\'s` as the preceding assignment. The Bash reading rewrote `B+=x` to `B=x` and reached `rm`.
- Now the escaped apostrophe opens a quote during the reverse scan. It consumes the preceding separator, reaches the initial `:`, and rejects the assignment.
- The other readings treat `B+=x` as the program because [take_prefix](crates/rules-engine/src/classify.rs#L624) does not accept `+` in assignment names.

I verified the shell interpretation using a harmless `printf` replacement.

**Fix:** Make assignment recognition escape-aware and preserve the previous recognition path independently.

### 3. Joined here-document delimiters can hide commands after the real delimiter

**Introduced by `4a3a15ac` · #519**

```sh
: <<-EOF
E\
	OF
text '
EOF
rm -rf build
# '
```

The `OF` line begins with one literal tab.

| Before | After | Expected |
|---|---|---|
| High | Low | High |

At [classify.rs:1203–1231](crates/rules-engine/src/classify.rs#L1203), the new implementation removes leading tabs from each physical line before joining backslash-newline continuations.

Bash joins these lines first. The resulting word contains an internal tab, `E<TAB>OF`, which does not terminate the here-document.

HEAD instead constructs `EOF` and stops early. It subsequently interprets the apostrophe in `text '` as an opening quote, hiding the deletion until the final apostrophe. The original and frozen readings also encounter that quote.

The base Bash reading skipped the complete body and found `rm`.

I confirmed the delimiter distinction using `/bin/bash -n`, without executing the deletion.

**Fix:** Apply tab removal to the joined logical line. Preserve the previous here-document reading alongside the new one.

### 4. Search approvals can cross directories

**Introduced by `e1e44a73` · #521**

Assume an existing project `/p`, with directories `/p/a` and `/p/b`, and the same Claude thread and cwd `/p`.

Approve the first request for the Task, then issue the second.

```json
{"pattern":".env","path":"/p/a"}
```

```json
{"pattern":".env","path":"/p/b"}
```

Both requests use `Glob`.

| | Before | After | Expected |
|---|---|---|---|
| Classification | High | High | High |
| Second request | Held | Allowed | Held |

The problem is the grant identity.

- [state.rs:3467–3484](crates/tervin-app/src/state.rs#L3467) selects `.env` as the higher-rated subject.
- [state.rs:3561–3567](crates/tervin-app/src/state.rs#L3561) then uses that subject's path as the grant key. The existing directory-specific branch becomes unreachable.
- Both actions render as `Glob .env`, and both file keys resolve to `/p/.env`.
- [policy.rs:1436–1475](crates/rules-engine/src/policy.rs#L1436) can consequently reuse the first grant for the second directory.

This reverses the directory isolation established by #606. `Grep` has the same problem when its `glob` wins the rating comparison.

**Fix:** Separate the subject chosen for classification from the identity used for approval. Preserve the search directory in the grant key.

### 5. Additional `env` readings consume the existing expansion budget

**Introduced by `4a3a15ac` · #519**

Concrete input, expressed as a Rust string construction to avoid printing 85 repeated commands.

```rust
let line = "env -S 'echo\\_ok'; ".repeat(85)
    + "env -iS 'env sudo make install'";
```

| Before | After | Expected |
|---|---|---|
| Critical | High | Critical |

The expansion budget is 256 steps at [classify.rs:748](crates/rules-engine/src/classify.rs#L748).

Previously each repeated command consumed two steps. The Bash reading therefore reached the final nested `sudo` and reported Critical.

The additional `\_` interpretation at [classify.rs:2038–2043](crates/rules-engine/src/classify.rs#L2038) consumes another step per repetition. After 85 repetitions, 255 steps have been used. The final outer `env` consumes the last step. Its child reaches the budget guard at [classify.rs:1847](crates/rules-engine/src/classify.rs#L1847), leaving the nested `sudo` undiscovered.

The other readings do not unpack the clustered `-iS` string. The remaining unread finding is High.

**Fix:** Give additional interpretations independent budgets, or complete the existing interpretation before spending resources on alternatives.

## P2 — Incorrect ratings

### 6. An interpreter receiving a redirected script still passes at Low

**Pre-existing, incompletely addressed by `4a3a15ac` · #519**

```sh
node < script.js
```

| Before | After | Expected |
|---|---|---|
| Low | Low | High |

The new helper explicitly names this example in its documentation at [classify.rs:2217–2225](crates/rules-engine/src/classify.rs#L2217).

In the original reading, `<` becomes the first non-option operand, so the helper returns false. In the normalized readings, the redirection has already been removed, so `seg.raw.contains('<')` is false.

The same issue affects `python3 < script.py`. The added test uses `node - < script.js`, which succeeds because of the explicit `-`.

**Fix:** Carry input-redirection information through parsing independently of the argument list.

### 7. Syntax checking through stdin now prompts

**Introduced by `4a3a15ac` · #519**

```sh
node --check -
```

| Before | After | Expected |
|---|---|---|
| Low | High | Low |

[reads_its_program_from_input](crates/rules-engine/src/classify.rs#L2219) treats the first `-` operand as unconditional execution. Node's `--check` mode only checks syntax.

I confirmed this locally by supplying a JavaScript statement that would throw if executed. Node returned success.

**Fix:** Recognize explicit syntax-only modes before treating stdin as executable code.

### 8. Literal GraphQL comments now trigger a write prompt

**Introduced by `4a3a15ac` · #519**

```sh
gh api graphql -f 'query=# $owner
{ viewer { login } }'
```

| Before | After | Expected |
|---|---|---|
| Low | High | Low |

At [classify.rs:3620–3634](crates/rules-engine/src/classify.rs#L3620), any dollar sign or backtick within a GraphQL comment causes the query to be classified as a write.

The entire field is single-quoted. The shell performs no expansion, and the GraphQL operation is a read. Argument parsing has already discarded the quoting information.

**Fix:** Apply the expansion check using shell quoting provenance.

## P3 — Design and test coverage

- **Introduced.** The new #519 positive tests accept any level at or above the expected level. That conceals accidental High-to-Critical increases.
- **Pre-existing.** The frozen `c1a352a` floor protects an older classifier. It cannot establish monotonicity against `a7d3a9d9`. The same limitation applies to allow coverage. This change needs differential tests against its immediate base.

## Verification

| Check | Result |
|---|---|
| Everyday fixture, 168 lines | PASS |
| New #528 and #519 tests | PASS |
| Reviewed-change fixture | PASS |
| Existing frozen-floor and allow-coverage corpus | PASS |
| Seven additional targeted classifier tests | PASS |
| `git diff --check` | PASS |

The seven changes in `054/changed.tsv` preserve their existing levels and change only the leading rule. I found no blocking issue in the direct `rm` classification change.

I ran the existing compiled rules-engine tests. The managed environment rejected creation of temporary comparison builds, so the counterexample ratings above are source-traced against both revisions. I did not independently execute the arbiter tests. The working tree remains unchanged.

**Recommendation:** Keep #528, correct the grant identity in #521, and preserve the previous readings and their budgets in #519 before merging. The passing frozen-floor tests do not establish the requested invariant.

**NO-GO**