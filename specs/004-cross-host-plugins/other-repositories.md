# What is left in the other repositories

**2026-12-31: all of it is merged except orbit** (QuintinBotes/orbit#381). claude-stack has the check script and no workflow.
What follows is the state of 2026-12-26.

For the owner. Nothing here was changed in those repositories. Read on 2026-12-26 from each
one's local `origin/main`, exported to a temporary folder, with `claude` 2.1.358, `codex` 0.180.0
and `muse` 1.5.5. The edits below were applied to the exported copies, and then all six plugins
passed the check script at the end: `claude plugin validate --strict` exit 0, Muse `valid: true`
with no error, and an install on Codex from a local marketplace under a temporary `CODEX_HOME`.
No hook ran on any host, so whether each hook works there is not shown.

| Repository | Version | Claude `--strict` | Muse before | Muse after | Codex after | Left to do |
|---|---|---|---|---|---|---|
| orbit | 0.5.0 | 0 | invalid, `args` x2 | valid | installs | T005, T010 |
| claude-stack | 0.6.3 | 0 | valid | unchanged | installs | T010 (T006 is done there) |
| review-voice | 1.31.0 | 0 | valid | valid, 11 skills, 0 commands | installs, 11 skills, none migrated | T013, T010 |
| unknot | 0.5.1 | 0 | invalid, `args` x8 | valid | installs | T007, the check |
| claude-plugins (publish-guard) | 0.1.2 | 0 | invalid, `args` x2 | valid | installs | T008 |
| circuit-breaker | 0.2.0 | 0 | valid | unchanged | installs | T011 |

**No root `plugin.json` in any of them (T009).** The probe in [plan.md](plan.md) shows Muse drops
every hook of a package that has one, and orbit, claude-stack and review-voice all have hooks. So
no `mcp.json` either: it belongs to that manifest, and Muse reads unknot's MCP server today.

## orbit: `plugin/hooks/hooks.json` (T005)

Replace `"command": "node"` and its `"args"` line, twice:

```json
"command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/session-start.mjs\"",
"command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/guard.mjs\"",
```

`tests/integration/plugin/plugin.test.ts:432-441` asserts the exec form. Its two lines become:

```ts
const [, path = ''] = /^node "([^"]+)"$/.exec(h.command) ?? [];
const script = path.replace('${CLAUDE_PLUGIN_ROOT}', plugin);
```

in place of `expect(h.command).toBe('node')` and the `h.args` line, with the test renamed to say
shell form. The test change was not run.

## unknot: `hooks/hooks.json` (T007)

The same for its eight handlers, keeping each `timeout`, where `<Event>` is the event the handler
is under:

```json
"command": "node \"${CLAUDE_PLUGIN_ROOT}/bin/unknot-hook\" <Event>",
```

The second error of 2026-11-03, `invalid-plugin-package`, is gone: with the eight rewritten Muse
1.5.5 reads 20 skills, 8 hooks and 1 MCP server. No bisect of `agents/*.md` is needed.

## claude-plugins (T008)

`plugins/publish-guard/hooks/hooks.json`, both handlers:

```json
"command": "node \"${CLAUDE_PLUGIN_ROOT}/bin/publish-guard\" hook claude",
```

`.github/workflows/validate.yml`: add the check script as `scripts/hosts-check.sh` and, after "Claude
Code accepts the manifest", a step `run: bash scripts/hosts-check.sh plugins/publish-guard`. The
other entries live in their own repositories, whose own job checks them.

The README no longer names an orbit version, so there is nothing to change there. The pin itself is
in `.claude-plugin/marketplace.json`, `"ref": "v0.4.1"`, and orbit's latest tag is v0.5.0. Moving it
is a release decision; do it after orbit has tagged a version with the new hook file, or an install
from this marketplace stays invalid on Muse.

## claude-stack (T006)

Done there: `plugins/stack/hooks/hooks.json:8` has the quoted placeholder. Only T010 is left.

## review-voice (T013, T014)

Each of the ten `plugins/review-voice/commands/<name>.md` becomes
`plugins/review-voice/skills/<name>/SKILL.md`, and `commands/` goes:

1. Front matter: add `name: <name>` as the first line and `disable-model-invocation: true` as the
   last. Keep `description`, `argument-hint` and `allowed-tools`.
2. Replace `$ARGUMENTS` in `explain`, `feedback`, `policy`, `purge`, `review` (three places) and
   `sync` with "the arguments the person gave".
3. The failing check first, in the test suite:
   `every_command_is_a_skill_and_no_commands_directory_remains`.
4. Change the path in what reads the old one: about 30 files under `test/`
   (`grep -rl "commands/" test`), `.github/workflows/ci.yml:104` (delete that line; the next one
   already validates `skills`), and `.orbit/config.yaml:52` to `plugins/review-voice/skills/**`.

`skills/review-voice-policy` stays. The GitHub write keeps its two conditions. Not checked: that a
Claude session lists `/review-voice:review` once, which needs a session, and that the skills still
behave with the arguments as prose.

## The check, in every repository (T010, T011)

`scripts/hosts-check.sh`, the same file in each:

```bash
#!/usr/bin/env bash
# Usage: scripts/hosts-check.sh <plugin-dir>. What each host's own checker says of one plugin.
# A host that is not installed is named and skipped. Nothing outside a temporary home is written.
set -euo pipefail
dir=$(cd "$1" && pwd)
name=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).name' "$dir/.claude-plugin/plugin.json")
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

if command -v claude >/dev/null; then
  claude plugin validate --strict "$dir"
else echo "skipped: claude is not installed"; fi

if command -v muse >/dev/null; then
  export MUSE_NO_AUTO_UPDATE=1
  HOME="$tmp" muse plugins validate "$dir" --json >"$tmp/muse.json"
  node -e '
    const d = JSON.parse(require("fs").readFileSync(process.argv[1]));
    const errors = d.diagnostics.filter((x) => x.severity === "error");
    for (const x of d.diagnostics) console.log(`muse ${x.severity} ${x.code}: ${x.message}`);
    if (!d.valid || errors.length) process.exit(1);' "$tmp/muse.json"
else echo "skipped: muse is not installed"; fi

if command -v codex >/dev/null; then
  export CODEX_HOME="$tmp/codex"
  mkdir -p "$CODEX_HOME" "$tmp/market/.claude-plugin" "$tmp/market/plugins"
  cp -R "$dir" "$tmp/market/plugins/$name"
  printf '{"name":"local-check","owner":{"name":"ci"},"plugins":[{"name":"%s","source":"./plugins/%s","description":"ci"}]}' \
    "$name" "$name" >"$tmp/market/.claude-plugin/marketplace.json"
  codex plugin marketplace add "$tmp/market"
  codex plugin add "$name@local-check"
  codex plugin list --marketplace local-check --json >"$tmp/codex.json"
  node -e '
    const d = JSON.parse(require("fs").readFileSync(process.argv[1]));
    if (!d.installed.some((p) => p.name === process.argv[2] && p.installed)) process.exit(1);' "$tmp/codex.json" "$name"
else echo "skipped: codex is not installed"; fi
echo "ok: $name"
```

It takes the marketplace entry it needs with it, because orbit has no marketplace of its own.

`.github/workflows/hosts.yml`, with `<dir>` as `plugin` (orbit), `plugins/stack` (claude-stack),
`plugins/review-voice` (review-voice) and `.` (unknot, circuit-breaker). Pin the two actions by
commit, as the other workflows do:

```yaml
name: Hosts
on:
  push:
    branches: [main]
  pull_request:
permissions: {}
jobs:
  hosts:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: actions/setup-node@v7
        with:
          node-version: '22'
      - run: npm install -g @anthropic-ai/claude-code @openai/codex
      - run: bash scripts/hosts-check.sh <dir>
```

The workflow itself was not run. Muse has no install step here, so on a runner its half prints
"skipped: muse is not installed"; run the script once on a machine that has Muse before a release.
Muse's warnings are printed and accepted: display-only manifest fields, `allowed-tools` that waits
for review or cannot be represented, and the agent keys it does not enforce.
