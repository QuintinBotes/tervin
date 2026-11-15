# What a screen reader and a keyboard can reach, and what nobody has checked

**No screen reader has ever been run against Tervin.** Not VoiceOver, not NVDA, not Orca,
not once. Everything below that says "supported" means *the markup does the thing the
specification asks for, measured on the mounted workspace in a test*. It does not mean
anybody heard it.

That distinction is the honesty rule applied to this document rather than a caveat
attached to it. A product that calls itself accessible on the strength of a test suite is
making exactly the claim `CLAUDE.md` refuses everywhere else: a capability upgraded on
configuration rather than on observation. So this page has three sections and they are
the three answers the rule allows — **supported**, which means observed in a test and
named so you can run it; **unverified**, which means the markup is right and the
experience is unknown; and **missing**, which means known absent and written down rather
than discovered later.

The tests are in `ui/src/components/accessibility.dom.test.tsx` unless another file is
named. They run in jsdom, so they measure the tree, the names, the roles and where focus
goes — never what a synthesiser says.

---

## 1. The terminal, which is the hard part

The grid is a canvas. Under the default renderer it is not even that — it is a WebGL
texture — so there is nothing in the DOM to read and no amount of ARIA on Tervin's side
changes that. What stands in is xterm's own synthetic accessibility tree, and the shape of
it decides how much of a terminal a blind user actually gets. It is worth knowing exactly,
because it is not what most people assume:

- **It exists only while screen-reader mode is on.** Settings → Appearance →
  Accessibility. Off by default, because the mirror is work on every line of output and a
  `cargo` build produces thousands of them. Nothing else in Tervin depends on the switch.
- **It publishes the rows currently on the grid, and only those.** One `role="listitem"`
  per `terminal.rows`, inside one `role="list"`. Scrollback has no nodes at all.
- **The line numbers are against the whole buffer.** `aria-posinset` is the line's
  position in the scrollback and `aria-setsize` is the buffer's length, so a reader is
  told "line 4,181 of 12,000" while twenty of them exist as elements.
- **Reaching the rest scrolls the grid.** Focusing the first or last row makes xterm
  scroll the viewport under the tree and move focus to the neighbouring row. It works;
  it is not the same thing as reading a document.
- **The live region is assertive**, which is xterm's choice and not a setting. Output
  interrupts whatever is being read. It caps at twenty lines and then appends a sentence
  of its own saying there was more, so a build scrolling past is deliberately not read in
  full.
- **It clears on blur.** The pane you are not in narrates nothing — see §3.

`what_the_terminal_publishes_with_that_switch_on_is_written_down_here` asserts every one
of those against the terminal actually running in the test workspace, so this section
fails rather than goes stale when xterm changes.

### The one thing Tervin could fix from outside, and did

**xterm's row list carries no name and offers no way to give it one.** A window split four
ways published four identical unnamed lists, and nothing said which shell was which.

The fix is the containing element: a pane box is a `role="group"` labelled by the element
that carries the pane's name — so entering a pane is announced with the pane's name.
`a_pane_is_a_named_place_so_two_of_them_can_be_told_apart` asserts the label resolves
through `aria-labelledby` to that element, including while the pane is being
renamed, when the element is the field and the name is what is being typed into it.

**A program's own status report joins the pane's name, with whose word it is.** While a
program's OSC 7501 report stands, the group's `aria-labelledby` gains a second element reading
the state and "reported by the program", on the focused pane as well as the others, because it
is what the pane is and not a call for someone
(`a_screen_reader_entering_the_pane_hears_the_state_and_who_reported_it`). When the report is
`blocked` and the pane does not have the keyboard, the waiting element reads "a program here
says it is waiting for input" in place of "waiting on you", and the tab's marker is `[>]` with
"A program in this tab says it is waiting for input" as its title and its accessible name
(`adds_the_programs_claim_to_the_panes_spoken_name_only_while_it_stands`,
`the_tab_says_a_program_in_it_is_waiting_for_input_and_not_the_bells_sentence`). Nobody has
listened to any of it: these assert the names jsdom computes, not what VoiceOver says.

