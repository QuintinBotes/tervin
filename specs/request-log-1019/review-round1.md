# Review, round 1 (#1019)

One Codex review of the built diff at `dee4e93c` (`gpt-6.3-astra`, high effort, read only), with the brief worded as a design and
correctness review. The verdict follows as it was given, but for one
invented address whose name and password are now placeholders, because the secret scan read them as real. What was done about each finding is first.

| Finding | What was done |
|---|---|
| P1.1 a folder with an `@` in Git's short form is read as the host | Fixed: an account ends before the first colon. `only_a_scheme_a_host_and_a_port_are_kept_of_an_address` |
| P1.2 an alias or a `HostName` that is no host is kept as it was written | Fixed: a host is letters, digits and `.-_:`, and anything else is unknown. The same test |
| P1.3 a row has no bound in bytes | Fixed: a host is at most 253 characters. The same test |
| P1.4 a redirect and an HTTP/2 retry have no row | Partly: a followed redirect leaves the bytes sent not counted, and the group says a redirect on the same host is one row. Only the model endpoint client follows one. `reqwest` does not tell a caller of its HTTP/2 retry, which it makes only where the server says it did not process the request; the plan says so |
| P1.5 the size is shown for a body that may not have gone | Fixed: it is shown once an answer begins, and is "not counted" for a timeout, a failure or a stop. `a_row_says_how_it_ended_and_counts_only_what_was_counted` |
| P1.6 a proxy for something else marks and lists a loopback request | Fixed for the scheme, `ALL_PROXY` and a name or `*` in `NO_PROXY`. A range or a part of a name there is not read and stays "or the proxy". `a_proxy_that_is_not_for_an_address_is_not_said_to_have_taken_it`. A loopback address with a dot after it is loopback |
| P1.7 a push address that is not text stops a fetch | Fixed: the fetch asks `git remote` as before, and the list's own reading may fail. `a_push_address_that_is_not_text_does_not_stop_a_fetch` |
| P1.8 reading the list holds the lock while it copies | Kept. With P1.3 fixed it copies at most 5,800 rows of a few hundred bytes: 0.14 ms, measured once with every feature full |
| P1.9 two error messages changed | Fixed: both say what they said |
| P1.10 the test takes a comment or a tuple for a call, and does not see a second place of a kind in one file | Fixed for the comment, the tuple and a client by another name. A second construct of a kind in one file was not seen before this either, and the plan says so |
| P1.11 `/usr/bin/ssh` is not listed, and `ssh -V` is | The whole path is fixed. `ssh -V` stays a row, and the row now says "if any" of its host. `an_ssh_pane_is_listed_by_its_host_and_never_by_another_word_of_its_line` |
| P2.1 an answer that stops half way says "answered" | Fixed: "the answer stopped part way". `a_cut_answer_is_not_listed_as_answered`. A limit of Tervin's own that ends a request says "stopped", which is what happened |
| P2.2 a remote `fetch --all` skips is listed | Fixed. `a_fetch_lists_the_host_git_was_asked_for_and_no_credential_or_path` |
| P2.3 an agent that cannot resume, or a Git that does not start, is listed as asked | Fixed for the agent: the resume is refused before its servers are made ready. Kept for Git, which has answered `git version` a moment before |
| P2.4 most SCF runner requests are under SCF | Fixed: each call names its feature |
| P2.5 the palette row does not read the list again, and an old reading can win | Fixed. `asking_for_the_group_reads_it_again_and_brings_it_into_view_once` |
| P2.6 two tests expect `ssh://` of an alias | Fixed in the tests |
| P2.7 two tests depend on order or time | Fixed |
| P2.8 the tests do not build in release | Fixed: the seam is always there, and the outbound test fails if anything in the app calls it |
| P2.9 three faults of the model stream that were there before | Not touched here. They are in the hand-back |
| P3 | Fixed: the window takes the number kept from the host, a program's row is never open, and the time is read with the number |

# Review of #1019

**I would block this commit.** The recorder can retain private information, omit requests, report incorrect byte counts, and change whether a Git fetch runs. The coverage test also accepts production code that never records a request.

I reviewed `dee4e93c` against its parent, including the surrounding implementations, the plan, `CLAUDE.md` and `SECURITY.md`. Findings are introduced by this commit unless marked **pre-existing**. Rust file paths below are relative to `crates/`.

