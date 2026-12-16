# fix-security-17: plan

Protected surfaces touched: the approval path's audit rows and delivery (#500, #501), and the
hook socket's reply (an acknowledgement after an allow). One Codex review of the built diff, by
the owner's rule of 2026-12-10.

What was left after fix-security-11 (its comments on #500 and #501) and #660 (fix-security-16):

- **#500, hook acknowledgement.** A person's approval sent in-process to a hook client that has
  gone is recorded `approved` and nothing after it. The hook client now says `delivered` after an
  exit-0 answer on `PreToolUse`, as it does after a refusal, and the gate reports it for an allow
  whose report someone still waits for (only a person's approval does). The arbiter, on a held
  approval, waits for that report: anything but `PassedOn` writes `undelivered` after `approved`.
  An approval sent as the hook hung up (the wait dropped, #660) is followed by `undelivered` too:
  the hook never wrote it. `approved` stays recorded, so #660's expectation still holds.
- **#500 / #501.2 P3.** An approval after the hold ended while SQLite refuses its row answered
  `undelivered` with "Your approval stood": the notice is now given only to an approval the agent
  heard.
- **#501.2.** An approval taken from the engine whose row waits on a locked database while the hold
  runs out: the agent was told "the request is still waiting in Tervin". It is now told, and the
  `unanswered` row says, that the request was answered too late to reach it.
- **#501.1.** A banner posted in the instant after the banner job's check: an answer that takes a
  request from the engine withdraws its banner, from the recorder's queue, so a banner job queued
  before it has posted by then and one after posts nothing.

Not attempted: an ACP permission answer whose pipe write fails after the in-process send (the ACP
adapter does not report delivery; a Thread that ends drops its wait since #621). A wider grant whose
hook did not acknowledge stays in force (the grant is put in force on the in-process send, #621).
