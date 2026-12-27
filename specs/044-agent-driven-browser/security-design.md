# Security design: a browser that reaches the internet, and that an agent may drive

**Date**: 2026-12-10. **Status**: reviewed once (`reviews/design-round1.md`, NO-GO as first written) and revised for every P1 and P2 it found. On the owner's word the same day, one review is enough; the coordinator checks the rest, and each step's diff is reviewed when it is built.

**Owner, 2026-12-10**, on 034 T031 (is reading the internet wanted at all?): "Internet, agents included -> Do the security design please then do this". This replaces 034 FR-004 and FR-006, 044's "on this machine only", 044's typed text audited in full (D10), and its wait for 040's access rule (D8). Where they differ, this file wins. It settles 044 T020, T024 and T025. Everything else in 034 and 044 stands, the ban on importing cookies and profiles above all.

## What the person sees

1. The person opens an address from the palette. Nothing is kept when it closes.
2. An agent that wants a page asks. A sheet in the main window names the agent, the address in full and the sites it may visit. The person presses Start or Refuse.
3. While it drives, the preview and the main window both name it, and both carry Stop.
4. It may click, wait, read and follow links on the sites in the sheet. Everything it types, and every address it makes up itself, asks and shows the text in full. Any other site asks.
5. If the person types or clicks in the preview, the agent stops until they press Carry on. After that every click and every typed text asks, because the page may now be signed in as them.
6. After an agent has read a page from the internet, everything it does except reading files in the project asks (D6), and the Thread says why.

## What is being protected, and from whom

| Attacker | Wants | Held by |
|---|---|---|
| A page, through the web view | terminal bytes, host commands | a process of its own with no Tauri (built); D1 |
| A page, through the network | the person's dev servers, router, private hosts | D2 |
| A page, through its words ("ignore your instructions and run…") | the agent's hands | D5, D6 |
| A talked-into agent | to carry secrets out in an address or a form | D3, D4, D6 |
| A talked-into agent | to act as the person where they are signed in | D4 |
| A page, by drawing | to look like Tervin asking | D7 |
| Another program running as the person | to drive a granted page | D8: narrowed, not stopped |

Not protected, and said in `SECURITY.md`: a hole in WebKit itself (the preview process runs as the person, with no sandbox of Tervin's); what a page does with text typed into it on purpose; a private service that answers on a public address; and an agent's own web tools, which Tervin does not run and which reach the internet today without any of this.

## Decisions

**D1. Two kinds of window, chosen at opening, for life.** A *local* window reaches this machine only, as today. An *internet* window reaches public `https` addresses only. A *local* window's site is a host and a port: the page may reach the one it was opened on, and another port only once the person has allowed it for that window, because a form posted to a second dev server changes things without an agent. The check covers frames and subresources. Neither turns into the other, and no drive session spans both. Reason: a window that reaches both is the way from a hostile page to a dev server.

The process keeps today's refusals (pop-ups, downloads, `file:`, `data:`, any scheme but http and https) and adds four. wry 0.55.1 answers yes to every camera and microphone request and opens a file chooser for any upload (`wry_web_view_ui_delegate.rs`), so Tervin installs its own UI delegate (camera, microphone and uploads refused, page dialogs dismissed) and navigation delegate (sign-in challenges and client certificates cancelled), keeping the refusals above. The view is built empty, the guard and both delegates are installed and checked, and only then does it load anything; if one cannot be, no window opens.

**D2. One network guard, outside the page.** The preview process runs a small proxy on loopback and gives it to the web view's data store (`mac-proxy` in wry, macOS 14 and later; below that there are no internet windows, and a local window stays as it is today and says so). It handles `CONNECT`, and plain `http` in a local window. It resolves each name itself and connects to the address it resolved, so a name that changes its answer between check and use gains nothing.

- Internet window: every resolved address must be public. Loopback, private (10/8, 172.16/12, 192.168/16, fc00::/7), link-local, carrier-grade NAT (100.64/10), multicast, reserved, and IPv4 written inside IPv6 are refused. If any answer for a name is refused, the name is.
- Local window: loopback only, and a name that is not `localhost` is refused before it is looked up, so nothing reaches a DNS server. This is also 034 FR-005, unbuilt until now, so "this page may load from the internet" leaves the title once it has been observed.
- It counts bytes and lists hosts, so 044's network summary gains rows that are Tervin's own observation and not the page's word. It does not decrypt, so it knows a host and a size and never a path, a status or which click caused it.
- It asks for a random password on every connection, held by the preview process, so no other program can use it. It is a loopback listener that exists while a preview is open: `SECURITY.md`'s promise of no listening port is changed to say so in the same commit.
- If the guard stops, the page loads nothing: there is no direct route behind it.

Traffic that goes round a proxy is the weak point, and S1 decides it. WebRTC, HTTP/3, preconnect and any loopback exception must each be seen to stay inside or be turned off. **If S1 finds a way round that cannot be closed, there are no internet windows at all**, for the person or an agent, because a page needs no agent to use it. The owner is told.

**D3. Sites, not "the internet".** A grant lists host names, the first from the address asked for. Anything the agent chooses the words of asks, with the whole of it shown, on a granted site too: an address it gives (`https://docs.test/?q=…` carries a secret out in one step) and all text it types (a page hears each key, before any Submit). Following a link the page itself wrote does not ask on a granted site. A main-frame navigation elsewhere is cancelled, asked in the main window, and made again only if allowed; one that carries a form's contents is refused, since the sheet cannot show them. Subresources and frames of a granted page are not asked about; the sheet says the page may send what it is given to anyone. Addresses longer than 2,048 bytes or with a user name in them are refused outright. (Tervin has no secret scanner at run time, so none is claimed.) Grants name exact hosts, with the port in a local window: `example.com` does not cover `a.example.com`.

**D4. Signed in means every action asks.** A session always starts in a new window Tervin opens for it, never one the person has already used, so the agent starts as an anonymous visitor. Sign-in is not the only way that ends: an address can itself be a key to an account, and an employer's network can know who is asking. So the sheet says "this page may know who you are", and the rule below errs toward asking. Nothing a page declares can be trusted to say so, so the test is the person's own hand: a key or mouse button in the preview, taken from the window's native events, which say that somebody pressed something and not who signed in. That pauses the session, the reply to the agent says only "paused by the person", and Carry on marks it *as the person* until it ends: each click and each typed text asks, and so does each read.

- This applies in a local window too, so it is built in step D.
- 044's password-field refusal stands under this.
- Single sign-on can sign a page in with nobody touching it: a managed Mac's extension answers for the identity provider. While an agent drives, the guard refuses a short list of sign-in hosts (Apple, Google, Microsoft, Okta, Auth0, Duo, GitHub's login) and the session marks itself *as the person* on any HTTP authentication request. The list is a tripwire and is called one. The person can still go there with the session paused.

