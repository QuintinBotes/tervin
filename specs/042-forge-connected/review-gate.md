# Review gate: spec 042, SCF connected

One independent read-only Codex review (`gpt-6.3-astra`) of the built diff on `feat-forge-042`
(base `c1ee4cef`), per the owner's 2026-12-10 rule. Protected surfaces touched: the IPC command
surface (five new commands in `tervin-app`) and a new `append_run` call site (Ledger moment 12).

## Brief

A design and correctness review of the changes on this branch (uncommitted and committed against
`c1ee4cef`; new files: `crates/tervin-app/src/scf.rs`, `crates/tervin-app/tests/forge_read.rs`,
`crates/tervin-app/tests/forge_stream.rs`, `ui/src/surfaces/board/ScfView.tsx` and their tests).
Spec: `specs/042-forge-connected/spec.md`, `plan.md`, `tasks.md`. Check:

(a) one new outbound `Site` for `crates/tervin-app/src/scf.rs` with constructs `locate("scf-cli")`,
`locate("forge-cli")` and `reqwest` in `crates/tervin-app/tests/nothing_leaves_this_machine.rs`, and
the one `SECURITY.md` row: reaches only the SCF server the person configured; carries the query or
run id, `Last-Event-ID` and the token, and no scrollback, file or environment;
(b) the token: read by name at use, process environment then login shell, held for one spawn or one
connection, passed to the child as that one variable and to the stream as a bearer header, and absent
from argv, `kv`, the Ledger, IPC payloads, logs and error text;
(c) `scf_settings_get`, `scf_settings_save` (URL and variable name only; refuses a token-looking
name), `scf_read`, `scf_follow`, `scf_unfollow`;
(d) each spawn and each follow one Ledger Run via `append_run`, `Actor::Human`, gate `ungated`, and
the header of `crates/tervin-app/src/ledger.rs` naming the site;
(e) the `scf` Thread through `upsert_thread`/`append_event`; no event reads as Tervin's own gate;
(f) reconnection 1 s doubling to 60 s, no reconnect after a terminal event, silence at 45 s;
(g) the 4 MiB read bound.

Report P1/P2/P3 findings, each with a concrete input and the file:line. Do not edit anything.

## Verdict and resolutions

Codex (`gpt-6.3-astra`, read-only, 2026-12-18): BLOCK, 5 P1, 7 P2, 3 P3, all introduced by this
change (the module is new). Each P1 and P2 is fixed with a test seen failing first (the stream
tests failed to compile against the old `follow_with`, which took the token as a value).

| ID | Finding | Resolution | Test |
|---|---|---|---|
| P1-01 | a token echoed in a successful envelope reached IPC | stdout has the token taken out before it is parsed, so rows and the schema refusal are clean | `a_token_a_successful_answer_echoes_is_taken_out_before_it_is_drawn` |
| P1-02 | a token echoed in an SSE event was stored and drawn | each message's id, event and data have it taken out before `to_event` | `a_token_scf_echoes_in_an_event_is_taken_out_before_it_is_stored_or_drawn` |
| P1-03 | `settings_set` could write an unchecked `scf.url` | the `scf.` prefix is owned by `scf_settings_save`, and the URL and name are checked again at every read and follow | `settings_set_refuses_the_scf_connection_and_its_follow_markers`, `a_url_stored_around_the_settings_row_is_checked_again_at_the_read` |
| P1-04 | a pasted token was quoted back in the name refusal | no refusal repeats the input | `a_pasted_token_the_name_check_refuses_is_never_repeated_back` |
| P1-05 | Agents said Tervin holds a followed run (null permissions read as enforceable) | `threadStatus` treats runtime `scf` as not enforceable, with a note that SCF's gates decide | `is_never_drawn_as_a_thread_tervin_holds_even_with_no_permission_report` |
| P2-01 | URL and variable name were two writes | one `kv` key, `scf.connection`, holds both | covered by every read and follow test |
| P2-02 | the token was held for the whole follow | read again at each connection | `each_connection_reads_the_token_again` |
| P2-03 | quitting mid-follow lost the Ledger Run | a `scf.following.<thread>` marker holds the intent until the row is written; `reconcile` at start writes an `Unobserved` row and says so on the Thread | `a_follow_the_window_closed_on_is_recorded_unobserved_at_the_next_start` |
| P2-04 | a live follow was `unknown`, grouped under Finished | `starting`, then `waiting_for_external_tool` on each connection | `a_connected_follow_is_drawn_as_working_and_never_under_finished` |
| P2-05 | a 4 MiB flood with stderr held open waited 30 s | `try_join!` stops at the bound and the child is dropped | `a_child_that_floods_stdout_and_holds_stderr_open_is_stopped_at_the_bound` |
| P2-06 | many `data:` lines in one frame were unbounded | the frame is bounded at 4 MiB and skipped to its end | `a_frame_of_many_data_lines_past_the_bound_is_dropped_whole` |
| P2-07 | Follow took the edited field, not the run read | Follow takes the id the shown read was for | `follow_takes_the_run_that_was_read_and_not_what_the_field_says_now` |

Not fixed (P3): P3-01, the backoff resets on any bytes, so a server that sends a keepalive and
drops retries every second; P3-02, SCF's `observed_by` and `recorded_at` per event are kept in
the raw payload only; P3-03, Board's "Following" line is not cleared when the follow ends on its
own, and Stop following clears the Thread panel's button even when the host refused.

## envFrom (T017, T018)

A second surface, the agent boundary: one read-only Codex review (`gpt-6.3-astra`, 2026-12-18) of
the `envFrom` diff in `crates/agent-runtime`. Request changes: 1 P1, 5 P2, 2 P3.

| ID | Finding | Introduced? | Resolution | Test |
|---|---|---|---|---|
| P1-1 | `envFrom: ["A=b"]` reads `A` (macOS `getenv`), and a pasted token was quoted back | introduced for `envFrom`; pre-existing for `bearerTokenEnv` | both must be a variable's name, checked in `check()` and again by the reader; the refusal quotes nothing | `a_name_that_is_not_a_variable_is_refused_and_never_quoted` |
| P2-2 | one login-shell spawn per name, on the async worker, no overall bound | introduced | `to_acp` runs in `spawn_blocking`; each name is read once per session, and a shell that did not answer is not asked again | by construction (`session_variables`) |
| P2-3 | "not set" said when the shell did not answer | introduced | the sentence says Tervin could not read it from its environment or the login shell, which is true in every case | `a_named_variable_that_is_unset_is_said_on_the_thread_and_the_server_still_starts` |
| P2-4 | an `env` value of the same name was still sent when the named variable was unset | introduced | that value is taken out | `a_value_env_also_gives_is_not_sent_when_the_named_variable_is_unset` |
| P2-5 | the resolved value also goes in `session/load` | read as the behaviour asked for | resuming passes the same `mcpServers` as starting, by the existing design; T016 says "resolved at session start", and a resume starts one | none |
| P2-6 | an agent that echoes its environment on stderr lands in diagnostics | pre-existing | the same holds for `env` values and bearer tokens today; not changed here | none |
| P3-7 | the session test excluded all events from its secret search | introduced | only the fake agent's own `STDIO=` echo is excluded | `acp_mcp_http.rs` |
| P3-8 | an explicit empty `envFrom: []` on an http entry is accepted | not fixed | harmless: nothing is read | none |
