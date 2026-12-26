# Codex design review, round 1 (the only round), 2026-12-26

Read-only, `gpt-6.3-astra`, of `design.md` as first written. Verdict: **NO-GO**, with B kept as the preferred
direction. Line numbers below are that draft's. What was done, all in `design.md`; no second review was asked for:

- **P1.1 to P1.4, P2.1 to P2.8**: accepted and corrected. For P1.2 both proposed corrections were taken: the
  weaker sentence, and a check of every variable the agent would receive.
- **P3**: accepted and corrected.

The review as it was given:

---

# Design review — #916

Reviewed [design.md](specs/secrets-by-placeholder-916/design.md) against repository revision `8b5968e2`, the cited implementation, relevant launch paths and public protocol documentation.

**4 P1, 8 P2 and 5 P3 findings.** Option B remains my recommendation, subject to the corrections below.

## P1 — Exposure or false security claim

### 1. Option A promises more than Tervin provides

**Lines 19–24, 36, 80–85**

A profile's hand-written `env` takes precedence over `secrets_from_env`. Settings preserves those values on save. Furthermore, agent output containing a credential can reach the database, raw payloads and searchable history.

**Example.** A profile contains `env.EXAMPLE_TOKEN = "dummy-value"`. Saving an unrelated profile preserves that value. An agent printing it in a message can create another persisted copy.

