# Spec 033 design review: registry, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-033-review-brief-registry.txt` (codex-cli 0.169.0; 128,800 tokens) against 217de553 on wave-3-protocol-currency-2. The final answer is recorded below unedited, except one example proxy URL whose password is written `<password>` so the secret scanner passes.

```

Read-only review completed against the repository and cached dependency sources. No network calls or tests were run; no files were changed. The parser is outside this review.

1. **P1 — Default proxy handling can send credentials and take tests off-machine.**  
   Location: [plan:25](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us5-registry.md:25), “no credentials,” and [plan:33](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us5-registry.md:33), loopback tests.

   Concrete input: `HTTPS_PROXY=http://alice:<password>@proxy.example:3128`, with no matching `NO_PROXY`, followed by the Settings press. Reqwest’s default client reads that configuration and sends the proxy a CONNECT request containing `Proxy-Authorization: Basic …`. The username and password come from this machine’s environment.

   Separately, `ALL_PROXY=http://proxy.example:3128` with an empty `NO_PROXY` makes a test’s `read_index_from("http://127.0.0.1:…")` contact that external proxy without a Settings press. Whether the proxy can forward the request is immaterial: bytes already left.

   This follows reqwest 0.12.28’s `async_impl/client.rs:419`, `proxy.rs:515`, and `connect.rs:855–858`. Disabling default Cargo features does **not** disable environment proxies.

   **Required change:** specify a dedicated client with `.no_proxy()` for this read, including the loopback helper. Do not reuse the local-model client.

2. **P2 — “One GET” is contradicted by both redirects and default retries.**  
   Location: [plan:25](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us5-registry.md:25).

   Concrete CDN response:
   ```http
   HTTP/1.1 302 Found
   Location: http://cdn.agentclientprotocol.com:8080/another-route
   ```
   A hostname-only policy permits the second GET despite the changed scheme, port and path. An HTTPS same-host redirect also causes reqwest to add a `Referer` containing the previous URL. Even a same-origin policy would still contradict the promised single index request.

   Independently, with HTTP/2 enabled, a server’s `RST_STREAM(REFUSED_STREAM)` can cause reqwest’s default policy to resend the GET, up to two retries. See cached reqwest `retry.rs:192` and `retry.rs:306`.

   **Required change:** refuse every redirect, explicitly disable reqwest retries, and treat redirects as read failures. Use `.redirect(reqwest::redirect::Policy::none())` and `.retry(reqwest::retry::never())`. Check status explicitly: `error_for_status()` alone does not reject 3xx.

3. **P2 — The proposed OUTBOUND wording overstates both the payload and the enforced trigger.**  
   Location: [plan:38](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us5-registry.md:38), “on the Settings button and never otherwise” / “carries nothing.”

   Concrete call sequence: window code invokes `acp_registry_read` directly, without dispatching the button’s click handler. The command described at [contract:3](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/contracts/ipc-acp-registry-read.md:3) proceeds identically. It receives no evidence of a button press.

   This is a **window-code invariant**, not something the host can enforce with this signature. That boundary is reasonable for this owner-operated application; it does not require a second native confirmation. But the documents must identify it accurately.

   “Nothing” should mean **no application payload**, not no transmitted information. Even the intended request carries a fixed destination, path and headers, and exposes ordinary connection metadata.

   The OUTBOUND scan checks file/construct membership and nonempty descriptions at [nothing_leaves_this_machine.rs:635](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/tests/nothing_leaves_this_machine.rs:635). The SECURITY check at [:672](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/tests/nothing_leaves_this_machine.rs:672) checks the count and listed paths. Neither proves button-only invocation or registry request contents.

   **Required change:** describe the actual IPC boundary, intended UI caller, transmitted metadata, and which separate behavioral tests hold those claims.

4. **P2 — US5 gives `uvx` entries an npm-specific command and explanation.**  
   Location: [spec.md:199](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/spec.md:199).

   Concrete entry: the fixture’s [Minion Code entry](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/tests/fixtures/acp_registry_2026-11-15.json:1366) publishes `uvx`, package `minion-code@0.1.44`, args `["acp"]`. The written acceptance scenario covers it with `npx -y <package> <args>` and “downloads … from npm.” Following that sentence selects a different package ecosystem from the published distribution.

   **Required change:** define runner-specific command construction and copy. An `uvx` pick must remain `uvx`; do not describe its source as npm or promise a source that the runner’s configuration can change.

5. **P2 — Reusing Add currently presents the runner’s version as the agent’s version.**  
   Locations: [agents.tsx:1101](/Users/quintinbotes/Projects/tervin-protocol/ui/src/surfaces/settings/agents.tsx:1101), [commands.rs:3682](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3682), [acp/mod.rs:669](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:669).

   Concrete sequence: pick fixture Gemini, add `npx -y @google/gemini-cli@0.68.0 --acp`, on a machine where `npx --version` prints `11.0.0`. Discovery runs **only** `npx --version`, without the package arguments. The form then says `Added Gemini CLI (11.0.0).` Gemini was never run or version-checked.

   **Required change:** record in the picker integration plan that runner availability/version is not an agent observation. Do not display that value as the selected agent’s version or verification.

6. **P2 — “Tervin has run none of these” becomes false after ordinary use.**  
   Location: [spec.md:198](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/spec.md:198), also T057.

   Concrete sequence: add and run a listed agent, then press Read again while the registry still lists it. The prescribed heading still says Tervin has run none of them.

   **Required change:** scope the statement to this operation: for example, “Published by the ACP project. Reading this list does not run or verify its entries.” Keep actual session observations separate from published registry fields.

