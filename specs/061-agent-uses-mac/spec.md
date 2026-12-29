# Feature Specification: An agent that uses the Mac

**Feature Branch**: `designs-1228` (cut from `origin/v3-p4-models` at `d7773235`)
**Created**: 2026-12-28
**Status**: Draft for the owner. A security design; nothing is built.
**Input**: issue #1036.

## In short

An agent may read and press things in **one app the person names**, for a limited time, with every press asked. It
works through the app's own buttons and fields, as a screen reader does. It never moves the mouse or types at the
screen, so it cannot hit whatever happens to be in front, such as Tervin's own approval.

The macOS permission for this is one of the strongest there is. If Tervin itself held it, every shell and agent in
its panes would very likely have it too. So a small separate helper app holds it, and only Tervin may give it orders.
Two things must be true first: macOS 27.3, which can limit the permission to chosen apps, and a stable signature.

## What the owner has already decided

2026-12-27/28: yes, with a security design first. Its limits came with the issue: never password fields, Tervin's own
approvals or System Settings. The rule of 044 stands: an agent that has read something hostile is trusted less (D6).

## What the macOS permissions really grant

| Permission | What it gives | Whom, if Tervin held it |
|---|---|---|
| Accessibility, before 27.3 or given for all apps | Read and control every app. Apple: giving it also gives access to ["your contacts, calendar, and other information"](https://support.apple.com/guide/mac-help/mh43185/mac) | Very likely every program in every pane: Apple's engineers describe a tool started in Terminal as [Terminal's responsibility](https://developer.apple.com/forums/thread/756510) |
| The same, macOS 27.3 | Can be given [for chosen apps only](https://developer.apple.com/documentation/macos-release-notes/macos-27_3-release-notes), or asked each time, with a sign on screen while one app controls another. Apple warns that a grant puts "all of the data on their Mac at risk" | The same programs, limited to those apps |
| Screen Recording | ["Access and record the screen and audio"](https://support.apple.com/guide/mac-help/control-access-screen-system-audio-recording-mchld6aa7d23/mac), so every window that shows | The same. **Not asked for in this design** |

An app with no paid signature is a second problem. For it, macOS ["can't reliably track the identity"](https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements)
from one build to the next, so a grant is lost or, worse, given again out of habit after every rebuild. Tervin is
unsigned today. **A stable signing identity for the helper is a precondition.** It is the owner's to provide.

## What a person sees and does

1. Settings, Agents, **Let agents use an app on this Mac**. Off. Switching it on installs the helper, "Tervin Hands",
   and says what the table above says, in short.
2. An agent asks for one app: "Claude Code wants to use **Notes**. It will see everything Notes shows, also what is
   not about this task." **Allow for 15 minutes** or **Refuse**. The first time, macOS asks its own question as well.
3. A bar at the top of the Thread and an item in the menu bar say "Claude Code is using Notes, 12 actions", with
   **Stop**. macOS 27.3 shows its own sign too.
4. Each act asks, in words: "Press the button **New Note** in Notes", or "Put this text in **Body**", with the text.
5. If the person types or clicks, everything pauses. **Carry on** is theirs to press.
6. **Stop** works from the bar, the menu bar and a hotkey that works in any app. The session also ends when the time is
   up, the app quits, the agent ends or the Mac locks. It never starts again by itself.
7. The audit keeps every ask and act, with the app and the element's kind. It keeps text as its length only.

## What it can never reach

By bundle identifier and by role, checked in the helper before **every** read and act, and not changeable by a rule:

- Tervin and Tervin Hands. An agent cannot press its own approval.
- System Settings, and the system's password, permission and login windows.
- Keychain Access, Passwords and known password managers.
- Terminals, editors with a terminal, Script Editor, Automator and Shortcuts: a way round Tervin Rules.
- Browsers. An agent has 044's window for pages, and a browser holds the person's sign-ins.
- Any password field (`AXSecureTextField`): not read, not filled, and shown to the agent as "a password field".
- Everything, while macOS says any app is taking a password (`IsSecureEventInputEnabled`).

A list of bad apps is never complete. So the list of **allowed** apps is the real control: only an app the person
named, one per session. A new password manager is kept out because nobody named it.

## What is already in the tree

| Fact | Where |
|---|---|
| No use of the accessibility or screen permission, so nothing to inherit | searched `crates/`, none found |
| A session with a token, a time limit and a limit of 500 acts | `crates/tervin-app/src/drive.rs:39`, `:43`, `:59` |
| Kinds of control, each judged by the rules | `crates/rules-engine/src/classify.rs:5008` |
| "Only a person, only once": no allow rule or grant can answer | `crates/rules-engine/src/policy.rs:1208`, `:1343`, `:1419` |
| When a key last went down, with no permission | `crates/tervin-app/src/ctl/windows.rs:88-95` |
| Who is at the other end of a socket, from the kernel | `crates/tervin-app/src/peer.rs:43`, `:126` |
| Hotkeys that work in any app; two slots today | `crates/tervin-app/src/hotkey.rs:57-63` |
| The permissions table in Settings | `crates/tervin-app/src/macos.rs:521` is one row of it |

## Approaches

| | Verdict |
|---|---|
| A. Tervin holds the permission itself | Refused: it would reach every pane |
| **B. A separate signed helper, elements of one app, no pictures** | **Recommended** |
| C. Pictures of the screen and mouse clicks at a point, as most "computer use" does | No. A click lands on whatever is in front, it needs Screen Recording, and one vendor reports that a grant for chosen apps [does not cover system-wide events](https://linguax.app/blog/macos-27-3-permissions-linguax) |
| D. AppleScript per app | Later perhaps. Many apps have none, and a script can do far more than one press |

## Requirements

- **FR-001** Off by default. Not offered below macOS 27.3, without a stable signature, or where macOS has given the
  helper **all** apps. It then says which of the three, and how to change it.
- **FR-002** The helper is started by macOS as its own app, never as a child of a pane or of an agent. It takes orders
  from one process: Tervin's, checked by the kernel's answer and by its signature. It has no command-line verbs.
- **FR-003** An act names an element from the last read. The helper finds it again and compares app, role and label.
  If anything differs, it does nothing and says the page changed.
- **FR-004** Two acts exist: press, and set text. No keys, no mouse, no drag, no menus of the system, no clipboard.
- **FR-005** Every press and every text asks, "only a person, only once". A read asks once per session.
- **FR-006** What is read is marked as the app's words and not instructions, at most 64 KiB. The Thread is then marked
  as 044 D6 marks one that has read the internet.
- **FR-007** A held act is asked again if the app's front window changed while it waited.
- **FR-008** The permission is asked of macOS at every act, not remembered. Apple's header says it can change any time.
- **FR-009** Only for Threads whose requests Tervin really holds. A Task on another machine, and an agent started with
  its prompts off, are refused.

## Threats, and what answers each

| Threat | Answer | What is left |
|---|---|---|
| Another program in a pane uses the permission | Separate helper, FR-002 | Rests on T001: the helper must really be judged apart from Tervin |
| An agent approves itself | Never-list; no mouse or keys | |
| Words in an app give the agent orders | FR-005, FR-006 | The person must read each question. Many questions make people press Allow |
| A button does more than its name says ("OK" that deletes) | The question shows the window's title and the button | Tervin cannot know what a button does, and says so in the question |
| An agent reads private things in the app | One app, named by the person, stated before | Whatever it reads goes to that agent's maker. The sheet says so |
| The agent goes on after Stop | The helper ends the session itself, then tells Tervin | An act already sent to the app is not undone |
| The permission stays when unused | Switching off removes the helper and opens the macOS list | Only the person can remove the grant in System Settings |

## What it will honestly not do

- It cannot undo anything done in an app.
- Many apps do not name their buttons. Such a button is shown as "a button with no name" and cannot be pressed.
- An app can refuse, by Apple's header, and some do. Tervin then says the app refused.
- It limits **Tervin's** way in. An agent the person separately gave these permissions, by another tool, is outside it.

## The smallest first slice

Trials first, on a separate Mac account. Then: read one app's window and press one named button, each asked.
Setting text is the step after. **Touches protected surfaces:** rules policy, approvals, audit, IPC. Plan and Codex
review before building.

| Task | Test that holds it |
|---|---|
| T001 Trial: is a grant to the helper kept from Tervin and from a pane's shell? Is the grant really per app? Does the sign show? | Written in `seen.md`. If the first answer is no, the work stops and comes back to the owner |
| T002 The helper and its one caller | `the_helper_takes_no_order_from_a_process_that_is_not_tervin` |
| T003 The never-list | `an_agent_can_never_read_or_press_anything_in_tervin_or_system_settings`; `a_password_field_is_neither_read_nor_filled` |
| T004 Read one window of a small test app of ours | `a_read_of_one_app_never_returns_another_apps_words`; `what_an_app_says_is_marked_as_the_apps_words` |
| T005 Press | `a_press_happens_only_after_a_person_says_yes_to_that_press`; `a_button_that_changed_after_the_question_is_not_pressed` |
| T006 Pause and Stop | `a_key_from_the_person_pauses_the_session`; `nothing_is_pressed_after_stop` |
| T007 Settings, the macOS row, SECURITY.md | `the_switch_is_not_offered_where_macos_gave_the_helper_every_app` |

**Success:** on macOS 27.3 an agent presses one named button in an app the person allowed, after a yes. The same
agent cannot do it in another app, in Tervin, or after Stop, and a shell in a pane cannot do it at all.

## Questions for the owner

| # | Question | Recommended |
|---|---|---|
| Q1 | Will you provide a stable signing identity (an Apple developer account), and should this wait until then? | Yes, wait |
| Q2 | Require macOS 27.3 and its per-app permission, with nothing for older versions? | Yes |
| Q3 | Put the permission in a small separate helper app, so your shells and other agents do not get it? | Yes |
| Q4 | Ask you before every single press and every text, with no "always allow"? | Yes |
| Q5 | Leave out pictures of the screen, and always keep out browsers, terminals, password managers, System Settings and Tervin? | Yes |

## Not verified

- Nothing was run and no permission was asked for. macOS facts come from Apple's pages, the 27.3 SDK headers and,
  where said, one vendor.
- **That a pane's programs share Tervin's grant, and that a helper does not.** I read Apple's engineers' forum answers
  as search excerpts only; the pages did not load. This is what T001 is for, and the whole design rests on it.
- Whether a certificate one makes oneself is stable enough. If so, no Apple account is needed.
- How the 27.3 sign looks and whether a person notices it.
