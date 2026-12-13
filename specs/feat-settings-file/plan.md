# feat-settings-file (#333): plan

Protected surface touched: the IPC command surface in `tervin-app`. `settings_set` gains a
side effect for four rows (the change is written into `settings.toml`, under a lock the reload takes);
`config://reloaded` gains a `settings` file. No new command, no new refusal, no schema change.

- `crates/tervin-app/src/settings_file.rs`: reads `config_dir()/settings.toml` into the `kv`
  rows `appearance`, `keybindings` and `disclosureLevel` only. Every
  field is typed and bounded; any unreadable line, unknown key or kept-out key applies nothing
  and is named with its line. Kept out (safety): rules, Touch ID, Bridge, consent, network,
  providers, MCP, agents' permissions, isolation, triggers, `appearance.clipboardWrites`,
  `appearance.pasteHistory`, `appearance.restoreSession`, notifications, the `agent.approve` and `agent.mode` chords.
- At launch (`AppState::with_terminals`) the file is applied before the window reads the rows;
  a missing file is written whole from the store (allowed fields only).
- `config_watch` polls it with the other three files; an applied change emits
  `config://reloaded { file: "settings", applied: true }` and the window re-runs `loadAppearance`.
- Window to file: after `settings_set` stores a row, the changed
  allowed fields are written in place with `toml_edit` (comments and order kept) through
  `paths::write_private` (a dotfiles link stays a link). A file that does not parse is not
  rewritten.
