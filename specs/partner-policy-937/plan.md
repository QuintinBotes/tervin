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

- That last look reads the Task again too, so a checkout recorded while the prompt was up is seen. A
  checkout counts only when it is the top of a Git working tree: a directory left at its path inside the
  project is otherwise read as the project.
- The wrapper is started without the variables that point Git at another repository, and a review with no
  base named finds its default as the wrapper does, so both read the same thing.

**What is left.** The wrapper reads the brief, HEAD and `git diff` itself, after it has probed the partner's
CLI. A commit or an edit to the brief made in that moment is what it uses, for a hand-off as for a review.
Tervin passes it a base and a path and has no way to pass it a commit or the text, so closing this takes a
change to the wrapper. Uncommitted files in the checkout are not in the mark: the diff does not hold them,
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
- **What a request met is kept by every edit that did not see it.** `edit_rules` keeps a project rule met
  since it took its copy, whichever project it is of. The window's read starts again when a request met
  something while it read, so an older reading does not replace a newer one, and gives up with the rules
  unchanged after 16. A request whose file was read before an edit was put in force reads it again, so it
  brings back nothing the edit took out.
- A rule added to a project that has rules gets an id of its own. Ids are positions in the file, so two could
  be the same, and a set completed by a request could equal a file another Tervin approved: its allow
  would decide here before this window had read it.
- `read-screen` was placed without this read. It is now placed as the other verbs are.
- A project the walk up from the action does not reach, but whose denies speak there (a checkout of its own
  inside the project, a directory that is gone), has its file read again too.

SECURITY.md said an added deny waits for the next read. It now says the next line meets it, and what
waits.

## Checks

A failing test first for each. `partner_run.rs`, `rules_edited_from_the_window.rs`, the engine's own tests,
and the partner sheet's UI test.

The cost of placing an action, median of an optimized test build, before the change and after it: no file
114 and 112 microseconds, 1 rule 117 and 196, 5 rules 115 and 203, 64 rules 124 and 557.
Measured again after the review's fixes, on a machine with a different load: 47, 106, 118 and 298, so about 60 to
70 microseconds for a usual file and 250 for 64 rules. The old code was not measured again beside it.

## Review

One Codex review, read-only, of the built diff: [review-round1.md](review-round1.md), NO-GO with 12
findings. Fixed: 1, 2, 3, 4, 6, 7, 8, 9, 11 and 12, each as above; 12 is the brief read in pieces. 5 is the
moment under "What is left", narrowed and not closed. 10 is fixed for the row a request queues behind the
window's own; the order of a trigger's or a sequence's decision row and the row naming the rules it met is
as it was.
