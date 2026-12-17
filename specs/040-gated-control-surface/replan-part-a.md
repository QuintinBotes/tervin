# Part A re-planned: who may use the control socket

**Date**: 2026-12-17, against `e896212e` (`v3-p4-models`). **Opened by**: the coordinating session,
as a new round for Part A (tasks.md T002). **Owner's decision, unchanged**: one rule for every verb,
the existing ones included; by default only a process started in a Tervin pane is answered, widened
to "any program running as you" in Settings (plan.md, 2026-11-14).

This replaces `review-gate.md` Part A for the build. What changed in the tree since round 3:
Part B is merged (daemon protocol 6, `terminal_core::process`, `PtySession::child_process`,
`PaneStatus::child`); the socket has twenty-nine verbs, whose acting ones audit through
`ctl::audit_pair` (the pane and window verbs rated as a `Subject::Control`, a submit as a command,
`open-tab` and a fill unrated); and a held request is put to the person in the window (#555)
rather than refused.

**Revised after one review** (`reviews/round4-replan.md`, NO-GO with one P1 and eight P2). Each
finding and what was done is in "Review of the re-plan", at the end; the items below are the
revised design, and they are what is built.

## The design

1. **The setting.** A `kv` row `ctl.mode`. `same-user` widens; anything else, the row absent, or a
   read that fails is `spawned`, so the check fails narrow. Settings writes it through the existing
   `settings_set` (it is not an owned key and not mirrored into `settings.toml`, so a file a program
   can write does not widen it; a program that writes the database directly can, which item 9 says).
   `CtlStatus` gains `mode`, read back from the row. No command is added or reshaped.
2. **The caller's process id.** `getsockopt(fd, SOL_LOCAL, LOCAL_PEERPID)` on the accepted stream,
   read after each request line is read, before the line is parsed. It names the last process to
   use the connection. It fails with `ENOTCONN` once the endpoint is no longer connected; an
   endpoint stays connected while any descriptor for it exists, in another process or in flight in
   an `SCM_RIGHTS` message, so `ENOTCONN` says the connection is gone and never that no process
   could hold it (round 3, P2-1).
3. **The walk, and the re-check after it (round 3, P1).** `peer::judge` takes the peer read and the
   process read as functions, so its order is tested without a race:
   1. `pid` = the peer read. Failing: *could not establish* ("the connection has no process on its
      other end").
   2. `first` = the process read of `pid`: its id, start time and parent id (`proc_pidinfo`,
      `PROC_PIDTBSDINFO`). Failing: *could not establish*.
   3. The recorded pane children are read **after** `first` (round 3 asked for this order), from
      whichever supervisor is in force: the in-process registry, or the daemon's `List`. A daemon that
      does not answer is *could not establish* ("Tervin's daemon did not list its panes").
   4. Walk from `first`: a process whose id **and** start time equal a recorded pane child is
      *descended from that pane*. Otherwise read its parent; then read the process again and require
      its parent id unchanged (a parent that exits reparents its child at once, so a reused parent id
      is caught as a changed parent). Parent id 0 or 1 ends the walk: *not traced to a pane*. A read
      that fails (`EPERM`, another user's process; `ESRCH`) or a 65th step is *could not establish*
      with the reason. `MAX_ANCESTRY` = 64. `TERVIN_PANE` is never read.
   5. **After the walk, before any verb**: the peer read again must name `pid`, and the process
      read of `pid` must equal `first` (same start time). Otherwise *could not establish* ("the
      caller went away while it was checked"), refused under `spawned` and recorded as such under
      `same-user`. A sole client that exited is gone from the connection (`ENOTCONN`) or its id now
      names a process with another start time, so a request it left behind is not handled as anyone
      else's. Once the re-check passes, the process that holds the connection is the one the walk
      read, from its first link to its last.
4. **The check.** Under `spawned`, anything but *descended* is answered with a refusal and the line
   is not parsed: no verb, read or act, `watch` included. A refusal by the mode writes no audit row
   (nothing was read, and a row per refused line would let any program running as the user fill the
   audit table). The refusal names the cause (FR-012), what was read, and where to change it, and
   claims no more than the walk read (round 3, P2-2):
   - *not traced*: "Tervin answers only programs started in one of its panes. This program's parent
     chain, as it is now, reaches launchd without passing a pane whose process Tervin recorded. A
     program that detached from a pane reads the same, as does one started in a pane that opened a
     moment ago{, or in one of the N panes whose process Tervin could not read}. To let any program
     running as you use the socket, choose Any program running as you under External control in
     Settings, Bridge."
   - *could not establish*: "Tervin could not establish whether this program was started in one of
     its panes ({reason}), so it answered nothing." and the same pointer. Never "not allowed".
5. **The audit row's origin.** The `requested` row every acting verb writes through
   `ctl::audit_pair` (the held path's included) carries the origin in its `detail` column, which those
   rows leave empty today. The origin is set on the per-request copy of `CtlDeps`, so no handler
   changes. Its words say what was read and no more (round 3, P2-2):
   - `origin: started in pane <id>; its parent chain was checked when the request arrived`
   - `origin: not traced to a pane; answered because any program running as you is` (under
     `same-user`; a process that detached from a pane reads the same, so it does not say "outside")
   - `origin: could not establish (<reason>); answered because any program running as you is`
   - `origin: an Apple event, whose sender is not traced` (the AppleScript verbs, item 7).
   No column changes; the actor text is untouched. `answer`'s `decided` row is `resolve_request`'s
   and carries no origin, as before.
6. **SC-002 and a request refused before it is an action (round 3, P2-3). Superseded by round 4:
   such a request now writes its rows; see the end.** An acting request
   refused because its pane does not exist, or because an argument is malformed (an unknown key, too
   many keys, an empty notice), is refused before anything is evaluated, as a line that is not JSON
   is, and writes no row today. That stays, and is said: SC-002 is read as every acting request that
   reaches Tervin Rules, and `SECURITY.md` says that a request naming no pane Tervin has leaves no
   row. Writing rows for those would let any admitted caller write audit rows for actions that do not
   exist, which is the flood item 4 avoids. **Owner question Q-A1** below asks whether that reading
   stands.
7. **The AppleScript verbs (T031). Superseded by round 4: traced through the audit token; see the
   end.** The owner's answer was "governed by the mode, by the sender's
   process id from the Apple event, walked the same way". An Apple event has no connection to
   re-check after the walk, so the sender's id read from the event has exactly round 3's P1 window
   (a sender that exited, its id reused by a pane's descendant). Built here instead: under `spawned`,
   `new tab` and `run workflow` are refused with the mode's sentence, audited as the switched-off
   refusal is; under `same-user` they answer as today, with item 5's Apple event origin. This is
   governed by the mode and fails narrow. **Owner question Q-A2** asks whether to trace the sender
   through the event's audit token (which carries the id's version at send time) in a later change.
8. **Superseded by round 4: `disclosure` reports `access_mode` and `acting_verbs`.** Was:
   `disclosure` and `capabilities` report `access_mode` (`spawned` or `same-user`). The list of
   acting verbs FR-009 asks for is not built here: `cli::CTL` has no acting/reading split, and adding
   a second list would break the one-list rule. `capabilities` already names every verb with what it
   does. Listed as left out.
9. **What `spawned` is not, said in Settings, `SECURITY.md` and `docs/AGENTS.md`.** A narrowing, not
   a boundary against a program already running as the user, which can edit the startup files a
   pane's shell reads, type into a pane through System Events, or write `ctl.mode` into the database
   itself. Conceded and named (round 3, P3; rounds 1 and 2): a connection shared between processes is
   judged by whichever used it last, so a pane process that hands its connection out, or takes one
   in, vouches for every line on it; a debugger attached from a pane makes its target the pane's; and
   a writer that exits while another holder (a process, or a descriptor in flight) keeps the
   connection open leaves a window in which its id can be reused before the first read, which item
   3.5 cannot see because the connection is still live and the id then names one process throughout.
10. **Settings.** Under the External control switch in Bridge, a two-option row: "Programs started in
    a Tervin pane" (default) and "Any program running as you", with one sentence beneath for the one
    in force. The narrow one says it is a narrowing and not a boundary and that the AppleScript verbs
    then answer nothing; the wide one says it includes every program the person runs. Drawn from
    `CtlStatus.mode`, so it shows what the host enforces.

Round 3's P2-4 (a stale `split-pane` count): nothing here counts verbs; the refusal covers every line.
Its P2 about the Settings row and documents being absent: items 9 and 10 are built in the same branch,
with tests.

## Review of the re-plan (round 4) and answers

The review closed round 3's P1 (the sole client) and found these, each answered in the build:

- **P1, a debugger in a pane adopts an outside process.** Closed rather than conceded:
  `terminal_core::process::read_lineage` carries `PROC_FLAG_TRACED` from the same `proc_pidinfo`
  answer, and the walk answers *could not establish* at a traced link instead of following its
  parent (`a_process_a_debugger_in_a_pane_adopted_is_not_traced_through_it`). A genuine pane
  program under a debugger is refused too; the Settings sentence says so.
- **P2, the positive origin and the re-check reason overstate.** The origin now reads "the caller's
  process descends, as its parent chain stood when the request was read, from pane <id>'s process";
  the re-check reason reads "the process on the connection changed, or could not be read again,
  while it was checked". Item 3.5's last sentence is about the process holding the connection, not
  the writer of each line.
- **P2, a successful act can lose its only origin row.** `audit_pair` now writes the `decided` row
  only after the `requested` row went in, and returns `None` otherwise, so the act is not done
  (`an_act_whose_requested_row_cannot_be_written_is_not_done`). The held path refuses a hold whose
  `held` row was not written, resolving it as denied with `NOT_RECORDED`.
- **P2, SC-002 beyond Q-A1.** Withdrawn: every acting request an admitted caller makes now leaves
  its rows, one naming a pane Tervin does not have, an unknown key, too many keys, an empty notice
  and a refused `answer` outcome included (`ctl::refused_unread`;
  `an_acting_request_naming_no_pane_is_still_recorded_with_its_origin`). An admitted caller could
  already write denied rows with valid requests, so this adds no flood. `answer` writes a
  `requested` row of its own with the origin before `resolve_request` writes the `decided` one
  (`an_answer_that_denies_records_who_asked_and_how_they_were_judged`). Q-A1 is withdrawn.
- **P2, AppleScript contradicts T031.** Built as T031 decided: the sender is read from the event's
  `keySenderAuditTokenAttr`, its id walked as a socket caller's, and `proc_pidpath_audittoken`
  (which fails unless the id's version is the token's) is the peer read before and after the walk,
  so a sender that exited and whose id was reused fails the re-check. No token is *could not
  establish*. Q-A2 is withdrawn (`the_apple_verbs_answer_no_untraced_sender_in_the_default_mode`,
  `a_token_names_its_sender_only_while_that_process_holds_the_id`). A refusal writes no row, as the
  socket's does not.
- **P2, a watch outlives a narrowing.** A watch admitted only because the mode was wide asks the
  mode again before each event and ends with a sentence when it was narrowed
  (`narrowing_the_access_mode_ends_a_watch_it_admitted_only_while_wide`). A request already held
  for the person is the person's to answer in the window and survives the narrowing.
- **P2, the daemon lookup can end the window's connection.** `Terminals::pane_children` asks the
  daemon on a connection of its own, and the check runs in `spawn_blocking`, off the socket's one
  worker.
- **P2, FR-009 and the count.** `cli::CTL_READING` names the verbs that only answer;
  `cli::ctl_acting()` is the table less those, so a new verb reads as acting until named, and
  `disclosure` reports `access_mode` and `acting_verbs`
  (`disclosure_names_the_access_mode_and_every_acting_verb_this_build_has`). The count is
  twenty-nine.
- **P2, contradictory Settings states.** The startup notice, the failed switch-off error and Bridge's
  missing-socket line say the AppleScript verbs answer "the programs the access mode admits"; the
  External control hint now says a held command is put to the person.
- **P3.** The mode is read on every line, the first included, and a live change on one connection
  is tested; `CtlStatus.mode` is read back after a Settings write; the fixtures in
  `agent_discovery.rs` and `scripting_dictionary.rs` widen the mode and say why; unread panes are
  counted among live panes only. Specific `EPERM`/`ESRCH` wording is not given: the read says "could
  not be read", which is what was observed. A real-daemon test is not written (listed in the
  hand-back).

## Files

`crates/tervin-app/src/peer.rs` (new: `peer_pid`, `judge`, `Origin`); `terminal_core::process`
(`read_with_parent`, the parent id from the same call); `state.rs` (`Terminals::pane_children`,
`ACCESS_MODE_KEY`); `ctl.rs` (the check in `serve_connection`, `CtlDeps::origin`, `CtlStatus.mode`,
`audit_pair`'s `requested` row, the module header); `lib.rs` (the AppleScript refusal);
`disclosure.rs`, `ctl/discovery.rs`; `ui/src/lib/api.ts`, `ui/src/surfaces/settings/agents.tsx`,
`strings.ts`; `SECURITY.md`, `docs/AGENTS.md`, `docs/ARCHITECTURE.md`.

## Tests, each watched failing first

- `peer.rs` units: `a_process_whose_parent_chain_reaches_a_recorded_pane_child_is_descended`,
  `a_chain_that_ends_at_launchd_is_not_traced`, `a_recorded_child_whose_start_time_differs_is_not_matched`,
  `an_unreadable_parent_could_not_be_established_and_is_never_not_allowed`,
  `the_walk_stops_at_its_bound`, `a_parent_that_changed_during_the_walk_could_not_be_established`,
  `a_caller_gone_from_the_connection_after_the_walk_is_not_answered`,
  `a_callers_id_reused_during_the_walk_is_not_answered`, `a_closed_peer_has_no_process`.
- `external_control.rs`, over the real socket with a real `tervin ctl` in a real `/bin/sh` on a real
  PTY: `a_caller_outside_every_pane_is_refused_in_the_default_mode_and_told_where_to_change_it`,
  `a_caller_started_in_a_pane_is_answered`, `the_audit_row_says_the_pane_the_caller_was_started_in`,
  `same_user_mode_answers_a_caller_outside_every_pane_and_says_it_was_not_traced`,
  `a_double_forked_child_reparented_to_launchd_is_refused`,
  `every_verb_is_refused_from_outside_in_the_default_mode`. The existing tests connect from the test
  process and set `same-user` in `Workspace::open`, which says why.
- `scripting_dictionary.rs`: `the_apple_verbs_answer_nothing_in_the_default_mode`.
- `settings.bridge.dom.test.tsx`: the default is the narrow choice; the wide choice says it includes
  every program you run; the narrow one says it is a narrowing and not a boundary; choosing writes
  `ctl.mode`.

## Owner questions

None left: Q-A1 and Q-A2 were answered by building what the spec and T031 already decided (round 4).

## Review of the build (round 5) and what was done

The one review of the built diff is in `reviews/round5-build.md` (NO-GO: one P1, seven P2s, two
P3s). Each finding, and what was done:

1. P1, a watch kept its first judgment: fixed. Each event walks the caller again, as a fresh
   request would be (`a_watch_ends_once_its_caller_no_longer_descends_from_a_pane`).
2. P2, the watch's mode check read SQLite on the server's one worker: fixed with 1; the check runs
   in `spawn_blocking`. No test of its own: a blocked worker has no observable end a test can
   time without racing.
3. P2, an Apple event judged on Cocoa's handler with a stalled daemon: bounded. The judgment runs
   on its own thread and one past a second is refused
   (`a_stalled_pane_lookup_holds_an_apple_event_only_briefly`). Suspending the script command
   instead is left as a `shortcut:` in `apple_event_admitted`.
4. P2, Settings narrower than the host: fixed for a write that took but did not read back, and for
   another window (re-read on focus) (`a_written_mode_is_drawn_even_when_reading_it_back_fails`,
   `a_mode_changed_in_another_window_is_drawn_when_this_one_is_focused`). Not done: an unreadable
   row drawn as `spawned`. The host enforces `spawned` when it cannot read the row, so the row then
   says what is enforced.
5. P2, a malformed acting request left no row: fixed
   (`a_malformed_acting_request_is_refused_and_recorded_with_its_origin`).
6. P2, a refused hold leaked its waiter: fixed
   (`a_hold_whose_held_row_cannot_be_written_is_refused_and_leaves_nothing_waiting`).
7. P2, a narrow pane clipped the attribution: fixed, the name leads and the tooltip carries it
   (`an_external_status_is_drawn_with_the_actors_name_as_reported`). Not measured at a real width:
   jsdom lays nothing out.
8. P2, the bidi marks passed the cleaner: fixed in the shared cleaner, which notices use too
   (`an_allowed_set_status_is_handed_to_the_window_cleaned_capped_and_attributed`).
9. P3, a status outliving its pane's session: not done; listed for a later change.
10. P3, `ctl watch` printing a shutdown sentence after the refusal: not done; listed.
