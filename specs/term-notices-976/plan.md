# Notices: password questions, length, sounds, quiet hours, quitting (#976)

Protected surface touched: `notification_settings` and `notification_settings_save` carry new fields.
No IPC command is added.

## What was really missing

All five. The 30 seconds was `LONG_COMMAND_MS`; nothing read `secure_input` to tell anybody; no banner
set a sound; nothing asked the Dock; ⌘Q went straight to `applicationWillTerminate:`.

## Decisions

1. **One way out for a notice.** `crates/tervin-app/src/notices.rs::deliver(kind, prefs, notification)`
   replaces each direct `macos::notify::post`. It alone reads the sound cells, the Dock switch and quiet hours.
   Slack is not on it and does not change, except that "long" is the length the person chose.
2. **Password.** The host decides. The pty's `SecureInput` edge starts a one second wait (a program that
   turns echo off for a moment asks nobody), then a banner if no Tervin window is in front. The text is
   Tervin's: a program's name only when the command is one plain command, else "A command", and the tab and
   pane. Never the prompt, an argument or a title. It is withdrawn when the reading ends. In the window, a
   tab not on screen is marked, `pane.focus.waiting` goes to it, and the notice rail says so.
3. **Quiet hours** compare the wall clock at each notice, so midnight, a time zone and a clock change need
   nothing special. A held banner is given to macOS with a calendar trigger at the end time, without sound;
   withdrawing it works as for one on screen. The Dock does not bounce. What waits is removed at quit and
   at launch, because a button on it would answer nothing.
4. **settings.toml** gets the length, the sounds and the Dock switch. Quiet hours and every on/off switch stay
   out: a file any program can write must not be able to silence an agent's request.
5. **Quitting** is `applicationShouldTerminate:`, the one place ⌘Q, the menu, the status item and the Dock's
   Quit meet. tao's delegate does not implement it, so it is added to that class;
   AppKit asks it without the delegate being set again (`tests/quit_question.rs`). The question is opened after the
   method has answered "not now", because AppKit drops every other quit while it waits for the method, and a
   shutdown must get through. The question is an `NSAlert`, not a sheet in the page: it works with every window hidden and
   with a page that no longer answers, and needs no command. No key is Quit's; Escape is Cancel. A quit event with a reason
   (log out, restart, shut down) is never asked about, also while the question is open. Builds with
   the `e2e` features do not ask.
6. Closing the last window on macOS hides Tervin and ends nothing, so there is nothing to ask there.
7. **More than one window.** With another Tervin window in front, macOS shows no banner, so the host tells that
   window (`pane://password-elsewhere`), and it says so on its notice rail.
