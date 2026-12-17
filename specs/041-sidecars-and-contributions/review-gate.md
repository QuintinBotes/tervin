# Spec 041 review gate (T003)

Branch `feat-sidecars`, cut from `v3-p4-models` at `3d75f993`. Built so far: `block-engine/src/sidecar_file.rs`
and `Member::Sidecars` (T002, T004), inside `discover`'s listing and the shared `.tervin/` digest.

This file is the plan for every `[REVIEW]` task, written before any of them is edited, and the review's
findings and what was done about each are recorded below it.

## What changes on a protected surface

### (a) Three conditions before a spawn, and a hold

`tervin-app/src/sidecar.rs` (new) starts a sidecar only on a person's press (`sidecar_start`, Settings,
Advanced, Sidecars). At that press, on one thread:

1. `.tervin/` is discovered afresh at the open project's canonical root. The declaration used is the one
   parsed from **that** read, and consent is `read_consent(store, root, that read's digest)`. Anything
   but `Given` refuses, naming it ("not consented to", "changed since you consented"). The program is
   spawned from the parsed values held in memory, never from a second read of the file, so a rewrite
   between the check and the spawn cannot change what starts.
2. `ctl::is_enabled(store)`: off refuses with "Sidecars speak over the control socket. Turn on external
   control under Settings, in Bridge." (US1.4; owner decision T023: one switch).
