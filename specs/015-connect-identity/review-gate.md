# Spec 015 review gate

The brief T002 names, settled for what was built on 2026-12-17 (GitHub and Slack; no SMTP,
trackers, team sign-in or identity table, by the owner's answers of 2026-12-10). The review
of the built diff is `review-round1.md`; its findings and what was done with each are below.

## What the gate covers

(a) **Board schema step 12** (11 when reviewed, renumbered at the merge with spec 001) adds two tables, `integrations (kind, variable, last_test_at,
last_test_words, last_test_ok)` and `notifications (id, event, channel, destination_host,
posted_at, outcome, ok, thread_id, task_id)`. No column holds a secret: `variable` is a
name (capitals, digits, `_`, at most 128; a pasted token has lower-case letters and is
refused), and words a server sent back are scrubbed of the token or webhook first. No
`identity` table: team sign-in is not built.

(b) **Commands**: `integration_list`, `integration_save`, `integration_test`,
`notification_list`, and `notification_settings_save` reshaped with a nested `slack`
column (an old row reads unchanged). Not built: `integration_sync_now` (trackers),
`identity_*`, `scim_status`, `rbac_roles_save`, and the events `integration://state` (each
command returns its row) and `identity://observed`. One event is added:
`notification://delivery`, so a failed post is a problem row.

(c) **Outbound sites**: one file reaches out, `crates/tervin-connect/src/http.rs`, a row in
`nothing_leaves_this_machine.rs` and `SECURITY.md`. GitHub: `GET api.github.com/repos/o/r`
with the bearer token from the named variable, from a press only. Slack: `POST` to the
webhook from the named variable (https, `hooks.slack.com` exactly, no port or user), from a
press or a switched-on matrix cell. No redirects followed, no proxy used (one in the
environment is named on the row), 256 KiB answer limit, 10 s from the press covering the
login-shell read and the request together. No SMTP, trackers or OIDC issuer.

(d) **Sign-in listener**: not built, so `SECURITY.md`'s "No listening network port" stands.

(e) **Ledger**: a new `append_run` call site, moment 10: a test press, `Actor::Human`,
`Gate::Ungated`, intent naming host and path and never a token. The `ledger.rs` header says
"Ten moments". A notification is consented by its cell and writes a `notifications` row,
not a Ledger row; a refusal's Ledger row is written before any channel is asked. Agent
sends: none exist (GitHub writes go through `gh`, owner).

(f) **Roles from a sign-in**: not built.

## Findings and resolutions

From `review-round1.md` (Codex gpt-6.3-astra, read-only, on c565a236). "Fixed" names the
test that holds it.

| # | Sev | Finding | Resolution |
|---|-----|---------|------------|
| 1 | P1 | A server's answer can echo the token or webhook into stored words | Fixed: scrubbed in `github.rs`/`slack.rs`. `a_server_that_echoes_the_token_never_gets_it_into_the_words`, `a_refusal_that_echoes_the_webhook_never_gets_it_into_the_words` |
| 2 | P1 | A pasted `ghp_` token passes the name check | Fixed: names are capitals, digits and `_`. `an_integration_row_stores_variable_names_and_never_a_value` |
| 3 | P1 | An unreadable `integrations` table falls back to the default variable | Fixed: nothing sent, a failed delivery recorded. `an_unreadable_slack_setting_sends_nothing_to_the_default_variable` |
| 4 | P1 | A stale window copy re-enables Slack cells on save | Fixed: a save re-reads the host's settings and applies the one change. `a_cell_change_is_applied_to_what_the_host_holds_now_not_to_the_windows_copy` |
| 5 | P1 | "Include the command text" sends a tool's input | Fixed: only `ActionKind::Command` is command text, for approvals and refusals. `only_a_shell_command_is_command_text` |
| 6 | P1 | A long command's line (pane text) is sent | Fixed: Long command never carries it. `a_long_command_never_carries_its_text` |
| 7 | P2 | A project check's approval and refusal skip Slack | Fixed in `gates.rs` (`asked` and the refusal branch); no test: the route needs a running check |
| 8 | P2 | An approval answered before the post is still posted | Fixed: `still_due` asked just before the send. `an_approval_answered_before_the_post_is_not_posted` |
| 9 | P2 | Adapters report an interrupt as Failed, posted as Run failed | Pre-existing (the adapters' state mapping); not changed here |
| 10 | P2 | A test in flight is recorded against a variable saved meanwhile | Fixed: recorded only where the variable still matches. `a_test_of_one_variable_is_never_recorded_against_another` |
| 11 | P2 | The 10 s bound starts after the login shell | Fixed: from the press. `the_bound_covers_the_login_shell_and_the_request_together`. The git origin is read before the press is timed, and only for GitHub |
| 12 | P2 | A body cut off mid-stream is accepted | Fixed: `Unreached`. `an_answer_cut_off_is_never_reached`, `a_post_cut_off_is_never_delivered` |
| 13 | P2 | Test reads the saved variable while the field shows another | Fixed: Test hidden until saved. `an_edited_name_is_saved_before_it_can_be_tested` |
| 14 | P2 | An old-shape save erases the Slack column | Not reachable: window and host ship together and every save sends the whole record; #4's re-read narrows it further |
| 15 | P3 | A stored name is trusted on read | Fixed: `read_variable` checks the name |
| 16 | P3 | A refusal's reason is not in the post | Left: small |
| 17 | P3 | The delivery log does not refresh while open | Left: small |
