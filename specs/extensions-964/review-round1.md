# Review, round 1 (gpt-6.3-astra, read only, the built diff)

## Findings

I reviewed `git diff extensions-955`, both untracked files, the plans, the documentation and the surrounding launch and removal code. This was a static review. I changed nothing and ran no application, extension or test. I did not perform adversarial sandbox testing.

### P2 — Remove can leave an extension permanently impossible to reinstall

`crates/tervin-app/src/extension_program.rs:270–303, 496–500`  
**Introduced by this change.**

Suppose the private folder has been replaced by a regular file. `make_home` explicitly handles that case, but `delete_home` uses `remove_dir_all` for both deletion attempts.

1. Remove deletes the installed copy and its consent record.
2. Both attempts to delete the regular file fail with `ENOTDIR`.
3. Installing another extension under that ID calls `delete_home` again and fails before placing the new copy.

The permissions repair cannot turn a regular file into a directory. I checked the installed Rust 1.97.1 implementation of `remove_dir_all` to confirm its behaviour for a regular file at the deletion root.

### P2 — A failed self-test hides the network request on the installation sheet

`ui/src/surfaces/settings/extension-program.tsx:33–49, 55–60`  
**Introduced by this change.**

1. The self-test fails during this launch.
2. The person inspects an extension declaring `network = "Checks the cluster"`.
3. The sheet displays the self-test failure and “The author's reason: Checks the cluster”. It omits the sentence explaining that the program requests network access.

Installation remains available. On a subsequent launch where the check passes, that consent covers network access.

This contradicts `SECURITY.md:1183`, which promises that the sheet identifies the requested access alongside its reason. The failed state needs to describe the request without claiming that confinement works.

### P2 — The row can describe a different confinement policy from the running program

`crates/tervin-app/src/extension_program.rs:375–407`  
**Introduced by this change.**

1. Start a confined program so that the launch-wide self-test has passed.
2. Start an unconfined extension.
3. Its installed manifest changes to a valid manifest without `unconfined`.
4. Read the program rows before the supervisor detects the changed digest.

The row takes `running` from the existing run but prefers confinement from the newly read manifest. It can therefore say that macOS keeps the running program from the person's files and network while that process is still unconfined.

The accepted two-second delay in detecting changes does not require the page to misdescribe the process during that interval.

### P2 — A valid control socket path can become too long for the confined program

`crates/tervin-app/src/extension_program.rs:318–346`  
**Introduced by this change.**

Consider a home directory reached through a short symbolic path whose resolved location is considerably longer.

`paths::socket_dir_for` checks the original pathname against the socket length budget, and the control server binds using that pathname. The new launch code canonicalizes its parent and gives the resulting pathname to the program.

If the original socket pathname is 90 bytes and resolving its parent adds 30 bytes, the server can bind successfully, but the confined program receives a 120-byte socket pathname. That exceeds the 103-byte macOS limit already documented in `crates/tervin-core/src/paths.rs:84–91`.

The program starts but cannot speak to Tervin.

### P2 — The confined spawn introduces an unbounded wait that can block Remove

`crates/tervin-app/src/confine.rs:114–119`  
`crates/tervin-app/src/sidecar.rs:1557–1578`  
**Introduced by this change.**

Adding `pre_exec` makes Rust use the fork-and-exec path for this launch. The repository already describes a macOS race involving that path in `crates/tervin-core/src/binaries.rs:956–960`.

When a concurrent long-lived process launch keeps the spawn acknowledgement pipe open, `command.spawn()` can remain blocked even though the extension has executed. Here that call holds `shared.group`.

Remove subsequently waits for that lock through `stop_and_wait` and `signal`. Its nominal timeout cannot bound the wait because it has not reached the timeout loop yet. Quit is affected by the same locking arrangement.

The previous absolute-path extension launch could use `posix_spawn`. The added `pre_exec` changes that.

### P2 — The deletion check treats every filesystem error as absence

`crates/tervin-app/src/extension_program.rs:270–273`  
**Introduced by this change.**

If the private folder exists but its parent is temporarily inaccessible, `symlink_metadata()` can return `PermissionDenied`. The function returns success without deleting anything.

Remove can consequently report that it deleted the private folder when it did not. A fresh installation also relies on this same check to establish that no previous home remains.

Only `ErrorKind::NotFound` establishes absence.

### P3 — The self-test ignores unsuccessful exit status and cleanup errors

`crates/tervin-app/src/confine.rs:181–190, 245–280`  
**Introduced by this change.**

The exit status is used only when an expected output line is missing. A probe that produces all six expected records and subsequently exits unsuccessfully is accepted.

