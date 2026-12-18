# Spec 015 review, round 1: the GitHub and Slack connectors

Run on 2026-12-17 with `codex exec -m gpt-6.3-astra -s read-only` against c565a236 on feat-connect-015 (diff from origin/v3-p4-models). Verdict NO-GO. The final answer is recorded below unedited; what was done with each finding is in `review-gate.md`.

```
## Findings

Reviewed `git diff origin/v3-p4-models...c565a236` and the committed files using `git show c565a236:<path>`. No files changed.

1. **P1 — Server responses can persist secrets and return them over IPC.**  
   `crates/tervin-connect/src/slack.rs:123–126`, `github.rs:95–108`, `crates/tervin-app/src/connect.rs:219–223,337–355`  
   **Input:** A Slack 404 body containing `invalid webhook https://hooks.slack.com/services/T/B/SECRET`, or a GitHub 401 JSON response whose `message` contains the supplied bearer token.  
   **Expected:** No credential value survives the request.  
   **Actual:** Slack copies the first 200 response characters verbatim. GitHub copies `message` and even successful `full_name` verbatim. These reach `integrations.last_test_words`, `notifications.outcome` and the window. The existing secret tests use responses that never echo the secret.

2. **P1 — A pasted GitHub token passes the variable-name validator.**  
   `crates/tervin-work/src/store.rs:3320–3343`, `ui/src/surfaces/settings/integrations.tsx:57–63,98–109`  
   **Input:** Paste `ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` into the GitHub variable field and press Save.  
   **Expected:** Reject a recognizable credential before transmitting or storing it.  
   **Actual:** The token satisfies the ASCII identifier grammar and length limit. It crosses IPC, is stored verbatim in `integrations.variable`, and returns in subsequent lists. The test at `store.rs:10538` uses a slash-containing example that misses this case.

3. **P1 — A failed configuration read can send notifications to the wrong Slack channel.**  
   `crates/tervin-app/src/connect.rs:328–340`, `crates/tervin-work/src/store.rs:3307–3315,4773–4783`  
   **Input:** Save `PRIVATE_ALERTS` as the Slack variable, enable approvals, and also have `SLACK_WEBHOOK_URL` pointing to another channel. Give the GitHub integration row an unreadable `last_test_at`.  
   **Expected:** Suppress delivery when the selected webhook cannot be established.  
   **Actual:** Reading all integrations fails. `.ok()` discards the error and selects `SLACK_WEBHOOK_URL`, sending the approval to the other channel. A database read failure has the same effect.

4. **P1 — A stale Settings window can silently restore revoked Slack consent.**  
   `ui/src/surfaces/settings/notifications.tsx:37–53,109–111`, `macos.tsx:112–118`, `crates/tervin-app/src/state.rs:2214–2224`  
   **Input:** Open Settings in two workspace windows with Slack approval and command inclusion enabled. Disable both in window A, then change a desktop notification switch in window B.  
   **Expected:** The desktop change preserves the current Slack choices.  
   **Actual:** Window B saves its entire stale preferences snapshot, restoring both Slack switches. Subsequent approvals can transmit command text after the person explicitly switched it off.

5. **P1 — Command inclusion also sends non-command tool arguments.**  
   `crates/tervin-app/src/state.rs:4071–4078,4131–4137,4543`, `crates/agent-runtime/src/claude/normalize.rs:2074–2095`, `crates/tervin-app/src/connect.rs:308–312`  
   **Input:** Enable Slack approvals and command inclusion. Hold a non-shell tool request such as `WebSearch` with a private query, or an MCP tool with private JSON arguments.  
   **Expected:** Command inclusion authorizes shell command text only.  
   **Actual:** Both approval and refusal hooks populate `command` with the rendered action for every tool. That includes search queries, URLs, file paths and up to 160 characters of arbitrary tool input.

