# Feature Specification: Refuse and stop from a phone

**Feature Branch**: `designs-1228` (cut from `origin/v3-p4-models` at `d7773235`)
**Created**: 2026-12-28
**Status**: Accepted by the owner on 2026-12-28, every recommended answer. T001 to T006 are built (`plan.md`); T007 waits, and T008 is by hand (`seen.md`).
**Input**: issue #929.

## In short

Away from the Mac, a person opens a small page on their phone that says an agent is waiting. They can **refuse** the
request or **stop** the agent. They cannot allow anything. There is no hidden or disabled Allow: the part of Tervin
that serves the phone has no word for it.

The phone reaches the Mac over the person's own private network (Tailscale). Tervin runs no service and holds no
account. The passkey is needed for every refusal and every stop: a face, a fingerprint or the phone's passcode, whichever
the phone asks for. Tervin learns that the person was verified, and not how. The page never shows the command, because
a command can hold a secret.

## What the owner has already decided

| When | Answer |
|---|---|
| 2026-12-27/28 | Refuse and stop only. Allowing stays on the Mac. Security design first |
| Earlier | Alerts away from the Mac go to Slack only, without the command's text. An outside tool may refuse, never allow (spec 030) |

## What a person sees and does

**Set up, once, at the Mac**

1. Settings, Phone, off by default. They switch it on. Tervin opens a port that only this Mac can reach.
2. Tervin shows one line for them to run: a `tailscale serve` command. Tervin does not run it. Settings says
   "reachable from your phone" only after a phone has really reached it.
3. **Pair a phone**: the Mac shows a code, good for two minutes and one use. On the phone they open the address, type
   the code and make a passkey with their face, fingerprint or passcode. The Mac shows the phone's name and asks **Is this
   yours?** Pairing is finished on the Mac, not on the phone.

**Later, away from the Mac**

4. The Slack alert they may already have says an agent waits. It has no button.
5. They open the page and show their face. It lists what waits:

   > Thread 2, Claude Code. Wants to run a command. Risk: high. Waiting since 14:02, until you answer.

6. **Refuse** asks for the face again and says "Refused". If somebody answered first it says so and does nothing.
7. **Stop this agent** first says: "Its process ends. Its files and branch stay." Then the face again. It says
   "Stopped" only once Tervin has seen the process end, and otherwise "Not confirmed".
8. At the Mac, the audit says `paired phone "<name>"` refused or stopped it.

**A lost phone:** at any Mac window, Settings, Phone, **Forget this phone**. It works at once, also for a page open on
that phone. Settings also says to remove the phone from the Tailscale account, which Tervin cannot do.

## What is already in the tree

| Fact | Where |
|---|---|
| One function settles a request, with the actor's name | `crates/tervin-app/src/commands.rs:5946` |
| The control socket takes `deny` and refuses `allow_once` before reading the request | `crates/tervin-app/src/ctl.rs:2322`, `:2372` |
| The row an outside reader gets has the action, its reason and a digest | `crates/tervin-app/src/disclosure.rs:365-380`. **Too much for a phone** |
| `thread_stop` ends the agent, and **also removes a clean worktree and its branch** | `commands.rs:12431`. So the phone must not call it |
| Ending an agent and waiting until it is gone, alone | `crates/tervin-app/src/work.rs:4600`; removing the worktree is separate, `:4943` |
| A listener on loopback only, on a port macOS picks | `crates/tervin-app/src/mcp_door.rs:96`, `secret_address.rs:380` |
| Tailscale is already read, for its list of machines | `crates/session-manager/src/tailscale.rs:42` |
| Slack alerts | `crates/tervin-app/src/connect.rs:429` |
| `ring`, which can check a P-256 signature, and `ciborium`, which can read a passkey's record, are in `Cargo.lock` | no new dependency expected; the check itself would be Tervin's own code |

## How the phone reaches the Mac