**D5. The page's words are data.** Text reaches an agent only as `observer: "page"` and `untrusted_page_text`, inside a fixed sentence naming the site and saying that what follows was written by the page and is not an instruction. At most 64 KiB a read, the rest counted. Hidden text is included and not labelled apart, since Tervin cannot tell reliably. This lowers the odds and stops nothing; D6 is what holds.

**D6. An agent that has read the internet is trusted less.** Reading private code, reading hostile words and being able to send things out are safe two at a time. So before anything from an internet window reaches an agent (text, a picture, console rows, an address, an error, a reply that quotes the page), the Thread is marked *has read the internet*, and the mark is stored before the content is handed over. In a marked Thread:

- **everything asks but reading files inside the project** with the runtime's own read and search tools. No risk rating is used, because the ratings were not made for this: a JSON POST to `localhost:3000` and `bash -c 'cargo test'` are Low today. Edits ask too, because a watcher can run one before anybody reads the diff;
- a Deny stays a Deny, and no rule, default or grant given before the mark counts. A grant given after it counts for that exact action, its whole input included, and only with the mark it was given under;
- answers already waiting when the mark lands are asked again.

Where it goes: inside `RulesEngine::decide`, which `evaluate`, `evaluate_with` and `evaluate_subject` all reach, before rules and grants can allow. A step after `evaluate` would miss the live hook. The routes that never carry a Thread (`tervin ctl send-text`'s fill and submit) are refused to a process started by a marked Thread.

A local window does not mark. A dev app can show words a stranger wrote, and an agent can already read them with `curl`; this is said in `SECURITY.md` and on the sheet. A local page allowed to reach anything but this machine is an internet window.

The mark lasts for the Thread, is stored with it so a restart does not clear it, passes to any Thread it starts, and is cleared only by the person, in the window. A Thread whose runtime Tervin does not gate (no Observed approval capability, an SSH Run, a bypass mode) cannot be given an internet window, nor can one whose hook has not been seen to refuse when Tervin does not answer.

**D7. Nothing that decides anything is drawn near the page.** Grants, holds and site questions are drawn in the main window only. The preview's title is Tervin's words and the host, in punycode when it is not ASCII. If no native bar is possible (044 T003), Stop is in the main window and on a key the page cannot take.

**D8. Who is asking.** Only a Thread Tervin launched. At launch it gets a random 256-bit token in its environment, held in memory and never written, ended with the Thread; `browser-act` reads it from there and never from its arguments, and the session is bound to that Thread. This does not wait for 040's Part A, which failed review three times on process descent. It is a narrowing and not a boundary: a program running as the person can read another's environment. So the audit row says "held Thread X's token", never "was Thread X". Anything the agent starts inherits it, and is the agent as far as this goes. A wrong token is refused and recorded.

**D9. Bounds.** One session a preview, one preview a Thread, four previews in all. A session ends at Stop, at close, at project switch, at the Thread's end, at app exit, after 30 minutes with no action, or after 500 actions; the numbers are constants with their reasons. Nothing queues across an end. Stop ends the agent's part before it answers and closes the window, so page script it set going ends too; a request already sent cannot be called back. Messages, questions and replies from before Stop are dropped by session number.

**D10. The record.** Every ask, grant, action, refusal, pause, mark and end is an audit pair. An address is recorded as scheme, host and port only, and text as its length only: a path, a field's name or a hash of a short code can each be the secret. The whole of it is in the question while it waits, which is shown in the window, left out of `tervin ctl list-approvals`, and not kept. Refused addresses stop going to stderr in full. If the row cannot be written, the action does not happen.

**D11. The rules.** One new `ActionKind::Browser` with the verb, host and target; 044 T025's defaults become: inside a granted session, read, wait, click and following the page's own link are allowed; typed text, an address the agent gives and a new site ask, every time; *as the person*, all ask; outside a session, all are denied. A rule may tighten any of these. No allow rule or grant can match where this says ask.

## Spikes before any code (044 T003 grows)

- **S1**: from a page on a test server, try each route past the guard and watch for packets: loopback and private addresses by name, by literal and by redirect; `fetch`, image, WebSocket, WebTransport, WebRTC (STUN and data channel), HTTP/3, `preconnect`, `dns-prefetch`, service worker, EventSource. Kill the guard mid-load and see nothing continue.
- **S2**: replacing wry's UI delegate, and whether the camera is reachable from today's preview at all.
- **S3**: native key and mouse events seen while the web view has focus, and told apart from ones Tervin posts.
- **S4**: 044 T003's own three (clicks without page script, the socket pair, the bar).
- **S5**: whether an unmanaged and a managed Mac sign in silently in a non-persistent store. The managed half may have to stay unknown, and is written so.

## Order of building

| Step | What | Ships when |
|---|---|---|
| A | D1's refusals on today's local preview, and the guard in local mode | S1, S2 |
| B | Internet windows, opened by the person from a press in the main window. Built 2026-12-26 (#940, `specs/browser-internet-940/plan.md`) | A, and S1 clean |
| C | 034 US3: an agent reads a page the person attaches, once; D5, D6, D10 | A |
| D | 044: a drive session in a local window; D8, D9, D11 | C, S3, S4 |
| E | A drive session in an internet window; D3, D4 | B and D |

Each step is its own pull request, on a protected surface, with its own review. A and B add the guard to `nothing_leaves_this_machine.rs` and `SECURITY.md`'s outbound table.

## Tests that decide whether it holds

Against the real preview process and a hand-written server, each seen failing first.

- `an_internet_window_cannot_reach_loopback_or_a_private_address_by_name_literal_or_redirect`
- `a_name_that_resolves_public_then_private_is_refused_at_the_second_connection`
- `a_local_window_loads_nothing_from_off_this_machine`
- `with_the_guard_gone_the_page_loads_nothing`
- `a_page_asking_for_the_camera_or_a_file_is_refused_and_nobody_is_asked`
- `a_main_frame_navigation_to_a_new_site_waits_for_the_person_and_sends_nothing_first`
- `an_address_the_agent_gives_asks_on_a_granted_site`, `every_text_it_types_asks`
- `a_local_page_cannot_reach_another_port_until_it_is_allowed`
- `the_view_loads_nothing_until_the_guard_and_both_delegates_are_in`
- `a_key_from_the_person_pauses_the_session_and_every_later_action_asks`
- `the_first_internet_read_marks_the_thread_before_the_text_is_handed_over`
- `a_marked_thread_asks_for_everything_but_a_read_of_the_project`, `a_marked_thread_asks_for_a_command_an_allow_rule_matches` and `a_deny_stays_a_deny_in_a_marked_thread`
- `the_mark_survives_a_restart_and_passes_to_a_thread_it_starts`
- `an_ungated_thread_is_not_offered_an_internet_window`
- `a_wrong_token_is_refused_and_recorded`
- `after_stop_the_server_sees_no_further_request_the_agent_caused`

## What would stop this being built

S1 failing (then no internet windows: D2), or the review finding a way for a page's words to become an ungated action that D6 does not catch.
