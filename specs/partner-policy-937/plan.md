# A partner run is the one the sheet showed (#937), and an added deny is met at once (#938)

Two protected surfaces: the partner sheet's IPC (`partner_check`, `partner_launch`) and how the rules
engine takes a project's rules. Neither adds a command, a rule kind or a stored format.

## #937

**What was wrong.** `Shown`, what the press sends back, was the draft, the slug and the command line.
None of those names the checkout. `prepare` works the checkout out again on the press, and fell back to
the open project when the Task's own was not there.

**What changes.**

- The sheet carries a `mark`, and the press sends it back. It is a digest of: the resolved checkout and
  the directory's own identity (device and inode), HEAD, for a review the commit its diff starts from,
  the brief's bytes, and the lines the sheet drew about where the code goes. A different mark refuses with
  `partner_line_changed`.
- The sheet names the commit it read, so what is confirmed is on screen.
- A Task whose recorded checkout is not there is refused, on the sheet and on the press. The open project
  never stands in for it. A Task with no checkout recorded is still reviewed in the project, as the sheet
  says.
- A review whose base or HEAD Git cannot name cannot be confirmed, because nothing could be compared
  later. The wrapper refuses the same review itself.
- The mark is taken again after Tervin Rules has answered, directly before the process starts, because a
  fingerprint prompt can hold that answer as long as the person likes. There is one route that starts a
  run, `partner_launch`; the other calls to the wrapper are `stack-partner check`, which sends nothing.

**What is left.** The wrapper reads `git diff` itself, after it has probed the partner's CLI. A commit made
in that moment is in the diff it sends. Tervin passes it a base and has no way to pass it a HEAD, so this
is not closed here. Uncommitted files in the checkout are not in the mark: the diff does not hold them,
though a partner can read them, as it always could.

## #938

**What was wrong.** `meet` skipped a project that had any rule in force, so an edit waited for the window's
next read.

**What changes.** `meet` reads the file each time an action is placed, and puts in force each deny and ask
that is not there yet.

- **No stamp is trusted.** An edit in one clock tick can leave size and time alone. The read was already
  made on every decision for a project whose file had nothing in force, and again by every allow that
  would decide.
- **It only adds.** A deny taken out of the file, a file removed and a file that no longer parses all leave
  what was in force, until the window reads the file again (launch, opening the project, Settings). That is
  what happened before. It also means two requests that read the file at different moments cannot undo each
  other.
- **It adds no allow,** and `vouches` is unchanged: an allow decides only while the set in force is exactly
  the approved file's rules. So after a deny is added and then taken out again by hand, the allows stay
  out of force until the window reads the file. That is stricter than before, never looser.
- A project the walk up from the action does not reach, but whose denies speak there (a checkout of its own
  inside the project, a directory that is gone), has its file read again too.

SECURITY.md said an added deny waits for the next read. It now says the next line meets it, and what
waits.

## Checks

A failing test first for each. `partner_run.rs`, `rules_edited_from_the_window.rs`, the engine's own tests,
and the partner sheet's UI test. The cost of a decision is measured before and after.
