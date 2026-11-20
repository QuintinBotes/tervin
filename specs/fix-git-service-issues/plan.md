# Plan: a hunk selected by what was drawn (#156), and Review's diff kept to the project (#270)

Branch `fix-git-service-issues`, cut from `origin/v3-p4-models`. Both issues change the IPC
command surface in `crates/tervin-app/src/commands.rs`, so this plan and its review come before
their code. The branch's other six issues are internal to `git-service` and have landed in their
own commits. Two of those commits are the ground this plan stands on:

- #209: each `Hunk` keeps `raw`, the hunk exactly as git printed it, `@@` line included, every
  line with its own ending (`\r` kept). `patch_for_hunks` applies those bytes back and leaves
  `old mode`/`new mode` out of the file header.
- #266: `raw` is `Vec<u8>` (`#[serde(skip)]`), git's output is parsed as bytes, and a path that
  is not UTF-8 is an error rather than a lossy name.
- Also landed: every git child `git_diff` and `git_apply_hunks` start runs through `contained`
  (no fsmonitor, hooks, textconv or repository-named filters, no lazy fetch; #241, #265).

## #156: a hunk is selected by what was drawn, not by its position

**Today.** `git_apply_hunks(path, mode, hunks: Vec<usize>, reverse, cached, root)` reads the
file's diff again and builds the patch from those indices. An index names a hunk only in the diff
it came from. Review (`useChanges.ts`, `apply`) sends every index of a file and first compares a
fresh `git_diff` with what it drew. That narrows the gap and does not close it: a file changed
between that compare and the host's own read is applied by index, and a hunk above the drawn ones
shifts every index by one.

**Change.**

1. `git-service`'s `Hunk` gains `pub digest: String`, the lowercase hex SHA-256 of `raw`,
   computed in the parser. It is serialized; the webview never hashes, it echoes what Rust sent.
   `sha2 = "0.11.0"`, already a dependency of block-engine, tervin-app and tervin-work.
2. `FileDiff::patch_for_digests(&self, digests: &[String]) -> Option<Vec<u8>>` replaces
   `patch_for_hunks` (one caller). `None` when the list is empty, when any digest names no hunk
   of this diff, or for a binary file.
3. `git_apply_hunks(path, mode, hunks: Vec<String>, reverse, cached, root)`: `hunks` becomes the
   digests of the hunks drawn. The command keeps its name. When any digest is not in the fresh
   diff it applies nothing and answers code `diff_changed`, "That file changed after Review read
   it; nothing was applied." `no_diff` stays for a file with no diff at all.
4. Interface: `api.ts` `Hunk.digest: string`; `gitApplyHunks(path, mode, hunks: string[], …)`;
   `useChanges.ts` passes `file.hunks.map((h) => h.digest)`. The client's own re-read and compare
   stays (it names the file with `review.changedSince` before anything is written); the host's
   check is the one that binds. Test fixtures that build a `Hunk` gain `digest`.

**What the digest binds.** The `@@` line (both positions, both counts, the section) and every
line's bytes, `\r` and `\ No newline at end of file` included. So two hunks of one file never
share a digest, because their `@@` lines differ; a hunk whose lines are unchanged but whose
position moved is refused, because the person looked at other line numbers; a line whose ending
changed from CRLF to LF since it was drawn is refused.

**What it does not bind, stated rather than closed.** `git apply` reads the file (or, with
`--cached`, the index entry) itself, after the host's re-read and within the same call. If the
file changes in that interval, `git apply` may place the hunk at an offset where the same
preimage lines occur, or refuse it. A process that does not own the file cannot close a
read-then-write window; a writer of Tervin's own would have the same one. The window is the time
between two subprocesses in one blocking task, and the doc comment on `git_apply_hunks` says so.
I know of no `git apply` option that refuses an offset placement; if the reviewer knows one, it
goes in.

**Mode.** After #209 a hunk's patch carries no mode lines, so Review's hunks never stage or
revert the executable bit. Review has no separate control for a mode change; that is unchanged
and not claimed.

**Tests, each watched failing first.**

- `git-service`: `a_revert_after_the_file_changed_discards_the_hunk_that_was_shown_or_nothing`
  (spec 037 T055): draw a diff with two hunks; change a line above them in place (same line
  count) and revert the hunk that was second: that hunk is reverted and every other line is
  byte-identical; then add a line above, which moves the shown hunk: refused, file unchanged.
  Against today's index selection the first half reverts the wrong hunk.
- `git-service`: `a_hunk_is_selected_by_its_header_and_its_bytes_not_its_position` (model level:
  a digest from one parse selects the same hunk in a second parse of a diff with a hunk added
  before it, and selects nothing when its `@@` line or a `\r` differs).
- `git-service`: `a_selection_whose_hunk_is_gone_is_refused_and_the_working_tree_is_unchanged`.
- `ui/src/surfaces/review/usechanges.test.ts`: the call carries the digests drawn.

## #270: Review's diff is the project directory's

**Today.** `git_diff` confines `root` with `confined_to_project`, then diffs the whole repository
enclosing it. With the project open at `/src/outer/docs`, Review draws and counts
`/src/outer/private.txt`.

**Decision.** Review's change set is the project directory's. The surface already says so: its
empty state reads "No uncommitted changes in your project directory." (`useChanges.ts`), which
this makes true. No new copy.

**Change.**

1. `git-service`: `prefix(dir) -> Result<String>`, `git rev-parse --show-prefix` run in `dir`:
   `""` at the repository's top, `"docs/"` below it. git's own answer, so a symlink or a
   case-insensitive name resolves the way git resolves it.
2. `diff_within(root, mode, within: &str)`, the diff with the pathspec `-- <within>` when
   `within` is not empty; `diff(root, mode)` stays as `diff_within(root, mode, "")`.
   `diff_untracked_all(root, limit, within)` gives `ls-files` the same pathspec.
3. Pathspecs are read literally: `contained` sets `GIT_LITERAL_PATHSPECS=1` for every git child
   it builds, so a project directory named `a*` or `:(top)x` is that name and nothing else. This
   also makes `stage`, `unstage` and `diff_file` take their paths literally (today a file named
   `*.rs` handed to `diff_file` matches every `.rs` file and the first diff is returned), which
   is a change, stated.
4. `git_diff`: `within = git.prefix(&dir)`; a requested `path` not under `within` is refused with
   code `outside_project`; the whole set is `diff_within` and `diff_untracked_all(…, within)`.
   Paths stay repository-relative, so `git_apply_hunks` and `review_attribution` read them as
   before. The command body moves into `pub fn diff_of(…)`, as `git_status` has `status_of`, so
   a test drives the function the command runs.
5. `git_apply_hunks`: the same `within` check on `path`, before anything is read.

**A rename across the boundary.** With the pathspec, git pairs no rename whose other side is
outside it, so a file moved into the project reads as added, and the content it had outside is
not shown.

**Not changed, stated.** `git_status`, `git_stage`, `git_unstage`, `git_log` and `git_branches`
still answer for the repository. `git_stage` and `git_unstage` take repository-relative paths,
which Review now only lists under the project.

**Tests, watched failing first.**

- `tervin-app`: `review_reads_only_the_project_directory_inside_a_larger_repository`: a real
  repository `outer` with `outer/private.txt` and `outer/docs/a.md` modified and one untracked
  file in each; the project is `outer/docs`; `diff_of` returns only the `docs/` paths, and a
  request for `private.txt` is refused with `outside_project`.
- `git-service`: `a_directory_whose_name_is_a_pathspec_pattern_is_read_as_that_name`.

## Round 2: what changed after round 1 (`review-round1.md`, NO-GO)

Round 2 asks for a verdict per issue, so one can land without the other.

### #156

1. **The digest covers the file's header too.** Each hunk's digest is the SHA-256 of the header
   lines as they are applied (the file's `raw_header` without `old mode`/`new mode`, each with
   `\n`) followed by the hunk's raw bytes. That binds `deleted file mode`, `new file mode`,
   rename and copy lines, and the `index <old>..<new>` line, whose two object ids are the whole
   preimage and postimage git hashed. Round 1's deletion input (the empty file removed after
   the drawing) changes the header, so the digest no longer matches and the call is refused.
