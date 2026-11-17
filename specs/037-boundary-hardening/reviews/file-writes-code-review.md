# Spec 037 review: file-writes-code

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-file-writes-code.txt` (codex-cli 0.169.0; 106,655 tokens) against ced98f4b on wave-3-boundary-build. The final answer is recorded below unedited.

```

One T034 correctness issue blocks sign-off: the Spec’s directory comparison rejects valid saves on a case-insensitive volume.

Reviewed `ced98f4b` read-only. No files changed. I inspected the recorded gates; I did not rerun builds, tests, or mutation experiments.

1. **The generalised walk preserves the notebook’s checks and accounting.** Comparing its body before and after `050dd3de`, it is identical after substituting the caller’s code and noun, ignoring comments and formatting. That includes creation records, failed-identity refusal, identity checks before continuing, all-directory sampling, reverse cleanup, and every disclosure. Both supported-platform callers receive the intended code and noun through [commands.rs:10001](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:10001).

   **P3, inherited:** the unsupported-platform implementation ignores `Saving` and returns `confined_writes_unbuilt`, whose code is always `write_failed`. Consequently, a notebook refusal there still lacks `notebook_not_written`. This existed before the refactor; it is not a behaviour change. See [commands.rs:10292](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:10292) and [commands.rs:7484](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:7484).

2. **P2 — The Spec predicate compares filesystem identity using case-sensitive spelling.** At [work.rs:2331](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/work.rs:2331), only the root is canonicalised; the appended `.tervin/specs` retains its literal spelling.

   Concrete input: a case-insensitive APFS project containing the real, committed directory `/project/.tervin/Specs` and regular file `demo.md`, already listed in the board. There are no symlinks, and no swap is necessary. The reading routes accept `.tervin/specs`; the walk opens the same directory and returns its kernel spelling, `/project/.tervin/Specs/demo.md`. The regular-file check passes and approval is invalidated. `replace_beside` then receives `/project/.tervin/Specs` from `F_GETPATH`, compares it against `/project/.tervin/specs`, and refuses. Nothing is written anywhere; the original file remains, but its approval has been withdrawn.

   A case-only rename `specs → Specs` at `SpecPoint::Walked` produces the same refusal from an initially lowercase layout.

   Equality with the **fixed Specs location** is the correct restriction. Substituting `inside_tervin` would permit, for example, a Specs directory renamed to `.tervin/specs.old` during the walk. The comparison must accommodate the filesystem’s spelling without authorising another directory or following a replacement link.

   A stable project-root symlink is handled correctly: the walk and the predicate both resolve the root. I found no repository-link sequence that makes the equality predicate accept an outside directory within the documented threat model.

3. **The approval ordering remains conservative, although some refusals move earlier.** Walk and file-check failures precede [work.rs:2325](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/work.rs:2325); writer failures follow it.

   For example, after a Spec was listed and approved, make its directory mode `0111` for an ordinary non-root owner. Previously, directory metadata and the file check could pass, approval was invalidated, and temporary-file creation failed. The new walk’s read-only directory open fails before invalidation. The unchanged document retains its approval, which is truthful.

   After invalidation, the persisted row remains `Clarifying`, with no approved digest; `approved_at` remains historical. No write refusal restores approval.

   **P3, inherited:** the rendered Specs view can still show the former approval after a writer refusal. Its failure handler posts a notice without refreshing the summary: [useSpecs.ts:337](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/surfaces/specs/useSpecs.ts:337) and [useSpecs.ts:356](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/surfaces/specs/useSpecs.ts:356). The separate read-back issue below also means this approval conclusion should not be extended to every metadata field.

4. **P2, separate task — The read-back can read outside the project and persist foreign metadata.** The relevant operations are [work.rs:2336](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/work.rs:2336), [work.rs:1857](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/work.rs:1857), and [work.rs:2343](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/work.rs:2343).

   Concrete input: `/project/.tervin/specs/demo.md` is regular; `/outside/demo.md` is a regular, below-limit document containing private text and a frontmatter title; the repository commits `escape -> /outside`.

   After the writer’s successful second location sample, but before `read_snapshot`, rename `.tervin/specs` to `.tervin/specs.old` and move `escape` to `.tervin/specs`. The edited text was written inside the project. The subsequent metadata check and read follow the ancestor link and read `/outside/demo.md`; its title and other frontmatter can then be saved into the board. The final `read_spec_locked` can refuse the directory link, but that does not undo the outside read or metadata update.

   This is an existing read-confinement problem requiring its own task. It does not defeat the confined write or restore approval, and it is not an additional T034 blocker. It does qualify question 3: foreign metadata can remain after a later read refusal.

5. **The three tests exercise their named properties on macOS/Linux.**

   - [work.rs:4481](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/work.rs:4481) leaves the outside directory empty, so the regular-file check permits the absent destination and the refusal reaches the writer. It checks both outside-directory contents and the untouched original.
   - [work.rs:4522](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/work.rs:4522) exercises the committed ancestor-link swap before directory creation. Path-based creation would leave `/outside/specs`, which its assertion detects.
   - [commands.rs:14547](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:14547) plants the link at the actual generated temporary name. It tests the combined exclusive/no-follow protection; it does not independently prove each flag necessary. With both protections removed, the stated write-through follows from the code and fails its assertions.

   The recorded failing runs support these conclusions; I did not reproduce them. The Spec checkpoints and hook storage are compiled under `#[cfg(test)]`, including [work.rs:4129](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/work.rs:4129). A release build has an empty walk callback and no reachable Spec hook.

6. **The requested SECURITY and ARCHITECTURE descriptions accurately describe the write mechanism and its disclosed limitations.** They name four editor saves, preserve the sampling and cleanup qualifications, describe approval withdrawal conservatively, and explicitly exclude ACP. They do not claim confined Spec reads. See [SECURITY.md:521](/Users/quintinbotes/Projects/tervin-boundary-build/SECURITY.md:521) and [ARCHITECTURE.md:1456](/Users/quintinbotes/Projects/tervin-boundary-build/docs/ARCHITECTURE.md:1456).

   **P3:** the shared walk’s own comment still says `replace_beside` asks `inside_tervin` again, which is now true only for the notebook caller: [commands.rs:9959](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:9959).

**NO-GO for T034 as committed.** Fix item 2’s comparison to accept the fixed Specs directory under valid case-insensitive spellings while retaining project anchoring and link refusal. Add a positive mixed-case-directory regression. The separate read-back task and inherited P3s do not block T034.
```
