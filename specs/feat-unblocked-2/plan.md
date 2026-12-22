# Three leftovers of unbuilt work

Issues #128 (032 T027, T029), #113 (018 T029) and #127 (031 T044, T045), in that order.

## 1. The Decided section (032 T027, T029)

Built to owner decision 3's recommendation, the composition as spec 032 describes it. The owner has not
confirmed it. Changes what a window command answers, so protected. No schema step, no new command.

- `SpecDetail` gains `decided`: every answer given to this Spec's questions, and to the Orbit runs of
  its Tasks, in the order given. Each row is the question as it was asked, its source, the decision, the
  Task's key where it is a Task's, and whether the file still asks it.
- A spec-kit answer is decided only once `spec.md` holds it: unsaved, it is open and stays where it is.
- An answer whose question was reworded or taken out is still a decision. The row says the file no longer
  asks it, which nothing on the surface showed before.
- The window draws one section, "decided on <slug>", with no control, and no section where there is no
  decision. A decided question leaves the questions list, so it is drawn once.
- Reading is all it does. `orbit` is not run: the rows are the board's own.
