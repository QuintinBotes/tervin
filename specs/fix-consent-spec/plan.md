# fix-consent-spec: three Spec question faults, and #444 taken out

Branch `fix-consent-spec`, cut from `origin/v3-p4-models` at `d896e65d`.

**Outcome.** A (#444) is NO-GO after three review rounds, with findings it introduces, so the
owner's rule of 2026-12-10 takes it out. B (#290) waits on A and was not built. C ships.

No part changes a SQLite schema, the rules engine, the approvals, the audit or the ledger's seal.

## A. #444, a compiled trigger runs only under a consent that covered it

Today the compiled triggers and the consent are read from the directory at two moments, and
nothing compares the two. `AppState` compiles `triggers.toml` as it is when a project is opened
or answered about. `project_consent` compares the directory as it is when a match fires with the
digest on record. A set compiled from anything else, under a directory that is as it was when it
was consented to, runs its commands.

- The read that answers `project_consent` also keeps the triggers it found. A project trigger
  about to dispatch is `Given` only when the directory's digest is the one on record, as today,
  *and* that same read holds this trigger: its name, pattern, actions and switch, wherever in the
  file it stands now. Any other is `Stale`, which withholds.
- So a trigger that dispatches is always one the consented bytes hold. One that was compiled from
  other bytes but is also in the consented ones still runs, which a comparison of digests would
  have stopped.
- The sentence for `stale` says what is true of both cases.
- The one-second memory is kept per project, by its consent key, so a miss against one project's
  triggers is not remembered against another's behind the same link (round 2).
- Settings names the listed triggers an approved directory does not hold, each on its own row, in
  words that ask for no approval (round 2).

Round 1 reviewed a digest kept with the compiled set, which is what the issue asks for, and a
panel that reloaded the set when the two differed. The reload brought four of the five P1s and P2s
it introduced; without it a set would have been withheld for a difference in a file that has
nothing to do with triggers. The trigger itself is the narrower thing to compare.

Not changed: what is in force, when it is read, and what the panel shows. A trigger's
id is its place in the file, so a match made by one set and looked up in the next answers with the
next one's trigger at that place.

## B. #290, a withdrawal is not undone by a grant already under way

Not built: it was to be taken up only if A held. The idea it would have started from, reviewed by
nobody: `workspace_dir_consent` takes an exclusive `flock` on a file beside the workspace
database for a grant's read and write and for a withdrawal's delete, as `spec_operation` does
beside the board's. A withdrawal pressed while a grant is between its comparison and its write
waits for the write and then deletes it. Bounded at a second, after which either goes ahead as it
does today. It leaves no mark in the database, which is what all three designs before it were held
out over.

## C. #450, #452 and #451

- #450: the Specs view offers no answer box to a question it draws twice, and says to reword one.
  A window that drew a text once can only answer that text. A window that drew it twice is the one
  that could not say which bullet it meant, and the board cannot tell it apart afterwards: both
  are one row. Nothing is refused in the host, because nothing the host is sent says what the
  window had drawn.
- #452: each bullet's React key is its row's id and how many bullets above it have that id. A
  draft stays with the first, and one can only be typed while the text is there once.
- #451: a finding that blocks nothing says that the file's `resolution:` line and the answer drawn
  differ, with both.