The results of killing and reaping the decoy and removing its directory are also discarded. The function can return `Ok(())` despite incomplete cleanup.

### P3 — An existing private folder is accepted regardless of its mode

`crates/tervin-app/src/extension_program.rs:252–260`  
**Introduced by this change.**

An existing directory immediately returns success. A previous run that left its home unwritable can leave the next run with an unusable `HOME` and `TMPDIR`. The promised 0700 mode is requested only when creating the directory.

### P3 — The documentation is inconsistent about the network-enabled case

`docs/EXTENSIBILITY.md:99–103`  
`SECURITY.md:1190–1194`  
**Introduced by this change.**

The extensibility document describes the self-test requirement for a program declaring neither key. The implementation also requires it for `network`.

The security document describes the connection as refused inside without explaining that the third self-test run requires it to succeed. The distinction matters because these are two different supported policies.

## Test coverage

These are additional **P3 findings, all introduced by this change**.

| File and line | Finding |
|---|---|
| `crates/tervin-app/tests/extension_programs.rs:137–154, 177–182, 712–717` | The fixture runs the self-test before exercising Start, substitutes an unconfined manifest when it fails, and skips the failure test in that situation. It does not establish first-start behaviour or refusal on an unsupported system. |
| `crates/tervin-app/tests/extension_programs.rs:1175–1205` | The concurrent Start and Remove test now explicitly uses an unconfined program. It cannot catch a private folder being created after Remove. |
| `crates/tervin-app/tests/extension_programs.rs:759–774` | The private-folder test never establishes that `chflags` and `chmod` succeeded. The script continues after either fails, so a successful deletion can pass without exercising the intended repair. |
| `crates/tervin-app/tests/extension_programs.rs:564–576, 603–610` | The decoy test classifies every unsuccessful command as a refusal. A missing executable, an interpreter error or an unrelated filesystem error can satisfy the expected negative result. |
| `crates/tervin-app/tests/extension_programs.rs:542–555` | Both listener threads own their listeners and loop indefinitely. Dropping `Decoys` removes the socket pathname and reaps the child, but leaves the listener threads alive until the test binary exits. |
| `ui/src/surfaces/settings/settings.extensions.dom.test.tsx:319–332` | The UI matrix omits the combination of `network` and a failed check, allowing the missing access disclosure above to pass. |

## What looks correct

From the control flow I reviewed:

- The default manifest policy is confined. The two exceptions are mutually exclusive, and their reasons are covered by the existing manifest digest.
- Both immediate and approved starts converge on the extension command builder. Its confined branch requires `confine::check()` again.
- `OnceLock` caches the self-test result, and the production IPC entry points execute the work through `blocking`.
- The project-sidecar command construction and the unconfined extension environment retain their previous behaviour.
- The caller identity comparison still uses the recorded process ID and kernel start time.

These are static observations. I cannot certify the runtime confinement guarantees from this review.

## Verdict

The consent display, private-folder lifecycle and launch synchronization issues warrant correction before merging. The tests also need to exercise the confined lifecycle directly.

**NO-GO**

---

## What was done

No second round, by the owner's rule of 2026-12-10. The tests are in `extension_programs.rs` unless said.

| Finding | Answer |
|---|---|
| P2, Remove and a file in the folder's place | Fixed: a file or a link there is deleted as one. `its_private_folder_outlives_a_stop_and_an_update_and_goes_with_the_extension` |
| P2, a failed check hides the network request | Fixed: the sheet and the row say that it asks to use the network. `says_that_macos_keeps_a_program_from_anything_only_after_the_check_passed` in `settings.extensions.dom.test.tsx` |
| P2, the row of a running program | Fixed: it has the confinement of the run. `the_row_of_a_program_that_runs_says_what_that_one_was_started_with` |
| P2, a socket's real path that is too long | Fixed as a refusal: such a program does not start and the row says why. Handing it the shorter name would not work, because it may not follow the link in it. Not tested |
| P2, an unbounded wait at the spawn | Fixed: `binaries::spawn_whole`, 10 seconds. The wait itself was not reproduced, so that has no test |
| P2, any error taken for absence | Fixed: only "not found" is. Same test as the first |
| P3, the self-test and an exit that is not 0 | Fixed. A decoy folder that cannot be deleted is still not a failure of the test: it holds nothing |
| P3, the mode of a folder that is there | Left. The program set it, and following it with a `chmod` by name is how Tervin could be led to another file |
| P3, the documents and `network` | Fixed |
| P3, tests | The first start of a launch, a start that meets a Remove, the folder that is hard to delete and "Operation not permitted" are each asserted now. Refusal on another system has no test: this is the only system there is here. The listener threads end with the test binary |