6. **P1 — A pane program can supply text that leaves the Mac through the long-command route.**  
   `crates/terminal-core/src/signals.rs:858–870`, `crates/block-engine/src/builder.rs:723–737,868–891`, `crates/tervin-app/src/commands.rs:1123–1138`  
   **Input:** Enable Slack long-command alerts and command inclusion. A pane program emits command metadata containing `private pane text` and command boundaries for an interval exceeding 30 seconds while the window is unfocused.  
   **Expected:** Program-supplied text remains local under the owner's restriction.  
   **Actual:** The Block builder accepts the pane's command metadata. The new hook forwards its first line to Slack without establishing its provenance. The ordinary program-notification route stays local, but this other route crosses the boundary.

7. **P2 — Project checks bypass both Slack approval and enforced-denial notifications.**  
   `crates/tervin-app/src/gates.rs:144–150,384–392,501–516`, `crates/tervin-app/src/state.rs:4071–4079,4525–4547`  
   **Input:** Enable both Slack cells and run the existing `factory_loop.rs:221–232` scenario, where `touch held` requires approval and the person denies it.  
   **Expected:** One approval notification and one enforced-denial notification, each with a delivery row.  
   **Actual:** The check posts its desktop banner directly and writes its own `Gate::EnforcedDeny` Run. Neither new Slack hook runs. The test named `a_gate_refusal_posts_once_per_enforced_deny_and_never_for_an_observed_one` only tests the gate-to-event mapping.

8. **P2 — An answered or expired approval can still be posted as waiting.**  
   `crates/tervin-app/src/state.rs:4525–4547`, `crates/tervin-app/src/connect.rs:380–404,333–338`  
   **Input:** A request has a five-second hold. Its banner job finds it pending, the person answers after one second, and webhook resolution takes three seconds.  
   **Expected:** Suppress the obsolete approval before dispatch.  
   **Actual:** `due` is captured before preference reads and desktop posting. The detached Slack job receives no request ID or pending-state check and sends “waits for your answer” after the answer. Moving the original desktop check ahead of the preference read also widens the desktop race.

9. **P2 — Interrupted and disconnected Threads can trigger the wrong Slack cell.**  
   `crates/tervin-app/src/commands.rs:1199–1211,7272–7302`, `crates/tervin-core/src/events.rs:700–705`, `crates/agent-runtime/src/claude/normalize.rs:1964–1988`  
   **Input:** Enable Run failed, leave Thread ended off, then interrupt an active Claude Thread.  
   **Expected:** No failure notification. An interruption belongs to Thread ended.  
   **Actual:** The adapter records `Interrupted` internally but emits `ThreadFailed`. `announces_state()` converts that to `Failed`, so the new hook sends Run failed. ACP cancellation, disconnection and local-model interruption have the same mismatch.

10. **P2 — An in-flight test can certify a different variable.**  
    `crates/tervin-app/src/connect.rs:124–130,214–223`, `crates/tervin-work/src/store.rs:3365–3369`  
    **Input:** Start testing `HOOK_A`. Before the response arrives, save `HOOK_B` from another window. Let A return 200.  
    **Expected:** B remains untested.  
    **Actual:** The update matches only `kind`, so A's success is stored against B. If no row existed initially, the late test can instead overwrite the newly saved variable. I reproduced the incorrect association using the committed SQL in memory.

11. **P2 — The ten-second test bound excludes preliminary work.**  
    `crates/tervin-app/src/connect.rs:130–150,468–479`, `crates/tervin-core/src/binaries.rs:58,964–975`, `crates/git-service/src/lib.rs:232,612–614,1666–1674`  
    **Input:** The login shell returns the credential after nine seconds and the HTTP server answers after another nine seconds.  
    **Expected:** The press reaches its ten-second deadline.  
    **Actual:** The request gets a fresh ten seconds after credential resolution. Both connectors also perform the Git origin lookup first, including Slack, with Git's separate five-minute limit. The HTTP timeout itself covers connect, headers and body.

12. **P2 — A body transport failure can become Connected.**  
    `crates/tervin-connect/src/http.rs:74–88`, `slack.rs:121–126`, `github.rs:94–101`  
    **Input:** Return HTTP 200 with `Content-Length: 100`, send two bytes, then close the connection prematurely.  
    **Expected:** Report an incomplete response.  
    **Actual:** A non-timeout chunk error breaks the loop and returns `Answered`. Slack treats any 200 as delivered. GitHub can likewise accept a complete-looking JSON prefix from an incomplete response. Reaching the size limit also returns the partial response as complete.