2. **A selection is a whole file, never a subset.** `git_apply_hunks` applies only when the
   digests it is sent are exactly the fresh diff's digests, in order; anything else is
   `diff_changed` and nothing is applied. Round 1 showed `git apply` placing an omitted hunk's
   neighbour at the wrong one of two identical blocks with no concurrent writer, and no
   `git apply` option holds a hunk to its position. Review only ever sends a whole file.
3. **Review sends what it drew.** Review draws `whole` (HEAD against the working copy) and
   applied `pending` (the index against the working copy). It now sends the digests of the
   `whole` diff it drew; the host compares them with a fresh unstaged diff of the file. The two
   are byte-identical only when nothing of the file is staged (the `index` line's first id is
   then HEAD's) and nothing changed since the drawing. So a file with anything staged, a file
   drawn as binary (no hunks drawn, an empty selection, refused as `no_hunks`), and a file whose
   text changed are all refused. `cannotApply` also reads the drawn diff.
4. **The tree is named, never implied.** Review sends `root` as the project path it read
   from, not `null`, so a project switched between the drawing and the call is refused by
   `confined_to_project` rather than applied to the new project.
5. **`git apply --whitespace=nowarn`**, so `apply.whitespace=fix` in any configuration cannot
   stage bytes other than the drawn ones.
6. **Every diff Review reads passes `--submodule=short`**, so `diff.submodule=diff` cannot put a
   `Submodule …` heading inside the last hunk of the file before it.
7. **Mode, corrected.** `old mode`/`new mode` are left out of a hunk's patch. A new or deleted
   file's mode travels with its creation or deletion: rejecting the deletion of an executable
   recreates it executable, as `git checkout` would.
8. **End-of-line normalization, stated.** With `eol=lf`, a working copy changed from `new\r\n`
   to `new\n` hashes to the same object and git prints the same hunk; staging writes the same
   object either way, and a reject restores the same index content. The digest binds what git
   shows, and git shows no difference there.
9. **The residual, stated whole.** `git apply` reads the file (or, with `--cached`, the index
   entry) after the host's re-read, in the same call. If something writes the file in that
   interval, `git apply` either refuses or works from the content it read; for a reject, an edit
   that lands after `git apply` read the file and before it writes is overwritten. No `git apply`
   option gives a conditional write to the working tree. The same holds for today's code and for
   any writer to a file another process writes; `git_apply_hunks`'s doc comment says so, and
   nothing on screen says the write is atomic.

### #270

1. **A requested path is checked before anything reads it**: relative, every component
   non-empty and neither `.` nor `..`, and under `within`. Otherwise `outside_project`.
2. **The untracked fallback reads only a path git lists**: `git ls-files --others
   --exclude-standard -z -- <path>` must list exactly that path, which git does not do for a
   path through a symlinked directory. Round 1's `docs/../private.txt` fails the first check and
   `docs/link/private.txt` the second. The residual, stated: a directory replaced by a symlink
   between that listing and `git diff --no-index`'s read.
3. **An unborn HEAD keeps the pathspec.** The fallback also recognises `bad revision 'HEAD'`,
   retries with the same `-- <within>`, and diffs the working tree against the empty tree (its
   id from `git hash-object -t tree /dev/null`, so a SHA-256 repository works), so a file staged
   in a repository with no commits is in "All uncommitted". `diff_file` gets the same fallback.
4. **Inherited pathspec switches are removed.** `git()` removes `GIT_GLOB_PATHSPECS`,
   `GIT_NOGLOB_PATHSPECS` and `GIT_ICASE_PATHSPECS`, which git refuses beside
   `GIT_LITERAL_PATHSPECS`.
5. **A Thread worktree is read whole, on purpose.** Its top gives an empty prefix, so Review
   reads the whole checkout even when the agent started in its `docs/` child: everything the
   agent changed there is what a squash would bring in.
6. **Callers, counted.** `patch_for_hunks` (one production caller, ten test sites) becomes
   `patch_for_digests`; `diff_untracked_all`'s two tests gain the argument;
   `review.dom.test.tsx` and `review.worktree.dom.test.tsx` assert digests; `screens.tsx`'s
   preview fixtures gain `digest`. `ContextInspector.tsx` lists changed files from the
   repository-wide status, so with `outer/docs` open, pressing `outer/private.txt` there now
   opens Review with the `outside_project` notice instead of that file's diff. Stated, not
   changed here.

## Round 3: what changed after round 2 (`review-round2.md`, NO-GO on both)

The last round. Where this section and an earlier one disagree, this one holds.

### Both issues

1. **Every diff Review reads names its prefixes:** `--src-prefix=a/ --dst-prefix=b/`, which
   overrides `diff.noprefix` and `diff.mnemonicPrefix`. Round 2's `diff.noprefix=true` input,
   where `git apply` stripped `docs/` and staged the repository-root `a.txt`, then reads
   `a/docs/a.txt` and applies to `docs/a.txt`. This is also a defect of today's code, fixed
   here. Diffs pass `--full-index` as well, so the `index` line carries both full object ids.

### #156

2. **The digest binds the repository it was read from.** Its input is the repository top
   `git_diff` and `git_apply_hunks` each resolve at call time (`repo_root`, git's own
   `--show-toplevel`), a NUL, the applied header and the hunk's bytes. Round 2's
   `/src/current` retargeted from checkout A to checkout B resolves to B's top on the second
   call, so identical hunks in A and B no longer share a digest and the call is refused.
3. **One section per file.** `diff_file`'s fresh read must be exactly one patch section for the
   path; two (round 2's file turned into a symlink: a deletion and a creation) is
   `diff_changed`.
4. **Accept is a compare-and-swap on the index, not a unified patch.** After the digest check,
   the host writes the working copy's object with `git hash-object -w -- <path>` (through
   `contained`) and requires its id to be the drawn `index` line's second id; then it hands
   `git apply --cached` a binary patch carrying the drawn `index <a>..<b>` and an empty literal
   fragment. git takes the index lock, refuses unless the entry is still `a`, and stages `b`,
   which exists because the host just wrote it; if `b` were missing, git would apply the empty
   fragment and refuse because the result is not `b`. Seen with git 2.54: staged `new` when the
   index held `old`; refused, index untouched, when another process had staged `moved` in
   between; refused, index untouched, with an absent postimage id. A deletion (`b` all zeros) is
   staged the same way. This closes round 2's cached interval: an insertion staged by another
   process after the host's read is refused rather than shifted.
5. **Reject stays `git apply --reverse --whitespace=nowarn`** of every hunk of the file, with
   the residual round 2 accepted as disclosed.
6. **A submodule is not applied.** A file whose header or `index` line has mode `160000` is
   refused by the host (code `submodule`) and marked by `cannotApply` ("A submodule's commit is
   not staged or rejected from Review."). Round 2's reject that reported success while the
   checked-out submodule stayed at B cannot happen.
7. **Review says why a staged file is not applied.** It compares the drawn file's digests with
   the unstaged diff's; when they differ before any call, `cannotApply` says "Part of this file
   is staged. Review stages or rejects a whole file as drawn; finish this one in git." instead of
   `review.changedSince`. With explicit prefixes, `diff.mnemonicPrefix` no longer makes the two
   differ.
8. **Tests, corrected to the whole-file contract.**
   `a_revert_after_the_file_changed_discards_the_hunks_that_were_shown_or_nothing`: two hunks
   drawn; with nothing changed, both are reverted and the file equals HEAD; after an in-place
   edit to line 1, refused and the file unchanged (the `index` line moved); a subset of the
   drawn digests, refused. `staging_is_refused_when_another_process_staged_the_file_after_it_was_read`
   (the compare-and-swap, with an `update-index` between the read and the apply).
   `a_file_turned_into_a_symlink_is_refused`, `a_submodule_is_not_applied`,
   `a_hunk_read_under_diff_noprefix_applies_to_the_file_it_names`. `patch_for_hunks` stays as
   the builder below the host and keeps `applies_a_single_hunk_patch`; the host never applies a
   subset. The UI fixtures listed in round 2 (`diffview.dom.test.tsx`, `inspector.dom.test.tsx`,
   `review.layout.dom.test.tsx`, `review.attribution.dom.test.tsx` included) gain `digest`.

### #270

9. **git's work tree must be the directory's.** After `repo_root` and `prefix`, the host requires
   `repo.join(within)` and `dir` to canonicalize to the same directory; otherwise
   `outside_project`, "git's work tree for this directory is elsewhere". Round 2's
   `core.worktree=/src/other` gives `repo = /src/other` and an empty prefix, which does not
   canonicalize to `/src/outer/docs`, so nothing is read.
10. Round 2 found no further path-selection change from the literal pathspec setting; the Git
    panel's stage and unstage still take repository-wide paths, as stated.

## What is not touched

The rules engine, the ledger seal, the SQLite schema and the shell hooks. The two commands keep
their names, so `ipc.registered.test.ts` is unaffected. `git_diff`'s arguments are unchanged; its
reply gains `digest` on every hunk and holds fewer files when the project is below the top of its
repository. `git_apply_hunks` changes the type of one argument and gains two refusals.
