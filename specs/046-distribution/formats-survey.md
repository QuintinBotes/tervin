# Local formats survey

This is a source inventory, not a stability declaration. Paths are relative to
`tervin_core::paths::config_dir()` or `data_dir()` where indicated. On macOS those
roots normally coincide. The last column describes what the reader does if it
encounters a shape it does not understand. Except where a version check is named,
it does not distinguish a newer file from malformed input. Older binaries were not
run against these formats.

| Format | Reader | Versioning | What an earlier reader does |
| --- | --- | --- | --- |
| Workspace SQLite | `block_engine::store::Store::open`, data `workspace.sqlite3` | SQLite `user_version` | A build with the version check refuses a later stamp before configuring SQLite; since spec 046 T011 it reads the file's header through an immutable connection and the WAL's committed frames from their bytes, so the refusal leaves every byte as it was. Pre-stamp builds have no such check. |
| Board SQLite | `tervin_work::store::Store::open`, data `board.sqlite3` | SQLite `user_version` | Refuses a later stamp, as the workspace does. An unsupported enum in a row at a recognised stamp fails that row's read; the board's list names the row and draws the rest (T014). |
| SQLite sidecars | SQLite at the two store paths, `-wal` and `-shm` | SQLite's own format | SQLite handles these as part of the database, not as independently openable Tervin files. |
| Pre-step copies | Nothing in Tervin; the person, by hand. Data `<store>.before-v<N>`, beside each store | SQLite `user_version`, the stamp before step N | Not read. One per store, `0600`, replaced by the next step's (FR-009). |
| Agent profiles | `agent_runtime::profile::ProfileConfig::read`, config `agents.toml` | Unversioned TOML | Unknown fields in a strict profile shape or unknown enum values can fail the parse. Reload keeps the last good configuration. |
| Terminal profiles | `session_manager::terminal_profile::TerminalProfileConfig::read`, config `terminals.toml` | Unversioned TOML | Serde reads the fields it knows. An invalid shape fails parsing and reload keeps the last good configuration. |
| ACP MCP configuration | `agent_runtime::mcp::McpConfig::read`, config `mcp.json` | Unversioned `mcpServers` JSON | Unknown fields are ignored. An entry without the known stdio shape fails parsing. |
| Isolation defaults | `tervin-app/src/isolation_defaults.rs`, config `isolation.toml` | Unversioned TOML | Missing optional fields default. Unknown enum values or incompatible types fail decoding. |
| Container records | `agent_runtime::isolation::read_records`, config `containers/<task>.<thread>.toml` | Unversioned TOML | Additive fields can be ignored. An unreadable record is reported as such, not used as an identity. |
| Imported terminal themes | `tervin-app/src/commands.rs` theme import/listing, config `themes/*.json` | Unversioned JSON | Accepts known palette shapes and reports incompatible files. |
| Generated shell scripts | Shell integration sources config `shell/tervin.{zsh,bash,fish,ps1}` | Unversioned generated scripts | Launch writes the scripts bundled with that build. No forward-compatibility check is made by the shell. |
| Saved session | `ui/src/lib/session.ts` via `Store::load_workspace`, `workspaces` row `last-session` | JSON `SESSION_VERSION` | A newer version is rejected by `parseSnapshot`, so it is not restored. |
| Saved local layouts | `ui/src/lib/layouts.ts` via `Store::load_workspace`, `workspaces` rows prefixed `layout:` | JSON `SESSION_VERSION` | The layout parser rejects a higher version or invalid pane tree. |
| Saved pane scrollback | `Store` pane-scrollback reads, keyed by saved pane id | Raw bytes in SQLite | There is no separate payload gate. The terminal interprets the bytes it understands. |
| Workspace scalar settings | `tervin-app` state, commands, ctl, hotkey, macos, and MCP server read `shell_injection`, `history.retention_days`, `last_project_root`, `ctl.enabled`, `hotkey.summon`, `hotkey.quick`, `power.keep_awake`, `security.touch_id_high_risk`, `completion.help_parsing` and `mcp.server_enabled`. The UI reads `disclosureLevel`, `listColumnWidth`, `inspectorOpen`, `railExpanded`, `terminalThreadsOpen`, `terminalDockOpen` and `plan.view.<thread>`. The host also reads `disclosure.prompt_text`, `disclosure.agent_messages` and `disclosure.plan_document`. | Unversioned `kv` strings | Unknown keys are not read. Known keys use their own parser or default. Literal opt-ins only recognise their own value. |
| Workspace JSON settings | `ui/src/lib/store.ts` reads `appearance`, `customThemes`, `keybindings`, `keybindings.custom`, `clipboardAllowedHosts` and `workflowRuns`. `tervin-app` state reads `notifications.enabled` and `triggers.global`; MCP status uses `protocol.seen.tervin-mcp`. | Unversioned JSON in `kv`; shapes differ by key | Readers validate their own shape. Unrecognised fields can be ignored, and incompatible values can fall back or raise a read error. |
| Saved connection profiles | `tervin-app/src/connection_profiles.rs`, `kv` key `connectionProfiles` | Unversioned JSON list with typed entries | Skips and retains individual unrecognised entries on write. Invalid JSON is an error. |
| Project workspace consent | `tervin-app/src/state.rs`, `kv` prefixes `workspace_dir.consent:` and `workspace_dir.consent_bytes:` | Unversioned JSON keyed by project; digests bind the file bytes | Unknown keys are not read. Unreadable consent or a different digest does not grant consent. |
| Block output spill | `block_engine::store`, data `blocks/<block-id>.raw` | Raw terminal bytes | Read by path from the Block row, with no format negotiation. |
| Tervin-managed worktrees | Git, via `git-service` and the app, data `worktrees/` | Git's format, not a Tervin format stamp | Git reads its own checkout and metadata. Tervin's associations are separately stored in SQLite. |
| Daemon socket | `terminal_core::daemon::protocol`, runtime `daemon.sock` | Versioned framed protocol | Refuses a mismatched daemon protocol instead of trying to attach. |
| Control and hook sockets | `tervin-app/src/ctl.rs` and `agent-runtime/src/claude/hooks.rs`, runtime `ctl.sock` and `h-*.sock` | Internal request/response shapes | Unknown requests may be refused or fail decoding. Not reusable database files. |
| Generated Claude hook configuration | Claude Code reads runtime `hooks-<thread>.json` written by the adapter | Claude settings JSON; no Tervin stamp | A session gets a generated file. There is no Tervin forward-reader for it. |
| Daemon log | Daemon log writer and troubleshooting tools, data `run/daemon.log` | Unversioned text | No structured Tervin reader or upgrade. |
| Renderer recovery markers | `ui/src/lib/renderer.ts`, webview local storage `tervin.renderer.*` | Unversioned strings | Ignores unknown renderer values and uses recognised crash/fallback markers. |
| Project workflows | `block_engine::workflow::parse`, `.tervin/workflows/*.yaml` or `*.yml` | Unversioned Warp-compatible YAML | Names unsupported keys and refuses malformed workflows. |
| Project notebooks | `block_engine::notebook::parse`, `.tervin/notebooks/*.md` | Unversioned Markdown with Tervin extensions | Retains text it does not act on. |
| Project saved commands | `block_engine::workspace_dir` and `saved`, `.tervin/commands.toml` | Unversioned TOML | Parses known command shapes and reports malformed members. |
| Project layouts | `block_engine::workspace_dir` for file admission, `ui/src/lib/layouts.ts` for JSON, `.tervin/layouts/*.json` | JSON `SESSION_VERSION` | The layout parser rejects a higher version rather than opening it. |
| Project triggers | `block_engine::workspace_dir` and `trigger`, `.tervin/triggers.toml` | Unversioned TOML | Invalid or unsupported trigger shapes fail parsing or validation. |
| Project sidecars | `block_engine::sidecar_file::parse` via `workspace_dir`, `.tervin/sidecars.toml` | Unversioned TOML | Refuses unknown fields, duplicate names, control characters and a `cwd` outside the project, naming the row. |
| Extensions | `block_engine::extension::read`, `data_dir()/extensions/<id>/`: `extension.toml` with palettes, workflows and saved commands | `api = 0` in the manifest | Refused whole and named: another `api`, an unknown key or a file that does not parse is listed as not in use, and nothing of it is offered |
| Extension catalogues | `tervin_app::extension_catalogue`: `index.json` and `index.json.sig` in a public Git repository, and the KV rows `extension.catalogue:<address>` and `extension.revoked:<sha256>` | `format = 0` in the index | Refused whole and named: another `format`, an entry that cannot be used, a lower number or a signature by another key. A field it does not know is ignored. |
| Project Dockerfile | `block_engine::workspace_dir::read_dockerfile`, `.tervin/Dockerfile` | Dockerfile syntax, no Tervin stamp | Tervin reads and hashes bytes. The container builder decides which syntax it understands. |
| Project specs | `block_engine::spec_file`, `.tervin/specs/<slug>.md` | Unversioned Markdown with frontmatter | Retains unclassified text and reports parsing problems rather than inventing fields. |

`.tervin/routing.toml` is mentioned by the CLI but not read by `route_cli.rs`.
The launch prompt names a possible `.tervin/memory/<project>.md` for the agent.
Tervin does not parse that file as an application format.
