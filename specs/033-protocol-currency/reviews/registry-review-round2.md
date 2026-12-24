# Spec 033 design review: registry, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-033-review-brief-registry-round2.txt` (codex-cli 0.169.0; 96,640 tokens) against 8b686585 on wave-3-protocol-currency-2. The final answer is recorded below unedited.

```

Read-only review completed against the repository and cached dependencies. No files changed, tests run, or network access used. The amended plan is the authority for this review.

Round 1 findings:

1. **CLOSED** — F1 requires a separate `.no_proxy()` client, including the test helper. Cached reqwest’s implementation clears configured proxies and disables automatic system proxies. It avoids the existing local-model client.
2. **CLOSED** — F1/F2 explicitly disable redirects and retries and require exactly `200`; `error_for_status()` alone is correctly rejected.
3. **CLOSED** — F6/F7 distinguish the window-code invariant from host enforcement and replace “carries nothing” with “no application payload.” F8 also removes the command and row from 033 until the button lands. The HTTP/2 wording defect below is a remaining, narrower issue.
4. **CLOSED** — F9 preserves `uvx` for Minion Code and gives it uv-specific disclosure without inventing a package source.
5. **OPEN** — F9 fixes Add’s confirmation, but the subsequent discovery refresh still displays the runner’s version beside the agent’s name at [agents.tsx:269](/Users/quintinbotes/Projects/tervin-protocol/ui/src/surfaces/settings/agents.tsx:269).
6. **OPEN** — The heading is corrected, but F9 introduces another absolute history claim: “`<name> has not run`.” Re-adding an agent after launching it makes that sentence false.
7. **CLOSED** — F10 removes arguments from the newly registered runtime spec, leaving the profile authoritative. The whitespace-bearing argument path is explicitly declined under Deferred 3. Other command-field representation gaps are P3 below.

Decisions:

- **F1 — GO.** `.no_proxy()` disables environment and system proxies; the separate client avoids inherited local-model configuration. Clarify “no default headers” to permit reqwest’s built-in `Accept: */*`, which F7 and the request test require.
- **F2 — GO.** Exact status checking, `Policy::none()` and `retry::never()` address both identified resend paths.
- **F3 — GO.** A single outer timeout and streaming accumulation cap are sound for this read. Their limits are described below.
- **F4 — GO.** Nothing requires persistence; the existing parser performs no I/O. The proposed HOME test provides narrower evidence than its name suggests.
- **F5 — GO.** Text rendering and a bundled glyph introduce no response-driven request. The existing CSP already excludes remote images.
- **F6 — GO.** The boundary is accurately stated: the host fixes the destination but cannot authenticate a button press.
- **F7 — NO-GO.** The literal request description assumes HTTP/1.1 although the configured client can negotiate HTTP/2. Its evidence description also needs narrower wording.
- **F8 — GO.** Shipping the read, command, button and network documentation together is sound. The retained parser, fixture and known-agent corrections require none of them.
- **F9 — NO-GO.** Runner-version attribution remains wrong in the discovery row, and the new Add confirmation makes an unsupported history claim.
- **F10 — GO.** Removing `spec.args` fixes the duplication at [acp/mod.rs:288](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:288). Both Thread launch and work launch copy the profile’s arguments.

The findings requiring attention are:

- **P2 — Remaining runner-version misattribution.** Location: [F9:113](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us5-registry.md:113), [agents.tsx:269](/Users/quintinbotes/Projects/tervin-protocol/ui/src/surfaces/settings/agents.tsx:269). Concrete input: pick Gemini, press Add with `npx --version` returning `11.0.0`. Discovery returns that value at [acp/mod.rs:690](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:690). Add then calls `refreshAgents()` at [agents.tsx:1111](/Users/quintinbotes/Projects/tervin-protocol/ui/src/surfaces/settings/agents.tsx:1111), and the row displays `Gemini CLI` beside `11.0.0`. Changing only the confirmation leaves round 1 finding 5 unresolved. Hide the runner version there or explicitly label it as npx’s version.

- **P2 — Add’s replacement sentence repeats the history error.** Location: [F9:115](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us5-registry.md:115). Concrete sequence: add Gemini, launch it successfully, then pick and Add Gemini again. The prescribed confirmation says “Gemini CLI has not run,” although it has. Replace it with an operation-scoped sentence, such as “Adding this profile did not run the package.”

- **P2 — F7 describes headers absent from an HTTP/2 request.** Location: [F7:80](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us5-registry.md:80). Concrete input: the CDN selects `h2` through ALPN. Reqwest offers it with the current features. The request then has pseudoheaders rather than a textual request line and `Host` header. Describe the fixed method and target independently of HTTP version, or explicitly describe both encodings. No transport change is needed.

- **P3 — The evidence claims exceed the planned observations.** Location: [F7:86](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us5-registry.md:86) and [test list:135](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us5-registry.md:135). The loopback HTTP test does not observe HTTPS proxy handling, macOS system proxy settings or HTTP/2 request encoding. An inherited `NO_PROXY=*` can also make the proxy test pass with a proxy-enabled client. Explicitly control proxy exclusions and distinguish behavioral observations from dependency inspection. An unchanged temporary HOME does not establish absence of writes elsewhere, modifications to existing files, or body-bearing logs.

- **P3 — Remaining command-field representation gaps.** Location: [F9:121](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us5-registry.md:121), [agents.tsx:1091](/Users/quintinbotes/Projects/tervin-protocol/ui/src/surfaces/settings/agents.tsx:1091). Concrete entries: `args: [""]`, or `package: "example package"`. Neither meets the current “argument containing whitespace” exclusion, yet joining and whitespace-splitting loses the empty argument or splits the package. Narrow automatic filling to entries whose complete constructed argument vector survives that round trip.

The planned paths and request are otherwise clear.

After T058/T060/T061, the production path is:

`Settings button → api.acpRegistryRead() → registered acp_registry_read() → read_index() → private read_index_from(REGISTRY_URL, REGISTRY_DEADLINE)`.

Any permitted window code can also invoke the IPC directly, including before a press; the host cannot distinguish that call. F6 explicitly acknowledges this. Tervin’s planned window code has no other caller. Startup, discovery, launch, import, fixture parsing and module loading have no registry-read path. Network tests call the private helper with loopback addresses; they do not call public `read_index()` or contact the CDN.

For HTTP/1.1, the intended complete HTTP request is:

```http
GET /registry/v1/latest/registry.json HTTP/1.1
Host: cdn.agentclientprotocol.com
Accept: */*

