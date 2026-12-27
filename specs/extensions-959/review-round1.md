# Review of the built diff, one round

By Codex (`gpt-6.3-astra`, read-only), a design and correctness review of the working tree against
`extensions-955` on 2026-12-27. What was done with each finding is first; the verdict follows as it was given, with the
worktree's path shortened. There was no second round, so the fixes below were not reviewed.

| Finding | What was done |
|---|---|
| 1, P1 `pack` inside the folder by its second name | Fixed, and the self-install comparison with it: both compare the device and the inode. `a_pack_is_the_same_bytes_each_time_and_tar_gives_back_what_the_digest_covers`, `the_folder_it_was_installed_from_is_offered_again_while_it_is_there`. |
| 2, P2 `._` files do not come back out of `tar` | Fixed: `pack` refuses one and says why. Same test as 1. |
| 3, P2 "nothing to install" from an old listing | Fixed: the copies are listed again before it is said. `the_same_files_are_still_listed_where_the_copy_in_use_is_not_them`. |
| 4, P2 a replacement that fails halfway | Left. It is slice 1's: the answer moves before the copy does, so a failed rename leaves the old copy asked about again. #954 changes the same lines. What this change adds to it is that the press goes away until the folder is picked once more. |
| 5, P2 a refused folder costs more than a taken one | Fixed: each file is read up to what is left of the whole. The files Tervin parses are still read whole before their smaller bound refuses them, inside that same total. `a_folder_past_a_bound_is_refused_and_not_read_in_part`. |
| 6, P2 the example goes on after a refused `hello` | Fixed: it ends. `the_example_program_ends_when_its_hello_is_refused`. |
| 7, P2 the document promises more than the workflow reader does | Fixed in the document, which now says a step's unknown key is ignored. The reader is slice 1's and was not changed. |
| 8, P3 what the document's tests cover | The document says which parts are compared, and the limit that matched by its name alone is told apart. Which fields are needed, what each is and the table of paths are not compared. |
| 9, P3 limits and conditions left out | Added: the workflow's three, a version's digits, what the depth counts, external control, the archive's names. |
| 10, P3 a form's answer | Fixed in the document. |
| 11, P3 a hidden file that is used | Fixed. `check_says_what_the_sheet_says_and_warns_only_of_what_is_so`. |

## The verdict

**Verdict: request changes.** I found one P1, six P2s and four P3s. The most important issue is reproducible on macOS with two names for the same directory.

## P1

### 1. `pack` can write the archive inside the extension