13. **P2 — Test connection can use a different credential from the one visible in the field.**  
    `ui/src/surfaces/settings/integrations.tsx:46–63,103–120`, `crates/tervin-app/src/connect.rs:124–130`  
    **Input:** With `HOOK_A` saved and set, replace the field text with `HOOK_B` and press Test connection without pressing Save.  
    **Expected:** Require the edit to be saved or clearly identify A as the credential being tested.  
    **Actual:** Test remains enabled and sends only the connector kind. The host posts to A while the editable field displays B. The success badge then appears beside B.

14. **P2 — An older preferences payload erases existing Slack settings.**  
    `crates/tervin-app/src/macos.rs:1824–1849`, `commands.rs:8895–8902`, `state.rs:2214–2224`  
    **Input:** With Slack approval enabled, save `{"longCommand":false,"approval":true,"threadEnd":true,"program":false}` through the existing IPC command.  
    **Expected:** A desktop-only update preserves previously configured Slack cells.  
    **Actual:** Deserialization defaults the omitted column to all false, then replaces the entire stored row. Reading an old stored row works correctly. Saving an old-shaped payload silently switches Slack off.

15. **P3 — Stored variable names are trusted on read.**  
    `crates/tervin-work/src/store.rs:4786–4789`, `crates/tervin-connect/src/lib.rs:88–104`  
    **Input:** An existing database row contains `BAD-NAME`, and the process environment has that key.  
    **Expected:** Reject the invalid identifier before either lookup.  
    **Actual:** The process-environment lookup accepts it. The save path rejects non-identifiers and the login-shell path validates them independently, but the common reader does not.

16. **P3 — The refusal notification omits the rule's reason.**  
    `crates/tervin-app/src/state.rs:4468–4486,4071–4078`, `crates/tervin-connect/src/slack.rs:32–61`  
    **Input:** An enforced rule denial with reason `Publishing requires review`, with Gate refused enabled.  
    **Expected:** The notification includes the reason required by `spec.md:69`.  
    **Actual:** The dispatcher receives the action and Thread ID only. No field carries the reason.

17. **P3 — Delivery-log contents remain stale while Settings is open.**  
    `ui/src/surfaces/settings/notifications.tsx:67–79`  
    **Input:** Open Settings with an empty delivery log, switch on Slack, and receive a notification without leaving Settings.  
    **Expected:** The delivery appears in the log.  
    **Actual:** `notificationList()` runs only on mount. The log continues claiming nothing has been sent until Settings remounts.

## Checks that passed

- **Migration.** `crates/tervin-work/src/store.rs:250,392–417,941–968,1246–1255` correctly registers step 11 and invokes the same idempotent creation function in the batch before stamping. I exercised that SQL twice in memory against a fresh database and all 12 historical fixtures, including both shapes of versions 3 and 6 and the version-10 fixture. Both tables and the index were present throughout.
- **Destination confinement.** `crates/tervin-connect/src/http.rs:20–21,92–97`, `slack.rs:100–113` and `crates/tervin-app/src/connect.rs:50–55` use the same URL parser, disable redirects and proxies, and fix GitHub's production base. I found no alternate-host route through userinfo, IDN normalization, ports or parser disagreement. Explicit HTTPS port 443 normalizes to the same destination.
- **Ledger and transport errors.** `connect.rs:158–212` constructs the human, ungated Run without the resolved credential or Slack path. `http.rs:59–70` discards raw reqwest errors. The pinned reqwest error type can include the URL in its `Display`, but this implementation never formats it. I found no direct credential-bearing tracing call. The response-body disclosure in finding 1 remains.
- **Consent and dispatch.** No direct connector configuration or test route from `.tervin/`, MCP or agent control commands was found. The arbiter's `gate_event` correctly excludes observed, unanswered and allowed gates. Network and login-shell work run off the arbiter and Block recorder. The hooks still perform synchronous preference reads under the shared SQLite mutex.
- **Verification scope.** Read-only source review, pinned dependency inspection and in-memory SQL checks. I did not run the Rust or UI suites, launch the application or make live network requests.

**NO-GO**```