**In a split, that element is the one the pane head draws and the name announced is the
name drawn.** On a single pane it is not drawn at all: R3 made the head a split-only band,
on the grounds that a line reading `pane 1 · ~/proj · focused` beside nothing is 29px of
the well spent answering a question nobody has. The name element survives the band —
`.pane-name-only` in `base.css`, out of flow and clipped to nothing — because the
alternative is a single pane becoming exactly the unnamed box this section is about. So on
one pane the announced name is a place name with nothing on screen to match it against,
which is a smaller gap than no name at all and is written here rather than discovered.

`group` rather than `region`, deliberately: landmarks are how the shape of the whole
window is found, and four panes in the landmark rotor would bury the four the workspace
has.

### Unverified, and it is the biggest unknown on this page

Whether any of that is *usable*. Twenty rows of a live grid with buffer-relative line
numbers, an assertive region that interrupts, and boundary-focus scrolling is a design
somebody has to sit with for an hour before anyone can say whether it works. Nobody has.
Everything in §1 above is the mechanism; none of it is a report.

---

## 2. The workspace around it

### Supported — observed in a test

- **Five landmarks**: the command bar (`banner`, named "Command bar"), the surface rail
  (`navigation`, named "Surfaces"), the toast host (`log`, named "Notices"), the surface
  (`main`, named "Surface"), and the status bar (`contentinfo`, named "Workspace status").
  Every operable control inside each of them answers to a name, on every surface the rail
  lists, and a name made only of a glyph does not count.
  `every_control_in_the_<surface>_chrome_answers_to_a_name` is one test per surface,
  because only one surface is in the DOM's flow at a time. The set is read from
  `SURFACES` in `App.tsx` rather than written down here or in the test — which is also
  what makes those tests the whole rather than a sample — so this sentence cannot again
  be a count taken from a copy: it said "eight" while the dock listed seven.
- **The fifth is on the Terminal and nowhere else, and that is the honest count.** The
  status bar is drawn under the terminal well, so `contentinfo` exists on one surface of
  the twelve. It replaced a status rail along the bottom of the *window*, which was in the
  rotor from everywhere and read out a shell, a directory and a host belonging to a
  rectangle nobody was looking at. Four landmarks on eleven surfaces and five on one is a
  smaller claim than the old four-everywhere, and it is the true one.
- **The surface list has one rendering in the frame, and it says where you are.** The rail
  is a `navigation` landmark of buttons, one tab stop each, and the one you are on carries
  `aria-current="page"`, which is announced as "current page" rather than as "true":
  `is_a_navigation_landmark_with_one_item_per_surface` and
  `says_which_surface_is_current_with_the_attribute_the_fill_and_the_bar_both_read`. Six
  surfaces are drawn and six are folded under a More button, which is a disclosure with
  `aria-expanded` and `aria-controls` and opens in the rail's own column rather than as a
  menu, so the folded six are reached by the same Tab walk once it is open. A folded
  surface you are on is drawn while More is closed, and
  `marks_the_surface_you_are_on_exactly_once_whether_more_is_open_or_closed` walks all
  twelve on the mounted shell both ways. A folded surface's badge is not lost either: More
  is named with that surface's own sentence, "More surfaces, Debug, 2 errors logged since you last opened Debug", which is
  `says_on_more_what_a_folded_surface_is_waiting_with_while_it_is_closed`. The top bar's
  tab row, a `tablist` of five, was removed on 2026-11-14; the Glow `Tabs` pattern it used
  is still what Review's tabs are, and its three tests are unchanged.
- **Quiet chrome hides readouts and no announcement.** The two live regions in the top
  bar, the bell, a lost daemon and every amber field under the well stay whatever the
  setting says: `keeps_both_live_regions_the_bell_and_the_palette_pill_while_quiet` and
  `never_hides_a_lost_daemon`. Nobody has listened to the More disclosure or the quiet
  bar with a screen reader; these are claims about roles and names in the tree.
- **The chevron says what it will do**, "Expand the rail" or "Collapse the rail", rather
  than naming the state it is in, and the rail's badge says what it counts rather than only
  how many. `offers_the_chevron_as_what_it_will_do_rather_than_as_what_the_rail_is`.