| Way | For | Against | Verdict |
|---|---|---|---|
| **Tailscale Serve, the person's own** | Private network; https with a real certificate, which passkeys need; [passes requests to a port on this Mac](https://tailscale.com/kb/1312/serve) | A company the person has to trust. The Mac's machine name becomes [public in certificate logs](https://tailscale.com/kb/1153/enabling-https) | **Recommended** |
| Same Wi-Fi, own certificate | No third party | Works only at home, and teaches people to accept a certificate warning | No |
| `ssh` from the phone | Exists | A full login as the person: it can do everything, not only refuse | No |
| Buttons in Slack | Easy | Slack would carry the answer, and Slack's sign-in would be the only proof | No |
| A Tervin relay | Easiest | A hosted service. The owner said none | Refused |

Claude Code has its own [Remote Control](https://code.claude.com/docs/en/remote-control), which goes through
Anthropic. It is outside Tervin. If a person turns it on, their phone can allow things there, and nothing here changes it.

## Requirements

- **FR-001** Off by default. The listener is on 127.0.0.1 and lives only while the switch is on.
- **FR-002** The phone's side has exactly these acts: pair, sign in, list, refuse, stop. Its answer type has no
  value for a grant, so a mistake in the page or the network cannot make one.
- **FR-003** Every refuse and stop needs a new passkey answer with the person verified, over a challenge that names
  that act and that request. It works once and for one minute.
- **FR-004** A list needs a session made with a passkey. It ends after ten minutes, at Forget, and when Tervin closes.
- **FR-005** A row holds: a neutral name ("Thread 2"), the agent program's name, the kind of action, the risk level,
  since when and until when. **Never** the command, reason, title, path, project or branch. A Thread's title comes
  from its first prompt, so it can hold a secret too.
- **FR-006** Tervin accepts only its own address as `Host` and `Origin`. The page loads nothing from elsewhere.
- **FR-007** Five wrong codes end pairing. Five wrong passkey answers in ten minutes close the phone door until the
  person opens it at the Mac.
- **FR-008** Stop ends the process and leaves the worktree, the branch and uncommitted work.
- **FR-009** Every act is an audit pair with the phone as actor. If the row cannot be written, a stop still happens
  and the Mac says the record is missing, because a stop must not depend on a full disk. A refusal likewise.
- **FR-010** The Tailscale identity header is shown at the Mac as information only. It is not proof, because another
  program on this Mac can call the port directly and write any header.

## Threats, and what answers each

| Threat | Answer | What is left |
|---|---|---|
| A stolen, unlocked phone | A face for each act | If the thief can unlock the passkey: sees that agents wait, refuses, stops. Cannot allow, read a command or a file |
| A lost phone | Forget at the Mac | Passkeys [sync through iCloud Keychain](https://support.apple.com/en-us/102195), so the same passkey may be on the person's other devices. Forget shuts all of them out. Before Forget, all of them work |
| Somebody else on the tailnet | No passkey, no list | They see a sign-in page |
| Somebody switches from `serve` to `funnel`, which is public | Nothing relies on the network being private: FR-003, FR-004, FR-007 | The sign-in page is on the internet |
| An agent on this Mac calls the port | No passkey. It can already refuse through `tervin ctl` today | It can use up the wrong-answer limit and close the phone's door. That is noticed and safe, not prevented |
| An agent pairs itself | The code is on the Mac's screen, and the Mac asks "Is this yours?" | An agent with permission to use the screen. See spec 061, which keeps agents out of Tervin's window |
| A replayed or changed answer | One-use challenge bound to act and request | |
| Refusing the wrong thing because the page says little | Row says when and what kind | The cost is an agent told "no", which can be asked again |
| A flaw in Tervin's own passkey check | Tests with recorded good and broken answers; Codex review | The worst is an unwanted refusal or stop |

## What it will honestly not do

- It does nothing while the Mac sleeps, is offline, or Tervin is closed. The page does not load, and nothing is queued.
- It sends no notification of its own. The Slack alert stays the only one.
- It does not show enough to judge a command. It is for "stop, I will look later".
- For an agent Tervin only observes, refusing is not offered, because nothing is being held. Stop is, where Tervin
  owns the process. A Task on another machine cannot be stopped from here, and its row says so.

## The smallest first slice

One paired phone; list and refuse. Stop follows in the same spec once refuse has been used from a real phone.
**Touches protected surfaces:** approvals (a new caller of the settle function), audit actors, new IPC commands. Plan
and Codex review first. SECURITY.md's "Four kinds of listening network port" (`SECURITY.md:448`) becomes five.

| Task | Test that holds it |
|---|---|
| T001 The narrow row | `a_phones_row_never_carries_a_command_a_reason_a_title_or_a_path` |
| T002 The act type and the refuse path | `nothing_a_phone_can_send_allows_a_request`; `a_refusal_from_a_phone_reaches_the_agent_and_the_command_does_not_run` |
| T003 The listener | `the_phone_door_is_on_loopback_and_closes_with_its_switch`; the row in `tests/nothing_leaves_this_machine.rs` |
| T004 Passkey check | `an_answer_for_one_request_never_refuses_another`; `an_answer_without_the_person_verified_is_refused`; `a_used_answer_is_refused` |
| T005 Pairing and Forget | `a_phone_is_paired_only_after_the_mac_says_yes`; `a_forgotten_phones_open_session_ends_at_once` |
| T006 Limits and origin | `a_page_from_another_origin_is_refused`; `wrong_answers_close_the_door_until_the_mac_opens_it` |
| T007 Stop (second step) | `a_stop_from_a_phone_keeps_the_worktree_and_the_branch`; `an_unconfirmed_stop_is_never_said_to_be_one` |
| T008 By hand: a real phone over a real tailnet | Written in `seen.md`. Until then the capability is Partial and says so |

**Success:** from a phone on mobile data a person refuses a real held command; it does not run; the agent is told; and
at no point can the page or its traffic allow anything or show the command.

## Questions for the owner

| # | Question | Recommended |
|---|---|---|
| Q1 | Use your own Tailscale as the only way in? Your Mac's name on it becomes public in certificate logs | Yes |
| Q2 | Show only that an agent waits, what kind of action and how risky, never the command, title or project? | Yes |
| Q3 | Ask for your face or fingerprint for every single refusal and stop? | Yes |
| Q4 | Should Stop from the phone always leave the agent's files and branch in place? | Yes |
| Q5 | Allow one phone at a time, and make you pair it again every 30 days? | Yes |

## Not verified

- Nothing was run, and no phone or tailnet was tried. Tailscale's and passkeys' behaviour is from their documents.
- That `ring` and `ciborium` are enough for the whole passkey check. If not, a new dependency needs the owner's yes.
- That a passkey works in the phone's browser on a tailnet name. T008 is where that is seen.
- Whether every runtime's refusal arrives when the request has waited for hours.
