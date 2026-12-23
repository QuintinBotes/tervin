# Writes outside the open project ask (#521, #676)

**The decision this builds** (recommended to the owner, not yet confirmed): an agent's command or
file request that writes to a file outside the open project asks first. Temporary folders are
exempt. Nothing is refused that is not refused today, and no rating goes down.

## Where it is decided

`RulesEngine::decide` rates an action with `rate`. For an action an agent asks for, that rating is
then raised to High, with the rule `write.outside_project`, when the action writes outside the
project. `evaluate`, `evaluate_waiting` and the previews share that body, so they agree. Rules that
deny, a person's standing grant for the exact action, and the Role's level come before it, as now.
An allow rule does not decide such a line, as it decides no other line rated High.

`classify`, `inspect` and the strip above a person's prompt are unchanged: they speak for a line,
not for who asks, and hold no project to compare with. The frozen reading at `c1a352a` and FR-022's
floor are untouched, because the raise sits on top of them and only raises.

## Who counts as an agent

`ActionContext::by_agent`, false unless a constructor sets it. True for `agent` (every runtime's
Thread) and `external` (`tervin ctl`, which is how an agent in a pane asks). False for `user` (a
line typed at a prompt, a workflow step, Settings' "Try a command"), for `trigger` (written by the
person, and a project's own checks), and for the launch line of a sidecar the person configured.

## What counts as the project

The `Ground` the arbiter already gathers for each request (`AppState::ground_for`):

- `project_root`, the open project;
- `worktree_root`, the Thread's own worktree, wherever Tervin put it;
- `.git` in `repository`, the checkout the worktree was cut from, since git keeps the worktree's
  shared files there.

A ground that names neither root (a pane on another machine) has no project to be outside of, and
its rating stays as it is.

## Which writers are read

The line is read as `sh` reads it, comments and here-document bodies out, by the reader the
classifier already has (`taken_out`, `expand_writes`), so wrappers, `sh -c`, `eval`, `find -exec` and
substitutions are looked through as they are for every other rule.

| Writer | Destination |
|---|---|
| `>` `>>` `>\|` `&>` `&>>` `>&file` `<>`, numbered or not | the target |
| `tee`, `touch`, `mkdir`, `truncate` | every operand |
| `cp`, `mv`, `ln`, `install` | `-t`, else the last operand; `install -d`, every operand |
| `rsync` | the last operand, unless it is on another machine; `--log-file` |
| `dd` | `of=` |
| `sed -i` | every file operand |
| `curl` | `-o`, `-D`, `-c`, `--output-dir`; `-O` writes in the current folder |
| `wget` | `-O`, `-P`, `-o`, `-a`; without `-O` or `-P`, the current folder |
| awk | a string after `>` or `>>` in `print` and `printf` |
| Claude Code's `Write`, `Edit`, `MultiEdit`, `NotebookEdit`; ACP's `fs/write_text_file`; a file any other runtime names | that file |

GNU's `g` names (`gsed`, `gcp`) read as the plain ones. In awk, `$1 > 5` and `getline < file` are
not writes and are left alone.

## How a destination is resolved

1. `~`, `$HOME`, `$PWD`, `$TMPDIR` (and `${TMPDIR:-…}`), a variable the same line set to text, and a
   `for` variable over written words are filled in. A name set twice may hold either value.
2. A relative path is taken from the request's folder, following `cd` and `pushd`; `cd -P` follows
   links before `..`, as the shell does. A `( … )`, a `$( … )` and a `sh -c` script have a folder and
   variables of their own, put back when they end; `eval` does not. On a line with `|| cd` or
   `else`, a `cd` may not have applied, so both folders count. A `cd` after `&&` or `then` is taken
   to have applied.
3. The path is followed on disk, links and `..` included, as far as it exists, and a link the same
   line makes with `ln -s` is followed too. The project's folders and the temporary ones are
   compared by their real paths. So a link in the project that points out of it is outside, and
   `/tmp/../etc` is not a temporary folder.
4. The disk is given one second, on a thread of its own, as a grant's file is. Past that, and for a
   path that may not be read, the text of the path decides and the disk is not asked again. A
   request that names several files is placed in one such second.
5. One line is filled in to at most 4 MiB of text and 1,024 destinations, and one word to 4 KiB. Past
   the first two the line asks, because what was not read may be outside; a longer word is unknown.

Exempt: `/dev/null`, `/dev/stdout`, `/dev/stderr`, `/dev/tty`, `/dev/fd/N`, and anything in `/tmp`,
`/private/tmp`, `/var/tmp` and `$TMPDIR`'s real path.

## When it cannot be resolved

`> "$X"` with an unknown `X`, a glob, a substitution, a path after a `cd` that cannot be followed.

- Where the part before it is readable and already outside (`> /etc/$X`, `cp x ~/backup/*`), it asks.
- Otherwise the line **keeps today's rating**. It is not called inside the project; nothing is said.

Why not ask: agents write through a loop variable or `$(mktemp)` as ordinary work
(`for f in $(git ls-files); do sed -i '' … "$f"; done`), and nearly every such file is in the
project or a temporary folder. A question that is nearly always answered yes teaches a person to
stop reading it. The cost is real and is written in SECURITY.md: a destination put together by the
shell is not seen. This is a rating, not a sandbox.

## Asks where it need not

- A quoted `'$HOME/x'` or `'~/x'` is read as the folder it spells. The reader has the words with
  their quotes already off, and telling them apart means a second reader of quoting. A file really
  named `$HOME` is rare, and the mistake asks.
- `ln -sf` and `mv` onto a link that points outside replace the link and are said to write there.

## Not read, and so not covered

- What a program writes from inside itself: a build, a script, an editor, `git clone ~/x`, `tar -C`,
  `unzip -d`, `scp`, `patch`, `sort -o`, `sed`'s own `w`, `gawk -i inplace`, `awk -f`, an awk target
  that is not a string.
- What `mv` takes away, and any deletion: `mv ~/x .` is judged by where it writes.
- A `cd` in a pipeline or a background job is taken to move the shell that follows it.
- GNU's shortened long options (`--target=` for `--target-directory=`).
- A file tool that names no file Tervin reads.

## Checks

Tests first, in `writes.rs`, `policy.rs` and the arbiter's in `state.rs`. The corpora in
`crates/rules-engine/tests/fixtures` were run with and without the raise. Two tests hold the result:
`no_everyday_line_begins_to_ask` (282's everyday lines) and `only_these_corpus_lines_begin_to_ask`
(054's corpus, where the list is one line).
