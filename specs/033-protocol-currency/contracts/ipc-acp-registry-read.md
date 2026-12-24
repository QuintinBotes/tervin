# Contract: IPC `acp_registry_read` (US5, with review round 2's corrections)

`#[tauri::command] pub async fn acp_registry_read() -> Result<RegistryRead>` in `crates/tervin-app/src/commands.rs`,
registered in `generate_handler!` (`crates/tervin-app/src/lib.rs:1137`), with the caller
`api.acpRegistryRead = () => invoke<RegistryRead>("acp_registry_read")` in `ui/src/lib/api.ts`. It landed in one commit
with the read (T058) and the button (T061, spec 048); `reviews/us5-registry.md` F8 says why.

- Takes no arguments: the URL is the constant `REGISTRY_URL` in `crates/agent-runtime/src/acp/registry.rs`, so the webview
  cannot point the request elsewhere.
- One `GET` from a client of its own: no proxy, no redirect, no retry, no body, no cookie, and a generic
  `User-Agent: acp-client` that names neither Tervin nor this machine. Only status
  `200` is a read; anything else, a `3xx` included, is a failed one (F1, F2).
- One 10-second deadline over the whole read, and a 4 MiB cap enforced while the body streams (F3).
- Returns `RegistryRead { url, read_at, platform, version, entries, unreadable }`. `platform` is this machine in the
  registry's spelling and is never sent; `unreadable` counts members of `agents` left out:
  not an object, over 16 KiB, or with more than eight distributions. An index of more
  than 1,000 agents is `registry_unreadable`.
- Writes nothing: no `kv`, no profile, no file, no cache, no log line carrying the body (F4).
- Errors: `CommandError::new("registry_unreachable", <reason>)`, the status included when one arrived, or
  `("registry_unreadable", <parse error>)`; the picker shows the sentence and Add by command line keeps working.
- Its one caller in the window is the button "Read the ACP registry from cdn.agentclientprotocol.com". The host cannot tell
  that press from another call by the window; the boundary is the window's own code, held by
  `nothing_is_read_until_the_button_is_pressed` (T057), not by the host (F6).