**Introduced.** [extension_cli.rs:274–289](crates/tervin-app/src/extension_cli.rs#L274)

On the Mac here, both of these paths resolve to the same directory, with the same device and inode, yet `realpath` preserves their different spellings.

```text
<worktree>/examples/extensions/evening
/System/Volumes/Data<worktree>/examples/extensions/evening
```

From the first directory, the reproducer is:

```sh
tervin extension pack "/System/Volumes/Data$PWD"
```

`into.starts_with(&folder)` is false. The archive is consequently created inside the folder it describes, changing its digest. I verified the filesystem identities and both `realpath` results without executing the write.

**Expected:** refuse when the output directory or any of its ancestors has the extension root's filesystem identity. Canonical path comparison alone cannot establish that on macOS.

The same aliasing issue affects the self-install comparison in [extension_program.rs:292](crates/tervin-app/src/extension_program.rs#L292), where it can replace the remembered authoring folder with the installed copy.

## P2

### 2. A valid archive can unpack with a different digest on macOS

**Introduced.** [extension_cli.rs:317–356](crates/tervin-app/src/extension_cli.rs#L317)

Add ordinary files `._foo` and `foo` to `evening`. Both enter the digest and the archive. Apple's `tar` interprets the first as AppleDouble metadata and consumes it.

I reproduced this using an in-memory archive with the proposed header layout and the installed `/usr/bin/tar`. Both `-tf` and `-xOf` omitted `._foo`. With `--options '!mac-ext'`, both entries were present.

**Expected:** ordinary unpacking should recover the digest-covered files, or `pack` should refuse such names and explain why. Include this case in the round-trip test.

### 3. “There is nothing to install” can be false

**Introduced.** [extensions.tsx:152–158](ui/src/surfaces/settings/extensions.tsx#L152)

1. Install `evening` and leave Settings open.
2. Change a file in the installed copy, leaving the original folder untouched.
3. Press **Read the folder again**.

The freshly inspected source matches `row.digest`, and the cached `row.problem` is still null. The UI says there is nothing to install even though the installed copy has changed and is no longer usable.

Data-only extensions have no periodic refresh here. Even program extensions have a window between polls.

**Expected:** compare against a fresh listing of the installed copy and its consent before suppressing the sheet. Test a change *after* the initial listing. The new DOM test supplies an already-stale row and misses this sequence.

### 4. A failed replacement can make the remembered folder disappear

**Existing install defect, newly visible through this feature.** [extensions.rs:372–383](crates/tervin-app/src/extensions.rs#L372), [extension_program.rs:288–300](crates/tervin-app/src/extension_program.rs#L288)

Install digest A from a folder, edit the source to digest B, and make the installed directory immutable on macOS before attempting the replacement. The fresh sibling can be written and checked, but renaming the immutable old directory fails.

Consent has already been changed to B. The old copy remains A, and the retained source record still says A. `source()` now rejects that record. The previously working extension is disabled and the shortcut disappears.

**Expected:** a failed placement that leaves the previous copy intact should preserve its previous consent and source. Restore the previous consent on this failure path and test it separately from failures before placement.

### 5. The larger file limit also increases the cost of rejected folders

**Introduced.** [extension.rs:519–538](crates/block-engine/src/extension.rs#L519), [extension.rs:636–644](crates/block-engine/src/extension.rs#L636)

A folder containing two 4 MiB regular files causes both files to be read and held before the aggregate check rejects it. That is 8 MiB of payload, apart from allocation overhead. A 3 MiB `commands.toml` is also read whole, and can be hashed, before the 256 KiB text check rejects it.

The plan's cost argument holds for accepted payloads. It does not hold for rejected ones. The former reader refused an oversized document at `fstat`.

**Expected:** pass the remaining aggregate budget into `read_up_to`, and apply the smaller bound at read time for recognized document paths. Preserve the useful distinction between an oversized document and an oversized extension.

### 6. The example never recovers from a refused `hello`

**Introduced.** [disk-space:16–29](examples/extensions/disk-space/bin/disk-space#L16)

Have the first `hello` return `not_recorded`, for example because the audit write temporarily fails. The script prints the refusal and enters its normal loop. Every subsequent contribution gets `contract`, since [extension_program.rs:621–627](crates/tervin-app/src/extension_program.rs#L621) sets `agreed` only after successful recording.

I exercised the script's request loop under the local `/bin/sh` with a simulated refusal and two iterations. It sent eight contributions without another `hello`.

**Expected:** retry the handshake with a delay, or exit with a clear error. Continuing after an individual withdrawn ask remains appropriate. The integration test stops after the first successful update.

### 7. The contract promises validation the workflow reader does not perform

**New documentation over existing behaviour.** [EXTENSION-API.md:50–52](docs/EXTENSION-API.md#L50), [workflow.rs:178–186](crates/block-engine/src/workflow.rs#L178), [workflow.rs:427–437](crates/block-engine/src/workflow.rs#L427)

This workflow has an unknown step key:

```yaml
name: Example
steps:
  - command: pwd
    working_directory: backend
```

The unknown-key pass examines top-level keys only. `RawStep::Titled` ignores `working_directory`. The extension reader accepts the workflow.

The claim about control characters also overreaches. A workflow command containing an internal newline is explicitly supported by the workflow parser.

**Expected:** state exactly which keys and characters are refused, or enforce the advertised rules. An author could otherwise believe the working directory is being honored.

## P3

### 8. The documentation tests do not establish the claimed two-way coverage

**Introduced.** [EXTENSION-API.md:10–12](docs/EXTENSION-API.md#L10), [extension_program.rs:878–983](crates/tervin-app/src/extension_program.rs#L878), [extension_programs.rs:846–870](crates/tervin-app/tests/extension_programs.rs#L846)

Changing the folder table's `palettes/*.json` to `palettes/*.toml`, changing `hello`'s required field, or marking `done` as required would escape the table assertions. The refusal example is fenced as `text`, so the socket test skips it.

The limit scanner also matches constant names without module identity. `sidecar.rs`'s 16 KiB `MAX_LINE_BYTES` passes because `ctl.rs`'s unrelated 1 MiB constant has the same name.

**Expected:** narrow the coverage claim or extend the tests. The operation names, ask mappings, listed field names and refusal vocabulary receive useful coverage already.

### 9. Several author-facing limits and prerequisites are missing

**Introduced documentation gaps over existing behaviour.** [EXTENSION-API.md:59–83](docs/EXTENSION-API.md#L59), [EXTENSION-API.md:250–278](docs/EXTENSION-API.md#L250)

Concrete examples:

- `version = "1000000000.0.0"` fails the nine-digit component limit.
- A workflow with 65 steps, a 201-character name, or an 8,193-byte step fails despite fitting the documented file limit.
- `a/b/c/d/file` reaches the depth refusal. The stated four-folder limit counts the extension root.
- A program cannot start while external control is off, even when Rules allow it.
- A 101-byte filename without a slash passes `check` and fails `pack`.

See [extension.rs:308–311](crates/block-engine/src/extension.rs#L308), [workflow.rs:59–66](crates/block-engine/src/workflow.rs#L59), [workflow.rs:226–246](crates/block-engine/src/workflow.rs#L226), and [sidecar.rs:551–553](crates/tervin-app/src/sidecar.rs#L551).

**Expected:** explain these constraints or link the applicable format references.

### 10. The documented form reply is too strong

**Introduced documentation over existing behaviour.** [EXTENSION-API.md:200–201](docs/EXTENSION-API.md#L200)

Submit the documented form with `disk` selected and optional `below` empty. The answer omits `below`. Pressing Escape also produces `cancelled` without withdrawing the ask.

Both behaviours are explicit in [FormSheet.tsx:48–83](ui/src/components/FormSheet.tsx#L48).

**Expected:** document omitted optional values and both cancellation routes. Clarify at line 87 that `nonce` belongs on requests. Replies do not carry it.

### 11. Hidden files that contribute something escape the warning

**Introduced.** [extension_cli.rs:242–251](crates/tervin-app/src/extension_cli.rs#L242)

Rename `evening.json` to `.evening.json` inside `palettes/`. It remains a valid palette and enters the digest, but `Adds::Palette` skips the hidden-file warning.

**Expected:** check for hidden path components before the `Adds::Nothing` filter, as the plan describes.

## What checked out

- **`new`** validates the id before creating the directory, and uses exclusive creation for files. Existing directories, existing files and dangling links are refused.
- **`check`** shares `read_folder` and `files_of` with inspection. I found no separate validation implementation or ordinary refusal-message divergence.
- **Ustar encoding** has the correct offsets, octal widths, checksum calculation, padding, end blocks and byte-based name split. The archive uses the digest's sorted file list and normalized executable modes.
- **Folder consent** follows the existing sheet and digest check. Ordinary successful replacements update the source, agreeing to a changed copy retains it, missing source directories disappear from fresh listings, and removal deletes the key. `settings_set` reserves the prefix.
- **Socket behaviour** appears unchanged. The table preserves the old wildcard treatment of `kind` for `read-form` and `list-panes`, and all nine refusal spellings and their branches match.
- **Parsed file limits** remain enforced for the manifest, recognized palettes, recognized workflows and root `commands.toml`. The shared `.tervin/` reader retains its former bound.

## Verification

I read the tracked diff, all listed untracked files, the plans, and the relevant existing readers and callers. I ran read-only filesystem identity checks, `/bin/sh` syntax and loop probes, and in-memory archive checks against macOS `tar`. Both examples also passed the existing debug binary's `check`, although that binary predates the latest source edits.

I did not rebuild, run the full suites, write archives to disk, or exercise the live Settings window. The working tree was left unchanged.

**Final verdict: request changes.** Fix the containment guarantee first, then the archive round trip, stale Settings comparison, replacement failure handling and read budgets before merging. The socket refactor itself looks sound.
