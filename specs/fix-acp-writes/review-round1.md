**NO-GO.** The change introduces a way to bypass high-risk confirmation, restores two previously reviewed filesystem regressions, and leaves several request IDs unanswered.

I reviewed the working tree against `49ef96c9`. The saved `built.diff` matches `git diff` byte for byte. I also read the plans, earlier reviews and discussions on [#513](https://github.com/QuintinBotes/tervin/issues/513), [#514](https://github.com/QuintinBotes/tervin/issues/514), [#463](https://github.com/QuintinBotes/tervin/issues/463), [#515](https://github.com/QuintinBotes/tervin/issues/515) and [#516](https://github.com/QuintinBotes/tervin/issues/516).

## P1 findings

### P1 — A credential edit can lose its fingerprint requirement. Introduced.

**Input.** The person enables Touch ID for high-risk approvals. An agent working in `/p` sends this permission request with ordinary allow-once and reject-once options.

```json
{
  "toolCall": {
    "kind": "edit",
    "rawInput": {"path": "/p/.env"},
    "locations": [{"path": "/p/notes.md"}]
  }
}
```

**Expected.** The credential edit remains High and approving it requires Touch ID.

**Actual.** The sheet rates `/p/notes.md` Moderate. The person can approve without Touch ID. The agent still needs a human answer, but a configured protection has disappeared.

At HEAD, `edit {"path":"/p/.env"}` reaches the ordinary classifier, which finds `credentials.access`. The new subject replaces that assessment entirely. Only paths collected from locations and diffs participate in the maximum.

This also applies when the additional location is an empty string, which the collector accepts and `fold` places at the working directory.

[Subject selection](crates/tervin-app/src/state.rs#L3396) · [Classifier selection](crates/rules-engine/src/policy.rs#L843) · [Credential detection](crates/rules-engine/src/classify.rs#L3288) · [Touch ID gate](crates/tervin-app/src/macos.rs#L2812)

**Required fix.** Preserve the existing assessment as a minimum, or account for all existing risk-bearing input through structured classification. Keep the action text unchanged.

### P1 — Failed lock acquisition can still permit concurrent writes. Pre-existing race, incomplete fix.

**Input.** Two Tervin processes approve different replacements for the same existing file. A holds its exclusive lock and has completed its final metadata check. B encounters a lock-service or authorization error other than `WouldBlock` while acquiring its lock.

**Expected.** B refuses the write because it could not establish exclusive ownership on a filesystem supporting locks.

**Actual.** B proceeds unlocked. Both processes can pass their final checks before either truncates, and both can report success.

At HEAD the reservation was entirely process-local. The new implementation closes ordinary contention but treats **every other lock error** as permission to proceed. Darwin's `flock` propagates authorization and filesystem errors separately from contention. [Apple XNU `sys_flock`](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/kern_descrip.c#L5506-L5555)

[Lock acquisition and mutation](crates/agent-runtime/src/acp/mod.rs#L2526)

Allow fallback only for explicitly recognized unsupported-lock errors. Propagate unexpected failures and handle interruption deliberately.

## P2 findings

### P2 — The timeline and approval sheet can disagree about the same file. Introduced.

**Input.** A Thread has its own worktree `/worktrees/T`, belonging to project `/p`. The agent requests an edit with `rawInput: {}` and location `/p/README.md`.

**Expected.** Both surfaces report the same assessment of the file.

**Actual.** The timeline rates it High because its project root is `/worktrees/T`. The arbiter rates it Moderate because its ground also recognizes `/p` as inside the project.

At HEAD neither surface used this location. The divergence comes from the two new, independently constructed assessments. A shared Thread followed by a change of active project can produce the reverse disagreement.

[ACP root](crates/agent-runtime/src/acp/mod.rs#L339) · [Timeline ground](crates/agent-runtime/src/acp/mod.rs#L1947) · [Arbiter ground](crates/tervin-app/src/state.rs#L1743) · [File rating](crates/rules-engine/src/classify.rs#L3728)

### P2 — The lease fallback can wait indefinitely on a substituted FIFO. Introduced again.

**Input.** A macOS file provider holds a read lease on `notes.md`. An approved write triggers the lease-break notification. The provider releases the lease, and another process replaces the pathname with a readerless FIFO before Tervin retries. The person presses Stop.

**Expected.** The write is refused promptly.

**Actual.** The second `open` is blocking. It waits for a FIFO reader before descriptor validation, while holding `stopping.read()`. Stop waits behind it.

At HEAD the single blocking open had already selected the regular vnode before delivering the lease notification. The new second pathname lookup creates this particular race. It is the same finding recorded in [path review round 2](specs/fix-acp-files/review-path-round2.md#L19).

[Retry](crates/agent-runtime/src/acp/mod.rs#L2288) · [Stop guard](crates/agent-runtime/src/acp/mod.rs#L2695) · [Darwin open ordering](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/vfs/vfs_syscalls.c#L4624-L4663) · [Lease handling](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/vfs/vfs_subr.c#L12507-L12536)

### P2 — An I/O failure can falsely report that nothing was written. Introduced again.

**Input.** A person approves replacing a regular file on a userspace filesystem. Truncation succeeds, then the backend loses its backing device and returns `ENXIO` during `write_all`.

**Expected.** Report an I/O failure, with the original contents potentially lost.

**Actual.** `failed` returns `ERR_REFUSED`, says the target is not a regular file and claims it was not written. The Thread receives that incorrect warning even though truncation already happened.

HEAD preserved the underlying error. This repeats the finding in [path review round 3](specs/fix-acp-files/review-path-round3.md). Restrict the FIFO interpretation to the relevant open failure.

[Error mapping](crates/agent-runtime/src/acp/mod.rs#L2321) · [Truncation and write](crates/agent-runtime/src/acp/mod.rs#L2536) · [Warning](crates/agent-runtime/src/acp/mod.rs#L2675)

### P2 — A quoted numeric update ID can stall the agent. Introduced.

**Input.** After negotiation, an agent sends a valid `session/update` with `"id":"42"` and waits for an answer before continuing. It accepts a numeric reply for that decimal ID.

**Expected.** Show the update and answer under its supplied ID.

**Actual.** The update is shown, but `id.is_number()` is false. No answer is sent.

HEAD converted `"42"` to numeric `42` and returned `-32601`, allowing this agent to continue. Opaque text IDs such as `"update-1"` were already unanswered and remain so.

[New dispatch](crates/agent-runtime/src/acp/mod.rs#L1724) · [Previous review of this exact compatibility case](specs/fix-acp-files/review-rest-round3.md#L36)

### P2 — An update can now enter the wrong session's timeline. Introduced for numbered updates.

**Input.** Session A is established. The agent sends a numbered `session/update` naming session B, containing a completed edit of `/p/config.toml`.

**Expected.** Reject or ignore the foreign update.

**Actual.** A can receive a `PatchApplied` event attributed to Tervin, and the sender gets a successful reply.

HEAD rejected ordinary numbered updates as unsupported. The notification handler already discarded the parsed session ID for unnumbered updates. The new branch extends that behavior to numbered requests.

[Dispatch](crates/agent-runtime/src/acp/mod.rs#L1728) · [Discarded session ID](crates/agent-runtime/src/acp/mod.rs#L1858) · [Completion event](crates/agent-runtime/src/acp/normalize.rs#L366)

### P2 — Distinct target filenames can look identical. Introduced for location-only requests.

**Input.** Compare two edits with empty raw input and sole locations `/p/ab.txt` and `/p/a\u200bb.txt`.

**Expected.** The approval sheet distinguishes the two targets.

**Actual.** The filename is embedded verbatim in `request.reason`, which the sheet renders directly. The zero-width space is invisible. The secondary rendering that uses `Runs` filters out the duplicate reason.

HEAD displayed neither location. The problem already existed for other unescaped inputs.

[File reason](crates/rules-engine/src/classify.rs#L3740) · [Approval rendering](ui/src/components/ApprovalSheet.tsx#L434)

### P2 — Some mathematically integral negative IDs remain unanswered. Pre-existing, incomplete fix.

**Input.** An agent sends `fs/read_text_file` with numeric ID `-1e0` or `-1.0`, then waits.

**Expected.** The same reply as for `-1`.

**Actual.** Serde represents these spellings as floating-point numbers. `is_i64()` rejects them and `whole()` accepts only nonnegative values. The reader treats them as notifications. Positive `1e0` works.

HEAD rejected all three negative spellings. The oversized-message recovery parser also remains unsigned, so an oversized request with an early `-1` still receives no refusal.

[Classifier](crates/agent-runtime/src/acp/protocol.rs#L106) · [Whole-number conversion](crates/agent-runtime/src/acp/protocol.rs#L146) · [Cut parser](crates/agent-runtime/src/acp/protocol.rs#L212)

## Checks that passed

| Area | Result |
|---|---|
| Action text and policy patterns | The action rendering is unchanged. Exact, prefix, program and regex deny/ask rules still receive the same text. No standing grant or allow rule newly answers a `HumanOnce` request. |
| Ordinary FIFO substitution | The first nonblocking open handles the intended case. Darwin returns `ENXIO` for a readerless FIFO opened for writing. [XNU FIFO implementation](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/miscfs/fifofs/fifo_vnops.c#L256-L266) |
| Regular files and devices | I verified locally that `O_NONBLOCK` can be cleared on `Cargo.toml`, `/dev/null` and `/dev/zero`. Darwin handles regular-file flag changes directly, while device operations can reach the driver. [XNU descriptor handling](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/vfs/vfs_vnops.c#L1646-L1711) |
| Reservation cleanup | Initial metadata failures precede reservation. Failed insertion preserves the other writer's reservation. Busy, metadata, revision, nonempty-created-file, truncation and payload errors all reach removal. An acquired lock is explicitly released on those paths, although unlock errors are ignored. |
| Created-file race | The second metadata check rejects a newly created file another writer filled. The new deterministic test covers the reported schedule. |
| Reader correlation | Ordinary negotiated `-1` requests work. Response correlation remains unsigned and separate. Numeric update replies run off the reader, and Codex retains its own numeric-ID validation. |

The deferred same-size timestamp collision and full-disk data-loss cases in #463 remain pre-existing. The unbounded reply backlog in #516 also remains and now applies to negative-ID requests.

**Verification limits.** This was a read-only source review with macOS descriptor probes. `git diff --check` passed. I did not build the workspace, run the Rust tests, or reproduce the lease and concurrent-write schedules. No files were edited.

**NO-GO**
---

## What was done with each finding (builder, after the review)

- P1 credential edit loses its rating: **fixed.** The file subject is used only when it rates at
  least what the input rated as a line; the timeline takes the same floor. Test: the `.env` in
  `rawInput` beside `/tmp/notes.md` case in `an_acp_edit_is_rated_by_the_files_it_names_beside_its_input`.
  An empty location path is dropped in `parse_permission_request`.
- P1 lock errors other than contention: **fixed.** Only `ENOTSUP`/`EOPNOTSUPP` go on without a lock;
  contention is refused as a change, any other error as an error. No test: no other flock error can
  be made on demand.
- P2 timeline and sheet grounds differ: **standing, introduced, narrowed.** Only for a Thread with a
  worktree of its own and a file in the project outside it, and the timeline is the stricter
  (High against Moderate). The adapter has no view of the arbiter's ground.
- P2 lease retry meets a FIFO: **fixed to what HEAD had.** The path is looked at again before the
  waiting open; what is left is the window between that look and the open, which HEAD had between
  its check and its open.
- P2 ENXIO on a write read as a pipe: **fixed.** Only an `open_resolved` failure is read so.
- P2 quoted numeric update id: **fixed.** Answered under the number it spells, as HEAD did.
- P2 numbered update for another session: **fixed.** Not shown, and refused.
- P2 invisible characters in a file name: **standing, pre-existing class.** Every path the sheet
  shows from `rawInput` is drawn the same way; naming the file is what #513 asks for.
- P2 `-1e0`, `-1.0` ids: **fixed** for requests. The cut-line parser stays unsigned (pre-existing).
