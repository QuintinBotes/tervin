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
`the_tab_says_a_program_in_it_is_waiting_for_input_and_not_the_bells_sentence`). A command that asks for
a password in a tab not on screen marks it `[*]`, with "A command in this tab asks for a password"
(`marks_the_tab_and_says_so_until_the_pane_is_looked_at`). Nobody has
listened to any of it: these assert the names jsdom computes, not what VoiceOver says.

**That element is the one the pane header draws, and the name announced is the name
drawn.** Since spec 048 every pane has a header, a single pane included, because the folder
and the branch moved into it from the top bar; `design/tervin/PaneHeader.tsx` draws it. In a
split the focused pane's header also says "focused", so the state is a word as well as the
line along its top.

`group` rather than `region`, deliberately: landmarks are how the shape of the whole
window is found, and four panes in the landmark rotor would bury the four the workspace
has.

The tabs of one split (#1030) are buttons in a group named "Tabs in this split", and the columns of a row that scrolls
are in one named "Columns"; the one in front, or with the keyboard, is the current one. ⌘] and ⌘[ go through all of them
and bring each into sight. A tab whose pane waits says "waiting on you", and a pane behind another is not read out.

A floating or docked pane (#930) stands in a group named "Floating" or "Docked" around its panes. ⌥⌘O goes between it
and the tab, the move and resize chords move and size it, and a dock's edge is a separator the arrows move. The
corner that resizes a floating pane is for a pointer only, and is hidden from a screen reader for that reason. The
names of the spaces are buttons in a group named "Spaces", the one on screen pressed, and a name that hides panes
waiting on you says how many.

### A covered value is not in what a screen reader is given

With keys and passwords covered (Settings, Appearance, #981), xterm's rows and its live region say
"covered" in the value's place, a value that arrives in two halves included, and so does what was on
screen when the mode was switched on (`neither_the_rows_nor_the_live_region_holds_a_covered_key`,
`switching_it_on_later_does_not_read_out_what_was_there`). On a card and in History the cover is a
button named "Covered value. Press to show it for 10 seconds.", reached with Tab, and the value is in no
text, title or name until it is pressed. In a pane Tab is the shell's, so the action "Show a covered
value" shows one, and then the rows give it. The live region does not read a shown value out by itself.

### Unverified, and it is the biggest unknown on this page

Whether any of that is *usable*. Twenty rows of a live grid with buffer-relative line
numbers, an assertive region that interrupts, and boundary-focus scrolling is a design
somebody has to sit with for an hour before anyone can say whether it works. Nobody has.
Everything in §1 above is the mechanism; none of it is a report.

---

## 2. The workspace around it

### Supported — observed in a test

- **Three landmarks**: the sidebar (`navigation`, named "Places"), the toast host (`log`,
  named "Notices"), and the surface (`main`, named "Surface"). There is no `banner`: the
  command bar was the top bar, which spec 048 phase 2 removed, and `there_is_no_top_bar`
  holds its absence. There is no `contentinfo` either: the status bar under the terminal was
  removed in spec 048, and what it said went to the pane header, the problem row and the
  readouts.
  Every operable control inside each of them answers to a name, on every surface the
  sidebar reaches, and a name made only of a glyph does not count.
  `every_control_in_the_<surface>_chrome_answers_to_a_name` is one test per surface,
  because only one surface is in the DOM's flow at a time. The set is read from
  `SURFACES` in `App.tsx` rather than written down here or in the test — which is also
  what makes those tests the whole rather than a sample — so this sentence cannot again
  be a count taken from a copy: it said "eight" while the dock listed seven.
- **The surface list has one rendering in the frame, and it says where you are.** The
  sidebar is a `navigation` landmark of buttons, one tab stop each, and the one you are on
  carries `aria-current="page"`, which is announced as "current page" rather than as
  "true": `the_sidebar_is_the_only_navigation_and_names_four_places_search_and_more`. Four
  places are rows, Terminal, Board, Agents and Review, and four are in a menu that the
  More button opens, History, Graph, Diagnostics and Settings. The menu is the vendored shadcn
  DropdownMenu on Base UI, so its popup carries `role="menu"`, its rows `menuitem`, and
  the arrow keys and Escape belong to the popup while it is open and to nobody while it is
  closed. A place in the menu that you are on cannot carry the mark while the menu is
  closed, so More carries it instead and is named for it, "More, on History":
  `marks_the_place_you_are_on_exactly_once_with_more_open_or_closed` walks every surface on
  the mounted shell both ways, and `more_opens_history_graph_usage_diagnostics_and_settings`
  holds the menu's five rows and that one of them goes where it says. The top bar's tab row, a `tablist` of five, was removed on
  2026-11-14 and the top bar itself by spec 048 phase 2. History's and Board's views are the
  vendored shadcn Tabs on Base UI, whose keyboard is Base UI's.
- **What is waiting on you is a region, and it is in the sidebar on every surface.** The
  waiting slot holds a `role="status"` region that is in the document from the start and
  empty, so the sentence arriving is a change: "1 agent is waiting on you",
  `a_waiting_agent_is_announced_and_not_only_drawn` on the mounted shell and
  `the_status_region_says_what_the_block_draws` on the component. Each waiting agent is a
  button named for the agent, the kind of request and what it needs,
  `a_row_names_the_agent_the_kind_and_what_it_needs`, and pressing one moves to that
  agent's pane and answers nothing. In the 64px rail the block is one square whose name is
  the whole sentence: `in_the_rail_it_is_a_square_with_the_count_and_the_sentence_as_its_name`.
  It replaced the bell, whose badge and popover were removed with the top bar.
- **A command that finished out of sight is still announced.** The second live region was
  the top bar's and is `shell/Announcements.tsx` now, a `status` with `aria-live="polite"`
  mounted empty by the shell: `a_command_finished_elsewhere_is_still_announced`.
- **The readout switches hide readouts and no announcement.** Settings, Readouts, turns
  token use, cost, machine load, tool versions and what each pane runs in on and off, and all
  start off. Both
  live regions, the waiting slot and the problem row stay whatever they say. A lost daemon
  is the problem row's sentence, which no switch reaches:
  `a_lost_supervisor_is_a_problem_and_never_an_exit` mounts the shell and reads it. The row says how many problems there are in words and
  carries a glyph beside them, so the colour is not the statement:
  `the_problem_row_is_absent_until_a_problem_exists`. Nobody has listened to the More menu,
  the waiting slot or the problem row with a screen reader; these are claims about roles
  and names in the tree.
- **Every control the rail draws as an icon has a name.** Below 1000px of window width, or
  where the person chose it, the sidebar is 64px of icons, and each one carries the label
  its row showed: `names_every_control_it_draws_as_an_icon`. There is no chevron on the
  sidebar since spec 048 phase 2; the choice is a row in the palette.
- **A row's menu is the vendored DropdownMenu, and its keyboard is Base UI's.** The Glow
  `Kebab` and the six tests that walked its rows with the arrows were deleted with the old
  system in spec 048 phase 8. `design/tervin/RowMenu.tsx` keeps the props and the one rule a
  stock menu does not have: a disabled row says why at the foot of the menu, joined to the
  first such row by `aria-describedby`. The arrows, Home, End and Escape with focus back on
  the trigger are Base UI's, and no test in this tree walks a menu's rows with the arrows. In
  the More menu the three outward rows are disabled when the build has no opener, and the
  reason is a sentence under them; whether a walk with the arrows lands on a disabled row
  there has not been observed.
- **No control is nested inside another on any of the surfaces.** A button inside a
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
- **The one count in the sidebar says what it counts.** "Review, 2 change sets to review", not
  "Review 2": `review_counts_change_sets_in_its_name_and_draws_no_count_at_zero`.
  Agents carries no count of its own since spec 048 phase 2, because the waiting slot
  above the places says who is waiting and for what.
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

Whether the four landmarks are the right four, whether the surface headings are at
sensible levels for a rotor, and whether the count and waiting sentences are the ones somebody
listening would want. These are judgements about an experience and they are unmade.

**Nobody has listened to the Graph surface or to its preview beside a terminal.** The markup is
read by tests: each node on the surface is a button with a name and `aria-pressed`, the playhead
is a slider whose value is the readout, and the preview is one image with a sentence for a name.
Whether a fleet can be followed that way, and how long tabbing past two hundred nodes takes, is
not known.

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
  `outline: 2px solid var(--ring)` at `2px` offset, in `design/tervin/app.css`, and
  `--primary` on a field in a strip inside a pane (`tervin/terminal.css`). The exemptions are xterm's own helper textarea,
  because the terminal draws its own cursor, and a target focused by script that is in no
  tab order. The stock components draw shadcn's own 3px ring in `--ring`.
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

### Finished commands are a feed (spec 049)

A finished command is an `article` in a `feed` named "Finished commands", with `aria-posinset`
and `aria-setsize`, named by its command, how it ended in words, and its duration ("npm test,
exit 1, 8.4 s"). Its body is text, one element per line. A folded card says "Showing the last 10
of 45 lines" and its button says what pressing it does. An opened card with more output above has
a "Show earlier lines, 3000 above" button before its first line, so a keyboard needs no scrolling
to reach it; lines that arrive are not announced. ⌘↑ from the grid's first command moves
focus to the newest card, ⌘↑ and ⌘↓ walk the cards, and ⌘↓ past the newest or Escape returns
to the grid. ⇧⌘↑ and ⇧⌘↓ walk the bookmarked cards only. Each card has an "Actions for npm test"
button, reached with Tab, and Shift-F10 on the card opens the same menu; Space selects the card,
the count of selected commands is a status, and Escape drops the selection before it leaves the
cards (`cardmenu.dom.test.tsx`). The bar that finds or filters inside one command is a `search`
whose count is a status; Escape closes it and returns to the card's button
(`outputfilter.dom.test.tsx`). Vi-mode scrollback walks the grid only, and its strip names the two chords. Observed
in `historycolumn.dom.test.tsx`, `commandcard.dom.test.tsx`, `terminal-scrollback-vi.dom.test.tsx`
and `app.blocknav.dom.test.tsx`. **Nobody has listened to it with VoiceOver**, and a feed's
announcement as new cards arrive at each prompt is unheard.

### Pane layouts (spec 051)

A zoomed pane's name, which the pane region is labelled by, includes "zoomed, 2 other panes
hidden" (`a_screen_reader_hears_that_other_panes_are_hidden` in `app.zoom.dom.test.tsx`), and
the badge says the same in words, with "· 1 waiting" when a hidden pane wants you. Focus by
direction, resize, even out and move each have a chord, and every pointer drop has a keyboard
twin: an edge or the centre of a neighbour is ⇧⌥⌘ and an arrow, and another tab is the palette's
and the pane menu's "Move pane to tab" rows (`app.panedrag.dom.test.tsx`,
`pane-contextmenu.dom.test.tsx`). The review of a committed layout draws each code point it
escapes as a bordered mark with the role `img` and the name "code point U+XXXX", and lists a
command's or a directory's code points in an ordered list behind a `details` summary
(`workspace-layouts.dom.test.tsx`). **Nobody has listened to any of these with VoiceOver**: the
names are asserted on the DOM, and how a zoom, a move or a mark is announced is unheard.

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
- **An approval in a pane is refused by a chord and allowed by a press.** The card the pane
  draws (`design/tervin/ApprovalCard.tsx`) takes no focus, the pane refuses typing while it
  is drawn, and its buttons are reached with Tab like any others. ⌘. denies the request the
  card shows while the keyboard is in that pane or on the card; no chord allows. The brief's
  ⌘⏎ on Allow once is not bound. The modal approval sheet keeps its own order,
  above. Nobody has answered one with VoiceOver.
- **The completions listed while typing are not announced when they appear** (#993, off by
  default). The keyboard stays in the terminal's text field; once ↓ marks a row,
  `aria-activedescendant` names it, held by
  `a_marked_row_is_typed_with_no_return_and_the_next_return_is_the_shells`. ⌘E's menu takes the
  keyboard and has a named filter field. Nobody has listened to either.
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

A dot is a 6px disc with no text in it, and as a bare `<span>` it is not in the
accessibility tree at all — not even as an unnamed node. A `title` on one is therefore
drawn for the pointer and for nobody else. Eight dots were the whole statement of a state
and are now named with `role="img"`: the tab strip's activity marker, the profile marker
in the command bar and again in its menu, the Blocks row's status and the running row's,
History's slowest list, a Thread diagnostic's severity, and two rows in Settings — whether
an adapter's binary resolved and whether an MCP session is still running — plus the shell
integration row.

**The first sweep was by hand**, over every dot in `ui/src`. Two of the eight are held
by name, `the_tab_marker_says_what_it_is_marking_rather_than_only_colouring_it` and
`the_profile_marker_says_sensitive_rather_than_turning_amber`, and
`ui/src/design/dots.test.ts` now holds the rest as a scan:
`every_dot_says_whether_it_is_the_state_or_only_the_colour_on_it`, with a positive control
that finds a dot written as a ternary and ignores one written in a comment, which is what
the two earlier attempts at a scan got wrong.

**The interface draws state through one component.** `design/tervin/StateGlyph.tsx`
cannot draw a state without its word, and the two waiting states, the only readers of the
attention colour among the glyphs, are a pause and a question mark as well as magenta.
`every_state_draws_a_glyph_and_a_word` holds it.

**Text is 12px or larger in the chrome.** The interface is Inter at 14px.
`ui/src/design/type-floor.test.ts` fails on any size below 12px, and names no exception.
The terminal's size is the user's and is not held to it.

**Text clears 4.5:1 in both themes, except two kept colours.**
`foreground_on_each_surface_meets_contrast_in_both_themes` in `ui/src/design/theme.test.ts`
measures the foreground, the muted foreground, the terminal's two inks and the labels on a
primary button and an attention block, on each surface they are drawn on, light and dark.
The two colours the redesign kept from before are under it and are listed in
[DESIGN.md](DESIGN.md): a file path in terminal output on the light terminal measures 1.73,
and the tab strip's activity mark on the dark page 4.45.

A marker with nothing to say carries no role at all rather than an empty one: an `img`
with no name is listed by a rotor and identifies nothing.

### Unverified

Contrast on screen. The ratios above are computed from the tokens, and
`ui/src/design/contrast.test.ts` measures every shipped palette on both terminal grounds, but
nothing measures a terminal palette the user imported, and the terminal is where most of the
text on screen is. A palette pasted in from anywhere can be illegible and Tervin will not say so.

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
- [COMPONENTS.md](COMPONENTS.md) — the stock components, Tervin's own, and the shell
- [ARCHITECTURE.md](ARCHITECTURE.md) — where the boundaries are and why