7. **P3 — The filled command’s arguments are duplicated on an immediate launch.**  
   Locations: [commands.rs:3640](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3640), [:3662](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3662), [:4927](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:4927), and [acp/mod.rs:288](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:288).

   Concrete sequence: add the Gemini command above and launch it in the same app session. Add stores the arguments in both the runtime spec and profile. Launch copies the profile arguments and appends the spec arguments, producing:
   ```text
   npx -y @google/gemini-cli@0.68.0 --acp -y @google/gemini-cli@0.68.0 --acp
   ```

   This is an existing integration defect the new picker inherits. Resolve it before shipping the picker. Also preserve argument boundaries: the current form’s whitespace split at [agents.tsx:1091](/Users/quintinbotes/Projects/tervin-protocol/ui/src/surfaces/settings/agents.tsx:1091) cannot faithfully round-trip registry arguments containing spaces.

The remaining answers and design decisions are:

- **Paths to the read:** currently none—the function and command do not exist. As planned, the production path is button → `api.acpRegistryRead()` → registered `acp_registry_read()` → `read_index()` → private `read_index_from(REGISTRY_URL)`. Any permitted window caller can invoke that IPC directly. Tests call the private helper with loopback URLs, **not** public `read_index()`. Fixture parsing, `known_acp_agents`, runtime discovery, launches, startup and merely importing the module have no planned registry-read path. Keep that separation explicit and test opening/mounting Settings without pressing Read.

- **Exact intended request:** after disabling proxies, redirects and retries, HTTP/1.1 sends the following semantic request; header order/case is not significant:
  ```http
  GET /registry/v1/latest/registry.json HTTP/1.1
  Host: cdn.agentclientprotocol.com
  Accept: */*

  ```
  No body and no `Content-Length` are added for this empty GET. With negotiated HTTP/2, there is no textual request line: the corresponding pseudoheaders are `:method GET`, `:scheme https`, `:authority cdn.agentclientprotocol.com`, and `:path /registry/v1/latest/registry.json`, plus `accept: */*`.

  With the declared features, reqwest adds no `Accept-Encoding`, `Content-Type`, `User-Agent`, cookie, origin, language, application identifier or initial `Referer`. The `json` feature does not add JSON headers by itself. **Choose no User-Agent**; neither Tervin’s name nor version is needed.

  TLS SNI names `cdn.agentclientprotocol.com`; ALPN offers `h2` and `http/1.1`. The OS resolver receives that hostname and may perform A/AAAA resolution, use cached answers, and follow DNS aliases. The precise DNS packets depend on OS/resolver configuration. The CDN sees the connection’s source address, timing and ordinary TLS/HTTP characteristics. “No identifiers” must mean no **application identifiers**, not anonymity from ordinary transport metadata.

  Without finding 1’s fix, an HTTP proxy sees `CONNECT cdn.agentclientprotocol.com:443 HTTP/1.1`, its `Host` header and any configured proxy authorization. It sees connection metadata and the tunnel’s TLS handshake, but not the encrypted GET path or headers without terminating TLS. An HTTPS proxy adds an outer TLS connection to the proxy. Target DNS resolution can occur at the proxy.

  The fixed direct request contains no user, machine, install or application-session ID, Tervin version, project path, filename, repository, prompt or agent name. **That unconditional claim does not hold for the plan’s default proxy behavior.**

- **Response-driven requests and icons:** reqwest does not render the JSON or follow its `icon`, archive, repository, website or license fields. Redirects and protocol retries are the exceptions identified above. Specify that these fields remain inert text. **Do not draw registry-hosted icons**: the existing CSP blocks them, and fetching them through Rust would introduce additional outbound requests. Use a bundled glyph and keep the CSP unchanged.

- **Bounds and writes:** 10 seconds and 4 MiB are reasonable for this operation. Specify a **total request/body deadline**, not a timeout that resets after each chunk. Enforce the cap while streaming, including bodies without `Content-Length`; checking after `.bytes()` or `.text()` is too late to bound collection. Refuse oversized advertised lengths early, discard partial results on failure, and drop the response rather than draining it. No durable artifact is needed. The read should write no kv, profile, file, persistent cache, response body or body-bearing debug log. `read_at` is local result metadata, not an outbound header.

- **Package consent:** pick → visible editable form → explicit Add is sufficient for saving the profile, provided the explanation says the command can **download and execute third-party code with the user’s privileges when launched**. Add currently discovers the runner with `--version`; it does not execute the selected package. Keeping visible `-y` is defensible for an ACP process whose stdin carries protocol messages, provided the text explicitly says npm’s install confirmation is suppressed. It must not become a hidden installation on picking or adding.

- **Environment and digests:** keep showing nonempty `env` maps, but decline automatic filling for an unsupported environment-bearing distribution. The current form cannot reproduce that published configuration; offer manual configuration with an explicit explanation. For binary entries, showing the archive and “the registry published no SHA-256 digest” is sufficient because Tervin downloads and installs nothing. A published digest is registry data, not a verification Tervin performed.

- **Registry text:** reading must populate only the registry display. A separate pick fills editable fields; Add alone saves a profile; launch alone starts it. Nothing goes to a pane. Render published strings as text, retain visible attribution, and never derive observed capability or protocol status from them.

**NO-GO for starting T058 and its OUTBOUND row, and T060, as written.**

Before starting, amend the plan and contract to require the dedicated proxy-free client, no redirects, no retries, explicit status handling, streaming cap and total deadline, inert URLs/icons, and no persistence/body logging. Rewrite OUTBOUND/SECURITY/FR-010 as “no application payload” with the actual protocol metadata and window-controlled trigger boundary; distinguish static enumeration checks from behavioral evidence.

Record findings 4–7 and the package-consent/environment decisions in the deferred T057/T061 plan now. Their implementation can remain deferred; they must no longer be treated as already-correct consequences of filling the existing Add form.
```
