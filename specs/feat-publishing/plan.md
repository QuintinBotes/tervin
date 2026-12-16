# feat-publishing: Publishing class and the publish-guard scan

Issues #144 (spec 043 T020, T021) and #121 (spec 026 T008 to T011). Protected surfaces: the
rules engine's classifier, and the arbiter and `evaluate_action` in `tervin-app`.

## 1. Classifier (`crates/rules-engine`)

- `gh`: the write verbs ask at High with `[Publishing, Network]`: `pr create|comment|review|edit|reopen|ready`,
  `issue create|comment|edit|close|reopen|develop|delete`, `repo create|edit|rename|archive`,
  `gist create|edit|delete`, `label create|edit|delete`. The existing `github.change` findings
  (`pr merge|close`, `release delete`, `repo delete`, `api` writes) keep their levels and gain
  `Publishing`. `release` stays with `publishing.release`. Reads (`view`, `list`, `checks`, `diff`,
  `status`, `checkout`, `api` GET) stay Low.
- `git push`: a `git.push` finding, High, `[Publishing, Network]`, on every push that is not a dry
  run. A push was already High (D38), so no level changes; the finding is under the Git push
  switch's `git.push` check, so the switch still lets a push through.
- A GitHub MCP tool (`mcp__*github*`, case-insensitive), as rendered by the arbiter, is
  publishing at High unless its tool name starts `get_`, `list_`, `search_` or `read_`.
- Everyday lines that rise, as the spec requires: `gh pr create --fill`, `gh pr comment 5 --body hi`,
  `gh pr review 5 --approve`, `gh issue create -t a -b b`, `gh pr edit 5 --add-label merge`
  (`282/everyday.tsv`, 0 to 2). 054's reviewed list changes only in its rule column: 83 push lines
  now lead with `git.push`; no level changes.

## 2. The scan (`crates/tervin-app/src/publish_guard.rs`)

Owner, 2026-12-10 (026 D5): scan at commit and at push.

- Runs when any of the classifier's readings finds `Publishing` on the line or a `git commit`
  (`rules_engine::publishes_or_commits`, after review finding 2 and 3); a GitHub MCP write is
  scanned with its own name and input. Text that only mentions
  `git push` is never scanned (`grep 'git push'` has no finding).
- `node <publish-guard> hook claude`, both resolved through `tervin_core::binaries` from PATH
  (the plugin's README links `publish-guard` there), stdin the PreToolUse JSON
  `{hook_event_name, tool_name, tool_input, cwd}`; a shell line is sent as `Bash`.
  `PUBLISH_GUARD_HOOK_BUDGET_MS` is set to the remaining hold so the plugin stops and denies itself;
  Tervin kills it one second later as a backstop.
- stdout decides: `permissionDecision: deny` refuses with the plugin's reason (it never holds the
  term); `systemMessage` (no config) and nothing leave the decision to the rules; anything else,
  a kill at the budget, or a hold with under a second left refuses with "Push from a terminal
  instead, where the git hooks have no time limit." publish-guard not installed: nothing is
  scanned, the rules decide, nothing claims a scan.
- Callers: the arbiter before `evaluate_waiting` (so no sheet opens), budget the hold that is
  left or 90 s; `evaluate_action_on` before the rules, local host only, budget 90 s. A refusal is
  `Decision::Deny`, and its `decided` audit row has `authority = "publish-guard <version>"`.
  `tervin ctl` is not a caller in this change.

## Not in this change

The approval sheet's publish-guard row (026 T013, UI), the Settings install path row, `tervin ctl`.
