# Plan: schedule routines (spec 030 US2 and US4, #126)

The design is `specs/030-steer-routines-remote/plan.md` part B, which left the spec at its review
cap on two P2s. This plan says what changed since, how each P2 is closed, and what is narrower.
The surfaces touched are the board schema, the IPC surface and the shared launch path.

## What the tree already had

`prepare_launch` and `launch_prepared` were extracted for `tervin ctl launch-task` (spec 040), with
`PreparedLaunch::launched_by`, so a routine calls the launch a person's press calls and moves none
of it.

## The two P2s

- **R3.1, a relative executable.** `routines::admit` refuses a located binary whose path is not
  absolute, so the program checked is the one spawned.
- **R3.2, a checkpoint after the claim.** Every board connection sets `checkpoint_fullfsync`, so
  the WAL copy of a claim is not reused before the database copy is flushed. The claim itself
  commits under `synchronous=FULL` and `fullfsync`, then both go back.

## Schema step 18

`routines`, `routine_fires` (`UNIQUE (routine_id, fire_key)`, the claim) and `routine_fire_tasks`,
in one function, `routines_step`, that the current-schema batch runs too. No existing table is
altered. `routines.active_since` is when the schedule last became what it is and on: a time that
passed before it is neither fired nor missed.

## IPC: two commands

- `routine_list {} -> { routines, agents }`: this project's routines, each with the sentence for
  its newest fire, and the agent profiles with why a routine may not use each.
- `routine_save { project, draft } -> ()`: create, change or turn on or off. The project the window
  read is compared with the open one, the draft refuses an unknown field, and the owner is git's.
  Turning one off never needs its agent to be usable.

## Holding a routine to no more than a person's launch

- The Task's own Role and tier: the routine names neither, so it cannot swap a strict Role for a
  loose one or a container for the host. A Task whose tier is not a worktree is refused.
- The profile's own model and permission mode, as the Launch modal opens with.
- Only a runtime declaring `native_permission_bridge: Supported` (owner answer 2), checked on the
  prepared launch itself.
- Only a Task a person, a Spec approval, a verdict or a board rule made ready; one an outside tool
  or an agent moved there is refused.
- The switch is read in the claim, before each Task, and again as the last read before the agent
  starts.
- No route to an answer, a merge or a verdict (a source scan).
- Nothing that reads `.tervin/` names a routine.

## Defaults taken

A new routine is saved switched off, and so is a change to one: the store refuses a save that
turns one on and changes it. No Role, tier or action field in the schedule. The guard is
ten launches started per fire; a Task refused before it starts does not use one up.

## Left out

Event routines (D3), fire now (D4), delete (D5), "nobody was present" (D6), a guard across
routines (D7), all for the reasons the 030 plan records.
