# Plan: isolation settings and where a banner came from

Branch `feat-isolation-banners`, for #103 (spec 008 T021, T026, T035, T038, T040) and #151
(spec 036 T011, T013).

## #151: a program's banner says which pane it came from (IPC)

**Today.** The host knows neither a pane's tab and number nor the SSH profile it was launched
from, so a program's banner says "From a pane in Tervin".

**Change.** One new command, `pane_places`, carries the window's whole list: each open pane's
backend id, its tab and pane number, and its SSH profile if it was launched from one. The window
sends it whenever the list changes. `notify_program` looks the pane up when it posts.

- The issue asks for fields on `SpawnRequest` and on every attach. A pane also moves, so a place
  told once is wrong after the first drag, and an attach replaces the host's record of a pane. One
  list, sent when it changes, covers a spawn, an attach, a reconnect, a move and a close.
- Nothing in it can be set by the program in the pane. A title (OSC 0 and 2) and a directory
  (OSC 7) are the program's own words, so neither is in it. `Pane.sshProfile` is set only where
  Tervin opens the pane, and goes when the pane is found not to be running `ssh`.
- The profile's name is cleaned as a program's words are, and a pane not in the list is "a pane".
- No file sets it: neither the session file nor a committed layout carries `sshProfile`, since any
  program run as the person can write a file (review round 1, P1-1). A pane taken back after a
  relaunch says nothing of a host.

## #103: what Settings, the launch modal and Agents say about a container

**Dockerfile consent (IPC).** `IsolationStatus.dockerfile` carries `.tervin/Dockerfile`'s text and
digest from one read, or why it is not used. Use this file, then Save, records that digest; the
host already re-reads the file at save and refuses one that changed (T036). No new command.

**Build image** types the build line into the focused pane and presses nothing. It refuses a pane
on another machine. The line labels the image with the digest shown; the probe reads that label
back with `docker image inspect`, and the row says "labelled", never "built from".

**The rest** is drawing: the four rows, the modal's mounts line, and "Observed" under the state of
a running Thread whose session said its actions cannot be gated.

Out: ACP terminals in a container (T052), the live runs (T027, T028). The container gets no git.