## P1

### 1. Git repository paths can enter the log as hostnames

`tervin-core/src/requests.rs:219–235`, `git-service/src/lib.rs:1570–1575`, `git-service/src/publish.rs:641–644`

Configure a remote as `git@code.example:repo@private/team.git` and fetch.

The short-form parser splits at the last `@` before separating the host from the repository path. It records `ssh://private`. That is a component of the repository path, and the actual host disappears.

`git@127.0.0.1:repo@private/team.git` also defeats loopback exclusion. I confirmed locally that Git preserves the embedded `@` in `remote -v` output.

### 2. SSH aliases and probe targets bypass address sanitization

`tervin-core/src/requests.rs:188–198`, `session-manager/src/probe.rs:115–116,143–146`, `tervin-app/src/connection_profiles.rs:356`

Given this SSH configuration, check the host with no existing control master.

```sshconfig
Host box
    HostName alice@build.example/private
```

The probe records `tcp://alice@build.example/private:22` before resolution fails. The username and path survive.

Similarly, `ssh_forward_start("box/path?token=abc")` records the supplied string after successfully spawning SSH, even if SSH subsequently rejects it. `To::Alias` removes an optional username and otherwise trusts the entire input.

Both variants need validation at the recorder boundary, with an unknown destination when parsing fails.

### 3. The memory bound applies to row count only

`tervin-core/src/requests.rs:112,188–198,249–272,363–369`

Call `probe_tcp` 200 times with a one-megabyte hostname. Each failed probe can retain another megabyte in `Request.to`. Reading Diagnostics clones those strings again.

The advertised limit of roughly one or two megabytes therefore has no corresponding byte bound. This also increases the duration of the shared lock.

### 4. Redirects and retries disappear from the list

`agent-runtime/src/listed.rs:39–58`, `agent-runtime/src/local/mod.rs:1278,1519–1535`, `agent-runtime/src/local/embeddings.rs:73,93`

Have a configured endpoint respond to `POST /v1/chat/completions` with a `307` redirect to `/v1/chat/completions/`, followed by a successful response.

Reqwest sends the POST twice, including its body. The recorder creates one row and counts the body once. Its observation surrounds the entire `client.execute()` operation, which encompasses automatic redirects and retries.

The redirect policy is **pre-existing**. The incomplete accounting is new. Reqwest's enabled HTTP/2 retries present the same problem on clients that retain the default retry policy.

### 5. “Bytes sent” can include bytes that never left the client

`agent-runtime/src/listed.rs:42–56`, `tervin-connect/src/http.rs:86–104`, `tervin-core/src/requests.rs:318–324`, `ui/src/lib/strings.ts:4924`

Send a 1,000-byte connector POST to a server that accepts TCP and stalls during the TLS handshake until the request timeout.

The connector records `TimedOut` with 1,000 bytes sent. No HTTP body was transmitted. Only `NoConnection` clears the prepared body length. Cancellation and partial writes have the same accounting problem.

The implementation knows the prepared body length. The UI makes a stronger claim about transmission.

### 6. Direct loopback requests are listed when an unrelated proxy is configured

`agent-runtime/src/listed.rs:21–35`, `tervin-core/src/requests.rs:159–169,282–290`

Set `HTTP_PROXY=http://proxy.example:8080` and `NO_PROXY=127.0.0.1`. Probe `http://127.0.0.1:1234/v1`.

Reqwest bypasses the proxy. The recorder sees a nonempty proxy variable, assigns `TervinMaybeProxied`, and retains the loopback address. Setting only `HTTPS_PROXY` for this HTTP request produces the same classification.

The plan's exception concerns requests that could use the proxy. This check also ignores bypass rules and scheme selection.

Separately, `is_loopback("127.0.0.1.")` returns false because the stripped trailing dot is used only for the `localhost` comparison. Raw probe and SSH inputs can reach that branch.

### 7. Recording can prevent a Git fetch

`git-service/src/lib.rs:557–558,693–694,1562`

Configure an ordinary HTTPS fetch URL and a push-only URL ending in a non-UTF-8 byte, such as `../p` followed by byte `0xff`.

Previously `git remote` returned the ASCII remote name and fetching proceeded. This commit calls `git remote -v`, which includes the push URL. Strict UTF-8 conversion now fails before `git fetch --all` runs.

