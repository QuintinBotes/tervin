# #450, #452 and #451, the one review

Codex, read-only, on `52488fad`, `6e2c49fc` and `abc61a28`. Neither a new refusal in the host nor any other protected surface is in them, so one round, for correctness. #451 is NO-GO over a `resolution:` line inside a code fence, which the parser already read as the answer at `d896e65d`; its finding now says what Tervin reads rather than what the file says, and the parser is left for an issue of its own. The verdict, verbatim:

---

**#450 and #452 fix their reported UI failures. #451 reports an ordinary disagreement correctly, but it can also tell the reviewer that two matching answers disagree.** I reviewed section C against `d896e65d` by tracing the code and assertions. I ran no test suites and changed no files.

### Findings

**P2 · INTRODUCED · #451 — A Markdown example can produce a false disagreement.** Store `SQLite` as the board answer to `Which database?`, save the following file, and reopen it.

~~~~markdown
## Open questions
- Which database?
  resolution: SQLite

Example syntax:
```text
resolution: Memory
```
~~~~

The finding says the file answers `Memory` and Tervin answers `SQLite`. The answer directly beneath the bullet is `SQLite`. The parser keeps the preceding question active across the paragraph and code fence, so the example overwrites the parsed resolution. At `d896e65d` the parser made the same mistake, but the question displayed `SQLite` and no finding falsely claimed a disagreement (`work.rs:2689`). The new user-visible error comes from treating that parsed value as the bullet’s answer. [Documented resolution syntax](/Users/quintinbotes/projects/tervin-fix-consent-spec/crates/block-engine/src/spec_file.rs:52) · [Parser assignment](/Users/quintinbotes/projects/tervin-fix-consent-spec/crates/block-engine/src/spec_file.rs:375) · [New finding](/Users/quintinbotes/projects/tervin-fix-consent-spec/crates/tervin-app/src/work.rs:2575)

**P2 · PRE-EXISTING · #451 — The reverse input hides a real disagreement.** Keep the board answer `SQLite`, put `resolution: Memory` directly beneath the bullet, and put `resolution: SQLite` in the example. On reread, the example wins again. The question displays `SQLite` and the reviewer gets no disagreement finding. `d896e65d` gives the same outcome through the same parser assignment and board-answer precedence. [Parser](/Users/quintinbotes/projects/tervin-fix-consent-spec/crates/block-engine/src/spec_file.rs:379) · [Board-answer precedence](/Users/quintinbotes/projects/tervin-fix-consent-spec/crates/tervin-app/src/work.rs:2517)

**P1 · PRE-EXISTING · #450 — A window that saw a *single* question can still answer a different bullet.** A opens one `Retain logs?` bullet. B copies it below the original, rewords the original to `Retain audit logs?`, and gives that original a file resolution. A submits `Yes` without refreshing. The copied bullet now shows `Yes`, and both questions count as answered for approval. `d896e65d` does exactly the same thing: the host checks that the submitted row belongs to the Spec, writes it, and joins it to the surviving text (`work.rs:3025`, `3044`, `2490`). This is a limit of the section C fix. In the reported case, where A actually saw both copies, A has no Resolve control to press. [UI guard](/Users/quintinbotes/projects/tervin-fix-consent-spec/ui/src/surfaces/specs/SpecFiles.tsx:318) · [Host write](/Users/quintinbotes/projects/tervin-fix-consent-spec/crates/tervin-app/src/work.rs:3055) · [Text join](/Users/quintinbotes/projects/tervin-fix-consent-spec/crates/tervin-app/src/work.rs:2490)

**P3 · INTRODUCED · #450 and #452 — Rendering the question list now takes quadratic work.** For 1,000 distinct questions, the duplicate check visits 1,000,000 entries, and building the keys copies and scans another 499,500 prefix entries. Editing the Spec text repeats that work on each render. `d896e65d` used `key={question.id}` at `SpecFiles.tsx:315` and made neither scan. This is a source-level cost; I did not measure a UI stall. [Question rendering](/Users/quintinbotes/projects/tervin-fix-consent-spec/ui/src/surfaces/specs/SpecFiles.tsx:313)

### Would the new tests fail without each fix?

| Commit | Result by inspection |
|---|---|
| `52488fad` · #450 | **Yes.** The baseline renders an input and button on both unresolved copies, failing the first absence assertion. The guard compares text, so it also covers a fresh Save that returns different row IDs for identical bullets. The fixture exercises only the shared-ID case. [DOM test](/Users/quintinbotes/projects/tervin-fix-consent-spec/ui/src/surfaces/specs/specs.files.dom.test.tsx:355) · [Fresh row creation](/Users/quintinbotes/projects/tervin-fix-consent-spec/crates/tervin-app/src/work.rs:2488) |
| `6e2c49fc` · #452 | **Yes, even with #450 retained.** The test types `Redis` while `Q?` is unique, refreshes to `Q?, Q?`, then to `R?, Q?`. With the old key, React’s lookup retains only the last old `Q?` and leaves an extra DOM row. With the new keys there are exactly two rows, `R?` is empty, and `Q?` retains `Redis`. Inserting an unrelated question above either also leaves its key stable. [DOM assertions](/Users/quintinbotes/projects/tervin-fix-consent-spec/ui/src/surfaces/specs/specs.files.dom.test.tsx:368) · [Occurrence key](/Users/quintinbotes/projects/tervin-fix-consent-spec/ui/src/surfaces/specs/SpecFiles.tsx:316) |
| `abc61a28` · #451 | **Yes.** Without the commit, the `Memory`/`SQLite` case finds zero copies of the expected warning and requires one. Two gaps matter: the equal and absent cases reject only that exact sentence, and successful host approval does not prove the finding’s `blocks_approval` flag is false. The UI reads that flag separately. [Rust assertions](/Users/quintinbotes/projects/tervin-fix-consent-spec/crates/tervin-app/tests/spec_files_and_review_state.rs:457) · [Host approval check](/Users/quintinbotes/projects/tervin-fix-consent-spec/crates/tervin-app/src/work.rs:2971) · [UI approval check](/Users/quintinbotes/projects/tervin-fix-consent-spec/ui/src/surfaces/specs/SpecFiles.tsx:271) |

| Issue | Verdict |
|---|---|
| **#450** | **GO** — a window displaying duplicate text cannot submit from either occurrence. |
| **#452** | **GO** — the stale extra row is removed and the draft follows the surviving question text. |
| **#451** | **NO-GO** — a later example can manufacture a disagreement or conceal the one directly beneath the bullet. |