# Choose the app icon, and `tervin ctl` for windows and settings (#1020): plan

Neither part existed (read on 2026-12-28). Protected surfaces: one IPC command, four socket verbs.

## App icon

- One IPC command, `app_icon` in `dock_icon.rs`: reads, and with `choice` changes, which picture the
  Dock tile of the running app has. The row is `app.icon`, one of four words. `settings_set` refuses
  it, `settings.toml` holds it as `app_icon`.
- The pictures: `standard` is the built icon. `light`, `grey` and `mono` are drawn by
  `scripts/app-icons.mjs` from the rectangles of the logo file, with no new shape and no glow.
- Applied with `NSApplication.setApplicationIconImage`: at launch, after a press, after
  `settings.toml`, and after the Dock icon is shown again. `standard` is `nil`, macOS's own answer.
- The signed bundle is not written, so Finder and the Dock tile of a closed Tervin keep the built
  icon. Settings says so.

## Verbs

| Verb | Kind | What |
|---|---|---|
| `list-windows` | reads | Each window that holds a pane, by the name `list-panes` gives it, and the pane ids in it |
| `focus-window --pane <id>` | acts | Brings forward the window holding the pane |
| `list-settings` | reads | Every setting `settings.toml` may hold, by its name there, and its stored value |
| `get-setting <name>` | reads | One of them |

- `list-windows` is made from the rows of `list-panes` and nothing else: no title, no folder.
- `focus-window` takes a pane, as `focus-tab` does, so there is no second kind of id and a window is
  asked for under the rules of the folder that pane stands in. It goes through `acting::window`:
  the access mode, Tervin Rules (`Shows`, Low), the two audit rows, a held request where a rule
  asks, and the refusal for the quick terminal, all as `focus-pane`.
- Two limits of its own, after `split-pane`'s "no focus taken" (#924). It never brings Tervin in
  front of another application. It waits while the person is typing, which
  is any key down in the last three seconds in any application, and is refused after four seconds of
  waiting. macOS answers how long ago a key went down (`CGEventSourceSecondsSinceLastEventType`); it
  says nothing of which key, and needs no permission. The same on an approval, and asked once more on
  the main thread. (The first form let the Return that ran the command pass, and an approval; the
  review showed both let a window come forward under someone's keys.)
- The settings verbs read `SECTIONS` and `SCALARS` in `settings_file.rs`, the lists that say what the
  file may set. A name in `kept_out` or `KEPT_OUT` is refused with the reason. A stored value the file
  could not hold (an editor command of the person's own) is withheld and said to be, and so are the
  patterns that cover secrets. A setting never
  changed answers `"set": false`: its default lives in the window, and is not guessed at.
- There is no verb that changes a setting. A request with any field beside the name is refused, so a
  `value` is not passed over in silence.
- Typed as a command in a pane, the four ask, as every `ctl` verb outside `CTL_READS` does. That list
  in the rules engine is not changed.