I confirmed the difference using Git with temporary command-line configuration. The resulting `NonUtf8Path` error also contains the escaped **entire output**, potentially including credentials from other remotes.

### 8. Recording can block a request and consume its deadline

`tervin-core/src/requests.rs:252,306,363–380`, `agent-runtime/src/listed.rs:66–68`, `tervin-app/src/remote.rs:2249,2263,2317–2318`

Fill the list, open Diagnostics and refresh while a model is streaming or a remote SSH operation is starting.

`read()` holds the global blocking mutex while cloning every retained row and destination. Every request start, completion and received chunk must acquire that same mutex.

For SSH, the deadline starts before the recording call and the remaining time is calculated afterwards. Waiting for the recorder directly reduces the time available to the operation. This exceeds the plan's short push-or-field-write lock design.

### 9. Two request error messages changed

- `agent-runtime/src/local/mod.rs:544–550` — Have `/v1/models` return HTTP 200 with body `{`. The previous `response.json()` decoding error becomes `"the reply was not JSON"`.
- `tervin-connect/src/http.rs:82–84,95–112`, `tervin-connect/src/github.rs:81–94` — Call `github::test` with a 66,000-character repository name. URL construction can succeed while conversion to an HTTP URI fails during execution. The former `e.is_builder()` handling returned `"the request could not be built"`. The new execution branch returns `"the request failed before an answer"` and records an attempted request.

Both violate the explicit requirement to preserve error behavior.

### 10. The coverage test does not establish either required guarantee

`tervin-app/tests/nothing_leaves_this_machine.rs:1170–1184,1352–1373,1380–1407`

Three concrete changes would evade the check.

- Comment out the `asked(Feature::GitHub, ...)` call at `tervin-app/src/pull_request.rs:152`. Comments survive `production_only`, so the feature assertion still finds its substring.
- Replace that call with `let _ = (Feature::GitHub, "gh");`. The feature assertion still passes without a recorder call.
- Add a second unrecorded `TcpStream::connect_timeout` in `session-manager/src/probe.rs`. The **pre-existing** inventory tracks unique file-and-construct pairs, so the additional outbound place is invisible.

The new HTTP check also recognizes `client.execute(` and `http.execute(` by spelling. `transport.execute(request).await` in an existing reqwest file bypasses it.

### 11. SSH pane detection misses direct launches

`session-manager/src/lib.rs:541–553`, `tervin-app/src/commands.rs:416–423,583`

Launch a terminal profile whose program is `/usr/bin/ssh` and whose arguments are `["prod"]`. Tervin starts SSH directly, but `list_pane` returns immediately because the program is unequal to `"ssh"`.

Conversely, launching `"ssh"` with `["-V"]` creates an unknown-destination request despite asking SSH only for its version. The current detection cannot distinguish these cases reliably.

## P2

### 1. A response that fails halfway through still says “answered”

`agent-runtime/src/listed.rs:56,66`, `tervin-connect/src/http.rs:98,117–129`, `tervin-core/src/requests.rs:336–342`

Return HTTP 200 with `Content-Length: 90`, send four bytes and close. The connector reports `"the answer was cut off"`. Diagnostics reports “answered” because receiving headers permanently sets that outcome.

Likewise, an outer timeout at `tervin-app/src/newer_version.rs:250` can drop an unfinished request and record “stopped” instead of a timeout.

### 2. Git lists remotes that fetch deliberately skips

`git-service/src/lib.rs:1568–1580`

Configure `origin` and `archive`, with `remote.archive.skipFetchAll=true`. Launch a Task. The recorder lists both destinations, while Git fetches only `origin`.

The implementation acknowledges this discrepancy in a comment. Neither the plan nor the coverage table describes it as an exception.

### 3. Programs can be recorded as asked when they were never asked

- `agent-runtime/src/mcp.rs:505–512`, `agent-runtime/src/acp/mod.rs:697–699,742–762` — Resume a session with an agent supporting HTTP MCP servers that lacks `loadSession`. Preparing the parameters records the server. Resume then returns `Unsupported` without sending those parameters.
- `tervin-app/src/extension_git.rs:620,636,660,701` — Let the Git executable become unavailable before an extension fetch or `ls-remote`. The row remains `Asked` even when the operation reports `Git did not start`.

### 4. The SCF runner filter omits most runner operations

