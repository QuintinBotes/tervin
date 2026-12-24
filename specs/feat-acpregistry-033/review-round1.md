# Correctness review — ACP registry picker

Reviewed the working tree against `origin/v3-p4-models`, including all three untracked files, the design, round 2 findings, and build plan. Read-only review. I did not run the test suites, contact the registry, or launch any agent.

**I found seven P2 findings and five P3 findings. No P1.**

## P2 — Correctness blockers

### 1. The published package can resolve to a different program

**Introduced** — `crates/agent-runtime/src/acp/registry.rs:286–290`, `ui/src/surfaces/settings/acpregistry.tsx:61–67`, `ui/src/lib/strings.ts:2575`

Concrete input:

```json
{"distribution":{"npx":{"package":"tsc","args":["--version"]}}}
```

The picker fills `npx -y tsc --version` and says npm will fetch `tsc` and run it.

In this very checkout, `node_modules/.bin/tsc` runs the compiler supplied by **typescript**. The installed npm's `libnpmexec/lib/index.js:149–177` checks local executables before resolving the requested package. The launch uses the project directory (`acp/mod.rs:386`).

Consequently, a different package's executable can run without fetching the named package. Rejecting leading hyphens addresses runner options but does not establish package identity.

Restrict automatic filling to package specifications the disclosure can describe accurately, and account for local executable resolution in the disclosure.

### 2. A missing runner restores the unsupported gate claim

**Pre-existing behaviour, incompletely corrected by this change** — `ui/src/surfaces/settings/agents.tsx:33–37,266–269`, `crates/agent-runtime/src/acp/mod.rs:843–845,892`

Concrete input: choose Gemini CLI and press Add on a machine without `npx`.

Discovery returns `path: null`, `available: false`, and the ACP adapter's static `native_permission_bridge: supported`. `runnerOf(null)` returns null.

The discovered row consequently displays **Tervin gates**. Its tooltip also says Tervin did not find Gemini CLI, although it looked for `npx`.

The same badge returns when the login PATH cannot be checked.

Runner identity must survive unsuccessful discovery. Derive it from the configured program or carry it explicitly in discovery.

### 3. Successful discovery still claims an unobserved ACP integration

**Pre-existing, left exposed by this change** — `crates/tervin-app/src/commands.rs:5768–5770`, `crates/agent-runtime/src/acp/mod.rs:847`, `ui/src/surfaces/settings/agents.tsx:276–283`

Concrete input: add an entry named `Example` with `npx` package `example@1` on a machine where `npx --version` succeeds. Never launch the profile.

The row correctly attributes the version to npx and suppresses the gate badge. It nevertheless prints the production discovery note:

> A user-configured agent speaking the Agent Client Protocol. Tervin Rules gate every action it asks about.

Neither the protocol nor the agent's behaviour has been observed. The note defeats the correction immediately above it.

The new DOM fixture at `settings.acpregistry.dom.test.tsx:90` supplies `notes: []`, concealing this production behaviour.

### 4. Two other Settings surfaces report the agent as found

**Pre-existing, left exposed by this change** — `ui/src/surfaces/settings/SettingsSurface.tsx:526–533`, `ui/src/design/tervin/Settings.tsx:395–409`, `ui/src/surfaces/settings/terminal.tsx:725–735`

Concrete input: add Gemini CLI with npx installed and the Gemini package never installed or launched.

- **Agent tools** displays `Gemini CLI`, the npx path and **Found**. Its heading describes agents found on this machine (`strings.ts:2139`).
- **Look again** counts the profile among the found runtimes and lists `gemini-cli-acp`.

Both consume discovery's runner observation as an agent observation. The correction in `agents.tsx` does not reach either consumer.

Apply the same distinction everywhere discovery is presented.

### 5. Choosing an entry silently changes its published name and can replace a profile

**Introduced by the picker, using pre-existing replacement behaviour** — `ui/src/surfaces/settings/acpregistry.tsx:39–48`, `ui/src/surfaces/settings/agents.tsx:1163–1166`, `crates/tervin-app/src/commands.rs:5730–5735,5759`

Concrete input: an existing profile named `MyAgent`, followed by this registry entry:

```json
{"name":"My\u200bAgent","distribution":{"npx":{"package":"example@1"}}}
```

