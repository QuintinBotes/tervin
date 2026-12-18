Reviewed `48650626..8e5f7ae7` against D8–D10, the earlier review, and the affected code paths. Static review only. No edits, builds, tests, or windows opened.

## P1 — Forbidden action or disclosure

**1. A grant being opened can survive a Thread relaunch.** Pre-existing race, incompletely fixed here.

`commands.rs:7847–7851,8199–8213`, `drive.rs:382–385,569–585,602–625`

Start granting a preview to Thread A. While its fresh window is opening, A ends and is resumed with a new token. `end_thread` finds no installed session. The original `grant_on` subsequently checks the project generation and Thread ID, but never the launch that received the grant.

The resumed agent can now use a grant initiated for the previous launch. Bind pending grants to a launch generation and validate it when installing the session, as already done for project switches.

**2. A queued page reply can escape after Stop.** Pre-existing, with another affected return path introduced here.

`drive.rs:463–470,841–859,871–883`

Request `console`, let the reader enqueue its page rows, then Stop before `act_in` consumes them. The receiver returns those rows. The final session check protects only `open.last`. The new timeout recovery through `try_recv` has the same problem.

D9 explicitly drops replies from before Stop. Validate the session again when accepting the result, including the recovered result.

## P2 — Correctness and guarantee failures

| Finding | Origin | Concrete input and first failure |
|---|---|---|
| A held question can miss its session ending | Pre-existing, incompletely fixed | Submit `type #name ada --document 7`. Stop after `driven_by` but before `Asks::open`. The watcher scans an empty table, then `put_to_person` inserts a waiting question for the dead session. It can remain for ten minutes. `ctl/browse.rs:205,303–343`, `ctl/ask.rs:250–266,461–473`. |
| The main window can keep showing an ended question | Introduced omission in the new end path | Hold a type request, then press Stop in the preview. `end_session` withdraws it from Rules but never emits `News::Ended`. Expiration and socket shutdown do. The renderer refreshes on that event, and its preview poll refreshes only previews. `ctl/ask.rs:250–267,547`, `ctl.rs:677–693`, `ui/src/App.tsx:776–780`. |
| A failed approval is reported as approved | Introduced | Use the new test's SQLite trigger rejecting `approved`. `holds.release(Denied)` succeeds, so `heard` becomes true. The resolver returns `approved` with a command, publishes an approved event and says the approval stood. The socket request instead says denied. `commands.rs:4634–4646,4681–4707`. |
| The browser exception denies unrelated approvals | Introduced | Hold a `send-text --submit` command whose literal line is `browser-act --help`, then reject its approval row. `starts_with("browser-act ")` classifies that shell command as a preview action and overrides #587. `ctl.rs:2372–2379,2479–2494`, `commands.rs:4620–4622`. Carry a typed request discriminator through the hold. |
| A timeout can still be followed by clicks or keys | Pre-existing defect, incomplete fix | Move the wall clock back during a slow click. The app expires its monotonic wait while the preview still considers the epoch deadline valid. Even with stable clocks, begin typing 4,096 characters just before expiry. The deadline is checked once before the entire key loop. Equality is also accepted. `drive.rs:825,839`, `preview_control.rs:197–206`, `preview_window.rs:1123–1129,1352–1361`. |
| Other timed-out work can execute with no late record | Pre-existing defect, incomplete fix | Delay a capture completion beyond 35 seconds. `Finish::Save` still creates the PNG, and the reader removes `gave_up` while discarding `Reply::Picture`. A delayed `NetworkInPage` likewise starts another page-world evaluation, and its rows are discarded. An already-expired navigation can also call `load_url`. `preview_window.rs:1156–1159,1198–1207,1352–1363`, `drive.rs:446–459`. |
| Stop can erase evidence of a dispatched action | Pre-existing reply-drop race, incomplete new accounting | Let `recv_timeout` expire and suspend the waiter before it inserts `gave_up`. Stop clears the session. The reader then consumes an already-written `Dispatched` reply, finds neither a `gave_up` entry nor a live session, and drops it. The waiter resumes and reports timeout. `drive.rs:445–476,681–683,847–864`. |
| Late records cannot identify the corrected action | Introduced | Time out two different actions on the same preview. A late dispatch records only driver, site and `dispatched`. Neither the verb nor a correlation ID identifies which timeout it corrects. The write error is silently ignored too. The ordinary timeout itself updates transient state without an outcome audit row. `drive.rs:175–180,206–217,447–456,872–877`. |

The held-question race needs registration coordinated with session termination, or a post-registration session check with reliable withdrawal. The timeout protocol needs a common clock and explicit accounting for whether dispatch began, including partial typing.

## P3 — Smaller defects and test gaps

- **Introduced — CLI usage contradicts the parser.** `tervin ctl browser-act --document 7 click '#b'` is now rejected, but `cli.rs:1129–1150,1389–1410` still renders flags before operands in help, capabilities and the manual. Duplicate flags remain last-value-wins, and `click '#b' --seconds 3` silently ignores the seconds. Those latter two behaviors are pre-existing.
- **Introduced — Watchers accumulate.** Each socket restart, including a failed bind, appends a permanent callback. Weak ownership prevents retaining the old `Asks`, but every subsequent record still visits every obsolete callback. `ctl.rs:1034–1058`, `drive.rs:351–369`.
- **Introduced — Incorrect withdrawal explanation.** Approve while Stop wins the `Waiting → Ended` transition after Rules has removed the request. The fallback audit says external control was switched off, even when it remains enabled. `ctl/ask.rs:49–50,260–265`.
- **Introduced — Deadline test can fail on correct code.** `drive.rs:1260–1280` calculates its upper bound from `sent_at` before entering `act_in`. Crossing a millisecond boundary before the actual deadline calculation violates the assertion. A deadline of zero would also satisfy its one-sided bound.
- **Introduced — Negative tests leave important paths unproved.** `preview_drive.rs:756–772` ignores the click reply and kills the window after two seconds, so unrelated refusal or delayed execution can pass. `external_control.rs:5380–5401` calls `end_thread` directly without rotating a token or exercising `prepare_resume`. The failed-approval test at `5405–5427` discards the resolver result, missing the contradictory approval above.

## Checks that held

The ordinary live-session timeout/reply race is handled correctly by the shared lock, `gave_up` insertion and final receiver drain. I found no lock-order cycle involving `said`, the registry, the Asks table and the production recorder. Session numbers are registry-wide, and the watcher matches the correct number. I found no approval-write bypass for a genuine browser request through the normal resolver. Literal flag-shaped operands now parse correctly.

NO-GO