```

There is no body and no additional header: no `Content-Length`, `Content-Type`, `Accept-Encoding`, `User-Agent`, `Cookie`, `Authorization`, `Referer`, `Origin` or application identifier.

For HTTP/2, the equivalent fields are:

```text
:method: GET
:scheme: https
:authority: cdn.agentclientprotocol.com
:path: /registry/v1/latest/registry.json
accept: */*
```

TLS SNI names `cdn.agentclientprotocol.com`; ALPN offers `h2` and `http/1.1`. Ordinary TLS and HTTP protocol characteristics remain visible to the CDN. The system resolver receives that hostname; actual DNS packets depend on cached answers, resolver configuration and aliases, so an exact A/AAAA packet sequence cannot be promised.

With F1/F2, no request byte goes to an environment- or system-configured proxy, and no second host or port is contacted because of a `3xx`. DNS resolution remains a separate, disclosed operation. “No application payload” is true; F7 broadly names the other exposed information, subject to correcting its HTTP/1.1-specific wording.

F3 prevents a slow or unterminated body from extending the timeout by continually supplying chunks. An oversized advertised length is rejected early; streamed bytes must be checked **before appending** the chunk that crosses the cap. Partial accumulation is discarded on failure.

The 4 MiB bound is on accumulated response bytes, not total process memory: transport buffers, the current chunk and the parsed representation add memory. Tokio’s timeout is cooperative, not a hard execution deadline, and an already-running system DNS lookup can outlive cancellation. These limits should be stated without adding machinery. F4 prescribes no durable residue or body/header logging on any failure path; that remains an implementation obligation, not something the HOME comparison alone proves.

F7’s enumeration claims need the same precision. The outbound scan holds file/construct membership and nonempty descriptions. The SECURITY test holds the count and named paths, not prose equivalence or request behavior. HTTP/2 retry behavior is explicitly recorded as unobserved, correctly. System-proxy behavior, HTTPS request encoding and the breadth of the no-write claim need similarly explicit evidence boundaries. TLS fingerprint, DNS packets and CDN retention are already identified as unobserved.

For the fixture entries, assuming the named executable resolves and Add succeeds:

| Pick | Filled form and disclosure | Add and same-session launch after F10 |
|---|---|---|
| Gemini CLI | Name `Gemini CLI`; `npx -y @google/gemini-cli@0.68.0 --acp`. Explain package execution privileges and suppressed npm confirmation. | Add probes `npx --version`; launch runs the displayed arguments once. The confirmation and discovery-row issues above remain. |
| Minion Code | Name `Minion Code`; `uvx minion-code@0.1.44 acp`. Preserve the published spelling and give uv disclosure. | Add probes `uvx --version`; launch invokes uvx with those two arguments once. Acceptance of that published package spelling and successful package execution are unobserved. |
| claude-acp, npx | Name `Claude Agent`; `npx -y @agentclientprotocol/claude-agent-acp@0.107.0`. | Add probes npx; launch passes the displayed arguments once. No package version has been observed by Add. |
| claude-acp, binary | Show the selected platform’s archive URL and its **published** SHA-256; instruct the person to install it and type its path. | No executable path is automatically filled. After manual entry, Add probes that executable’s `--version`; launch runs the person’s saved path and arguments. No archive or digest verification is implied. |
| fast-agent, with `env` | Show `FAST_AGENT_MODEL=codexplan` and the manual-configuration explanation; do not fill the form. | Picking alone produces no Add, profile or launch. |

The heading, source attribution and digest labels are sound. Neither published versions nor package pins establish an installed version. Reading populates the list; picking fills editable fields; Add saves; launch starts the process. No planned step sends registry text to a pane.

F8 leaves no required network row or callable registry command in 033. Existing references describe planned or deferred work, and the architecture text explicitly says the fetch is absent. That deferral closes the missing-button issue.

**T058 and T060: NO-GO as written.** Before building their shared spec-048 commit, correct F7’s HTTP-version wording and evidence boundaries, and extend F9 to fix runner-version attribution throughout the refreshed row and scope Add’s “has not run” sentence to the Add operation. Update the corresponding contract/task/test wording together.

**T066: GO independently.** Its test should exercise the production spec/profile construction, then observe the launched argv, so recreating the desired values inside the test cannot conceal the existing defect.
```