- **The identity menu can be walked with the arrows.** It is the Glow `Kebab`, which claims
  `role="menu"`, and a menu a keyboard can only Tab through is a promise the role makes and
  the component does not keep. One row is in the tab order, ArrowDown and ArrowUp move
  between rows and wrap at both ends, Home and End reach the ends, Escape closes and puts
  the keyboard back on the trigger, and opening from the keyboard lands on the first
  walkable row while opening with a pointer moves nothing:
  `walks_down_the_rows_and_wraps_at_the_bottom`, `walks_up_the_rows_and_wraps_at_the_top`,
  `reaches_the_ends_with_home_and_end`,
  `lands_on_the_first_row_when_the_menu_is_opened_from_the_keyboard`,
  `leaves_the_keyboard_where_it_was_when_the_menu_is_opened_with_a_pointer` and
  `closes_on_escape_from_a_row_and_puts_the_keyboard_back_on_the_trigger`, with
  `walks_its_rows_with_the_arrows_and_stops_before_the_footer_the_version_is_in` holding
  the identity's own sheet, whose footer is not a row a walk may fall into.
  **The walk steps over a disabled row and has no choice**, because the refusal is the
  native `disabled` attribute and a disabled button cannot take focus:
  `steps_over_a_disabled_row_because_a_disabled_row_cannot_take_focus_at_all`. What that
  costs is that a reader walking with the arrows never lands on the three dimmed outward
  rows and so never hears their `aria-describedby`. It is acceptable only because the
  reason for those rows is not on any one of them: it is the sheet's own footer, which is
  drawn the whole time the rows are.
- **No control is nested inside another on any of the twelve surfaces.** A button inside a
  button is rearranged by the parser into a sibling, so the tree a person operates stops
  being the tree anybody wrote:
  `nests_no_control_inside_another_control_on_any_surface` walks the whole document on each
  surface, and counts what it walked so an empty answer cannot come from a shell that
  failed to mount.
- **Every dialog is swept the same way.** The census of dialogs is derived from `App.tsx`
  rather than kept by hand, so an overlay added later fails
  `the_list_above_covers_every_dialog_the_workspace_can_open` until it is covered.
- **The rotor finds the Deck, the Thread and the timeline by name** —
  `the_rotor_finds_the_deck_and_the_thread_by_name`, in both of the Agents surface's
  states, because a heading that exists in only one of them is a place that cannot be
  found from the other.
- **Badges say what they count.** "Review, 3 changed files", not "Review 3" —
  `the_surface_badges_say_what_they_count_rather_than_only_how_many`.
- **A control that closes something says what it closes.** "Close the inspector", and the
  visible word is the first word of the name, which is WCAG 2.5.3 —
  `the_close_control_says_which_panel_it_closes_rather_than_only_close`.
- **Reduced motion is honoured through the stylesheet**, with `!important` under the real
  media query so it outranks the inline styles the workspace writes, and nothing anywhere
  — Tervin's sheet, xterm's, an inline style, or the Web Animations API — declares motion
  that could outrank it.
  `the_shipped_stylesheet_zeroes_every_transition_when_the_system_asks_for_less_motion`
  and the three tests beside it.

### Unverified

Whether the five landmarks are the right five, whether the surface headings are at
sensible levels for a rotor, and whether the badge sentences are the ones somebody
listening would want. These are judgements about an experience and they are unmade.

---

## 3. Live regions: what interrupts, and what deliberately does not

Three, and the number is small on purpose. A live region is an interruption, and a
workspace that announced every change would be one a listener has to fight.

| Region | Politeness | Says |
| --- | --- | --- |
| Waiting count | polite | "3 agents waiting on you" — the same derivation as the chip beside it |
| Toast host | polite `log` | Each sentence as it arrives, appended |
| Finished elsewhere | polite | The newest command that ended in a pane you were not looking at |

All three are present and empty before they have anything to say, which is what makes the
arrival of a sentence an announcement rather than a new node nothing was watching:
`a_waiting_agent_is_announced_and_not_only_drawn`,
`the_toast_host_is_a_live_region_that_was_already_being_watched`,
`a_command_that_ended_out_of_sight_is_announced_and_not_only_marked`.

The host is `log` and not `status` because it is appended to, and `status` carries an
implicit `aria-atomic` that would re-read every sentence on screen for each new one.

**The region moved and what it says did not.** It was the notice rail, a band between the
surface area and the footer; it is a stack of toasts floating at the foot of the window.
For a listener the two are the same region with the same politeness and the same contents,
which is the point of saying so here. The geometry changed and the announcement did not.