The registry row exposes `U+200B`, but `nameOf()` deletes it. The field receives `MyAgent`. Pressing Add derives `myagent-acp` and replaces the existing profile, including its arguments and environment, without identifying the replacement.

The command receives a lossless-representation check. The name needs one too. A registry-derived name that cannot be represented faithfully should require manual entry. A conflicting profile should be identified before replacement.

### 6. The launch disclosure can describe a command the form no longer contains

**Introduced** — `ui/src/surfaces/settings/agents.tsx:1159–1173,1243,1267`, `ui/src/surfaces/settings/acpregistry.tsx:94–105`

Concrete sequence:

1. Choose Gemini CLI.
2. Edit the command to `uvx minion-code@0.1.44 acp`.
3. Read the disclosure immediately underneath the enabled Add button.

It still explains that npm will fetch Gemini and that `-y` skips confirmation. Add saves the edited uvx command.

`chosen` remains live after an edit. The confirmation checks `command === chosenLine`, but the launch disclosure does not.

Invalidate or explicitly separate the published-command disclosure when the editable command changes.

### 7. The entry limit does not bound the amount of UI work

**Introduced** — `crates/agent-runtime/src/acp/registry.rs:143–151,293–325`, `ui/src/surfaces/settings/acpregistry.tsx:155–168,231–240`, `ui/src/design/tervin/Literal.tsx:28–33`

Concrete input: one agent whose description contains 500,000 escaped `\u200b` characters. Its JSON fits within 4 MiB and contains only one agent.

`visibleRuns()` produces 500,000 escape objects. `Literal` creates a React element for each. The two-line CSS clamp does nothing to prevent their construction.

Likewise, a single agent can contain a large number of unknown distribution keys, each drawn as a separate row.

This defeats the build plan's reason for limiting entries and can make Settings unresponsive. Bound the text and distribution work before rendering, with an explicit indication when content cannot be displayed in full.

## P3 — Documentation and test gaps

| Finding | Location | Origin |
|---|---|---|
| The agent guide reintroduces the absolute claim “Tervin has run none of them.” Launch Gemini, then read the registry again. F9 explicitly corrected this wording. | `docs/AGENTS.md:18` | Introduced |
| Binary distributions still silently discard malformed arguments and environment values through `strings()` and `env()`. A binary with `args: ["--mode", 7]` is displayed as a published command containing only `--mode`. Binary filling is correctly disabled. | `registry.rs:307–313`, `acpregistry.tsx:132–136` | Pre-existing parser behaviour, newly displayed |
| `what_an_entry_publishes_is_drawn_as_text_and_nothing_is_fetched_for_it` checks for three DOM element types. It observes no fetch, IPC request, or other resource-loading attempt. A programmatic fetch would leave the test green. | `settings.acpregistry.dom.test.tsx:161–174` | Introduced |
| `an_advertised_length_over_the_cap_is_refused_before_the_body` measures how much the server managed to write. A client reading an initial portion before rejecting could still pass. Send headers alone and require rejection before releasing the body. | `registry.rs:683–717` | Introduced |
| The deadline test permits an immediate timeout as well as a one-second timeout. It asserts only an upper bound and the error sentence. | `registry.rs:731–743` | Introduced |

## What holds on inspection

- **F1–F3:** Dedicated client, fixed HTTPS address, generic `acp-client` name, disabled proxies, redirects and retries, exact `200`, one cooperative deadline, and a streaming 4 MiB accumulation cap. The cached reqwest 0.12.28 implementation supports the builder choices.
- **F4–F6:** No production persistence or response-bearing logging found in the read. The sole production window caller is the button handler. Published URLs are rendered as text. Choosing an entry does not itself invoke Add or launch anything.
- **F7–F8:** IPC registration, return shape, error codes, OUTBOUND membership, SECURITY.md's count and proxy exception agree. The plan's generic user-agent amendment is implemented.
- **F9:** Runner selection, argument round-tripping, refusal of package environments and invisible command characters, and successful Add's runner-version attribution are implemented. The findings above prevent full acceptance.
- **F10:** The existing launch path retains the profile's arguments once. I found no regression in that correction.

`git diff --check origin/v3-p4-models` reported no whitespace defects. Network behaviour, browser rendering and the test suites remain unexecuted in this read-only review.

**NO-GO**