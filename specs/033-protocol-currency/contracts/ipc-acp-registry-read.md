# Contract: IPC `acp_registry_read` (planned, US5; behind an adversarial review)

`#[tauri::command] pub async fn acp_registry_read() -> Result<RegistryRead>` in `crates/tervin-app/src/commands.rs`,
registered in `generate_handler!` (`crates/tervin-app/src/lib.rs:1077`), with the caller
`api.acpRegistryRead = () => invoke<RegistryRead>("acp_registry_read")` in `ui/src/lib/api.ts`.

- Takes no arguments: the URL is the constant `REGISTRY_URL` in `crates/agent-runtime/src/acp/registry.rs`, so the webview
  cannot point the request elsewhere.
- One `GET`, no body, no credentials, no cookies; timeout bounded and commented.
- Writes nothing: no `kv`, no profile, no file.
- Errors: `CommandError::new("registry_unreachable", <reason>)` or `("registry_unreadable", <parse error>)`; the picker shows
  the sentence and Add by command line keeps working.
- Called only from the button "Read the ACP registry from cdn.agentclientprotocol.com".
