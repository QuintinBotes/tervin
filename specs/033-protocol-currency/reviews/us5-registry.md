# Review brief: the ACP registry read (spec 033 T053, gating T058 and T060)

**Status: owed.** Written 2026-11-15 by the session that landed the parse (T054, T055); corrected
2026-11-16 against `e5e12e4`. Brief: `docs/superpowers/plans/2026-11-16-033-review-brief-registry.txt`;
the coordinating session runs it. Nothing below is built.

## What is asked of the reviewer

Say where the plan below falls short. A finding is material when it shows a way for this read to send something
the user did not attach, to reach a host the user did not see named, to be triggered without the
button, to put registry text into a profile, a command line or a pane without a person's action,
or to make a registry entry read as something Tervin observed.

## What already landed, and is not under review

`crates/agent-runtime/src/acp/registry.rs`: `parse_index(&str) -> Result<RegistryIndex, String>`
and its types. Pure: no I/O, no network, no file. Fixture `crates/agent-runtime/tests/fixtures/
acp_registry_2026-11-15.json` (research R14). Four unit tests.

## The plan

1. **The fetch** (T058), in the same file:
   - `pub const REGISTRY_URL: &str = "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json";`
   - `pub async fn read_index() -> Result<RegistryRead, ReadError>` using the crate's existing
     `reqwest` 0.12: one `GET`, no body, no credentials, no cookie store (the crate is built without
     reqwest's `cookies` feature, `crates/agent-runtime/Cargo.toml:37`), redirects limited to the
     same host (set explicitly: reqwest's default policy follows up to ten, to any host), a timeout of 10 s (one small JSON file from a CDN; the user is waiting on a
     button), and a response cap (the 2026-11-15 index is 76,130 bytes; a cap of 4 MiB refuses a
     runaway body without refusing a registry fifty times larger). `RegistryRead { url, read_at,
     index }`.
   - Errors split as the contract says: unreachable (with the transport's reason) and unreadable
     (with the parse error).
   - `read_index()` calls a private `read_index_from(url)` with `REGISTRY_URL`; the module's tests
     call it with a loopback address of a hand-written server, and nothing else names it.
2. **The enumeration**, same commit: a tenth `Site` in `OUTBOUND`
   (`crates/tervin-app/tests/nothing_leaves_this_machine.rs`), `path:
   "crates/agent-runtime/src/acp/registry.rs"`, `constructs: &["reqwest"]`, reaches "the ACP
   project's registry index at `REGISTRY_URL`, on the Settings button and never otherwise",
   carries "nothing: a bare `GET` with no body, no token and no cookie". The tree holds **nine**
   sites today, not the six the spec counted, and `NUMERAL` stops at "Nine", so the test's array
   gains "Ten" and `SECURITY.md`'s section reads "Ten, as of this writing" with the row added.
3. **The IPC** (T060), per `contracts/ipc-acp-registry-read.md`: `acp_registry_read()` takes no
   argument, so the webview cannot choose the URL; writes nothing; registered in
   `generate_handler!` with `acpRegistryRead` in `ui/src/lib/api.ts` in the same commit
   (`ipc.registered.test.ts`). The caller is the picker of T061, which waits for spec 048.

## Questions the reviewer should answer

- Does a `GET` to a CDN carry anything identifying beyond what any HTTPS client sends? reqwest
  0.12.28's default client sends `Accept: */*` and no `User-Agent` (`src/async_impl/client.rs:286`
  in its registry source; corrected 2026-11-16, this said the default named reqwest). Should the
  read send Tervin's name, or nothing? The Cloudflare `__cf_bm` cookie the CDN sets (seen in the
  2026-11-15 response headers) has nowhere to be kept, since no cookie store is compiled in.
- Is a same-host redirect limit enough, or should the read refuse any redirect?
- The registry is "curated" with no signature (spec Context). A picked `npx` entry fills a command
  line that downloads a package when it first runs. Is "fills the form, adds nothing, says it
  downloads" sufficient consent, given the person then presses Add?
- `env` maps in entries (the 2026-11-15 index has several, for example `MUSE_EXPERIMENTAL_ACP`) are
  shown and never applied. Should the picker refuse to fill the form at all for an entry whose
  `env` is non-empty?
- A `binary` entry's `sha256` is optional in the index. With none, the picker shows the archive and
  says no digest was published. Enough?

## What would not be observed

The live fetch would be tested against a hand-written local HTTP server, per the testing standard;
the real CDN is reached only by a person pressing the button. No entry's agent is run by any of this.
