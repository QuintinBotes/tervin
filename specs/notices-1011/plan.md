# Past notices, a sound of your own, and muting a tab or a project (#1011)

Protected surface touched: the IPC command surface. `pane_places` carries one more optional field, and ten
commands are new. No SQLite schema change: two `kv` rows, and the list is in memory.

## What was really missing

All three. `notices::deliver` was already the one way out for a macOS notice, so each part hangs on it.

## Decisions

1. **The list** (`past_notices.rs`) holds the last twenty of each kind, so a program that notifies in a loop pushes
   out only other programs' notices. An entry is the notice's own title and body, never more. It is in memory
   and starts empty at each launch, and the page says so. A program's notice is listed also where the switch for
   its banner is off, because Tervin's own rail showed it.
2. **A press** (`notice_open`) takes an id and nothing else. The host decides: the pane where a window still has
   it, else the Thread where it is still recorded, else "gone", said on the rail.
3. **Mute** holds back the banner, the sound and the bounce, and still lists the notice, marked. It is asked in
   `deliver` and nowhere near what the window draws, so a waiting agent, its live region and the waiting slot
   cannot be reached by it. A tab's mute is a field of the tab, saved with the session, and reaches the host with
   the pane's place. A project's mute is a `kv` row of folders on this Mac. `settings.toml` and `.tervin/` cannot
   set either: a file a program can write must not silence an agent's request. A layout that says a tab is muted
   opens it unmuted.
4. **What is in a project**: a folder in or below it, or at that place in a linked Git worktree of it. The host
   alone decides, and the window asks it which panes are muted, so the mark on a tab and what is held back agree.
5. **Sound.** A notification cannot carry a volume without Apple's critical-alerts entitlement, and finds a sound
   by name only inside the application or in `~/Library/Sounds`. So macOS's own sound stays the notification's
   and has no volume here, and a chosen one is played by Tervin with `NSSound`, whose volume is its own. The cost
   is said in Settings: a Focus does not silence it. macOS's sound switch for Tervin, quiet hours, a mute and
   Tervin being in front all do.
6. **A file of the person's own** is copied, as the terminal picture is (#995): the host opens the dialog, no path
   crosses IPC or stands in a setting. At most 20 MB and 30 seconds. Where it or a system sound cannot be played,
   the Mac's alert sound is, and the rail says so.
7. **settings.toml** gets the sound's name and its volume, 10 to 100: not 0, which would silence.