3. The program is resolved: a `command` with a `/` is read against the sidecar's `cwd` and must be an
   executable file; a bare name goes through `tervin_core::binaries::locate`, and `Unproven` is "Tervin
   could not check", never "not installed". `cwd` is canonicalised and must be inside the canonical
   project root (the parser's lexical check is repeated after links resolve).
4. Tervin Rules: `rules.evaluate_waiting(command_line, ActionKind::Command, None, ctx, Policy, …)` with
   `ctx = ActionContext::external(name, cwd)` whose `actor` is replaced by `sidecar “<name>”` and whose
   ground is the project's (`AppState::ground_at`). Two audit rows, `requested` by `sidecar “<name>”`
   and `decided` by `tervin`, as `ctl::audit_pair` writes them; an allow is not acted on unless its
   `decided` row was written (#587).
   - Deny: nothing spawns; the row says the rule's reason.
   - Hold: the request is held `once_only` with `Once` as the only scope (as `ctl/ask.rs` holds a
     socket request: no grant for a name a file chose), registered in `AppState::holds`, and the window
     is told through the existing `ctl://requests` event so the approval sheet shows it (a person is
     present). The start thread waits up to `ask::LIFETIME` (10 min); approved spawns, denied or
     expired does not, and the row says which.

A restart after a failure repeats 1 to 3, and asks Rules with `evaluate` (no hold: nobody pressed
anything). Anything but an allow stops it, saying why. While it runs, every 2 s, the same checks as 1
and 2 run again, plus "the open project is still this one": a `git pull` that changes any byte under
`.tervin/` (consent `Stale`), a withdrawn consent, the switch turned off or another project opened
each stop it and say which (US1.3).

Process: `Command::new(resolved).args(args).current_dir(cwd).process_group(0)`, stdin null, stdout and
stderr piped into a 64 KiB ring per sidecar (FR-005), environment inherited plus
`TERVIN_SIDECAR_TOKEN` and `TERVIN_CTL_SOCKET`. Stopping is SIGTERM to the group, SIGKILL after 3 s;
the group id is held unreaped under one lock while it is spawned, signalled and reaped (the scheme
`proofmesh_watch.rs` already ships). Restart (`restart = "on_failure"`): 1 s doubling to 60 s; five
failed starts in ten minutes stops it and says so (FR-004). `restart = "never"`: an exit ends it.
Project close (`open_project` to another root) and quit (`lib.rs`'s exit path, beside
`proofmesh_watch.stop_all()`) end every group. A sidecar that forks and exits is reported as exited;
nothing claims its child stopped.

Known limit, stated on the row: when `command` is a file in the repository, its bytes are not in the
`.tervin/` digest. Consent covers the command line as `.tervin/` states it, the same as a workflow step
that runs a repository script. (Question for the review: is that acceptable as stated, or must the
program's own digest be bound to the consent?)

### (b) Audit rows

- Launch: `requested` (`sidecar “<name>”`, the command line) and `decided` (`tervin`, allowed/denied
  with the reason). A hold adds the `held` row `ctl/ask.rs` writes; the answer's row comes from
  `commands::resolve_request` as for every hold.
- Each acting socket request carrying a live nonce writes the rows it writes today, with the actor
  `sidecar “<name>”` in place of `external tool “<tool>”`.

### (c) The Ledger actor

`Actor::Sidecar { name }` in `block-engine/src/run.rs`, `kind()` `"sidecar"`, read back by
`from_columns`. The kind is inside the Run's seal (`run.rs:386` pushes `actor.kind()`). The spec assumed
an older build reads an unknown kind as `External`; since #304 it reads it as `Actor::Unreadable` and
never verifies it. That is the honest reading for a build that does not know the word, so this plan
keeps it and the task's test is renamed `an_older_reader_takes_the_sidecar_kind_as_unreadable`. No
schema step: the kind is a value in the existing column. Drawn in `ui/src/surfaces/runs/useRuns.ts` as
`<name> (sidecar Tervin started)`, never "(self-reported)".

### (d) The nonce

32 bytes from `getrandom`, hex, per launch (a restart gets a new one), held only in the `Sidecars`
table in memory, compared to a request's `nonce` in constant time against every live entry. It is
removed when its process is observed to exit, before any restart. The socket reads `nonce` off the
request line before the verb is parsed (`serve_connection`), so every verb takes it:

- a live nonce: the request is the sidecar's; its actor is `sidecar “<name>”`, and any `tool` it also
  sent is ignored;
- a `nonce` that is not live: the whole request is refused, "This nonce is not one Tervin handed to a
  sidecar that is running", and nothing is done (never downgraded to a self-report);
- no `nonce`: as today, `external tool “<tool>”`, self-reported.

What a live nonce proves, in the words the row uses: the request came from the process Tervin started
or from one it gave the nonce to. Spec 040's access mode (`spawned`) and peer origin are not in this
tree (`grep -rn "Origin::\|access_mode" crates/tervin-app/src/ctl*` is empty), so there is no fourth
origin to admit under yet; the nonce only attributes. That half of T012 stays blocked on spec 040.

### (e) `contribute` and `read-form`

Two verbs, ungated for the reason the read verbs are: they cannot act. Both refuse a request without a
live nonce, because the name drawn beside a contribution is the one Tervin gave the nonce, never a
payload field. Closed vocabulary: `kind` is one of `status`, `badge`, `row`, `form`, `finding`, and
each kind has an exact field list; any other kind or field, and any of `total`, `percent`,
`progress`, refuses the whole request and writes the refusal into that sidecar's log ring. `finding`
is refused with "not drawn yet" (T019 waits for spec 043). Every text field is cleaned with
`macos::notify::program::clean` (control and direction characters removed) and capped: `status.text`
80, `badge.text` 12, `row.main`/`row.sub` 200, a form at most 12 fields; per sidecar at most 1 status,
50 badges, 200 rows, 1 open form, each over-bound refused naming the bound. A badge's `target` must
name a pane, Thread or Task that exists now, or it is refused naming the id. Tones are `neutral`,
`info`, `warn`. A form's fields are flat: `string`, `number`, `integer`, `boolean` or `enum` of
strings; a nested object, an array, or a field whose name or type reads as a secret (`password`,
`secret`, `token`, `key`, `passphrase`, `pin`, `otp`, `credential`) refuses the form naming the field.
`read-form` answers `pending`, `answered` with the values, `declined` or `cancelled`, only to the
nonce of the sidecar that asked. Contributions live in memory, are emitted to the window as
`sidecar://contributions` (the whole set, names attached by Tervin), and go when the sidecar exits,
leaving one line "<name> exited at HH:MM".

### (f) IPC commands

`sidecar_list` (rows: name, full command line, cwd, restart, state, each unmet condition named,
why stopped, Partial capability note), `sidecar_start(name, digest)` (refused if the listing's digest
is no longer the one on disk), `sidecar_stop(name)`, `sidecar_log(name)` (the ring as text, drawn as
the sidecar's own words), `form_answer(sidecar, form_id, outcome, values)`; each registered in
`lib.rs` with a caller in `ui/src/lib/api.ts` in the same commit. The values of `form_answer` are
checked against the form's declared fields and types before they are kept.

### (g) The Codex elicitation reply

`agent-runtime/src/codex/app_server.rs` replies `decline` to `mcpServer/elicitation/request` today.
Planned: the adapter emits a form request (server name as the host reported it, the flat fields)
and waits for the person's answer, replying `accept` with the typed values, `decline` or `cancel`;
a nested field is declined and the Thread says why. The window draws it with the same form sheet,
titled "<server> asks". If this cannot be finished on this branch it stays out, and the decline stays.

### (h) No sink

No contribution field reaches `dangerouslySetInnerHTML`, `innerHTML` or a `style` built from a field;
the components draw text nodes only, and a source scan test holds it (SC-004).

## Not done here

- Spec 040's `spawned` admission for a nonce (T012's second half): spec 040 is not in the tree.
- `finding` (T019, spec 043) and MCP Apps (T020, no host relays one).
- A real window run (T031) and a live Codex run (T018's live half): builders may not run either.

## Review of this plan (round 1, NO-GO) and what was done

Codex `gpt-6.3-astra`, read-only; its text is `specs/feat-sidecars/review-round1.md`.

- **P1.1 the program's bytes.** Taken. Every file inside the project that the command line names
  (the program, and any argument that resolves to a file, so `sh bin/index.sh` binds the script) is
  hashed and listed on the row; Start carries back the project, the `.tervin/` digest and those
  hashes, and is refused when any differ. A running sidecar is stopped within `CHECK_EVERY` when one
  changes. Not bound, and said on the row: files the program reads after it starts, and a rewrite in
  the instant between the last hash and `exec`. Tests:
  `a_program_in_the_repository_that_changed_after_it_was_shown_does_not_start_and_stops_when_it_changes`.
- **P1.2 a held launch.** Taken. After an approval the whole launch is read again and compared with
  the one held (project, digest, declaration, files) with consent and the switch; Stop, project
  close and quit withdraw a waiting request. Test:
  `a_held_launch_whose_consent_is_withdrawn_before_the_answer_does_not_start`.
- **P1.3 the approval's row.** Taken: after an approval Tervin writes its own `decided` row and
  starts nothing when that write fails.
- **P1.4 what the nonce proves.** Taken as wording. Possession of the nonce is what is established,
  and any process running as this user can read another's environment; the Ledger's sentence says
  so ("the request carried the nonce Tervin handed it. A process running as you that read the
  sidecar's environment would hold the same nonce."), and no row claims process identity.
- **P2.1** Restarts ask `preview`, which holds nothing. Test:
  `a_restart_rules_would_hold_puts_nothing_on_the_sheet_and_stops`.
- **P2.2** A running sidecar is compared with the digest it was started for, not with whether some
  consent stands now. Test: `a_change_consented_to_while_it_runs_still_stops_the_run_started_for_the_old_bytes`.
  "Any byte under `.tervin/`" is corrected to "any byte of a file the listing reads".
- **P2.3** `holds_until` is set, expiry is wall-clock, an unanswered or cancelled hold is withdrawn
  through `resolve_request`, and `ctl://requests` is emitted on both ends.
- **P2.4** A run ends as not started, stopped by Tervin, or exited with a status; only failures
  count and restart; the group is killed after the leader exits, then reaped under the lock.
- **P2.5** Each run of the process seals one Run, actor `Sidecar`, intent the command line, gate
  read from the decision's row, outcome from the exit; a refused launch seals a `refused` Run. Its
  output is never in it. Test: `a_launch_seals_one_run_as_the_sidecar_with_what_it_exited_with`.
  Socket dispatches carry the sidecar actor through `origin.rs` (T012).
- **P2.6, P2.7** Taken into the contribution design (T014): host-issued form ids per launch, a
  bound on kept answers, cleaning separate from per-field caps that refuse rather than truncate.
- **P2.8** `sidecar_list` returns the canonical project and the digest; Start takes both back with
  the files and does not block on a hold.
- **P2.9** The Codex relay is dispatched off the reader if it is built; until then the decline stays.
- **P3** taken: `name()` extended; `api.ts` and `useLedger.ts` draw the kind; a relaunch starts
  nothing until a press (T028); per-sidecar polling kept, with at most 16 sidecars a file.
