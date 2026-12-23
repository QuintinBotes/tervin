# Plan: the seven outside trackers, one table and a connection test each (#842)

Spec 015 US3, tasks T023 and T024, and the Board sync half of T025.

## What is built

One table, `crates/tervin-connect/src/trackers.rs`, with a row per tracker: its `Connector`,
the path of the "who am I" read, how the credential is sent, and where the account's name is in
the answer. All seven rows are also in `registry()`, so the capability walk covers them.

One press of Test connection sends one request and nothing else ever does. No tracker is
listed, written to or polled. `list_issues` is not built: nothing in the tree would read it (the
reason T014 was left).

| Tracker | Request | Credential | Page read on 2026-12-23 |
|---|---|---|---|
| Jira | `GET https://<site>/rest/api/3/myself`, `displayName` | `Authorization: Basic base64(email:api_token)` | developer.atlassian.com/cloud/jira/platform/basic-auth-for-rest-apis and the v3 OpenAPI file, `/rest/api/3/myself` |
| Linear | `POST https://api.linear.app/graphql`, `viewer { name }` | `Authorization: <API_KEY>` | linear.app/developers/graphql |
| Asana | `GET https://app.asana.com/api/1.0/users/me?opt_fields=name` | bearer | developers.asana.com/reference/getuser |
| Monday | `POST https://api.monday.com/v2`, `me { name }` | `Authorization: <token>` | developer.monday.com/api-reference/docs/authentication and /reference/me |
| ClickUp | `GET https://api.clickup.com/api/v2/user`, `user.username` | `Authorization: pk_...` | developer.clickup.com/reference/getauthorizeduser |
| Trello | `GET https://api.trello.com/1/members/me?fields=username` | `Authorization: OAuth oauth_consumer_key="...", oauth_token="..."` | developer.atlassian.com/cloud/trello/guides/rest-api/authorization, /api-introduction, and rest/api-group-members |
| GitLab | `GET https://<host>/api/v4/user`, `username` | `PRIVATE-TOKEN: <token>` | docs.gitlab.com/api/users and /api/rest/authentication |

## Decisions

- **One variable per tracker.** Jira needs an email and a token, Trello a key and a token. The one
  variable holds both with a colon between, which for Jira is the string its own page says to
  encode. So the board's `integrations` table is enough, and there is **no schema step**.
- **A default name is offered and not read.** GitHub's and Slack's default variables are read
  when the panel opens. A tracker's is not read or sent until a person saves it: the row is "no
  variable saved" and a test press sends nothing. It also keeps the panel from starting a login
  shell for each of seven trackers nobody uses.
- **The host (Jira, GitLab)** is a host with an optional port: `https` only, no user, path or
  query. It is checked when saved and again at every use.
- **The host is kept in the `variable` cell, `NAME@host`** (changed after the review; it was a `kv`
  key in the other store). An answer belongs to the variable and the host it was asked with, and
  one cell makes that one comparison inside one SQL write: no half-saved pair, no lock, and
  nothing a second process can slip between. No column or schema number changes. An older build
  has no Jira or GitLab row to read it with.
- **No redirect is followed** (`http.rs`'s client, unchanged). A 3xx is a refusal that says so.
- **Words kept from an answer** are the account's name or the error, scrubbed of the credential,
  its parts and its base64 form, then cut to 200 characters.
- **GraphQL answers errors with a 200**, so an `errors` array that is not empty is a refusal
  whatever else came.

## Surfaces changed

- IPC: `integration_save` takes `host` as well. `IntegrationRow` gains `tracker`, `host` and
  `host_example`. `integration_list` takes an optional `kind`. No new command.
- Outbound: the `Site` and the SECURITY.md row for `tervin-connect/src/http.rs` name the seven
  destinations and what each is sent.
- Ledger: the same moment 10, `<kind> test → <host> <path>`, the person's and `ungated`.

## Not covered

- No live tracker was reached. The fixtures are shaped from the documented responses.
- Jira: a site's own address with an unscoped API token. A scoped token goes through
  `api.atlassian.com/ex/jira/<cloudId>`, which is not built; the row says so.
- GitLab under a path (`https://example.com/gitlab`) is refused.

## Review

One read-only Codex review (gpt-6.3-astra) of 1366770c: [review-round1.md](review-round1.md),
NO-GO. No second review was asked for.

| Sev | Finding | What was done |
|---|---|---|
| P2 | A list can draw the old host's answer beside a new host | Fixed: one cell holds both. `an_answer_is_kept_only_for_the_host_it_came_from_whichever_process_saved_it` |
| P2 | A save that fails half way leaves a pair nobody saved | Fixed by the same: one write. Same test |
| P2 | The guard on a late answer does not cover a second process | Fixed by the same: the comparison is in the `UPDATE`. Same test, over two connections, and `an_answer_from_one_host_is_never_drawn_for_another` |
| P2 | HTTP/2's own retry can make one press several requests (pre-existing) | Fixed for every connector: `retry::never()`, as `acp/registry.rs` does. Held by the builder call alone: the fixture speaks HTTP/1.1, so no test covers it |
| P2 | Notifications waits for each tracker's variable | Fixed: it asks for Slack's row alone. `a_list_of_one_connector_looks_up_no_other_variable`, `the_matrix_asks_for_slack_alone` |
| P3 | Port 0 is accepted | Fixed. `a_named_host_is_https_and_a_host_alone` |
| P3 | A 200 that names no account is worded "not reached" | Fixed. `an_answer_that_names_no_account_is_never_connected` |
| P3 | An empty `errors` array: the plan and the code differed | The plan was wrong; corrected above |
| P3 | "reads the name and nothing else" is narrower than the read | Fixed: the string says what is kept |