`tervin-app/src/scf_runner.rs:1083,1130,1143,1230,1694,1771`, `tervin-app/src/scf.rs:1014,1193`

Register a runner, read a run, lease it and submit its result. These operations use shared functions that hardcode `Feature::Scf`. Selecting “SCF runner” excludes them. Renewal and event requests use the runner feature correctly.

This conflicts with the feature assignment in `nothing_leaves_this_machine.rs:668–680`.

### 5. Diagnostics can display an obsolete empty list

`ui/src/surfaces/diagnostics/useRequests.ts:56–65`, `ui/src/design/tervin/Requests.tsx:22–27,58–61`

Open Diagnostics with an empty log. Make a request and open Requests again through the palette while Diagnostics remains mounted. The palette action focuses the card without refreshing its snapshot. The message can still say Tervin has sent nothing since opening.

Overlapping refreshes are also unordered. An older response resolving last replaces a newer snapshot.

### 6. Two new SSH assertions disagree with the implementation

`tervin-core/src/requests.rs:188–190`, `session-manager/src/lib.rs:814–821`, `tervin-app/src/connection_profiles.rs:614–621`

`To::Alias("someone@listed-box")` stores `"listed-box"`. The pane test expects `"ssh://listed-box"`.

The forwarding test likewise searches for `"ssh://unit-refuse-double-start"` and finds zero matching rows. These are deterministic mismatches visible from the code.

### 7. Two new tests depend on timing or shared process state

- `tervin-app/src/preview_guard.rs:584–592,683,692,708` — Run the early-close test before the request-count test. Both use `good.test:443`, and the early-close test opens it twice. The latter test counts the process-wide log and expects exactly one.
- `tervin-app/tests/nothing_leaves_this_machine.rs:1716,1770,1840,1964–1968` — The test server records the incoming POST before writing its response. `wait_for_turn` returns as soon as the POST appears. The subsequent assertions can observe an open request with zero bytes received. A configured proxy also invalidates the unconditional `By::Tervin` assertion.

### 8. Release-mode tests reference a missing function

`tervin-core/src/requests.rs:153–155`, `git-service/src/lib.rs:4318`, `tervin-app/tests/scf_act.rs:64`, `tervin-app/tests/nothing_leaves_this_machine.rs:1810`

`cargo test --release -p git-service` compiles the test calling `list_loopback_too()` while `debug_assertions` removes that function from its dependency. The app integration tests have the same problem.

### 9. Pre-existing streaming and diagnostic problems

These remain in the changed model request path.

- **Split UTF-8 characters are corrupted.** `agent-runtime/src/local/mod.rs:1303–1308`. Split the bytes of `é` across successive HTTP chunks. Independent lossy decoding introduces replacement characters into the reply.
- **A completed stream can wait indefinitely.** `agent-runtime/src/local/mod.rs:1303,1323–1324`. Send `data: [DONE]` and leave the connection open. The loop continues waiting for another chunk.
- **Transport failures can expose endpoint credentials outside the new log.** `agent-runtime/src/local/mod.rs:1162–1168,1280,1557–1566`. Configure `https://<name>:<password>@models.example/private/v1` and fail the connection during a turn. The original URL enters the diagnostic and thread failure message.

## P3

- `ui/src/surfaces/diagnostics/useRequests.ts:9,65,86` — The UI duplicates the retention limit as `DRAWN = 200` despite receiving `kept` from Rust. Increasing retention would silently truncate even a selected feature and its copied rows.
- `tervin-core/src/requests.rs:297–300` — `asked()` publishes an open row and updates it under a second lock. A concurrent read can briefly describe an unobserved program request as waiting for an answer.
- `tervin-core/src/requests.rs:251–254,381` — Timestamps are obtained before taking the lock, while ordering uses IDs assigned inside it. Concurrent callers can produce a list whose displayed times disagree with newest-first ordering.

## What held up

The per-feature eviction mechanism, cumulative eviction counts, fixed feature and outcome enums, and separation of the read-only IPC command are sound in the paths I reviewed. I found no automatic persistence or transmission of the request list.

**Verification was read-only.** I inspected the commit, parent implementations, relevant dependency source and repository rules, and checked Git's URL and byte-output behavior without changing repository configuration. I did not run the build or test suites because they create artifacts. The test failures above are findings from source inspection. No files were edited.
