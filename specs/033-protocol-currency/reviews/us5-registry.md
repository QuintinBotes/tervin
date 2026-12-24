# Plan for review: the ACP registry read (spec 033 T053, gating T058, T060 and T066; T057 and T061 with spec 048)

**Status: round 2 on record; T066 GO, the rest corrected for spec 048.** Written 2026-11-15 by the session that landed
the parse (T054, T055); corrected 2026-11-16 against `e5e12e4`. Round 1 ran on 2026-11-16 against `217de553` and is on
record at `reviews/registry-review-round1.md`: NO-GO for T058's read with its OUTBOUND row and for T060, with one P1, five
P2 and one P3. This version answers it. Round 1 had no numbered decisions; this version numbers them F1 to F10. Round 2
ran against `8b686585` and is on record at `reviews/registry-review-round2.md`: F1 to F6, F8 and F10 GO, F7 and F9 NO-GO,
with three P2 and two P3; T066 GO on its own, and T058 and T060 NO-GO as written. Its corrections are written below, each
marked "round 2", so they are in the plan when spec 048 builds T058, T060 and T061 in one commit (F8). Nothing below but
F10 is built in 033.

**Built on 2026-12-22** (issue #129; `specs/feat-acpregistry-033/plan.md` has what the build added). One decision below
changed: F1 sent no `User-Agent`, and the build brief asked for a generic one, so the request carries `User-Agent:
acp-client`. The landed rows say so; F1 and F7 below keep the wording that was reviewed.

## Rulings after round 1

The coordinating session holds this spec's architecture decisions and made these after round 1. The decisions below
carry them out.

- **Converge by narrowing.** Where a finding can be met either by more mechanism or by taking a feature out of 033, take
  it out, unless that leaves a user story with nothing, and record it under Deferred with the finding as its reason.
- Meet each finding as round 1 states it.
- **Proxies**: the read takes no proxy from the environment unless the person's Settings say so. A proxy URL that
  carries credentials is never used and never logged.
- If T058's OUTBOUND row and T060 cannot be made true, defer them.
- Nothing leaves the machine before the person's press.

## What already landed, and is not under review

`crates/agent-runtime/src/acp/registry.rs`: `parse_index(&str) -> Result<RegistryIndex, String>` and its types. Pure: no
I/O, no network, no file. Fixture `crates/agent-runtime/tests/fixtures/acp_registry_2026-11-15.json` (research R14).
Four unit tests. `known_acp_agents` corrected against the fixture (T056, T059).

## Decisions

**F1. The client (round 1 finding 1, P1).** The read builds a client of its own and shares nothing with the local-model
client (`crates/agent-runtime/src/local/mod.rs`): `.no_proxy()`, so neither `ALL_PROXY`, `HTTP_PROXY`, `HTTPS_PROXY` nor
any system proxy setting reaches it, the test helper's client included; `.redirect(reqwest::redirect::Policy::none())`;
`.retry(reqwest::retry::never())` (both present in the cached reqwest 0.12.28: `async_impl/client.rs:1383`, `:1402`,
`retry.rs:85`); no default headers of Tervin's own and no `User-Agent`, because neither Tervin's name nor its version is
needed (reqwest's built-in `Accept: */*` stays: F7 names it, and the request test expects it, round 2 on F1); no cookie
store, since the crate is built without reqwest's `cookies` feature (`crates/agent-runtime/Cargo.toml:37`). No Settings
field names a proxy today, so the read uses none, and a proxy setting is not part of 033 (Deferred 2). If one is ever
added, it is used only when set, and a URL carrying a user part, such as `https://user:<password>@host`, is refused before
any connection, with neither the URL nor any part of it written to a log, an error, a note or a record. A person on a
network that allows only a proxy gets the read's failure, which says "Tervin reads the registry directly, without a
proxy", and Add by command line still works.

**F2. One request, or a failed read (round 1 finding 2).** The status must be exactly `200`. Any other status, a `3xx`
included, is a failed read: `registry_unreachable`, "The registry answered <status>. Tervin follows no redirect and read
nothing further." The `Location` header is neither followed nor shown. `error_for_status()` alone is not used, because it
passes a `3xx`. With redirects refused and retries off, one press sends at most one `GET` to one host.

**F3. Bounds (round 1's answer on bounds).** `REGISTRY_DEADLINE`, 10 seconds, is one deadline over the whole read,
connection and body together, held by `tokio::time::timeout` around both; it does not restart per chunk. The comment
beside it keeps its reason: one small JSON file from a CDN, and a person waiting on a button. `REGISTRY_CAP`, 4 MiB, is
enforced while the body streams (the crate's `stream` feature): an advertised `Content-Length` above it is refused before
the body is read, and a body without one is counted chunk by chunk and refused at the first chunk past it. The 2026-11-15
index is 76,130 bytes, so the cap refuses a runaway body without refusing a registry fifty times larger. A chunk is
counted before it is appended, so the chunk that would cross the cap is never kept. On any failure the partial body is
discarded and the response is dropped rather than drained. Round 2 asked for the limits to be stated, without machinery
added for them: the cap bounds the body Tervin accumulates, not the process's memory (transport buffers, the chunk in
hand and the parsed index come on top); `tokio::time::timeout` is cooperative, so the deadline ends the read at its next
await point, not at an exact instant; and a system DNS lookup already under way can outlive the cancelled read. `read_index_from(url, deadline)` takes
the deadline as an argument so the tests can use a short one; `read_index()` passes `REGISTRY_DEADLINE`.

**F4. The read writes nothing.** No `kv`, no profile, no file, no cache, and no log line carrying the body or the
response headers. `read_at` is local metadata on the result and is never sent.

**F5. The response is text (round 1's answer on response-driven requests).** Every URL in an entry (`icon`, a binary's
`archive`, `repository`, `website`, `license_url`) is drawn as text and fetched by nothing. The picker draws no
registry-hosted icon: the window's content security policy would refuse it (`crates/tervin-app/tauri.conf.json:39`), and
fetching it through the host would be a second outbound request. A bundled glyph stands in, and the policy is unchanged.

**F6. The trigger (round 1 finding 3; nothing before the press).** In the host the only path to `read_index` is the IPC
command `acp_registry_read()`, which takes no argument, so the window cannot choose the URL. `read_index_from` is private;
no start-up, discovery, launch, import or module load reaches either (round 1 traced this for the plan). The window's one
caller is the handler of the Settings button "Read the ACP registry from cdn.agentclientprotocol.com". The host cannot
tell that press from any other call the window makes: "only on the button" is a property of Tervin's own window code,
which round 1 accepted as a reasonable boundary for an application its owner runs, and it is stated as that, never as a
host check. T057's `nothing_is_read_until_the_button_is_pressed` (mounting Settings and opening Agents invokes nothing)
is what holds it.

**F7. The OUTBOUND row, the SECURITY.md row and FR-010 (round 1 finding 3).** Each says what is sent and what holds each
sentence.

- *Reaches*: "the ACP project's registry index, `GET https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`,
  directly: no proxy, no redirect, no retry. `acp_registry_read` is the only path to it, and Tervin's window calls that
  only from the Settings button that names the host; the host cannot tell a press from another call by the window."
- *Carries* (round 2, P2: the first wording assumed HTTP/1.1, and the client offers HTTP/2 through ALPN, which the CDN
  may choose): "no application payload: no body, no cookie, no token, no `User-Agent`, nothing of yours. The method
  `GET`, the target `https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json` and one header, `Accept: */*`,
  are fixed. Over HTTP/1.1 they are sent as a request line with `Host` and `Accept` headers; over HTTP/2, as the
  `:method`, `:scheme`, `:authority` and `:path` pseudo-headers and an `accept` header; neither adds a body or another
  header. Like any HTTPS request, the connection shows the CDN this machine's address, the time and the TLS client, and
  the DNS resolver sees the host name." FR-010's "carries: nothing" becomes "no application payload", in the spec's
  amendment after GO. No transport change follows from this; the sentence describes both encodings.
- `SECURITY.md`'s paragraph on proxies (`:159-161`, "the destination is subject to your proxy settings") gains "except the
  ACP registry read, which uses none".
- What holds what: `every_outbound_network_call_site_is_named_and_justified` holds that the site is listed with both
  columns filled, and `the_security_document_enumerates_exactly_the_call_sites_this_test_declares` that the table matches
  (`crates/tervin-app/tests/nothing_leaves_this_machine.rs:518`, `:673`); neither checks a request. The first holds
  that the site is listed under its file and construct with both descriptions non-empty, the second the count and the
  paths; neither holds that the prose is true. The behavioural tests below hold the request's contents, the proxy, the
  redirect, the retry and the bounds, over plain HTTP/1.1 to a loopback server. T057 holds the button. Nothing holds the
  TLS client's fingerprint, the DNS query or what the CDN logs; the row says so by naming them as what any HTTPS request
  shows.
- *Observed, and read in the dependency* (round 2, P3: the evidence claimed more than the tests observe). The loopback
  tests observe an HTTP/1.1 request and environment proxies for a plain-HTTP target. They do not observe HTTPS proxy
  handling (`CONNECT`), macOS system proxy settings or the HTTP/2 encoding: those rest on the builder calls in F1 and on
  reqwest 0.12.28's source as read (`async_impl/client.rs`, `proxy.rs`, `retry.rs`), and the row and SECURITY.md say
  "Tervin builds the client with no proxy", not "a test observed it".

**F8. When it lands (the coordinating session's rule on T058 and T060).** T058's read, with its OUTBOUND and SECURITY.md
rows, and T060's command land in one commit with T061's button (spec 048). Before the button exists, the row's trigger
and the contract's caller would describe a control that is not there, and a registered command with no button can be
called only by code that is not a press: neither can be made true in 033. With the button and F1 to F7 they can, and round
2 found F8 GO. `nothing_leaves_this_machine.rs` keys on file and construct together (`:150-153`), so the read
cannot land in `registry.rs` without its row, which keeps the two in one commit by construction. The parse (T055) and the
corrected known agents (T059) stay landed.

**F9. The picker, recorded now for T057 and T061 (round 1 findings 4, 5 and 6, and its answers on package consent,
environment and digests).** A pick fills the existing Add form and adds nothing; Add saves a profile; a launch starts it;
nothing reaches a pane. Published strings are drawn as text with the ACP project named as their source, and no
capability, protocol or verification is ever derived from them.

- *Heading* (finding 6): "Published by the ACP project. Reading this list does not run or verify its entries." It says
  nothing about what Tervin has run, which ordinary use makes false; a session's observations stay in the US3 row.
- *A runner's command* (finding 4): built for the runner the entry names and never translated. `npx` fills `npx -y
  <package> <args>`, with "When it is launched, this command has npm fetch <package> and run it with your privileges.
  `-y` skips npm's own confirmation, because the agent's input is the protocol." `uvx` fills `uvx <package> <args>`, with
  "When it is launched, this command has uv fetch <package> and run it with your privileges." Neither names where the
  package comes from: the runner's own configuration decides that, and Tervin does not read it.
- *A runner is not the agent* (finding 5; round 2, two P2). Add's discovery runs only the program's `--version`
  (`acp/mod.rs:669`), which for `npx` or `uvx` is the runner's, and the same value comes back on every later discovery.
  So wherever it is drawn for a profile whose program's file name is `npx` or `uvx`, the version is labelled as the
  runner's and never stands beside the agent's name alone:
  - Add's confirmation (`agents.tsx:1099-1101`): "Added <name>. <runner> <version> was found; adding this profile did not
    run <package>." With no version, "<runner> was found; adding this profile did not run <package>." The sentence is
    about the Add, so it stays true when the agent has run before and is added again; round 2 found "<name> has not run"
    false on exactly that sequence.
  - The discovered row that Add's `refreshAgents()` (`agents.tsx:1111`) redraws (`agents.tsx:269`), and every later
    redraw of it: "<runner> <version>" in place of the bare version, so "Gemini CLI 11.0.0" never appears when 11.0.0 is
    npx's. Round 2 found the confirmation alone left this row misattributed.
  The row stays US3.1's Unverified.
- *A binary entry*: the archive URL for this platform as text, and either "The registry published no SHA-256 for it" or
  the digest labelled as the registry's ("published SHA-256"), never as a check Tervin made; then "Install it, then type
  its path here." Tervin downloads nothing.
- *An entry whose distribution sets `env`*: the entry and its `env` are shown, and the form is not filled: "This entry
  needs environment variables the Add form cannot carry; set it up in agents.toml." (Deferred 3.)
- *Arguments the form cannot keep apart* (finding 7's second half; round 2, P3): the form joins a command into one line
  and splits it on whitespace (`agents.tsx:1091`), which loses an empty argument (`args: [""]`) and splits a package
  name or an argument with a space in it (`package: "example package"`). So an entry is filled only when its whole
  constructed vector (runner, its flags, the package and the arguments) comes back unchanged from that join and split;
  any other is shown and not filled, with "This entry's command cannot be typed into the command-line field without
  changing it; set it up in agents.toml." (Deferred 3.)
- *No icon* (F5).

**F10. The duplicated arguments (round 1 finding 7, P3), fixed before the picker (T066).** `agents_add_acp` stores the
command's arguments in both the runtime spec it registers and the profile (`commands.rs:3640`, `:3662`); a launch copies
the profile's (`:4927`) and appends the spec's (`acp/mod.rs:288-289`), so an agent added and launched in one app session
runs with its arguments twice. The spec a user-added agent registers carries none: the profile is the whole definition,
as the comment at `commands.rs:3660-3661` already says, and every launch copies it. Fixed in 033 because it is a defect
in today's Add, picker or not.

## The tests that hold F1 to F4

In `registry.rs`'s test module, against a hand-written server on a loopback port, through `read_index_from`:

- `the_read_sends_one_get_with_no_body_cookie_or_user_agent`: the server records the request's bytes; the request line,
  `Host` and `Accept: */*` are all there is, with no `User-Agent`, `Cookie`, `Referer`, `Accept-Encoding` or
  `Content-Length`.
- `the_read_takes_no_proxy_from_the_environment`, in a test binary of its own because the environment is the process's:
  `ALL_PROXY`, `HTTP_PROXY` and `HTTPS_PROXY` (and their lower-case forms) name a second loopback listener, and
  `NO_PROXY` and `no_proxy` are set empty, so an inherited `NO_PROXY=*` cannot make a proxy-enabled client pass (round
  2, P3); the read reaches the server, and the listener accepts no connection.
- `a_redirect_is_a_failed_read_and_its_target_is_never_asked`: a `302` whose `Location` names a second listener; the read
  fails with the status, and the listener accepts no connection.
- `a_status_other_than_200_is_a_failed_read`.
- `a_read_is_sent_once_when_the_server_closes_without_answering`: one connection, one request. The HTTP/2
  `REFUSED_STREAM` retry round 1 named needs TLS and HTTP/2, which a loopback HTTP/1.1 server does not speak; only the
  builder call holds it, and that is written down as unobserved.
- `an_advertised_length_over_the_cap_is_refused_before_the_body` and
  `a_body_over_the_cap_without_a_length_is_refused_while_it_streams`: an error, and the client closed the connection
  before the server finished writing.
- `a_body_that_arrives_slowly_fails_at_the_whole_reads_deadline`: a byte every 100 ms against a one-second deadline fails
  near one second, not at a per-chunk timeout.
- `the_read_leaves_its_home_unchanged`: a temporary `HOME` holds the same files with the same contents before and after.
  Named for what it observes (round 2, P3): it does not show that nothing was written outside `HOME` or that no log
  carried the body. F4's no-log rule is held by reading `registry.rs`, which T058's code review is asked to do.

## What would not be observed

The live fetch is tested against a hand-written local HTTP server, per the testing standard; the real CDN is reached
only by a person pressing the button. No entry's agent is run by any of this. The TLS client fingerprint, the DNS query
and what the CDN keeps are outside any test here.

## Deferred

Each is taken out of 033 under the narrowing ruling, with the round 1 finding that is its reason.

1. **T058's network read, with its OUTBOUND and SECURITY.md rows, and T060's `acp_registry_read`**, until T061's commit
   (spec 048). Round 1 finding 3 and the coordinating session's rule: before the button exists, the trigger the row and
   the contract state cannot be true (F8).
2. **A proxy for the read** (a Settings field naming one). Round 1 finding 1: with none, the read sends nothing to a proxy
   and no proxy credential can be used. None exists in Settings today.
3. **Filling the form from an entry that sets `env`, or whose command does not survive the form's join and split.**
   Round 1's answer on environments ("decline automatic filling"), finding 7 (the form cannot keep such arguments apart)
   and round 2's P3 (an empty argument, or a package name with a space). The entry is shown and the picker says to
   configure it by hand.

Where `spec.md` says otherwise (US5.1's "Curated by the ACP project; Tervin has run none of these"; US5.2's `npx -y
<package> <args>` for a `uvx` entry and "downloads <package> from npm"; FR-010's "carries: nothing"), this plan, with round
2's corrections, is what spec 048 builds, and `spec.md` is amended to match in that commit.