**Why "finished elsewhere" earns an interruption.** A command ending is normally told by
the shell printing where you are already reading, and the terminal's own live region would
carry it — except that xterm clears that region on blur, so the pane that just finished a
build is precisely the pane not narrating it. The tab strip's marker is how this reaches
an eye, and a marker is a thing you have to be looking at. The line between "worth
announcing" and "not" is not a new judgement here: `noteBlockFinished` in the store
already records nothing for a pane that is on screen, and this region announces exactly
what that leaves.

It names the newest and counts the rest rather than listing them. A live region reads its
whole content, so four commands ending during one build would be four sentences cutting
across whatever else is being read — including the output of the build.

**Not announced, on purpose**: every frame of terminal output (that is the terminal's own
region, §1), a Block starting, a pane gaining focus, a surface changing, and a task's
progress count. The last of those has a rule of its own — see `docs/INDICATION.md`.

---

## 4. The keyboard

### Supported — observed in a test

- **Tab cannot leave a modal dialog.** Every element carrying `aria-modal="true"` contains
  Tab in both directions, and a Tab pressed from outside a dialog walks into it rather
  than into the chrome behind. One implementation, `ui/src/lib/focustrap.ts`, answered on
  `App`'s window listener, so a dialog added later inherits it. The sweep runs over the
  same census §2 uses.
- **The file editor is a stop in that ring and not a hole in it.** CodeMirror's editable
  element is a `contenteditable="true"` with `role="textbox"` and no `tabindex` — in the
  browser's tab order, and matched by none of the element selectors a focus ring is
  normally written from. That is the one control a sweep sharing its ring definition with
  the implementation could never have caught, because both would have agreed it was not
  there; `the_file_editor_is_a_stop_in_the_ring_rather_than_a_hole_in_it` measures the
  real editor's own element instead.
- **The approval sheet's order is the order it reads**: the action, then the refusal, then
  the approvals with the widest scope last —
  `the_tab_order_reaches_the_action_then_deny_then_approve` — and
  `tab_does_not_walk_out_of_the_sheet_into_the_terminal_underneath`, where Return would
  run a command instead of answering a question about running one.
- **A field that takes the keyboard gives it back.** All three renames in the product:
  the pane head's hands it to the shell, the Deck's row rename hands it to the row it was
  reached from — `gives_the_keyboard_back_to_the_row_when_the_field_closes_at_a_keypress`
  — and the tab strip's hands it to the tab —
  `hands_the_keyboard_back_to_the_tab_when_the_field_closes_at_a_keypress`. Only when the
  field was closed *at a keypress*: a blur is also what clicking another control produces,
  and pulling focus back after one would take the keyboard away from what was just pressed
  — `leaves_the_keyboard_where_a_click_put_it_when_the_field_closes_by_losing_focus`.
- **The focus ring is one rule and no component may answer the question locally.**
  `outline: 2px solid var(--tervin-accent)` at `2px` offset, recoloured to the well's
  accent on a bar inside the terminal well, and the only exemption left in the product is
  xterm's own helper textarea — the terminal draws its own cursor.
  `no_component_answers_the_focus_question_for_itself` asserts the list of components
  writing an outline is empty.
- **Unhandled keys reach the terminal.** `runAction` returns a bool and only a handled
  action calls `preventDefault`, which is what keeps `vim` and `emacs` usable. Tab
  containment follows the same contract: a Tab from the middle of a ring is the browser's
  to move.

### Reasoned, not observed

**Row actions revealed on hover are reachable by keyboard.** Rename and Forget on a Deck
row are `visibility: hidden` until `:hover`, `:focus-within` or `aria-selected`. A
`visibility: hidden` element cannot be focused, so `:focus-within` can never be triggered
by the action itself — it works because Tab reaches the row's own button first, which
reveals the actions beside it, and Tab then continues into them. That is correct as
written and is a claim about the cascade: jsdom computes neither pseudo-class, so no test
in the unit lane can see it, and no e2e test covers it yet. **This is the one keyboard
claim on this page that rests on reading the stylesheet rather than on running
something.**

**The file tree no longer relies on that argument**, and it is worth recording why it
stopped. Its row actions — copy the path, insert it at the prompt, reveal it in Finder —
were the second half of the sentence above until they moved onto a row menu. The menu is
opened by `contextmenu`, by **Shift-F10**, or by the **`ContextMenu`** key on the focused
row; it carries `role="menu"`, its items carry `role="menuitem"`, and it is labelled for
the row it acts on ("Actions for README.md") so a rotor landing on it says which file.
Escape closes it and is stopped there rather than continuing to the pane. All of that is
asserted in `ui/src/components/explorer.marks.dom.test.tsx` — in the unit lane, against
the DOM, with no pseudo-class involved. It is an observation rather than a reading.

