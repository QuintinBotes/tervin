Reviewed `1366770c` against `d6b7b480`, including the plan, implementation, tests, earlier connectors and cited API documentation. No files changed.

## Findings

### P2 — A list can draw an old observation against a new host

**Introduced.** `crates/tervin-app/src/connect.rs:153–174, 197–218`

1. Successfully test GitLab at `gitlab.com`.
2. Begin `integration_list`. It reads the board's integrations.
3. Before it constructs the GitLab row, save `gitlab.example.com` with the same variable.
4. The list continues and reads the new host from `kv`.

The returned row has the new host and the old successful observation. Both the pill and Board sync can say Connected.

`save()` has a similar gap between releasing `saved_lock()` and calling `read_row()`.

**Should:** Snapshot the integration and its host together under the same lock, including for list and save responses. Release the lock before potentially slow login-shell lookups.

### P2 — A failed save can leave half the new configuration committed

**Introduced.** `crates/tervin-app/src/connect.rs:198–209`, `crates/tervin-work/src/store.rs:4295–4314`

Start with `OLD_TOKEN` and `gitlab.com`. Save `NEW_TOKEN` and `gitlab.example.com` while the workspace database cannot commit its write.

The board commits `NEW_TOKEN` before `kv_set` fails. Save reports an error, but reopening Settings shows `NEW_TOKEN` paired with `gitlab.com`. That combination was never saved by the person.

**Should:** Store the configuration together transactionally, or implement recoverable cross-store updates that preserve the previous complete configuration on failure.

### P2 — The observation guard does not cover separate application processes

**Introduced.** `crates/tervin-app/src/connect.rs:85, 379–388`, `crates/tervin-work/src/store.rs:4345–4347`

With two processes sharing the databases:

1. Process A finishes a successful test against `gitlab.com` and passes the host comparison.
2. Process B saves `gitlab.example.com`, retaining the variable and clearing the observation.
3. Process A commits its observation.

The SQL predicate checks the variable alone. The process-local mutex cannot serialize these operations across processes. The incorrect observation survives reopening Settings.

**Should:** Bind the observation to a persisted configuration identity checked atomically when recording it. Cover this with independent database connections and deterministic synchronization.

### P2 — One press can produce multiple HTTP requests

**Pre-existing client behavior, newly inherited by all seven trackers.** `crates/tervin-connect/src/http.rs:112–116`, `crates/tervin-connect/Cargo.toml:19`

An HTTP/2 server returning `REFUSED_STREAM` can cause the client to repeat the request. The pinned reqwest 0.12.28 defaults to protocol retries, allowing two additional attempts. [Client documentation](https://docs.rs/reqwest/0.12.28/reqwest/struct.ClientBuilder.html#method.retry) and [implementation](https://github.com/seanmonstar/reqwest/blob/v0.12.28/src/retry.rs).

The HTTP/1.1 fixture's request-count assertion cannot establish the one-request guarantee.

**Should:** Explicitly disable retries for tracker requests, as `crates/agent-runtime/src/acp/registry.rs:185` already does. Preserve the existing connectors' behavior deliberately.

### P2 — Notifications now waits for unrelated tracker lookups

**Introduced.** `ui/src/surfaces/settings/notifications.tsx:105–120`, `crates/tervin-app/src/connect.rs:153–175`

Save all seven tracker variables, have them absent from the application environment, and open Notifications with a slow login shell.

Notifications requests every integration to obtain Slack. The seven additional shell lookups run serially, each with a ten-second bound. The Slack controls can consequently wait another 70 seconds. A tracker settings read error can also prevent the matrix from loading.

**Should:** Let Notifications obtain Slack independently of tracker configuration and availability.

### P3 — Port zero is accepted

**Introduced.** `crates/tervin-connect/src/trackers.rs:218–221`

`gitlab.example.com:0` passes validation at save and use. TCP port zero is [reserved by IANA](https://www.iana.org/assignments/service-names-port-numbers/service-names-port-numbers.xhtml).

**Should:** Reject port zero with a configuration error before saving.

### P3 — A received answer is described as an unreachable host

**Introduced.** `crates/tervin-connect/src/trackers.rs:253, 335–343`

An HTTP 200 response containing `{}` produces “host was not reached: the answer did not name an account.”

The service demonstrably answered. The connection correctly remains unconfirmed, but the explanation contradicts the observation.

**Should:** Distinguish an unusable response from a transport failure.

### P3 — GraphQL handling differs from the written plan

**Introduced.** `crates/tervin-connect/src/trackers.rs:327–331`, `specs/feat-board-trackers/plan.md:43`

Linear returning `{"data":{"viewer":{"name":"Ada"}},"errors":[]}` produces Connected. The plan explicitly treats an `errors` array as a refusal regardless of other fields.

**Should:** Reconcile the plan and implementation. Treating only nonempty arrays as errors is reasonable if documented and tested.

### P3 — Board sync describes a narrower read than actually occurs

**Introduced.** `ui/src/lib/strings.ts:2205`, `crates/tervin-connect/src/trackers.rs:65, 145, 185`

The UI says a test reads the account name and nothing else. Jira, ClickUp and GitLab return profile records containing additional fields. The implementation receives and parses those records.

**Should:** Say “A test asks for your account and keeps its name and the time. No issue is read or written.”

## Other checks

- **Press and saved-variable gating:** The normal tracker command paths implement both checks. Opening Settings does not initiate a tracker HTTP request.
- **Transport:** Production constructs HTTPS addresses. The shared client explicitly disables redirects and proxies.
- **Request shapes:** I found no material discrepancies in the documented methods, destinations or authentication schemes for [Jira](https://developer.atlassian.com/cloud/jira/platform/basic-auth-for-rest-apis/), [Linear](https://linear.app/developers/graphql), [Asana](https://developers.asana.com/reference/getuser), [Monday](https://developer.monday.com/api-reference/docs/authentication), [ClickUp](https://developer.clickup.com/docs/authentication), [Trello](https://developer.atlassian.com/cloud/trello/guides/rest-api/authorization/) or [GitLab](https://docs.gitlab.com/api/rest/authentication/).
- **Existing connectors:** GitHub's request construction remains equivalent on inspection. Slack's delivery path is unchanged. The Notifications regression above remains.
- **Credential handling:** I reviewed the documented safeguards and fixture coverage. I cannot certify the exhaustive credential-exclusion guarantee or provide adversarial bypass testing.

**Verification limits:** Static, read-only review. I did not run Cargo, Vitest, lint, typechecking or live tracker requests. The existing concurrency test covers a host change during a request, but misses the list, failed-save and cross-process sequences above.

The observation consistency failures alone warrant blocking this commit under the repository's honesty rule.

**NO-GO**