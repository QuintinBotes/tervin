# A browser page in a split beside a terminal (#1029, third box)

`PaneContent` gets a third kind, `page`. The page itself is not in Tervin's window: it is today's preview
process (spec 034, 044, #940) with its window made to follow the pane.

## The decision: a window that follows, not a web view inside

| | A second web view in Tervin's process | The preview's own process, its window following the pane |
| --- | --- | --- |
| "A page, through the web view" (security design, first attacker) | Loses its answer, "a process of its own with no Tauri". What would stand instead is Tauri's own check of who asked | Kept as it is. No handler, no protocol, nothing to ask |
| A guard that stops | Would have to end Tervin to end the page | Ends the page's process, as now |
| The internet window's certificate rule leaves blocks unanswered until the process ends | They would pile up in Tervin | They go with the page |
| Covering a question | Tervin can take its own view away itself | Another program's window has to go, and Tervin has to know that it went |
| Keys | One window: focus inside it decides | Two windows: macOS gives a key to one of them |

The second is built. Its weak point is the fourth row, and it is answered so:

- Tervin asks the page's process to take its window off, and waits for it to answer that this and all it was
  told before is done. Then it **looks for itself**, in macOS's list of windows on screen. The review found why
  the look alone is not enough: a page that was told to be there and has not done it yet is not on the list either.
- A page that has not done both after 250 ms has its process killed, and its window goes with it.
- The approval sheet, a server's form, the close question, a paste or a file that asks first and the copy of a
  covered value are **not drawn until that was seen**. Where the host says it was not, it is asked again.
- A page is shown on a lease of 1.5 s that the window renews. A Tervin whose window has stopped, crashed or
  been reloaded leaves no page behind.

### Rejected: the page's window under Tervin's, seen through a hole

It would make covering impossible by construction, and macOS does order the two that way (below). It needs
Tervin's window to be see-through, which every surface, the terminal's renderer and both themes would have
to be tried on, and WebKit has no way to cut a hole through the elements around the pane.

## The spike (2026-12-28, macOS 27.3.1, the screen locked)

A throwaway program: two windows standing for Tervin and another app, and a page in a process of its own,
in a borderless panel that does not activate. No window took the focus.

| Tried | Seen |
| --- | --- |
| The page's process orders its window directly above, or below, a window of another process | Both: `PAGE > HOST`, `HOST > PAGE`, with the other app's window left where it was |
| Tervin's window raised (what a click does) | It covers the page, so while Tervin has the keyboard the page's window is one level up |
| Asked to go, 300 times, a quiet page | Answered in 1.3 ms, 5.4 at most. Off macOS's list in 11 ms, 21 at most |
| The same, a page that spins, changes its title and calls `window.open` without end | 1.2 ms, 8.9 at most. Off the list in 10 ms, 37 at most |
| The page's process stopped, so that it hears nothing | Its window stays. Killed: gone in 4 to 8 ms |
| One look at the list | 1.0 to 1.2 ms |

The built page did worse at first: macOS animates a panel as it comes and goes, and with the screen locked it
stayed in the list. Every page asked to go was then ended after 250 ms, which is the rule working and the page
lost. It has no animation now, and `no_page_is_on_the_screen_once_away_has_answered_however_busy_the_page_is` asks
twenty times and fails if the page was ended.

**Not seen, because the screen was locked and nobody was there**: a press in the page, which window then has the
keyboard, full screen, and more than one display. A person has to look.

## What is built

- **Opening.** Palette: "Open preview in a split" and "Open internet page in a split", beside the two that
  open a window. "Open in a split" on a preview the Agents surface lists.
- **The bar** is Tervin's, in the pane, above the page: back, forward, reload or stop, the address, and what
  was refused. The address is the preview's title's: site and path on this machine, host alone on the
  internet, never the page's own title.
- **When it is on screen.** Only while its whole box is visible in Tervin's window with nothing over it. The
  window looks each frame, at a grid of points and at everything drawn outside the app's root, and asks the
  store for an open overlay. Covered, scrolled off, in another tab, dragged over or resized, the page goes
  and the pane says why it is empty.
- **The keyboard.** A press in the page gives it to the page's window. In the pane, Return does. ⌘L in the
  page gives it back, ⌘W closes the pane. The pane becomes the one in focus, so a key that comes back finds
  the pane's box and never a terminal.

## The walls

None moves. The page's process is started by the same code, builds the same view and reads the same walls
back; only the window round it differs (`--in-pane`, taken only with the app's channel).

An internet window let its channel go once it was open, so that nothing could be asked of it. In a pane the
channel stays, since the window has to be told where to be. So the page's process reads **one kind** of line
from it, `pane`, and refuses the rest, and `drive.rs` keeps the channel in a list that `browser-act`,
`browser-read`, a grant and the Agents surface do not read. A page on this machine in a pane is a preview
like any other to them: listed, readable once attached. A grant opens a window of its own, as before.

## What is kept

A local page's address, without its query and fragment, where a sign-in token can be. An internet page's
address is **not kept**: the rule of #940 is that where the person went is written nowhere, because an agent
can read what is written. Its pane comes back empty, and asks for the address. Neither keeps cookies.

## Host (IPC)

| | |
| --- | --- |
| `page_open(pane, address, internet)` | Starts the page's process, or finds the one this pane has. A workspace window only |
| `page_place(pane, rect, turn)` | Where the pane is in this window, or null to take the page off |
| `page_act(pane, act)` | Back, forward, reload, stop, take the keyboard, or close, for a pane that went while its page opened |
| `pages_away(turn)` | Every page off the screen, seen to be, before it answers. An error where it was not seen |
| `page://state`, to the pane's window alone | The address as the bar shows it, what is loading, what was refused, where the keyboard is, that it closed |
| `window_files` | An entry can say `page`: the site for a local one, `internet` for the other. A page whose pane is not in the list is closed |

`list-panes` prints kind `page` and that word. It does not print where an internet page is.

## Everything that took a pane for a terminal

The list is `specs/file-pane-1029/plan.md`'s; where the answer is the same it is not repeated.

| Place | With a page |
| --- | --- |
| Session, reopen, layouts in Tervin | As "What is kept" |
| Undo of a split, another window | Goes with its address. In a move the page stays the old window's until that lets the pane go, so a move that fails loses nothing; where the old one lets go first, it is loaded again |
| Reopen a closed pane | As after a restart: an internet page asks for its address, and what was typed in a page is gone |
| A verb that closes the pane beside it | A page that did not open is not tried again without a press |
| Layouts committed to `.tervin/` | Not carried: a clone does not choose what opens |
| ⌘F | Refused with a sentence |
| Four at once | A page in a pane is one of the four previews. The fifth says so in its pane |
| Quit, close | The page's process ends with its pane, its window and Tervin |