### Missing

- **General Board card moves still have no keyboard pickup or move action.** Task 9 adds
  a pointer gesture in `ui/src/lib/boarddrag.ts`; Escape can cancel a picked-up card.
  Task 12 adds Command/Ctrl+Enter on a focused card and the keyboard-reachable Start agent
  run menu item as launch-only routes, both opening the consent modal. Mounted tests
  in `board.dom.test.tsx`, under “launch consent from the Board”, check those routes;
  they do not establish a keyboard path for other status moves or a screen-reader observation.
- **Specs plan-step reorder is pointer-only.** `SpecsSurface.tsx` uses `reorder.ts`;
  the step's drag handle has no tabIndex, arrow-key reorder, or chord. This is a missing
  keyboard path, not a supported claim from the mounted pointer tests.
- **No skip link.** There is no "skip to the terminal" and no way to jump between
  landmarks other than the rotor.
- **The keyboard reference is a reference, not a route.** ⌘/ lists the bindings; it does
  not let you run one.
- **No documented keyboard route to a pane's context menu.** The tab menu is reachable at
  a right-click and by chord; a pane's is not.

---

## 5. Colour

`docs/DESIGN.md`'s rule is that colour never carries a state by itself, and the state's
word is always beside it. Most of the product keeps it: the Deck's rows, its background
rows, the approval sheet's level, the inspector's status and the supervisor row all draw
the word and colour it.

A `.dot` is a 6px disc with no text in it, and as a bare `<span>` it is not in the
accessibility tree at all — not even as an unnamed node. A `title` on one is therefore
drawn for the pointer and for nobody else. Eight dots were the whole statement of a state
and are now named with `role="img"`: the tab strip's activity marker, the profile marker
in the command bar and again in its menu, the Blocks row's status and the running row's,
History's slowest list, a Thread diagnostic's severity, and two rows in Settings — whether
an adapter's binary resolved and whether an MCP session is still running — plus the shell
integration row.

**The sweep behind that was by hand**, over every `.dot` in `ui/src`. Two attempts at a
source scan for "every dot declares itself" both matched prose inside comments and both
missed a ternary that spelled its two classes out; a scan wrong in both directions is
worse than an audit that says plainly how it was done. What is machine-checked is the
outcome for two of the eight —
`the_tab_marker_says_what_it_is_marking_rather_than_only_colouring_it` and
`the_profile_marker_says_sensitive_rather_than_turning_amber` — and the rest are asserted
by nothing. If a ninth appears, this paragraph is the only thing that will catch it.

A marker with nothing to say carries no role at all rather than an empty one: an `img`
with no name is listed by a rotor and identifies nothing.

### Unverified

Contrast. `ui/src/design/contrast.test.ts` measures the pairs the design system defines
against both chromes, which is a stronger check than most products have — but nothing
measures a terminal *theme* the user imported, and the well is where most of the text on
screen is. A palette pasted in from anywhere can be illegible and Tervin will not say so.

---

## 6. What would change these answers

In rough order of how much each would tell us:

1. **An hour with VoiceOver and a split window**, doing one real task: run a build in one
   pane, answer an approval, read the failure. Most of §1's unknowns fall out of that
   single session, and several of §2's judgements probably change.
2. **The same with NVDA or Orca**, once Linux is a platform Tervin claims — it is not
   today.
3. **A contrast check over an imported terminal theme**, which is the one measurable gap
   in §5 and needs no screen reader at all.
4. **An e2e assertion that Tab reaches a hover-revealed row action**, which would move
   §4's one reasoned claim into the observed list.

Until (1) happens, the honest summary of this whole page is: *the markup has been done
carefully and checked mechanically, and nobody has listened to it.*

---

## Further reading

- [DESIGN.md](DESIGN.md) — the colour rule, the focus ring, and what the interface may not do
- [INDICATION.md](INDICATION.md) — what may be said about work in progress, and why no bar
- [COMPONENTS.md](COMPONENTS.md) — every component and its pinned geometry
- [ARCHITECTURE.md](ARCHITECTURE.md) — where the boundaries are and why