See [profile.rs:259–275](crates/agent-runtime/src/profile.rs#L259), [store.rs:1645–1673](crates/block-engine/src/store.rs#L1645) and [SECURITY.md:789–798](SECURITY.md#L789).

**Smallest correction.** Say that `secrets_from_env` avoids writing its resolved value into profile configuration or launch arguments. Explicitly exclude hand-written environment entries and subsequent agent output. Remove the unconditional claim about files.

### 2. B's environment guarantee exceeds its checks

**Lines 102, 125–127, 192, 211–212, 242–243**

The document acknowledges duplicate values under other names but still promises that the value is absent from the agent's environment.

**Example.** Tervin inherits `OTHER_TOKEN=dummy-value`. The owner configures `EXAMPLE_TOKEN` and pastes that same value. Both name checks pass. The child inherits `OTHER_TOKEN`. A hand-written profile `env` entry can produce the same result.

[profile.rs:256–297](crates/agent-runtime/src/profile.rs#L256) and [runtime.rs:461–469](crates/agent-runtime/src/runtime.rs#L461) establish both paths.

**Smallest correction.** Reject conflicts with profile environment entries and named secrets. Change the interface claim to “Tervin passes a stand-in under this name. Other copies of the value may still be available.” Alternatively, require checking the complete effective child environment for matching values if retaining the stronger claim.

### 3. Containers do not establish that the value is out of reach

**Lines 137–139**

The absence of a full home-directory mount establishes considerably less than this sentence claims.

**Example.** The owner has configured an extra mount containing a credential file. The container reads it directly. Tervin even permits certain socket mounts with a warning about the access they grant.

See [isolation.rs:187–204](crates/agent-runtime/src/isolation.rs#L187) and [SECURITY.md:1135–1156](SECURITY.md#L1135).

**Smallest correction.** Say that containers can reduce access to other copies, subject to the worktree, extra mounts, image, sockets and daemon configuration. Remove “really out of reach.”

### 4. CA expiry is not a reliable end to trust

**Lines 164–175**

The warning about the power of an unconstrained CA private key is sound. The promised end of trust is incorrect.

**Example.** A surviving child loads the CA as a trust anchor. Its verifier does not check the root certificate's validity period. A previously issued, still-valid leaf certificate and its private key can remain usable after the CA certificate expires and Tervin drops its signing key.

[RFC 5280, sections 6.1 and 6.2](https://www.rfc-editor.org/rfc/rfc5280#section-6.1) excludes the trust anchor from the certification path and leaves additional anchor restrictions to implementations. [Rustls's TrustAnchor](https://docs.rs/rustls-pki-types/latest/rustls_pki_types/struct.TrustAnchor.html) illustrates the distinction.

**Smallest correction.** Bound leaf certificates as well as the CA certificate. Say that ending the Thread stops Tervin issuing certificates and serving connections. It cannot revoke trust already loaded by surviving processes. Retain the prohibition on installing system trust.

## P2 — Gaps that could lead to the wrong build or decision

| Lines | Finding and concrete sequence | Smallest correction |
|---|---|---|
| 94–95, 106–107, 131–133, 239 | **Revocation is underspecified.** Forget is pressed while a child holds a live connection. The listener or an accepted request still holds a copy of the value. Resuming the same Thread could also restore an old stand-in. | Revoke grants on Forget, replacement, failed launch, stop, exit and resume. Mint a fresh stand-in per launch. Check liveness immediately before dispatch and distinguish requests already sent. |
| 118–120, 220 | **The fixed-origin construction needs an explicit invariant.** A legal HTTP request target such as `//other.example/items` can pass a path-only check. Resolving it with `Url::join` changes the destination. The existing absolute-address test need not catch this. | Set path and query as components of the approved URL. Verify the resulting scheme, canonical host and port before inserting the credential. Test network-path references and ambiguous separators. [Rust URL documentation](https://docs.rs/url/latest/url/struct.Url.html#method.join) |
| 108–111, 179, 219 | **Redirect behaviour is overstated.** The upstream returns `Location: /next`. A following client sends another request to the same loopback listener with its stand-in. Tervin authenticates that request again. Conversely, a cross-origin redirect may lose the stand-in entirely. | Promise only that Tervin never follows redirects itself. Explain that each subsequent client request is independently authenticated. Test relative and cross-origin redirects with following enabled. [curl redirect behaviour](https://curl.se/docs/manpage.html#-L) |
| 118–119 | **The cited no-retry precedent is wrong.** `models.rs` disables redirects and proxies but leaves reqwest's retry policy intact. An HTTP/2 `REFUSED_STREAM` can cause another attempt. | Cite [scf.rs:821–826](crates/tervin-app/src/scf.rs#L821) or [registry.rs:180–185](crates/agent-runtime/src/acp/registry.rs#L180), and require `.retry(reqwest::retry::never())` explicitly. Compare [models.rs:233–236](crates/agent-runtime/src/models.rs#L233) with [reqwest 0.12.28's retry implementation](https://raw.githubusercontent.com/seanmonstar/reqwest/v0.12.28/src/retry.rs). |
| 122–127, 222, 247–248 | **The approval and launch boundaries are incomplete.** A Board preview captures its profile and environment. The profile subsequently changes, or the owner forgets the secret, before submission. A comparison performed only at preview cannot enforce the promised refusal. Other paths include resume and unattended launches. | Bind approval to the profile and canonical route. Revalidate at actual launch against the held grant and current configuration. Explicitly refuse unsupported launch paths. See [work.rs:9866](crates/tervin-app/src/work.rs#L9866), [work.rs:10691](crates/tervin-app/src/work.rs#L10691) and [commands.rs:9479](crates/tervin-app/src/commands.rs#L9479). |
| 143–151 | **C needs an explicit caller-to-grant binding.** With external control enabled, another admitted process can name `example`. Conversely, under default access rules, a managed agent outside a pane cannot ordinarily call a new verb. Rules alone resolve neither issue. | Specify the live Thread token, route grant, caller attribution, approval binding and refusal on audit failure, including revalidation after approval. Follow [ctl.rs:1489–1528](crates/tervin-app/src/ctl.rs#L1489) and [browse.rs:255–325](crates/tervin-app/src/ctl/browse.rs#L255). |
| 158–160, 177–186 | **D's interception and failure boundaries are incomplete.** An HTTP/2 request can name its destination through `:authority`. Checking `Host` alone is insufficient. A client using `NO_PROXY` can continue connecting after Tervin's proxy stops. A pinned client can refuse the handshake before sending anything. | Bind CONNECT destination, TLS server name, HTTP authority and approved upstream together. Require the correct route-specific stand-in before substitution. Describe failure separately for intercepted, bypassing and rejecting clients. [RFC 9113 §8.3.1](https://www.rfc-editor.org/rfc/rfc9113#section-8.3.1) |
| 205–230 | **The first-slice tests omit several defining restrictions.** An implementation accepting POST, forwarding a GET body, accepting compressed responses or returning 5 MiB could pass all ten listed tests. | Add negative tests for each restriction, including zero upstream requests on rejected inputs, exact size boundaries, duplicate authorization headers, trailers, bad framing, timeouts, disabled retries and proxy bypass. |

## P3 — Precision and completeness

- **Lines 27–29, 121.** SCF's `Desk` and `OnDesk` lack `Debug` and `Serialize`. The token itself is an ordinary `String`, including on the incoming IPC path. SCF also forgets it on server change. Describe the existing pattern accurately and require a dedicated secret wrapper for B. See [scf.rs:603–614](crates/tervin-app/src/scf.rs#L603) and [scf.rs:2241–2252](crates/tervin-app/src/scf.rs#L2241).
- **Lines 52, 168–175.** Trust variables have client-specific semantics. Node supports `--use-env-proxy` from 22.21.0 and also supports `NODE_USE_ENV_PROXY=1`. Its extra CA setting extends trust subject to client configuration. Go 1.27 can disable platform verification when certificate variables are set. Remove the universal claims about replacing trust stores and every Mac application trusting a Keychain entry. [Node CLI](https://nodejs.org/api/cli.html#--use-env-proxy) · [Go SystemCertPool](https://pkg.go.dev/crypto/x509#SystemCertPool)
- **Lines 61–73, 94–95.** Name the clipboard explicitly. Pasting creates an immediately relevant source of another copy, potentially including clipboard history and Universal Clipboard. The existing same-user caveat covers the general risk. [Apple NSPasteboard](https://developer.apple.com/documentation/appkit/nspasteboard/)
- **Lines 106–107, 110–112, 201–203.** A stand-in is usable wherever the listener is reachable, including through a relay. A fixed-address service might accept an unauthenticated request. Removing B also leaves configuration and audit metadata behind. Narrow all three absolutes.
- **Lines 128–129.** The repository requires a plan and adversarial Codex review **before modifying** protected surfaces. Reviewing only the built diff misses that requirement. A subsequent diff review is sensible too.

## First slice and owner decisions

The proposed first slice is a reasonable way to limit accidental credential disclosure. Its exact-echo filter is appropriately described as incomplete. I would additionally require that unexamined response metadata, including trailers, cannot be forwarded, and that response limits apply during reading.

Test 9 should exercise actual event, Block, audit and persistence paths and inspect returned errors directly. Searching files and captured logs alone does not establish that every named surface was exercised.

The owner's recommended answers fit together with these qualifications:

| Decision | Assessment |
|---|---|
| 1. B first | Agree, after the corrections above. |
| 2. Defer HTTPS interception | Agree. |
| 3. Memory and paste | Agree. Separate the lifetime of the pasted value from each launch's grant. |
| 4. Refuse duplicate names | Agree. Include profile conflicts and narrow the guarantee. |
| 5. GET and HEAD | Agree. Describe this as a method restriction, since the document correctly acknowledges side effects. |
| 6. No project-defined routes | Agree. Explicitly cover indirect profile selection and unattended launches. |
| 7. Defer model keys | Agree. A paid run tests compatibility, not the security boundary. |

The remaining core descriptions of environment inheritance, Docker forwarding, bridge networking, Claude container exclusion, Keychain policy and the preview guard are supported by the cited code, subject to the qualifications above.

This was a read-only review. I read no credential files or environment values, launched no agents and ran no tests. I checked public protocol and client documentation but did not reproduce the document's observed experiments or independently verify the cmux implementation.

**NO-GO** — retain B as the preferred direction, but correct the security claims and specify grant lifetime, destination enforcement and acceptance tests before implementation.