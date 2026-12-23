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
- **The host (Jira, GitLab)** is one `kv` key each, `connect.host.<kind>`, in Tervin's own data
  directory. It is a host with an optional port: `https` only, no user, path or query. It is
  checked when saved and again at every use. `settings_set` refuses the prefix.
- **An answer belongs to the variable and the host it was asked with.** Saving another host
  forgets the stored test; a test out while the host changed is not recorded. One lock covers the
  two stores, because the host and the observation are in different files.
- **No redirect is followed** (`http.rs`'s client, unchanged). A 3xx is a refusal that says so.
- **Words kept from an answer** are the account's name or the error, scrubbed of the credential,
  its parts and its base64 form, then cut to 200 characters.
- **GraphQL answers errors with a 200**, so an `errors` array is a refusal whatever else came.

## Surfaces changed

- IPC: `integration_save` takes `host` as well. `IntegrationRow` gains `tracker` and `host`. No
  new command.
- Outbound: the `Site` and the SECURITY.md row for `tervin-connect/src/http.rs` name the seven
  destinations and what each is sent.
- Ledger: the same moment 10, `<kind> test → <host> <path>`, the person's and `ungated`.

## Not covered

- No live tracker was reached. The fixtures are shaped from the documented responses.
- Jira: a site's own address with an unscoped API token. A scoped token goes through
  `api.atlassian.com/ex/jira/<cloudId>`, which is not built; the row says so.
- GitLab under a path (`https://example.com/gitlab`) is refused.

## Review

Filled in after the built diff is reviewed.
