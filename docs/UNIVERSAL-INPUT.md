# Universal Input, decided

One page, as spec 32.4 asked: what a merged input box would claim, what a wrong guess
costs in this product specifically, and the form that ships instead. The competitive
review listed Universal Input as a real gap with no refusal on record; this is the
record. Decided 2026-08-20. The built form is `ui/src/surfaces/terminal/Composer.tsx`
over `useComposer.ts`, and `ui/src/surfaces/terminal/composer.route.dom.test.tsx` asserts
the clauses below that can be asserted.

**Where the box is moved in phase 2c, and one clause moved with it.** The composer was
`ThreadPanel.tsx`'s and stood at the foot of the Agents surface; it is now under the
terminal, under the panes, which is the v3 design's Terminal surface (the status bar that
stood under it went in spec 048 phase 3). Every clause below is the one it was except the last sentence of the Terminal
route: there is no surface to switch to any more, because the pane a fill lands in is
directly above the box it was typed in. `ThreadPanel.tsx` keeps its own copy of the
composer until phase 2c retires it, so both are drawn until the Agents surface is
re-composed.

## What auto-routing would claim

Warp's merged box takes one line of text and decides for itself whether it is a command
for the shell or a prompt for the agent. Shipping that form claims Tervin can read
intent from a line of text. It cannot, and neither can anything else: the set of valid
shell lines and the set of English sentences overlap. `man test`, `time find errors`,
`watch the build` are each a real command and a plausible fragment of prose, and no
classifier has a measurable error rate over what users will actually type, because the
distribution is the users.

## What a wrong guess costs here

A misroute is not a cosmetic error in this product. It fails in two directions, and
both are consent failures:

- **Prose routed to the shell executes English words as commands.** Tervin Rules gates
  what *agents* do; a line the user submits at their own prompt is the one thing the
  product presumes consented. An auto-router that promotes a sentence into that
  position inherits consent the user never gave — in the one product whose argument is
  that nothing runs without it.
- **A command routed to the agent ships text the user did not mean to send.** Command
  lines carry tokens, header values, paths and hostnames, written for a shell that
  keeps them local. The honesty rule's last clause — never a code path that sends
  anything the user did not attach — is exactly the code path an auto-router becomes on
  the day it guesses wrong.

A detector can be wrong rarely. Here, either failure is unacceptable at any observed
rate, so the accuracy argument never gets started.

## The form that ships

One composer, two routes, and the user holds the switch.

- **The route is a visible control on the composer**: Agent | Terminal, drawn as the
  vendored `ToggleGroup` inside a group named for the route, beside the other composer
  controls, and the placeholder, the send button's own label and the line beside it all
  restate the route in force. No send happens whose destination was not on screen. The
  state a screen reader hears is `aria-pressed` on the chosen button, which is Base UI's
  toggle; it was `aria-selected` on a tab while the control was the old system's segmented
  control, and the control is one choice with two options either way.
- **⌘I flips the route, read by the composer itself** the way ⌘⏎ already is, so the
  keystroke works exactly where the control is visible and nowhere else. The binding is
  keymap data (`composer.route`, scoped `composer`) and `ACTION_STATUS` says
  `component`, which is the table's honest word for "rebinding this row does not move
  the key".
- **The route rests at Agent at launch, and is not reset again while the window is open.**
  It is deliberately not persisted, because a remembered route is a claim about intent the
  user stated some other day. The earlier clause said "every time the composer is built",
  which was true of the panel and is not true here: the composer sits in the Terminal
  surface's unconditional centre column, collapsing the Threads column does not rebuild it,
  and the surface itself is never unmounted. **So the reset on returning to the Agents
  surface is gone, and the cost is named rather than left to be found: a route switched to
  Terminal an hour ago still holds, and a ⌘⏎ fired from muscle memory sends where the reader
  last chose rather than where they usually go.** What stands against that is the clause
  above, which this composition strengthens: the pair is on screen with the box at all
  times, the button's own label says the destination, and the pane a fill lands in is now
  directly above the box rather than on another surface.
- **Routed at the Agent, nothing changes.** The existing prompt path — gate,
  attachments, held prompts — is untouched by this decision.
- **Routed at the Terminal, the picker rule holds.** The text fills the focused pane's
  prompt through `writeToPane`, the same single door every picker submits through, with
  nothing appended: no carriage return, ever. The Return is the user's, pressed at a
  prompt where the line can be read, which is the safeguard the picker rule is made of.
  **The new composer switches no surface**, and that is not a clause dropped: the whole
  point of the switch was to put the filled prompt in front of the person who has to read
  it, and the pane is now directly above the box. `ThreadPanel.tsx`'s copy, still drawn on
  the Agents surface until the retirement task, still switches to Terminal, because from
  there the pane is on another surface and the reason for the switch still holds. Nothing
  goes to any agent; staged attachments stay staged.
- **Several lines are refused whole, never trimmed to fit.** A newline is a
  Return, and this route sends none, so a multi-line fill would send one. The refusal says so; `tervin ctl send-text` refuses
  the same bytes for the same reason.
- **A pane the window cannot reach is a stated refusal**, not a fill that silently went
  nowhere.

## Heuristics change pixels, never the route

If a classifier ever ships here, it may at most show a hint — pixels that say "this
looks like a shell command" — and may never move the route, never submit, and never
change what a keystroke does. And no hint ships now: a hint with an unmeasured error
rate teaches trust in exactly the judgment this page refuses to claim. The first hint
arrives with its measured error rate written next to it, or it does not arrive.

The completions Tervin can list on Tab or while typing (#993) are not such a hint. They are the
shell's own answers, off by default; no row is typed until a person marks it, and none is sent with a
Return. While nothing is marked, Return runs the line as typed.

## The one text field, behind a setting

Settings, Appearance, **Edit commands in a text field** (#1032), off by default, lets a pane at a prompt draw
a text field in place of the shell's own line. It is the one exception to this page's rule that the line at a
prompt is the shell's, and it holds only while that switch is on. What the page is about stays: the field is for
commands, it says so, and it never guesses that a sentence was meant for an agent.

- **Return runs exactly the text**, once, by the key the shell's hook has for a whole line, and the field empties
  when the shell says it ran. Where the shell does not say, the text stays with "Tervin cannot tell whether this
  ran", and nothing sends it again. Text that cannot be sent as it stands is refused with the reason.
- **bash takes one line.** It reads several as separate commands, each with its own prompt and history entry. zsh
  takes several as one.
- **Any doubt means no field.** It is drawn at a fresh prompt that zsh or bash on this Mac signed itself, with
  nothing on the line, no password being read and no full-screen program; never over `ssh`, in a container or in tmux.
- **The keyboard does not jump.** After a key in the terminal the field waits half a second, and after a password
  it waits for a click or ⌘L.
- **A picker fills it as it fills the shell's line**, with no Return. ⌘L or Edit in the shell moves one line to the
  shell's own prompt, also without one, and that is the way to the person's own keys, widgets and vi mode, none of
  which work in the field. `!!` and `!$` are sent as written.
- **The draft is in memory only.** It is not saved, not logged, and no verb of `tervin ctl` reads or fills it.

## What this does not claim

This is not Warp's feature and does not pretend to be. Tervin does not read intent from
text; the absence of detection is the decision, not a gap in it. What the user gets
instead is one box that can address either destination, with the destination always
stated and always theirs — which is the version of Universal Input a permission-gated
product can offer without lying about what it knows.
