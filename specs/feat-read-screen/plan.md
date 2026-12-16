# feat-read-screen: `tervin ctl read-screen` (spec 040 T028, #141)

Owner's decision (2026-12-10): `read-screen` is allowed, only when the person attaches that pane,
once each time.

## Shape

- **The attach is the person's act, in the window.** A row in a pane's own menu, "Let an agent
  read this screen once", shown only while external control is on. It captures the screen as the
  person sees it from that pane's xterm (`ui/src/terminal/screen.ts`) and hands it to a new IPC
  command, `ctl_attach_screen(pane_id, screen)`. The host keeps it, one per pane, and serves it
  for at most five minutes (`ctl::screen::Screens`); an expired one is dropped, in memory only, at
  the next attach or read. A second attach replaces the first.
- **One attach serves one read.** `read-screen --pane <id>` takes the attach whatever the answer,
  so a refused read spends it too, and a second read needs a second attach.
- **What is captured.** The screen, never the scrollback (FR-008): the rows from `baseY` to
  `baseY + rows` of the active buffer, so the alternate screen when a full-screen program owns
  the grid. A row xterm marks as wrapped is joined to the one above it, and wide characters come
  out once (xterm's spacer cell is not text). Trailing blank cells are trimmed. Reply:
  `{ ok, pane_id, screen: { lines, cols, rows, alternate, attached_at } }`.
- **Rated and audited.** Evaluated by Tervin Rules as `Subject::Control { kind: "read-screen",
  effect: ControlEffect::Reads }`, a new effect rated Low ("reads the screen the person attached;
  changes nothing"). Every request leaves the `requested`/`decided` pair (`audit`), allowed or
  refused. A rule the person wrote can deny it. A rule that asks is refused, not put to the
  person: the attach is how the person says yes to a read, and the request is resolved out of the
  pending set as a close that would end something is.
- **Refusals.** No attach, or one older than five minutes: refused, naming the menu row to use. A
  pane reading input it does not echo: the attach is refused in the window and the read is
  refused at the socket (spec FR-008, `ctl.rs` `SECURE_INPUT_REFUSAL`'s reason). External control
  off: the attach is refused (nothing could read it), and there is no socket.
- **Disclosure.** `Wider::Screen`, state `per attach`, no setting; its sentence says what it sends
  and how. `docs/EXTENSIBILITY.md` moves `read-screen` from declined to built.

## Protected surfaces touched

The IPC command surface (`ctl_attach_screen`), the rules engine's classification (one new
`ControlEffect`), the audit's contents (a new action `read-screen`), and what the socket serves.
One read-only Codex review of the built diff.
