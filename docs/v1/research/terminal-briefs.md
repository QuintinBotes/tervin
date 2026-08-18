# Terminal emulator research briefs

Ten verified competitive briefs on terminal emulators, gathered August 2026 as input to a
later competitive review of Tervin. Method: one research pass per terminal, followed by
adversarial verification of each brief's absence claims against primary sources; binaries
were interrogated directly where installed on the research machine (ghostty, kitty,
alacritty, Terminal.app). Each brief is reproduced verbatim below, including its
CORRECTIONS section. This file records facts only — it makes no comparison against
Tervin. That comparison is a later task's job and must start from these facts, not from
conclusions baked in here.

## 1. Warp

WARP — COMPETITIVE BRIEF (as shipped mid-August 2026)

1. IDENTITY
- "Agentic development environment, born out of the terminal" — its own current positioning; no longer marketed primarily as a terminal.
- Company: Warp (Zach Lloyd, founded June 2020). Client written in Rust, GPU-accelerated, custom UI framework (not Electron).
- Platforms: macOS (2021), Linux (Feb 2024, ~98% shared codebase), Windows (Feb 2025, PowerShell/Git Bash/WSL). Plus a TUI/CLI agent client (`warp`, renamed from warp-tui July 23, 2026) and `warpctl`; statically compiled on Linux since July 3, 2026.
- License: client open-sourced April 28, 2026 at github.com/warpdotdev/warp under AGPL-3.0 (UI framework MIT). OpenAI is a founding sponsor. Oz — the cloud agent orchestration platform — and Warp Drive cloud services remain proprietary.
- Releases: CalVer stable channel on GitHub (e.g. v0.2026.06.03.09.49.stable_00).
- Pricing (2026 tiers): Free / Build / Max / Business / Enterprise. Third-party figures: Build $20/mo (1,500 credits), Max $200/mo, Business $50/user/mo, Free ~150 credits/mo for two months then 75. Credits meter each AI interaction; add-on credits purchasable on any plan, expire in 12 months, no rollover. "Platform credits" (metering cloud-agent runs even on BYOK inference) in preview until July 1, 2026.
- Login: NOT required for plain terminal use since Nov 22, 2024 (required from launch until then). Account sign-in IS required for all AI/agent features, including BYOK on Free. On Free, telemetry ("Help Improve Warp") must stay enabled to use AI; paid plans may disable it.

2. HEADLINE FEATURES
- Blocks: every command+output is an atomic unit — copy command/output separately, bookmark, filter, re-input, sticky command header, background blocks. Block sharing creates web permalinks or embeds (CMD-SHIFT-S) with Open Graph previews and per-part redaction choice (command/output/prompt).
- Input editor: full text-editor prompt line (multi-cursor, selection), optional Vim keybindings (default bindings only, one rebindable exit key). "Universal Input" merges shell commands and agent prompts in one box (replaced Classic Input Aug 20, 2025) with auto natural-language detection.
- Warp Drive: cloud-synced store of Workflows (YAML), Notebooks (Markdown), Prompts, Environment Variables, shared MCP configs. Sharing via team, email invite, or public link with view/edit/full-access levels and folder inheritance. Offline = read-only for some files. "Unlimited notebooks/workflows" is a paid-plan feature.
- Command palette: single search over actions/settings/features (used, e.g., to toggle Vim mode); `warp://settings` deep links added July 3, 2026.
- Completions: IDE-style autocomplete for hundreds of CLIs, powered by background command execution (e.g. listing git branches); still being extended monthly (Aug 13, 2026: vagrant, openssl, journalctl, eza, pkill process names).
- SSH: "Warpify" — a DCS handshake triggers injecting a setup script into the remote shell, after which blocks, completions, input editor, and history work remotely; extends to subshells (docker, podman as of May 27, 2026) and now remote git ops, WARP.md/AGENTS.md rule discovery, and skills loading from remote hosts (June 2026). SSH ControlMaster reuse optional (June 17, 2026).
- Session sharing: uploads session to Warp's cloud, generates a browser link, no install needed; multiplayer — participants see cursors/avatars and can type, run commands, and send agent queries into the shared session. Unlimited sharing is a paid feature.
- Themes: 22 bundled; custom themes + generate-a-theme-from-background-image; OS light/dark sync.
- Keysets: fully remappable shortcuts via YAML keyset files; presets repo (warpdotdev/keysets).
- Code surfaces: native code editor (syntax highlighting, LSP format-on-save, vim bindings, auto-save), code review pane with branch diffing and in-pane git operations, tab-based file viewer, Markdown/Mermaid rendering with lightbox.

3. RECENT (2025–2026)
- Feb 26, 2025: Windows launch; agent planning/dispatch; codebase indexing (client-side, "without server storage").
- May 28, 2025: MCP server support stable.
- Jun 20, 2025: Warp 2.0 — rebrand to Agentic Development Environment; agent task management, unified input, native editor+diff review; self-claimed "70% SWE-bench, #1 Terminal-Bench".
- Aug 13, 2025: slash commands; WARP.md project rules; agent task lists.
- Oct–Nov 2025: code review pane; agents drive full-screen TUIs/REPLs/debuggers; interactive code review; agent web search; Slack + Linear integrations; shared MCP configs in Drive.
- Feb 10, 2026: Oz launched — cloud agent orchestration (Docker-sandboxed runs, shareable audit-trail links, CLI/API access, self-hostable environments for enterprise).
- Apr 28, 2026: client open-sourced (AGPL-3.0); ~56–60k GitHub stars within days.
- May 19, 2026: Oz multi-harness — runs Claude Code, Codex, and others as interchangeable harnesses; cross-harness memory.
- May 20–21, 2026: pricing reset around Build plan; BYOK on all plans incl. Free; OSC 52 clipboard control setting.
- Jun 2026: queued prompts; remote git/rules/skills over SSH; Claude Code & Codex local continuation of interrupted cloud runs; SuperGrok (xAI) subscription connection; tmux SSH wrapper removed.
- Jul 2026: tab groups + pinned tabs; custom model routers; agent memory/knowledge stores with citation surfacing; agy (Antigravity) CLI agent integration; Cloud Runners enabled for all users; TUI overhaul; custom model endpoints (OpenAI/Anthropic schemas).
- Aug 2026: Oz UI renamed "Warp Agent"; multi-level agent orchestration in CLI; computer-use recordings with synthetic cursor; `SKILLS_DIRS`; cloud runs tolerate failed MCP startups.

4. AI/AGENT STORY
- The product IS the agent story: unified input routes prompts to Warp Agent, which plans, edits files, runs commands, drives interactive TUIs, searches the web, uses MCP servers, keeps memories, and produces reviewable diffs. Task lists track multi-step runs.
- Cloud side (Oz/Warp Agent platform): hundreds of parallel background agents in Docker sandboxes, triggered from app, CLI, API, webhooks, CI, or Slack; every run gets a shareable audit link; multi-agent orchestration with drill-down; failed runs stay attachable for debugging; handoff to local Claude Code/Codex.
- Models: Warp-hosted inference metered by credits; BYOK (OpenAI, Anthropic, Google — keys stored on-device) on all plans for individuals/orgs ≤10; custom OpenAI-compatible endpoints (OpenRouter, LiteLLM, self-hosted) on all plans; connectable SuperGrok subscription; custom model routers pick models per request.
- Requirements: account sign-in for anything AI; Free plan additionally requires telemetry on; Zero Data Retention agreements with Anthropic/OpenAI/Google/Fireworks — automatic on Business/Enterprise, opt-in for individuals by disabling "Help Improve Warp".
- Governance: Business adds SAML SSO, enforced ZDR, admin data controls, spend caps.

5. DELIBERATE ABSENCES
- No general plugin/extension API. Years-old top-voted requests (issues #219, #4053, discussion #435) remain open; the team ships selective integrations and open-sources "extension points" (themes, keysets, workflows repos) instead. No stated refusal, but a consistent multi-year non-build.
- No tmux integration; the experimental tmux-based SSH warpification was removed June 17, 2026 in favor of Warp's own SSH extension.
- No anonymous AI: Warp has never offered AI without an account, and on Free never without telemetry — coupling stated in its own privacy docs.
- Oz stays closed: open-sourcing was explicitly scoped to the client; the orchestration platform and Drive sync are proprietary cloud services.
- Stated: "Selling usage data will never be part of Warp's business model" (own privacy docs).
- Vim keybindings deliberately limited to default bindings (own docs) — no custom vim maps.

6. EVIDENCE LEDGER
- Binary: nothing — Warp is not installed here and installing it was out of bounds; every claim below is docs- or web-sourced.
- Own docs/changelog (docs.warp.dev): all dated 2025/2026 changelog items in §3; blocks & block sharing; Warp Drive contents/sharing/offline; warpify/SSH mechanism incl. DCS handshake and background commands; themes count; vim-bindings limitation; plan names, credits, BYOK terms, ZDR, refunds, platform-credit preview; telemetry model (opt-out, Rudderstack+Sentry, secret redaction, Free-plan AI-requires-telemetry); SWE-bench/Terminal-Bench numbers (own claim, unaudited).
- Own blog/newsroom (warp.dev): login lifted Nov 22, 2024 ("Lifting the login requirement"); Oz launch Feb 10, 2026; multi-harness May 19, 2026; Build-plan pricing change; bring-your-own-inference.
- Own GitHub (warpdotdev): open-source repo + CalVer release tags; keysets repo; plugin-API issues/discussions still open.
- Third party: open-source date Apr 28, 2026 + AGPL/MIT split + OpenAI sponsorship (The New Stack, Wikipedia, multiple outlets — consistent); Linux Feb 2024 / Windows Feb 2025 dates (Wikipedia; Windows also in own changelog); star counts (press).
- UNVERIFIED: exact 2026 prices ($20/$200/$50-seat) and Free-plan credit numbers (150→75) — third-party summaries only, warp.dev/pricing not fetched directly; "UI framework under MIT" exact licensing split — not checked against repo LICENSE files; command palette scope details beyond its existence; community themes repo currency; "60k stars"; whether BYOK org-size limit (≤10) applies to custom endpoints too.
- Superseded/history worth citing: login mandatory 2021→Nov 2024 (own blog + GitHub issues #900/#1838/#2905); plans named Pro/Turbo during 2025 before the 2026 Build/Max reset (own changelog references, exact rename date unverified).

CORRECTIONS

Method: real binary first (Warp turned out to be installed at /Applications/Warp.app, contrary to the ledger — see R1), then Warp's own docs/changelog/GitHub via web. Local Tervin docs (docs/COMPETITIVE-SPEC.md, researched August 2026) were checked and contradict nothing below.

REFUTED

- R1 — §6 "Binary: nothing — Warp is not installed here." **False.** /Applications/Warp.app is present, version 0.2026.08.05.09.03.01 (CFBundleShortVersionString; arm64 Mach-O at Contents/MacOS/stable). Its bundled CLI runs: /Applications/Warp.app/Contents/Resources/bin/oz --help prints the full subcommand set (agent, environment, mcp, run, model, memory-store, schedule, runner, federate, api-key...). The likely cause of the miss: `command -v warp` returns nothing because no Warp CLI is on PATH — a PATH-visibility failure read as absence, the exact trap this repo's CLAUDE.md documents ("before believing a 'not installed', check whether the thing that said it could have seen the binary at all"). Several ledger items marked docs-only were therefore checkable against the shipping binary all along (e.g. Resources/settings_schema.json, Resources/bundled/skills and mcp_skills).

- R2 — §5 "requests (issues #219, #4053 ...) remain open." **False as stated.** Both issues are CLOSED: [#219](https://github.com/warpdotdev/warp/issues/219) was converted to [discussion #435](https://github.com/warpdotdev/warp/discussions/435) on Nov 19, 2021 (so it has not been an open issue for years), and [#4053](https://github.com/warpdotdev/warp/issues/4053) (Extension API, opened Jan 10, 2024) is also closed. Only discussion #435 remains open, with no team response since 2021 ("We're working towards making Warp more extensible... custom themes first"). The parent claim — no general plugin/extension API — held (see C1), but the citation is wrong in a way a fact-checker would catch.

- R3 — §1 "statically compiled on Linux since July 3, 2026." **Wrong date.** Warp's own [2026 changelog](https://docs.warp.dev/changelog/2026/) dates static compilation of the Warp CLI and warpctl on Linux to v0.2026.06.10 (June 10, 2026). July 3 (2026.07.03) is the release that added `warp://settings` deep links, tab groups, custom model routers — and eza completions (see R4).

- R4 — §2 "Aug 13, 2026: vagrant, openssl, journalctl, eza, pkill process names." **Partially wrong.** vagrant, openssl and journalctl completions are confirmed under 2026.08.13, but eza completions shipped 2026.07.03 per the same changelog. pkill process names: not found under either date (unverified).

- R5 — §6 UNVERIFIED items now settled, in the brief's favor: warp.dev/pricing (fetched directly) confirms Build $20/mo (1,500 credits), Max $200/mo (18,000 credits), Business $50/user/mo (1,500 credits/seat, up to 25 seats), annual discounts 10%. The MIT/AGPL split is confirmed against the repo README: "Warp's UI framework (the `warpui_core` and `warpui` crates) are licensed under the MIT license. The rest ... under the AGPL v3," with OpenAI named founding sponsor. Star count: 64.3k today (so "~56–60k within days" reads plausible as history). These should move out of UNVERIFIED.

- R6 — §1 Free plan "~150 credits/mo for two months then 75." **Unsupported by the current pricing page**, which shows Free at $0 with a pay-as-you-go reload option and no monthly credit grant. Either stale or never right; keep it flagged, don't cite it.

HELD (each absence claim verified against primary sources)

- §5 No general plugin/extension API — **held** (substance). No API in docs or changelog through 2026.08.13; discussion #435 still open and unanswered since 2021; the installed binary's settings_schema.json (79KB, full settings surface) has no plugin/extension keys. Note: several 2026 SEO blogs claim a "Warp SDK", "Wasm plugins", and "Oz open-sourced under MIT" — no primary source supports any of it; do not let those into a future revision.
- §5 No tmux integration; wrapper removed June 17, 2026 — **held**. Changelog v0.2026.06.17: "The experimental tmux-based SSH warpification flow has been removed in favor of Warp's SSH extension"; ControlMaster reuse setting same release. Docs still say "Tmux is not currently supported" ([ssh-legacy](https://docs.warp.dev/terminal/warpify/ssh-legacy/)). Binary nuance: the Aug 5 build's settings schema still carries `use_ssh_tmux_wrapper` ("Deprecated") and `ssh_tmux_deprecation_notice_pending` — the flow is gone, the key lingers for the one-time notice.
- §5 No anonymous AI — **held**. Privacy docs verbatim: "Telemetry must be enabled to use AI features on the Free plan, while paid plans can opt out at any time and continue using Warp, including AI."
- §5 Oz stays closed — **held**. github.com/warpdotdev/oz returns 404; the open-source repo README scopes the release to the client; press coverage (Help Net Security, Apr 30, 2026) consistent. The bundled `oz` CLI is a client to the hosted platform, not the platform.
- §5 "Selling usage data will never be part of Warp's business model" — **held**, exact quote present on docs.warp.dev privacy page.
- §5/§2 Vim limited to default bindings, no custom maps — **held**. Docs: "At the moment, Warp only supports default Vim keybindings," with exactly one rebindable exit-insert-mode key. The binary agrees: the settings schema's only vim surface is `vim_mode_enabled`, `vim_status_bar`, `vim_mode_indicator`, `vim_unnamed_system_clipboard` — no mapping table.
- §1 Login not required for plain terminal use since Nov 22, 2024 — **held** (own blog, as cited; nothing found contradicting it).

DATED CLAIMS SPOT-CHECKED AND CORRECT: Windows launch Feb 26, 2025 (v0.2025.02.26.08.02); MCP support May 28, 2025; Warp 2.0 Jun 20, 2025; Universal Input default Aug 20, 2025; slash commands + WARP.md + agent task lists all Aug 13, 2025; warp-tui → warp rename Jul 23, 2026 (2026.07.23); `warp://settings` deep links Jul 3, 2026; Oz UI → "Warp Agent" rename 2026.08.13 (the installed Aug 5 build predates it and still ships `oz`, consistent). Minor flag, low confidence: pinned tabs may have landed 2026.06.03 rather than July as §3 groups them — worth one changelog look before quoting.

If a claim is not listed above, I neither refuted nor verified it beyond the brief's own sourcing.

Sources: [warpdotdev/warp repo](https://github.com/warpdotdev/warp) · [issue #219](https://github.com/warpdotdev/warp/issues/219) · [issue #4053](https://github.com/warpdotdev/warp/issues/4053) · [discussion #435](https://github.com/warpdotdev/warp/discussions/435) · [Changelog 2026](https://docs.warp.dev/changelog/2026/) · [Changelog 2025](https://docs.warp.dev/changelog/2025/) · [Vim docs](https://docs.warp.dev/terminal/editor/vim) · [Privacy docs](https://docs.warp.dev/privacy/privacy) · [Legacy SSH wrapper](https://docs.warp.dev/terminal/warpify/ssh-legacy/) · [Pricing](https://www.warp.dev/pricing) · [Oz launch newsroom](https://www.warp.dev/newsroom/2026/2/10/warp-launches-oz-the-orchestration-platform-for-cloud-coding-agents) · [Help Net Security on open-sourcing](https://www.helpnetsecurity.com/2026/04/30/warp-open-source-client/) · Local binary: /Applications/Warp.app (v0.2026.08.05.09.03.01), /Applications/Warp.app/Contents/Resources/settings_schema.json, /Applications/Warp.app/Contents/Resources/bin/oz

## 2. iTerm2

IDENTITY
- Terminal emulator for macOS only (Cocoa app; no Linux/Windows builds). Author: George Nachman. Successor to iTerm; hosted at iterm2.com, source on GitHub/GitLab (gnachman/iTerm2).
- License: GPL-2.0-or-later. Free; donation-supported. No account, login, or subscription for any feature. AI features require the user's own provider API key (stored in macOS Keychain), not an iTerm2 account.
- Current stable: 3.6.11 (built Jun 2, 2026), requires macOS 12.4+. 3.7.0 beta in progress (beta10, Aug 16, 2026) drops macOS 12, requires macOS 13+. Older 3.5.14 line kept for macOS 10.15+.
- Renderer: Metal-based GPU renderer (since 3.2, 2018), with legacy renderer fallback.

HEADLINE FEATURES
- tmux integration ("tmux -CC" control mode): tmux windows/panes become native iTerm2 tabs/splits; native split/resize/close actions are translated to tmux commands; sessions survive app quit and dropped SSH, reattach with `tmux -CC attach`. Limits: a tab holding a tmux window cannot also hold non-tmux splits; tmux forces uniform window dimensions, which can leave empty gutter areas.
- Triggers: per-profile regex (ICU syntax) matched against output lines; 24 actions incl. Annotate, Highlight, Capture Output, Run Command, Run (Silent) Coprocess, Send Text, Set Title/Mark/Named Mark/User Variable, Post Notification, Open Password Manager, Invoke Script Function, Stop Processing Triggers. "Instant" triggers fire mid-line without waiting for newline (built for password prompts). Parameters interpolate \0–\9 capture groups. Perf guard: only last three wrapped lines of an overlong line are matched.
- Badges: large text label at top-right of a session showing interpolated variables (e.g. `session.name`, `user.gitBranch`); configurable per profile; settable remotely via proprietary `OSC 1337 ; SetBadgeFormat=<base64>` escape.
- Shell integration: shells supported bash, zsh, fish 2.3+, tcsh, xonsh (xonsh since 3.6.10). Provides prompt/command marks (blue triangle, red on nonzero exit, right-click shows return code), Cmd-Shift-Up/Down mark navigation, per-user+host command history, "frecency" recent-directories, scp-based right-click download / option-drag upload, and automatic profile switching on host/user/directory changes. Off by default under tmux/screen (`ITERM_ENABLE_SHELL_INTEGRATION_WITH_TMUX=1` to force).
- Password manager: encrypted storage in macOS Keychain; opened via Window > Password Manager or a trigger on a password prompt; types the secret into the session. External backends: 1Password (since 3.5, with account switching since 3.6.7), Bitwarden and Keeper Security (both since 3.6.10). Works in browser-profile sessions too (3.6).
- Instant replay: Cmd-Opt-B steps back through recent screen states with per-second timestamps; default 4 MB per session, configurable.
- Broadcast input: Shell > Broadcast Input (Cmd-Shift-I); modes: current session only / all panes in current tab / all panes in all tabs / per-session toggle; receiving sessions get a red-stripe background indicator; Python API can define asymmetric broadcast domains.
- Profiles: named collections of appearance/behavior/command settings; taggable and searchable; Dynamic Profiles defined in JSON files for hundreds-to-thousands of hosts; Automatic Profile Switching driven by shell-integration signals. Since 3.6.0 a profile's type can be "Web Browser", making the session a browser pane with key bindings, smart selection, password manager, etc. still working.
- Python API: full scripting/automation surface (sessions, windows, tabs, profiles, keyboard, status-bar components, broadcast, tmux, custom control sequences, variables); scripts range from one-shots to long-running daemons and status-bar widgets; runs against a downloadable Python runtime (UV-based runtime becomes the default in 3.7 beta).
- Also core to its appeal: split panes, hotkey window, copy mode, paste history, inline images (imgcat), timestamps per line, captured output, annotations, smart selection, search with regex, session restoration.

RECENT (2025–2026)
- 3.6.0 — Sep 16, 2025: AI Chat window (LLM chat that can, with permission, act on the terminal and annotate command output in place); Web Browser profile type; click-a-path-in-prompt opens Navigator; timestamps drawn adjacent to (not over) content; base64 encode/decode preview in context menu.
- 3.6.1 — ~Sep 19, 2025 (third-party dating).
- 3.6.7 — Feb 19, 2026: "Centered" window style; 1Password account switching in password manager; profile settings to disable/configure progress bars.
- 3.6.9 — Mar 10, 2026 (contents not retrieved).
- 3.6.10 — Apr 20, 2026: security hardening of SSH integration; Bitwarden and Keeper Security password-manager backends.
- 3.6.11 — Jun 2, 2026: crash fixes; "Update AI models".
- 3.7.0 betas — beta6 Jul 3, 2026; beta10 Aug 16, 2026: macOS 13+ only; tab groups (named, colored); kitty drag-and-drop protocol (OSC 72); scrollable vertical tab bars; UV-based Python runtime default for API scripts; warning that closing a workgroup session closes its peers.

AI/AGENT STORY
- Architecture: all AI networking lives in a separate, optional download, "iTermAI" plugin (v1.1), placed in /Applications and auto-detected. Project's stated reason: "to ensure that there's no way to accidentally send information from the terminal over the network." Core app ships no AI network path.
- Consent: AI features require explicit opt-in stored as a secure user default — changing it requires an administrator password. User supplies their own API key; key stored in system Keychain.
- AI Chat (3.6.0+): chat window optionally *linked* to a terminal session. Seven per-category permissions, each Never/Ask/Always: Check Terminal State (cwd, shell, commands, exit status, window size, SSH host, username), Run Commands, Type for You (keystrokes), View History, View Manpages (incl. over SSH), Write to Clipboard, Act in Web Browser (browser profiles). So it is a permission-gated agent that can execute commands and type into sessions, but only via the plugin + consent + per-action grants.
- Providers: settings expose "always use the recommended model from: <provider>" plus manual model name, token limit, custom endpoint URL, and API style (OpenAI Responses API named; custom endpoints imply OpenAI-compatible/self-hosted use). Exact provider list (e.g., Anthropic/Gemini) UNVERIFIED. Feature availability (streaming, function calling, web/file search) varies by chosen API.
- History: original ChatGPT integration shipped in 3.5 (May 20, 2024), drew strong community backlash despite being opt-in; 3.5.1 (June 2024) removed AI from the core app and created the plugin split that persists today. Composer "Explain with AI"/codecierge-era features predate AI Chat.
- No bundled model, no free tier, no iTerm2-hosted inference: everything goes to the user's own provider.

DELIBERATE ABSENCES
- AI code in the core binary: refused since June 2024; the plugin boundary is the project's own stated guarantee against accidental exfiltration (ai-plugin.html).
- AI on by default: consent is deliberately hard to flip (admin password required) — the project treats AI enablement as a security-sensitive default.
- Cross-platform ports: no Linux/Windows version has ever shipped; the app is built on Cocoa/macOS APIs. A project-authored statement of refusal was not located (reasoning UNVERIFIED; the macOS-only fact is verified).
- Accounts/telemetry-driven cloud services: no login, no cloud sync of settings/history, no server-side features; sharing across machines is via Dynamic Profiles files rather than a hosted service. Explicit "we refuse telemetry" statement not located (UNVERIFIED as a stated policy; absence of account requirement verified).
- Warp-style command blocks/collaborative features: absent; iTerm2 covers the ground with shell-integration marks + captured output instead. No stated refusal found (observation, not policy).

EVIDENCE LEDGER
- Versions/dates 3.6.9–3.6.11, macOS minimums: project downloads page (iterm2.com/downloads.html). 3.6.0 date Sep 16, 2025: third-party (FileHorse) + corroborating blog; project appcast not directly readable in full — date effectively verified, source third-party.
- 3.6.0 feature list (AI Chat, browser profiles, Navigator, timestamps): project changelog text surfaced via search of iterm2.com appcast — project source.
- 3.6.7 / 3.6.10 contents (centered style, 1Password accounts, progress bars; SSH hardening, Bitwarden/Keeper): project appcast via search snippet — project source, not re-read directly.
- tmux integration behavior/limits: project docs (documentation-tmux-integration.html). tmux minimum version: not stated there — UNVERIFIED.
- Triggers (ICU regex, 24 actions, instant, interpolation, 3-line guard): project docs (documentation-triggers.html).
- Badges (variables, OSC 1337 SetBadgeFormat): project docs (documentation-badges.html).
- Shell integration (shells, marks, scp, APS, tmux env var, xonsh in 3.6.10): project docs (documentation-shell-integration.html).
- Password manager Keychain storage + entry flow: project docs (one-page docs, features page). LastPass support: not checked — omitted.
- Instant replay (Cmd-Opt-B, 4 MB default): project docs (one-page).
- Broadcast input modes/indicator: project docs (menu-items / 3.1 one-page via search) — project source, older doc version; current-version wording UNVERIFIED but feature long-stable.
- Python API scope: project docs index (iterm2.com/python-api/); permission model for scripts not confirmed this pass — UNVERIFIED detail. UV runtime default: project 3.7 beta changelog.
- AI plugin rationale, v1.1, install: project page (ai-plugin.html). AI Chat permissions (7 categories): project docs (documentation-ai-chat.html). Admin-password consent, Keychain API key, endpoint/model settings: project docs (documentation-preferences-general.html).
- 2024 AI backlash and 3.5.1 plugin split: third-party (Hacker News, Lobsters, xeiaso.net) + project's own ai-plugin.html for the resulting architecture.
- License GPL-2.0-or-later, free, donation-supported: GitHub repo + Wikipedia — third-party corroborated; not read from the repo LICENSE file directly this pass.
- 3.7.0beta10 contents: project appcast (testing_changes3.txt).
- LIMIT: iTerm2 is not installed on this machine and installing was out of scope, so nothing above was verified against the binary; every claim is docs- or changelog-sourced as marked.

Sources: [iterm2.com/downloads.html](https://iterm2.com/downloads.html) · [documentation-tmux-integration](https://iterm2.com/documentation-tmux-integration.html) · [documentation-shell-integration](https://iterm2.com/documentation-shell-integration.html) · [documentation-triggers](https://iterm2.com/documentation-triggers.html) · [documentation-badges](https://iterm2.com/documentation-badges.html) · [documentation-one-page](https://iterm2.com/documentation-one-page.html) · [ai-plugin](https://iterm2.com/ai-plugin.html) · [documentation-ai-chat](https://iterm2.com/documentation-ai-chat.html) · [documentation-preferences-general](https://iterm2.com/documentation-preferences-general.html) · [python-api](https://iterm2.com/python-api/) · [testing_changes3.txt](https://iterm2.com/appcasts/testing_changes3.txt) · [news.html](https://iterm2.com/news.html) · [FileHorse 3.6.0](https://mac.filehorse.com/download-iterm2/30626/) · [sig9 3.6.1](https://sig9.org/blog/2025/09/19/) · [HN 3.5.1 plugin](https://news.ycombinator.com/item?id=40657890) · [Wikipedia iTerm2](https://en.wikipedia.org/wiki/ITerm2)

CORRECTIONS

Verification method: iTerm2 confirmed not installed on this machine (no bundle in /Applications or ~/Applications, no Spotlight hit for com.googlecode.iterm2), so all checks are against iterm2.com project pages fetched 2026-08-18.

Absence claims, one by one:

1. "Warp-style command blocks … absent; iTerm2 covers the ground with shell-integration marks + captured output instead" — **REFUTED (the blocks half)**. iTerm2 has a project-documented block feature the brief missed entirely: **Command Selection** ([documentation-command-selection.html](https://iterm2.com/documentation-command-selection.html)). With shell integration on, clicking a command selects the command *and its output* as one region — "The selection is indicated by drawing a colored line around the command and its output" — with per-block buttons (Info: runtime/exit status/resend, Share, Bookmark, Copy), search/filter/Select-All restricted to the block, and Cmd-Up/Down block navigation. Version 3.5 also added **folding**: collapse a command's output to one line via the blue arrow at the prompt or the fold button on the selected region. That is command blocks in substance, not "marks + captured output". The *collaborative* half of the claim: held.
2. "A tab holding a tmux window cannot also hold non-tmux splits" — held. Docs verbatim: "A tab with a tmux window may not contain non-tmux split panes."
3. "tmux forces uniform window dimensions, which can leave empty gutter areas" — held (docs: tmux "wants every tmux window to be the same size", producing "empty" areas).
4. Shell integration "off by default under tmux/screen" — held. Docs: "By default, shell Integration does not work with tmux or screen", env var as stated.
5. "Core app ships no AI network path" / "AI code in the core binary: refused since June 2024" — held, with one precision: ai-plugin.html says the plugin "provides necessary functionality for iTerm2 to make network requests" and exists "to ensure that there's no way to accidentally send information from the terminal over the network"; it *implies* rather than literally states "no AI networking code in core". Plugin v1.1 and /Applications auto-detection confirmed.
6. "AI on by default: refused; admin password required" — held. Docs verbatim: "This is a secure user default which requires you to enter an administrator password to change."
7. "No bundled model, no free tier, no iTerm2-hosted inference" — held (docs describe only user-supplied key in Keychain, user-chosen provider/endpoint).
8. "No account, login, or subscription for any feature" — held; nothing in the checked docs contradicts it.
9. "Cross-platform ports: … A project-authored statement of refusal was not located" — **PARTIALLY REFUTED**: a project-authored statement does exist. The iTerm2 FAQ ([faq.html](https://iterm2.com/faq.html)) answers "What operating systems are supported?" with "iTerm2 is for macOS only." It is a statement of scope, not of refusal-with-reasoning, so the brief's "reasoning UNVERIFIED" stands, but "not located" should cite the FAQ.
10. "No cloud sync of settings … sharing across machines is via Dynamic Profiles files rather than a hosted service" — **PARTIALLY REFUTED on mechanism**: Dynamic Profiles is not the only cross-machine path. documentation-preferences-general.html documents "If enabled, iTerm2 will load its settings from the specified folder or URL" — full settings sync via a user-supplied folder (e.g. Dropbox) or URL. The absence of an iTerm2-hosted service: held.
11. "tmux minimum version: not stated there — UNVERIFIED" — held; confirmed the tmux-integration page states no minimum.

2025–2026 dated claims, checked against [downloads.html](https://iterm2.com/downloads.html) and [testing_changes3.txt](https://iterm2.com/appcasts/testing_changes3.txt):

- 3.6.0 "Sep 16, 2025" — **stale/wrong by one day**: project downloads page says built **Sep 15, 2025**. The brief's third-party sourcing (FileHorse) is the culprit; the project page is now directly readable.
- 3.6.1 "~Sep 19, 2025" — **wrong by one day**: project page says **Sep 18, 2025**.
- 3.6.7 "Feb 19, 2026" — **wrong by one day**: project page says **Feb 20, 2026**. (Also note a 3.6.8, Feb 26, 2026, exists between the brief's 3.6.7 and 3.6.9 entries — omitted, not wrong.)
- 3.6.9 Mar 10, 2026; 3.6.10 Apr 20, 2026; 3.6.11 Jun 2, 2026; macOS 12.4+ for 3.6.x; 3.5.14 line for 10.15+ — all confirmed exactly.
- 3.7.0beta10 "Aug 16, 2026, macOS 13+" — confirmed against the project appcast (build date Aug 16, 2026; macOS 12 support dropped), as are tab groups, kitty OSC 72 drag-and-drop, scrollable vertical tab bar, UV runtime default, and the workgroup-close warning. beta6's Jul 3 date was not independently re-verifiable this pass (appcast excerpt showed only beta10) — not refuted, just unre-checked.
- Shell list "bash, zsh, fish 2.3+, tcsh, xonsh (3.6.10+)" — confirmed verbatim against documentation-shell-integration.html.
- One omission worth noting against the ledger's "LastPass: not checked": third-party coverage of the 3.5.0 launch ([alternativeto.net](https://alternativeto.net/news/2024/5/iterm2-v3-5-0-launches-with-chatgpt-integration-and-support-for-lastpass-and-1password)) reports LastPass as a password-manager backend since 3.5.0, so the brief's external-backend list (1Password/Bitwarden/Keeper) is likely incomplete.

Net result: two absence claims refuted or materially weakened (command blocks — the significant one; cross-platform "no project statement located"), one mechanism claim corrected (settings sync via folder/URL exists), three release dates off by one day; all other absence claims held.

## 3. Ghostty

GHOSTTY — COMPETITIVE BRIEF (as installed/verified 2026-08; binary on this machine: 1.3.1)

1. IDENTITY
- Native GPU-accelerated terminal emulator by Mitchell Hashimoto; open source (MIT license), free, no account/login/telemetry requirement.
- Platforms: macOS (native AppKit/SwiftUI app) and Linux/FreeBSD (GTK4). Windows: explicitly not planned near-term, "long-term roadmap" only.
- Written in Zig (this build: Zig 0.15.2, ReleaseFast). macOS renderer: Metal; font engine: CoreText; event loop: libxev/kqueue. Updates via bundled Sparkle.framework (auto-update config key exists, channel stable).
- CLI at /Applications/Ghostty.app/Contents/MacOS/ghostty (not on PATH by default; macOS CLI only runs `+actions`, app launches via `open -na Ghostty.app`).

2. HEADLINE FEATURES
- Speed + standards: aims to be a fast, correct VT emulator; custom terminfo (`term = xterm-ghostty`); Kitty keyboard and graphics protocols.
- Native platform UI: real macOS tabs/windows; splits are built in (new_split/goto_split/resize_split/equalize_splits/toggle_split_zoom actions; split drag-and-drop reorder with undo on macOS since 1.3).
- Kitty graphics protocol: supported; `image-storage-limit` defaults to 320MB per screen (primary+alternate separate, so ~2x per surface); 0 disables all image protocols.
- Custom shaders: `custom-shader` accepts GLSL fragment shaders, Shadertoy-compatible uniforms (iTime, iResolution, iChannel, plus Ghostty-specific iFocus, iPalette[256], iTimeCursorChange, iTimeFocus); `custom-shader-animation` toggle.
- Config model: single flat text file (key = value), zero-config-valid defaults; every key doubles as a CLI flag; 200 unique config keys in 1.3.1; `+show-config --default --docs` self-documents; `+validate-config`, `+edit-config`, live `reload_config`. 463 bundled themes (`+list-themes`), light/dark theme pairing via `theme`.
- Keybinding system: 85 bindable actions (`+list-actions`); leader-style sequences, named key tables with activate/deactivate (modal, vim-like, 1.3), `catch_all`, chained actions, `key-remap`.
- Command palette (super+shift+p, since 1.2); scrollback search (cmd+f, since 1.3); native scrollbars (`scrollbar = system`, since 1.3); undo/redo of closed surfaces/tabs/windows (`undo-timeout = 5s`, macOS, since 1.2); quick terminal (dropdown) on macOS and Linux.
- Shell integration: auto-inject for zsh/bash/fish (`shell-integration = detect`); features include cursor, title, path, sudo wrapper, SSH env/terminfo compat; `+ssh-cache` manages auto-installed terminfo on remote hosts; OSC 133 prompt jumps, click-to-move cursor in prompts (1.3), notify-on-command-finish (OSC 133-based, 1.3), progress bar (OSC 9;4, `progress-style`).
- Safety defaults: `clipboard-paste-protection = true`, `title-report = false` (CVE-class risk documented in its own config docs), macOS secure-input handling.
- AppleScript dictionary (Ghostty.sdef in bundle; `macos-applescript = true`): scriptable windows/tabs/splits/terminals, since 1.3. Also App Intents metadata present (Shortcuts).

3. RECENT (2025–2026)
- 1.0.0 Dec 26 2024; 1.0.1 Dec 31 2024.
- 1.1.0 Jan 30 2025 — bugfix/QoL pass (84 contributors, 564 commits).
- 1.2.0 Sep 15 2025 (149 contributors, 2,676 commits) — command palette; quick terminal on Linux; background images; SSH shell-integration features + ssh-cache; bell features; search colors groundwork; `input` (feed files/text to command on start); undo/redo; macOS Tahoe icon; renderer backend unification; scrollbar config; window-save-state.
- 1.3.0 Mar 9 2026 — scrollback search; native scrollbars; key tables/chained keybinds; click-to-move cursor (Kitty click_events + OSC 133 cl=line); split drag-and-drop (macOS); AppleScript support; command-finish notifications; libghostty as standalone Zig module + WIP C API; 2–5x renderer lock-time reduction, fuzzing fixes.
- 1.3.1 Mar 13 2026 — patch (current installed version). Config keys new in 1.3: selection-clear-on-typing/-copy, palette-generate, unfocused-split-opacity/fill, split-divider-color.
- libghostty: announced "taking shape" Sep 22 2025 (mitchellh.com "Libghostty Is Coming"); shipped as embeddable Zig module with in-progress C API in 1.3.0 — the play is Ghostty's VT core as a library for other apps.

4. AI/AGENT STORY
- The product ships zero AI features. No LLM integration, no AI command suggestion, no agent runtime, no account. Nothing AI-related in the 200 config keys or 85 actions (binary-verified).
- Project process, not product: contributor guide requires AI-use disclosure on every PR (~50% of PRs disclose); Hashimoto personally uses agents for triage/features and wrote "Vibing a Non-Trivial Ghostty Feature" (Oct 2025) about building a Ghostty feature with AI. Stance is pragmatic-about-AI-tooling, silent-in-product.
- Agent-adjacent hooks a rival could note: AppleScript/App Intents scripting, `input` key, `-e <command>`, command-finish notifications, `+list-*` machine-readable introspection — automation primitives, not agent awareness. Ghostty has no concept of agent, task, worktree, approval, or risk.

5. DELIBERATE ABSENCES
- Not a multiplexer: no session persistence, no detach/reattach, no remote-surviving sessions. Hashimoto's stated position (GitHub #424 et al.): multiplexers should become obsolete via better terminal architecture; meanwhile Ghostty "plays nicely" with tmux/zellij rather than replacing them. SSH drop = session gone.
- No blocks/structured output, no command history database, no workflows/notebooks, no built-in SSH client, no AI anything — it is deliberately "a terminal emulator," with scope pressure resolved toward libghostty (let other apps build the workspace layer).
- Windows: explicitly deferred ("not planned for 1.3, long-term roadmap").
- No cloud services of any kind; no login.

6. EVIDENCE LEDGER
- Version 1.3.1, Zig 0.15.2, Metal/CoreText/kqueue, Sparkle present, CLI path, macOS-CLI-launch limitation: BINARY (`+version`, `+help`, bundle listing).
- 85 actions, action names (search, key tables, undo/redo, command palette, quick terminal, splits, secure input, readonly): BINARY (`+list-actions`, `+list-keybinds --default`).
- 200 config keys; Kitty image 320MB limit & disable-at-0; Shadertoy shader uniforms; paste protection & title-report defaults; shell-integration defaults; undo-timeout 5s; AppleScript key; `input` since 1.2; per-version "Available since" tallies (12 keys new in 1.1, ~30 in 1.2, 4+ in 1.3): BINARY (`+show-config --default --docs`).
- 463 themes: BINARY (`+list-themes | wc -l`).
- +ssh-cache behavior (auto terminfo install on remotes, cache semantics): BINARY (`+ssh-cache --help`).
- Ghostty.sdef / App Intents metadata in bundle: BINARY (bundle inspection).
- Release dates (1.0 Dec 26 2024, 1.0.1 Dec 31 2024, 1.1.0 Jan 30 2025, 1.2.0 Sep 15 2025, 1.3.0 Mar 9 2026, 1.3.1 Mar 13 2026) and 1.3.0 feature list incl. libghostty module + WIP C API: PROJECT DOCS (ghostty.org release notes; 1.0.x dates via search-result aggregation — date precision for 1.0.0 UNVERIFIED beyond Dec 2024).
- MIT license, no telemetry/login: PROJECT REPO (github.com/ghostty-org LICENSE) — license not re-read this session; UNVERIFIED against the installed bundle (no LICENSE file found in .app).
- AI-disclosure PR policy, ~50% disclosure rate, Hashimoto AI workflow: THIRD PARTY summarizing his posts (specstory/withstoa newsletters, mitchellh.com "non-trivial-vibing") — policy existence corroborated by multiple sources; the 50% figure UNVERIFIED firsthand.
- Anti-multiplexer stance and "multiplexers should become obsolete" phrasing: THIRD PARTY + GitHub discussions (#424, #3358, #12571) — direction well-corroborated, exact quote UNVERIFIED firsthand.
- Windows deferral: PROJECT DOCS (1.2 announcement) via search summary — UNVERIFIED firsthand.
- "No rendering conflicts with tmux/zellij": THIRD PARTY, UNVERIFIED.

Sources: [1.3.0 release notes](https://ghostty.org/docs/install/release-notes/1-3-0), [1.2.0 release notes](https://ghostty.org/docs/install/release-notes/1-2-0), [1.1.0 release notes](https://ghostty.org/docs/install/release-notes/1-1-0), [Libghostty Is Coming](https://mitchellh.com/writing/libghostty-is-coming), [Vibing a Non-Trivial Ghostty Feature](https://mitchellh.com/writing/non-trivial-vibing), [ghostty issue #424](https://github.com/ghostty-org/ghostty/issues/424), [Session Management: Redux #12571](https://github.com/ghostty-org/ghostty/discussions/12571), [linuxiac on 1.3](https://linuxiac.com/ghostty-1-3-terminal-emulator-released-with-native-scrollbars/), [OMG! Ubuntu on 1.2](https://www.omgubuntu.co.uk/2025/10/ghostty-1-2-new-features-for-linux)

CORRECTIONS

Method: every absence claim was tested against the installed binary at /Applications/Ghostty.app/Contents/MacOS/ghostty (confirmed 1.3.1, Zig 0.15.2, ReleaseFast, CoreText, Metal, kqueue — matching §1) and against ghostty.org project docs fetched this session. One claim partially refuted; all others held.

PARTIALLY REFUTED
- "Not a multiplexer: no session persistence" (§5) — overbroad as written. The binary's own config docs for `window-save-state` (macOS): "Whether to enable saving and restoring window state. Window state includes their position, size, tabs, splits, etc. Some window state requires shell integration, such as preserving working directories." With `always`, layout, tabs, splits, and working directories persist across app exits — a limited but real form of session persistence, and the brief itself lists `window-save-state` under 1.2. The narrower claims in the same sentence — no detach/reattach, no remote-surviving sessions, running processes do not survive, SSH drop = session gone — held (no `detach`/`reattach`/`persist` anywhere in the 3,900-line config docs; 1.3.0 release notes discuss no terminal-session persistence). Suggested wording: "no process/session survival; only window layout + cwd restore via window-save-state on macOS."

HELD (each verified against binary or project docs)
- "No account/login/telemetry requirement" (§1) — held. Nothing in 200 config keys; `+crash-report` exists but its own help says "This command currently only supports listing crash reports. Viewing and sending crash reports is unimplemented" — reports are local, sending manual/unimplemented. Worth a footnote that the crash-report machinery exists.
- "Windows: explicitly not planned" (§1, §5) — held, and now firsthand: 1.3.0 release notes state verbatim "To answer a common request, support for Microsoft Windows is still not planned." Upgrade the ledger's "UNVERIFIED firsthand" to PROJECT DOCS.
- "macOS CLI only runs +actions" (§1) — held. `+help` states verbatim: "On macOS, launching the terminal emulator from the CLI is not supported and only actions are supported. Use `open -na Ghostty.app` instead." Even the `+new-window` action returns "+new-window is not supported on this platform" on macOS.
- "Zero AI features; nothing AI-related in 200 config keys or 85 actions" (§4) — held. Grep of full `+show-config --default --docs` and `+list-actions --docs` for AI/LLM/agent/assistant/copilot/model-vendor terms: the sole hit is the icon doc's "hand-created by artists (no AI)".
- "No concept of agent, task, worktree, approval, or risk" (§4) — held. Whole-word grep across config docs and actions: only incidental English uses ("completed their task", "security risk", cursor-style `block`).
- "No blocks/structured output" (§5) — held; only OSC 133 semantic-prompt support, which the brief already credits.
- "No command history database" (§5) — held; no history-related config key or action.
- "No workflows/notebooks" (§5) — held.
- "No built-in SSH client" (§5) — held; the only ssh surface is `shell-integration-features` `ssh-env`/`ssh-terminfo` (both off by default: `cursor,no-sudo,title,no-ssh-env,no-ssh-terminfo,path`) and `+ssh-cache`, all wrappers around the user's own ssh.
- "No cloud services of any kind; no login" (§5) — held (Sparkle update checks are the only network touch surfaced by config; `auto-update` key present and empty by default).

DATE/STALENESS CHECKS (2025–2026 claims)
- All release dates confirmed against ghostty.org/docs/install/release-notes fetched this session: 1.0.1 Dec 31 2024, 1.1.0 Jan 30 2025, 1.2.0 Sep 15 2025, 1.3.0 Mar 9 2026, 1.3.1 Mar 13 2026. Not stale: 1.3.1 is still the latest published release as of Aug 2026, so "current installed version" remains correct.
- 1.0.0 Dec 26 2024: the release-notes index lists nothing older than 1.0.1, so this stays UNVERIFIED against project docs, as the brief already flags.
- Minor omission, not an error: the brief's §3 skips the patch releases 1.1.1/1.1.2 (Feb 13 2025), 1.1.3 (Mar 24 2025), 1.2.1 (Oct 6 2025), 1.2.2 (Oct 8 2025), 1.2.3 (Oct 23 2025).
- Incidental confirmations while checking: counts 200 config keys / 85 actions / 463 themes reproduce exactly; `clipboard-paste-protection = true`, `title-report = false`, `image-storage-limit = 320000000`, `undo-timeout = 5s`, `shell-integration = detect`, `scrollbar = system`, `macos-applescript = true`, `term = xterm-ghostty` all match; command palette is `super+shift+p`, search is `super+f`; Sparkle.framework, Ghostty.sdef, and Metadata.appintents present in the bundle; no LICENSE file in the .app (consistent with the ledger's caveat).

## 4. kitty

# kitty — competitive brief (as installed, August 2026)

## 1. IDENTITY
- GPU-accelerated terminal emulator by Kovid Goyal; first released 2017. Installed here: **kitty 0.48.2** (current release, 2026-07-30). Homebrew cask; `/opt/homebrew/bin/kitty` is a shell-script shim to `/Applications/kitty.app/Contents/MacOS/kitty` (plus a separate `kitten` Go binary, also 0.48.2).
- Platforms: Linux, macOS, some BSDs. No Windows. Engine: C + Python core, Go for the `kitten` CLI/kittens, OpenGL rendering.
- License GPLv3. Free; no account, no login, no cloud service, no pricing tier of any kind.

## 2. HEADLINE FEATURES
- **Graphics protocol** (kitty's own, now an ecosystem standard): RGB/RGBA/PNG, alpha blending, z-index above/below text, animation with delta frames, shared-memory transmission, Unicode placeholders, relative placements. `icat` kitten displays images/URLs/directories inline, incl. animated PNG/WebP.
- **24 bundled kittens** (from `kitty +kitten` listing): panel, broadcast, notify, diff, quick_access_terminal, ssh, command_palette, resize_window, hyperlinked_grep, transfer, choose_files, hints, pager, remote_file, icat, choose_fonts, show_key, clipboard, themes, ask, query_terminal, dnd, desktop_ui, unicode_input.
- **Remote control**: `kitten @` with 39 subcommands (launch, ls, get-text, send-text/send-key, get/set-colors, goto-layout, env, signal-child, run, …) over TTY, Unix socket (`--listen-on`/`KITTY_LISTEN_ON`), or SSH. Off by default (`allow_remote_control`); optional password mode triggers a per-action user permission prompt.
- **Layouts**: 7 built-in — fat, grid, horizontal, splits, stack, tall, vertical; `splits` gives arbitrary binary splits. Tabs, OS windows, detach-tab/detach-window. ~142 mappable actions (counted via `kitty.actions.get_all_actions`).
- **Sessions**: declarative startup session files (`--session`, tabs/windows/layouts/programs); since 0.43, interactive save-and-switch of live sessions.
- **ssh kitten**: transparent wrapper that installs shell integration on the remote, ships terminfo, reuses connections for latency. **transfer kitten**: file transfer over the TTY itself with an rsync-like delta protocol. **diff kitten**: side-by-side diff incl. `ssh:host:path` remote files.
- **panel kitten**: any CLI program drawn as a GPU-accelerated desktop panel/dock/wallpaper layer; works on macOS (NSWindow levels) and Wayland wlr-layer-shell. **quick_access_terminal**: Quake-style drop-down terminal with its own conf file.
- **Hyperlinks**: OSC 8 emit + open handling with configurable actions; `hints` kitten select-and-act on url/path/hash/hyperlink/ip/line/linenum/regex/word; `hyperlinked_grep` wraps ripgrep (execs external `rg`) to make results clickable.
- **unicode_input** kitten: search-by-name/code/emoji character picker. **command_palette** kitten: fuzzy-browse and trigger every mapped action.
- kitty keyboard protocol (unambiguous key reporting, widely adopted by other terminals/TUIs); shell integration for zsh/bash/fish (prompt jumps, last-command-output capture).

## 3. RECENT (2025–2026), from the project changelog
- 0.40.0 (2025-03-08): text-sizing protocol — multiple font sizes on one screen (first terminal to do so); OpenType variable font support.
- 0.42.0 (2025-05-11): quick_access_terminal kitten; panel kitten expanded incl. macOS; notify kitten with icons/buttons/updates; Wayland fractional scaling + blur. (0.41.0, 2025-03-29, per-release attribution of these two kittens is fuzzy in summaries — spring 2025 either way.)
- 0.43.0 (2025-09-28): live sessions (save/switch on a keypress), native configurable scrollbar, multiple-cursors escape protocol.
- 0.44.0 (2025-11-03): `env` directive reading vars from the login shell.
- 0.45.0 (2025-12-24): choose_files fuzzy file picker kitten; paste-events protocol; animated PNG/WebP in icat; copy_last_command_output action.
- 0.46.0 (2026-03-11): command palette; pixel + momentum scrolling in scrollback; mouse tab dragging and border resizing.
- 0.47.0 (2026-05-19): dnd (drag-and-drop) kitten; OSC 9;4 progress bars; automatic config reload. 0.47.3 (2026-06-12): macOS Secure Input indicator; security fix for color-control escape injection.
- 0.48.0 (2026-07-18): vertical tab bar (`tab_bar_edge` left/right); graphics-protocol transient-image hints. 0.48.2 (2026-07-30) current.

## 4. AI/AGENT STORY
- **None built in.** No AI feature, no LLM hook, no agent concept, no account, no telemetry surface. The kitten list, `kitty --help`, and the entire 2025–2026 changelog contain no AI item.
- What agent tooling actually uses: the **remote-control API** — `kitten @ ls` (JSON state), `get-text` (read a window's screen/scrollback), `send-text`, `launch` — is a complete scriptable surface an external agent can drive over a socket. Gating is kitty's own: `allow_remote_control` plus optional password with per-action user prompts. This is generic automation kitty ships for humans; anything "agentic" on top is third-party.
- OSC 9;4 progress reporting and the notify kitten (works over SSH) give long-running jobs — including agent-run jobs — visible progress and desktop notifications, but kitty does not know or claim what produced them.

## 5. DELIBERATE ABSENCES
- **tmux / multiplexers**: FAQ states "terminal multiplexers are a bad idea"; kitty ships its own windows/tabs/layouts/sessions instead and concedes only remote persistence as the gap. No compatibility shims for tmux breakage.
- **Sixel**: never implemented; kitty wrote its own graphics protocol whose stated design goals (pixel placement, alpha, terminal need not decode formats, animation) sixel cannot meet. (Long-standing wontfix on the GitHub tracker — issue number UNVERIFIED.)
- **Non-monospace / free-form text layout**: refused; strictly character-cell display is what makes GPU alpha-mask glyph caching fast (FAQ).
- **Windows**: not supported and absent from all docs; Linux/macOS/BSD only. (An explicit "never" statement: UNVERIFIED.)
- **GUI settings**: none exists — plain-text kitty.conf only (observed absence; not documented as a stated refusal).
- **App icon**: will not change — tribute to the author's deceased cat (FAQ).

## 6. EVIDENCE LEDGER
- Version 0.48.2; kitten list (24); `kitten @` subcommand list (39) and password/permission model; layouts list (via `kitty +runpy` on `kitty.layout.interface.all_layouts`); action count 142 (via `kitty.actions.get_all_actions`); ssh/transfer/diff/panel/quick_access_terminal/choose_files/unicode_input/command_palette/notify/icat/hints capabilities; hints' "kitty hyperlink handling"; hyperlinked_grep requiring external `rg`; `--session` file format; Homebrew shim → kitty.app: **binary, verified on this machine**.
- Release dates and per-version features (section 3); graphics-protocol capability list and design goals; FAQ reasoning on tmux, character-cell display, icon: **project docs** (sw.kovidgoyal.net changelog / graphics-protocol / FAQ, fetched 2026-08). Per-kitten version attribution for quick_access_terminal/panel (0.41 vs 0.42): docs, **low confidence on the exact minor version**.
- GPLv3 license, C/Python/Go composition, 2017 first release, protocol adoption by other terminals (Ghostty/WezTerm/Konsole), kitty-keyboard-protocol adoption: **project docs + third party (Wikipedia/GitHub)**; not provable from the binary.
- Sixel wontfix issue number; any explicit "no Windows ever" or "no AI ever" statement: **UNVERIFIED** — the absences themselves are verified (nothing in binary or docs), the quotable refusals are not.
- "No telemetry": inferred from absence of any network/account surface in binary help and docs; no affirmative project statement fetched — **UNVERIFIED as a quote, verified as an observed absence**.

## CORRECTIONS

Re-verified 2026-08-18 against the installed binary (kitty/kitten 0.48.2 at `/opt/homebrew/bin/`, shim → `/Applications/kitty.app`), sw.kovidgoyal.net (FAQ, changelog, homepage, conf, graphics-protocol — fetched live), and the GitHub tracker via `gh api`.

**Refuted (1):**

- **§5 Sixel — "Long-standing wontfix on the GitHub tracker" — REFUTED as characterized; the absence itself holds.** The canonical issue is **#2511** ("[RFC] Sixel support", 2020; #4952 and #8696 were closed as duplicates of it — resolving the ledger's UNVERIFIED issue number). None of the three is closed "not planned"/wontfix; all are state `CLOSED`, reason `COMPLETED` (closed for inactivity, not refusal). Kovid Goyal's on-record position in #2511 is the opposite of a wontfix: *"I have no interest personally in implementing an inferior graphics protocol in kitty… That said, I wont refuse a patch to implement it on top of the existing graphics support, provided I was reasonabl confident the person implementing it would stick around to maintain it as well."* Later in the same thread he actively coaches a contributor's sixel implementation ("Good progress, now try… Sending an image larger than the screen"). Also, the FAQ contains no sixel entry at all, so no FAQ-style refusal exists to quote. The absence is nonetheless real and verified three ways: zero `sixel` matches in the live changelog, conf docs, and graphics-protocol page; zero matches in the installed 0.48.2 app bundle's Python sources. Correct framing: **unimplemented and unwanted by the maintainer, but explicitly open to a maintained third-party patch — not a refusal.**

**Confirmed absence claims:**

- §1 No Windows — held. (Homepage's 26 "windows" hits are all kitty/OS-window UI features; zero Microsoft-Windows platform mentions; brief's own "explicit never: UNVERIFIED" stands.)
- §1 No account / login / cloud / pricing — held.
- §4 No AI / LLM / agent / telemetry — held. (Whole-word grep of `kitty --help` and `kitten @ --help`: zero hits — a naive substring grep false-positives on "av**ai**lable"; live changelog through 0.48.2: no AI/LLM/agent item.)
- §5 tmux: "bad idea", no shims — held. (FAQ verbatim, fetched live: "First, terminal multiplexers are a bad idea, do not use them, if at all possible.")
- §5 Non-monospace refused — held. (FAQ verbatim: "it is a strictly character cell based display" enabling GPU alpha-mask caching.)
- §5 GUI settings: none — held, one caveat: `kitten themes` and `kitten choose-fonts` are interactive (terminal-UI) configuration editors that rewrite kitty.conf and signal a live reload, so "plain-text kitty.conf only" slightly undersells the config UX; no graphical settings dialog exists.
- §5 App icon will not change — held, now quotable: FAQ verbatim, "The kitty icon was created as tribute to my cat of nine years who passed away, as such it is not going to change."
- §6 No telemetry (observed absence) — held. (Only outbound-network surface found: `kitten themes --cache-age` fetching the community theme catalog — a download, not telemetry.)

**2025–2026 dated claims — checked against the live changelog, none stale:** all ten version/date pairs in §3 match exactly (0.40.0 2025-03-08 → 0.48.2 2026-07-30), including the 0.47.3 security fix (CVE-2026-54057). 0.48.2 is still the latest release as of 2026-08-18, so "current" in §1 remains true. One hedge can be retired: the changelog attributes both quick_access_terminal and the expanded panel kitten to **0.42.0 (2025-05-11)**, so §3's "0.41 vs 0.42 fuzzy" and the ledger's "low confidence on the exact minor version" are resolved in favor of 0.42.0.

## 5. Alacritty

ALACRITTY — COMPETITIVE BRIEF (verified against installed binary, August 2026)

1. IDENTITY
- Terminal emulator only. Self-description from the binary's help: "A fast, cross-platform, OpenGL terminal emulator."
- Installed here: alacritty 0.17.0 (94e7c88), Homebrew cask symlinked from /Applications/Alacritty.app; universal binary (x86_64 + arm64).
- Platforms: BSD, Linux, macOS, Windows. Engine: Rust, OpenGL renderer (winit/glutin stack).
- License: Apache-2.0. Free. No account, no login, no telemetry, no network features of any kind — the binary has no flag or config key that touches a network.
- macOS build is adhoc-signed, TeamIdentifier not set, not notarized (codesign output). The quarantined app hangs on Gatekeeper when launched headless — I had to strip quarantine from a /tmp copy to interrogate it.

2. HEADLINE FEATURES
- GPU-rendered throughput and low latency; historically the benchmark others measure against.
- Vi mode (Ctrl+Shift+Space): full keyboard navigation of viewport + scrollback with ~47 actions (motions, semantic/word/paragraph movement, normal/line/block/semantic selection, Open, CenterAroundViCursor, inline and semantic search).
- Scrollback search: regex, forward/backward (macOS Cmd+F / Cmd+B; Vi mode `/` and `?`), with search history, SearchDeleteWord, focus-next/previous match.
- Hints: regex- or OSC-8-hyperlink-driven matchers over the visible screen; each hint fires a built-in action (Copy/Paste/Select/MoveViModeCursor) or pipes to an external command; keyboard-label selection (default alphabet "jfkdls;ahgurieowpq", default binding Ctrl+Shift+O), mouse hover+click; default shipped hint is a URL matcher piped to `open`.
- Multi-window from one process: `CreateNewWindow`, `--daemon` (no initial window), and IPC via `alacritty msg` over a Unix socket (`ipc_socket = true` by default): `create-window`, `config` (live runtime config override, per-window or all windows, `--reset`), `get-config`.
- macOS-exclusive native window tabs since 0.14.0: CreateNewTab (Cmd+T bound by default), SelectTab1-9/Last/Next/Previous. These are macOS's own window-tabbing of full windows, not an internal tab implementation.
- Config: single TOML file, live-reload on by default, `alacritty migrate` for format upgrades, `-o` runtime overrides, system-wide fallback /etc/alacritty/alacritty.toml (0.16.0). No GUI settings.
- Scrollback: default 10,000 lines, hard cap 100,000 (man page states the limit).
- Shell completions shipped for zsh/bash/fish; man pages alacritty(1), alacritty-msg(1), alacritty(5), alacritty-bindings(5) installed with the cask.

3. RECENT (2025-2026)
- 0.15.0 — 2025-01-13: AlwaysOnTop window level; activation tokens in `msg create-window`; kitty keyboard protocol fix.
- 0.15.1 — 2025-02-16: `--daemon` socket error reporting; URL hints stop before backslashes.
- 0.16.0 — 2025-10-18: `alacritty msg get-config` (runtime config readback); Vi motions `*`, `#`, `{`, `}` and `Y`; system-wide config fallback; Unicode 17; touch zoom.
- 0.16.1 — 2025-10-20: patch follow-up.
- 0.17.0 — 2026-04-06 (the installed version): mouse-wheel bindings (WheelUp/WheelDown bindable); TOML 1.1 syntax; Wayland resize_increments; built-in font covers U+1FB82–U+1FB8B; IME disabled in Vi mode on X11.
- 0.18.0-dev (unreleased): Windows "Open Alacritty here" context menu; X11/vi-mode fixes. Cadence is ~2 releases/year, all terminal-emulation refinement — no new product surface.

4. AI/AGENT STORY
- None, and none planned that any shipped artifact shows. Zero AI/agent/LLM references in `--help`, `msg --help`, all four man pages, or the 0.15-0.18 changelog. No blocks, no command model, no cloud, no MCP, nothing observes or gates what runs in the PTY. An agent CLI runs in Alacritty exactly as in any dumb terminal. Its only automation affordances are generic: IPC config/window control via `alacritty msg`, and hints piping matched text to arbitrary commands.

5. DELIBERATE ABSENCES
- The README states the philosophy verbatim: "By integrating with other applications, rather than reimplementing their functionality, it manages to provide a flexible set of features with high performance" and "This means you won't find things like tabs or splits (which are best left to a window manager or terminal multiplexer) nor niceties like a GUI config editor."
- Splits: refused entirely — use tmux or the window manager. Tabs: still refused as a feature; the macOS "tabs" are delegation to the OS's native window tabbing, which is the philosophy applied rather than reversed (Linux/Windows get nothing).
- No GUI config editor, no settings UI, no profiles/themes system in-app (themes = importing TOML files; a separate alacritty-theme repo).
- Config surface confirms further absences (no key exists in alacritty(5)): no font ligatures, no image/graphics protocol (sixel/kitty graphics), no scrollbar UI, no session restore, no SSH integration, no scripting language, no plugins.
- No paid signing: macOS builds are adhoc-signed and unnotarized (verified via codesign), so Gatekeeper warns on first launch.
- Mirror value for Tervin: Alacritty's bet is that everything above bytes-on-a-grid belongs to other programs. Tervin's bet is the opposite — that Blocks/Threads/Rules belong in the terminal. Alacritty is the strongest existing argument that a terminal can win on correctness + speed + honesty of scope alone, and its refusal list is close to Tervin's own instant-reject list minus the product layer.

6. EVIDENCE LEDGER
- BINARY (highest confidence): version 0.17.0 (94e7c88); full CLI surface (`--daemon`, `--hold`, `--print-events`, `--ref-test`, `-o` overrides, `--socket`, `-e`); `msg create-window|config|get-config` incl. per-window/-1-all and `--reset`; `migrate` incl. `--dry-run`; adhoc signature + quarantine behaviour; universal binary; shipped completions.
- SHIPPED MAN PAGES (project's own docs, installed with this exact version): vi-mode action list and Ctrl+Shift+Space default; search actions and Cmd+F/Cmd+B macOS defaults; hints schema, default alphabet, Ctrl+Shift+O example binding, default URL hint; scrollback 10,000 default / 100,000 cap; ipc_socket and live_config_reload defaults true; tab actions marked "macOS exclusive"; absence of ligature/graphics/scrollbar/profile keys.
- PROJECT DOCS (GitHub, master): scope quotes from README; features.md descriptions of vi mode/search/hints/multi-window; Apache-2.0; platform list; changelog feature attribution per version; "Bindings to create and navigate tabs on macOS" attributed to 0.14.0.
- GITHUB API: release dates (0.15.0 2025-01-13, 0.15.1 2025-02-16, 0.16.0 2025-10-18, 0.16.1 2025-10-20, 0.17.0 2026-04-06).
- UNVERIFIED: "no telemetry" is an inference from the absence of any network code path in docs/CLI, not an audit of the source; "no AI planned" is absence of evidence in shipped artifacts and changelog, not a roadmap statement; the reasoning behind not paying for Apple notarization (widely attributed to donation-funded budget) was not confirmed in project docs; ligature refusal's canonical rationale (issue #50) not re-fetched this session — the absence of the config key is what's verified; "benchmark others measure against" is reputation, not a measurement made here.

CORRECTIONS

Method: installed shipped man pages (alacritty(1), alacritty-msg(1), alacritty(5), alacritty-bindings(5), gunzipped from /opt/homebrew/share/man), Info.plist, codesign/spctl/xattr on /Applications/Alacritty.app, GitHub releases API, and README.md/CHANGELOG.md at master (fetched 2026-08-18). The installed binary itself hangs when launched (quarantined + adhoc-signed, as the brief notes), so CLI-surface claims were verified against the man pages shipped with this exact version rather than by re-running `--help`.

Absence claims — none refuted; every one checked held:
- "no network features of any kind — no flag or config key that touches a network": held (only URL strings in alacritty(5) are doc links and the default hint regex; no telemetry/update/account/network key; no network flag in alacritty(1)).
- "No GUI settings" / "no GUI config editor, no settings UI": held (README master, lines 104–106, quote verbatim).
- "no profiles/themes system in-app": held (no profile key in alacritty(5)).
- Splits refused / tabs refused as internal feature: held (README: "you won't find things like tabs or splits"; bindings(5) tab actions are the macOS native window-tabbing set: CreateNewTab, SelectTab1–9/Last/Next/Previous).
- No font ligatures: held (zero "ligature" hits in alacritty(5) 0.17.0).
- No image/graphics protocol (sixel/kitty): held (zero "sixel"/"graphic" config keys).
- No scrollbar UI: held (zero hits).
- No session restore: held (zero "session"/"restore" hits).
- No SSH integration: held (the only "ssh" in alacritty(5) is the `ssh:` scheme inside the default URL-hint regex).
- No scripting language, no plugins: held (zero hits).
- AI/agent story "None": held (zero AI/agent/LLM matches in all four installed man pages and the full master CHANGELOG; the only "ai" substrings are inside "magenta").
- No paid signing / unnotarized: held and re-confirmed on the live app: `codesign -dv` shows `Signature=adhoc`, `TeamIdentifier=not set`, flags=0x2(adhoc); `spctl -a` says "rejected"; com.apple.quarantine present.
- Scrollback hard cap 100,000: held (alacritty(5): "Limited to 100000.", default 10000).
- 0.18.0-dev "no new product surface": held (master changelog 0.18.0-dev contains only packaging fixes — alacritty-escapes(7) missing from macOS install, Windows "Open Alacritty here" — plus X11, Apple-events-permission, and vi-mode ParagraphUp fixes).

2025-2026 dated claims — all checked against the GitHub releases API on 2026-08-18, all exact: 0.15.0 2025-01-13, 0.15.1 2025-02-16, 0.16.0 2025-10-18, 0.16.1 2025-10-20, 0.17.0 2026-04-06. The 0.16.0 feature attribution (msg get-config, vi motions * # { } and Y, /etc/alacritty fallback, Unicode 17, touch zoom) matches the changelog verbatim. 0.17.0 remains the latest release; "the installed version" is current, not stale.

Two updates the brief should absorb (not refutations):
1. "all four man pages" undercounts by one: 0.17.0 introduced a fifth manpage, alacritty-escapes(7), but it is missing from the macOS install — the 0.18.0-dev changelog fixes exactly that ("Fixed alacritty-escapes(7) manpage missing from macOS install"). The four-man-page count is true of this cask install, not of the project's docs.
2. The distribution channel named in IDENTITY is dying: `brew info --cask alacritty` now reports "Deprecated because it does not pass the macOS Gatekeeper check! It will be disabled on 2026-09-01." This strengthens the unnotarized-build claim but means "Homebrew cask" stops being an install route within weeks of this brief's date.

Refuted: nothing. Every absence claim tested against the shipped man pages, the live app bundle, or the project's own README/changelog survived.

## 6. WezTerm

WEZTERM — COMPETITIVE BRIEF (as shipped August 2026)

1. IDENTITY
- Cross-platform GPU-accelerated terminal emulator AND multiplexer, written in Rust by Wez Furlong (@wez); explicitly "a spare time project" funded by donations (GitHub Sponsors/Patreon/Ko-Fi/Liberapay).
- Platforms: Linux, macOS, Windows 10+, FreeBSD, NetBSD.
- Engine: Rust; GPU rendering with WebGPU-backed frontend (configurable GPU selection), OpenGL fallback.
- License: MIT ("Copyright (c) 2018-Present Wez Furlong"); bundled fonts under OFL 1.1.
- Pricing: free, open source. No account, no login, no telemetry-gated features.
- Repo: github.com/wezterm/wezterm (~28.4k stars, ~1.7k forks).

2. HEADLINE FEATURES
- Lua configuration: single `wezterm.lua` (search order: `--config-file` flag → `$WEZTERM_CONFIG_FILE` → exe-adjacent (Windows portable) → `$XDG_CONFIG_HOME` → `~/.config/wezterm/` → `~/.wezterm.lua`). Hot-reloads on change; modular via `require`; the config file is a full Lua program (event handlers, key tables, per-window logic). No GUI settings surface exists.
- Built-in multiplexer with domains: local, Unix-socket, SSH, and TLS domains. SSH domains spawn a wezterm mux daemon on the remote host (a compatible wezterm binary must be installed there); domains auto-populate from `~/.ssh/config` in both plain-SSH and multiplexing variants. Mux sessions survive client disconnect and reattach. TLS domains bootstrap keys over SSH then reconnect via certificate. Docs' own caveat: "multiplexing is still a young feature and is evolving rapidly."
- tmux control mode (`tmux -CC`) as a mux domain: native wezterm tabs/panes for a remote tmux session, ~2000 lines of history sync, tmux 2.7 and 3.4+ (merged March 2025 — see RECENT).
- Panes: horizontal/vertical splits, `inactive_pane_hsb` dimming, colorable split lines; panes scriptable/addressable from CLI (`wezterm cli split-pane`, `send-text`, `get-text`, `spawn`, `list`).
- Tab bar: two modes via `use_fancy_tab_bar` — "fancy" (native-look, `window_frame` fonts/colors) and "retro" (cell-styled, fully colorable per active/inactive/hover state); `tab_bar_at_bottom`, `hide_tab_bar_if_only_one_tab`, `format-tab-title` Lua event for arbitrary tab content.
- Fonts: ligatures, color emoji, font fallback, true color, dynamic color schemes; underline/double-underline/italic/strikethrough rendering.
- Images: iTerm2 inline-image protocol plus its own `wezterm imgcat` subcommand (with a nonstandard `doNotMoveCursor=1` extension); Kitty graphics protocol support; Sixel "experimental". Docs' own caveat: "the image protocol isn't fully handled by multiplexer sessions at this time."
- Workspaces: named groups of mux windows ("similar concept" to tmux sessions); switch via `SwitchToWorkspace`/`SwitchWorkspaceRelative`/launcher; layouts pre-definable in `gui-startup`/`mux-startup` events. No built-in persistence across app restarts (see ABSENCES).
- Also: built-in SSH client with native tabs, serial-port sessions, searchable scrollback, Quick Select mode, Copy Mode, hyperlinks, shell integration, bracketed paste.

3. RECENT (2025–2026)
- tmux control mode: PR #6602 opened 2025-01-25, merged 2025-03-07 (author joexue) — completes the long-requested `-CC` integration (original issue #336 from 2020).
- Continuous nightly changes (in the unreleased changelog section; individual items undated on the page): DECRQCRA disabled by default "to prevent silent screen scraping" (re-enable via `enable_checksum_rectangular_area`); Wayland backend being reimplemented ("may be more unstable than usual"); X11 drag-and-drop; nucleo fuzzy matcher; ConEmu-style progress escape sequence; `wezterm imgcat --position/--no-move-cursor/--hold`; `wezterm record -o`; macOS notifications via UNUserNotificationCenter; serial moved to serial2 crate; Unicode Legacy Computing block glyphs; window_frame alpha (transparent fancy tab bar).
- Commit activity is current: commits on 2026-08-18, -17, -15, -12, -10, -05 (deps, docs, RIS reset behavior, line-editor work). The project is alive, in nightly form.
- NO new stable release: latest tagged release remains 20240203-110809-5046fc22 (Feb 3, 2024) — 2.5 years old as of today. Issue #7825 ("Please keep creating stable releases", opened 2026-06-04) documents user frustration; it is closed, with no committed cadence visible (closing rationale UNVERIFIED). Everything since Feb 2024, including tmux control mode, ships only in nightlies.

4. AI/AGENT STORY
- Nothing built in. WezTerm ships no AI, no agent runtime, no LLM hookup, no blocks/structured output, and the project has announced none.
- The enabler is its scriptable CLI: `wezterm cli send-text / get-text / spawn / split-pane / list` lets any external process read pane content and inject input. Third parties have built on this: "wezterm-mcp" MCP servers that spawn/drive Claude Code in panes; "WezTerm Agent Deck" (a Claude Code monitoring skill watching agent state across panes); blog workflows pairing WezTerm + Neovim + Claude Code notifications. All third-party; none affiliated with the project.
- One fork exists on this thesis: Unterm, an MIT-licensed WezTerm fork marketed as "a terminal AI agents can control" via MCP (third-party claim; capabilities UNVERIFIED).
- Competitive read: agents can OBSERVE and DRIVE WezTerm from outside, but there is no permission gating, no risk classification, no consent surface — an MCP client with pane access can read scrollback and type anything.

5. DELIBERATE ABSENCES
- No stable-release cadence: releases happen when the maintainer cuts one; users are pointed at nightly. Not documented as policy, but 2.5 years of practice and a closed request issue (#7825) make it de facto. (Stated reasoning: none found — UNVERIFIED as an explicit stance.)
- No GUI settings/profile system: configuration is exclusively Lua files. Docs present this as the design ("high degree of flexibility"); no explicit refusal statement found.
- No built-in session persistence across app restarts: workspaces are labels over live mux state and die with the process. Filled by third-party Lua plugins (resurrect.wezterm — periodic-save/restore, with known layout-corruption reports; wezterm-sessions as an alternative). Long-standing discussion #1665; no first-party plan found.
- DECRQCRA (screen-checksum query) deliberately disabled by default in nightly, project's own reasoning: prevents applications silently scraping screen contents.
- No AI features of any kind (see section 4) — absence by inactivity, not a published refusal.

6. EVIDENCE LEDGER
- Identity, platforms, Rust/mux description, sponsorship, star count: project docs (wezterm.org front page) + GitHub repo page.
- MIT license, copyright line: LICENSE.md raw from the repo (primary source).
- Feature list incl. ligatures, Kitty graphics, Sixel-experimental, SSH client, serial, Quick Select/Copy Mode: wezterm.org/features.html (project docs).
- imgcat, iTerm2 protocol, doNotMoveCursor extension, mux-image caveat: wezterm.org/imgcat.html (project docs).
- Lua config search order, hot reload, multi-evaluation caveat: wezterm.org/config/files.html (project docs).
- Domains/SSH domains/TLS bootstrap/"young feature" quote, remote-wezterm-required: wezterm.org/multiplexing.html (project docs).
- Tab bar fancy/retro options, inactive_pane_hsb: wezterm.org/config/appearance.html (project docs).
- Workspaces semantics and silence on persistence: wezterm.org/recipes/workspaces.html (project docs).
- Latest stable = 20240203, no newer tag: github.com/wezterm/wezterm/releases (primary). A search-result claim of a "2026.01 release with Vulkan 1.3" contradicted this and is FALSE per the releases page — discarded.
- tmux control mode dates/scope: PR #6602 (primary). 
- 2026 commit dates: github.com/wezterm/wezterm/commits/main (primary).
- Nightly change items incl. DECRQCRA reasoning: wezterm.org/changelog.html "Continuous/Nightly" section (project docs); per-item dates not given there — dating of individual nightly items UNVERIFIED.
- Issue #7825 open date/closure: GitHub issue (primary); maintainer's closing response not retrieved — UNVERIFIED.
- MCP servers, Agent Deck, Unterm fork, AI workflow posts: third party (LobeHub, mcpmarket.com, note.com, unterm.app) — existence verified as listings only; behavior UNVERIFIED.
- resurrect.wezterm behavior and layout-corruption reports: third party (plugin README, blog posts).
- Binary: NOT consulted — WezTerm is not installed here and installing was out of scope; every claim above is docs- or repo-sourced, none observed from a running binary.

CORRECTIONS

Method: WezTerm is confirmed absent locally (login-shell `command -v wezterm` exits 1; no /Applications/WezTerm.app; no Homebrew binary), so all evidence below is from wezterm.org and github.com/wezterm/wezterm fetched 2026-08-18.

Refuted:
1. §5 "No AI features of any kind — absence by inactivity, not a published refusal." REFUTED on the characterization. The refusal is published, explicit, and the maintainer's own. Discussion #5565 ("Plan to integrate AI.", opened June 2024, now closed and locked), wez in reply: "If you're using the current colloquial definition of AI, then no; it it is a terrible idea to integrate that directly into the terminal." [sic]. There is also issue #6483 ("AI integration") on the same theme. The absence itself is real; the brief should recategorize it from "inactivity" to an on-record first-party refusal — which also weakens §4's framing that the project has merely "announced none".
2. §2 / §5 "No built-in session persistence across app restarts: workspaces are labels over live mux state and die with the process." REFUTED as written; needs narrowing. With a first-party unix domain, mux state lives in `wezterm-mux-server`, a separate process for which the GUI is only a client: the docs show `config.unix_domains`, `wezterm connect unix` for manual reattach, and `config.default_gui_startup_args = { 'connect', 'unix' }` ("This causes wezterm to act as though it was started as `wezterm connect unix` by default, connecting to the unix domain on startup"), with windows/tabs persisting until closed. The brief contradicts itself: §2 already states "Mux sessions survive client disconnect and reattach." Quitting and relaunching the GUI app therefore does not lose sessions when a unix domain is configured. What is genuinely absent — and what discussion #1665 and resurrect.wezterm actually address — is persistence across mux-server death or host reboot, and it is not the default configuration. Suggested wording: "No session persistence across mux-server death or reboot, and none by default; GUI-restart survival requires opting into a unix domain."

Held (checked against primary sources):
- §1 "No account, no login, no telemetry-gated features" — held. (Minor nuance available: `check_for_updates` polls the release server by default, but no feature is gated on it.)
- §2 "No GUI settings surface exists" / §5 "No GUI settings/profile system" — held. Configuration is Lua files only; no counter-evidence anywhere in the docs.
- §3/§5 "NO new stable release" / no stable-release cadence — held. Releases page still shows 20240203-110809-5046fc22 (Feb 3, 2024) as latest; predecessors Jan 2024 and Jul 2023.
- §4 "no permission gating, no risk classification, no consent surface" on the CLI/mux control path — held. The only anti-scraping measure found is the escape-sequence-level DECRQCRA default-off, which the brief already covers; `wezterm cli` itself is ungated.
- §5 DECRQCRA disabled by default — held, verbatim in the nightly changelog: "DECRQCRA is now disabled by default to prevent silent screen scraping. Set `enable_checksum_rectangular_area = true` to re-enable it."

2025–2026 dated claims, checked:
- PR #6602 opened 2025-01-25, merged 2025-03-07, author joexue, ~2000 lines history sync, tested under tmux 3.4 and 2.7 — all confirmed against the PR.
- Issue #7825 opened 2026-06-04, closed, title as quoted — confirmed; closing rationale still not visible in the rendered page, so the brief's UNVERIFIED marker is correct.
- Commit dates 2026-08-18, -17, -15, -12, -10, -05 — confirmed exactly against commits/main (subjects match: deps, docs, RIS reset, termwiz line-editor).
- Stars ~28.4k, forks ~1.7k; "spare time project" wording; four donation channels — confirmed on the repo page.
- NetBSD in the platform list — confirmed; front page reads "Runs on Linux, macOS, Windows 10, FreeBSD and NetBSD".
- Nightly items — all confirmed present in the changelog's nightly section except one: "window_frame alpha (transparent fancy tab bar)" could not be found there. Not disproven, but UNCONFIRMED; treat that single item as possibly stale or misattributed to nightly.
- No other stale or wrong dated claims found; the brief's own discard of the fake "2026.01 Vulkan release" is consistent with the releases page.

## 7. Hyper

1. IDENTITY
- Hyper: open-source terminal emulator "built on open web standards" — an Electron app rendering the terminal with xterm.js and a React UI. Maintained (nominally) by Vercel at github.com/vercel/hyper.
- Platforms: macOS (x64 + arm64), Windows x64, Linux (deb, rpm, AppImage, AUR, Nix). Cross-platform is a core pitch.
- License: MIT. Price: free. No account, login, or telemetry-gated features; download-and-run.
- Current shipping version: v3.4.1, published 2023-01-08 — still the "latest" release in August 2026. Last prerelease: 4.0.0-canary.5, July 2023. Hyper 4 was never released.
- ~44.7k GitHub stars, 944 open issues, 100 open PRs.

2. HEADLINE FEATURES
- Extensibility via npm: plugins and themes are plain npm packages (`npm search hyper`), configured in a JavaScript config file (`.hyper.js`); the extension API exposes React components, Redux state, and Electron internals. This is the single reason users historically chose it.
- Web-tech UI: any CSS applies to the chrome; themes are trivially authored. Plugin store/directory on hyper.is.
- Standard terminal basics: tabs, splits, keymaps; WebGL renderer (since Hyper 3) over xterm.js.
- v3.4.0/3.4.1 (the current build) added Sixel image display and initial multiple-profiles support (`profiles` / `defaultProfile` config keys).
- Config-as-code: no settings GUI; everything lives in the JS config file.

3. RECENT (2025-2026)
- Releases: none. No stable release since 2023-01-08 (v3.4.1); no canary since 2023-07-13.
- Repo activity: one commit on the default branch in the whole 2025-2026 window — 2026-05-21, "chore: switch package management to pnpm (#8184)", co-authored by a Vercel employee (styfle) and "Cursor Agent". Before that, the newest commits are April 2024 dependabot dependency bumps. No feature work.
- 2025-07-17: issue #8101 "Is Hyper dead? Stopped working with latest beta of macOS 26" — Hyper fails to render on macOS 26 (Tahoe) betas; open, no maintainer response as of fetch.
- Plugin ecosystem 2025-2026: a thin trickle of community themes/cosmetics still publishes (hyper-liquid-glass 2026-07, @jonaskahn/hyper-kit 2026-08, a material-theme update 2025-10), but the canonical popular plugins (hyperpower, hypercwd, hyper-pane, hyper-search) were last published 2022. Ecosystem is cosmetically alive, functionally frozen.
- The bundled Electron/Chromium in the shipping binary dates from the 2022 build; it has received no security updates since.

4. AI/AGENT STORY
- None. hyper.is and the repo mention no AI features anywhere. No blocks, no command/output structure, no agent runtime, no MCP, no permission model — an AI CLI (Claude Code etc.) runs inside it exactly as it would in any dumb terminal.
- npm registry searches for GPT/Claude/Copilot/AI Hyper plugins return nothing relevant; no meaningful community AI plugin exists.
- One 2026 listicle (medevel.com) claims Hyper "has developed a library of AI plugins in 2026" — contradicted by the registry and the project's own site; treat as false (see ledger).
- Vercel's AI investment goes to v0/AI SDK, not Hyper; the only AI trace in the repo is the Cursor-agent-assisted chore commit.

5. DELIBERATE ABSENCES
- Feature minimalism by philosophy: the stated goal is "speed, stability and the development of the correct API for extension authors" — features are expected to arrive as community plugins, not built-ins (project README/site). So no built-in SSH manager, no session restore, no command palette, no settings UI: all deferred to plugins by design.
- No account/cloud anything — nothing to log into, nothing synced (never stated as a principle, simply never built).
- Beyond that, the current absences (Hyper 4, GPU-native rendering, AI) read as dormancy, not doctrine: issue #5435 "The Future of Hyper" (opened by leerob, 2021-03-24, closed) promised new releases, a new maintainer, and "a sustainable way to fund this project" — none of which visibly materialized after the Jan 2023 release.

6. EVIDENCE LEDGER
- Electron + xterm.js + React, MIT, platforms, npm-plugin model, no login/pricing: project's own site (hyper.is) and repo README. VERIFIED.
- v3.4.1 latest, published 2023-01-08; canary.5 July 2023: GitHub Releases page + GitHub API `releases/latest`. VERIFIED (binary-adjacent: release artifacts listed, e.g. Hyper-3.4.1-mac-arm64.dmg).
- Sixel + profiles in v3.4.x: release notes via search result quoting the changelog. VERIFIED (project's own release notes, secondhand rendering).
- Sole 2026 commit (pnpm switch, 2026-05-21, Cursor Agent co-author) and April-2024 dependabot wall behind it: GitHub API commits endpoint. VERIFIED.
- macOS 26 breakage, no maintainer reply: issue #8101, read directly. VERIFIED as of fetch; "no reply" could change.
- 944 open issues / 100 PRs / 44.7k stars: GitHub UI. VERIFIED (point-in-time).
- Flagship plugins frozen since 2022; cosmetic plugins still trickling in 2026: npm registry API, per-package `time.modified`. VERIFIED.
- No AI plugins: npm search API across gpt/claude/copilot/ai + hyper terms returned no relevant packages. VERIFIED as absence-of-evidence; a plugin outside these search terms could exist.
- medevel "library of AI plugins in 2026" claim: third party, contradicted by registry and hyper.is. UNVERIFIED and almost certainly false.
- Performance reputation — 300-400 MB RAM vs ~30 MB Alacritty, higher input latency, slow large-output rendering: third-party comparisons (dev.to, stackshare, danluu term-latency lineage). UNVERIFIED at these exact numbers (no binary run here — Hyper is not installed and installing was out of scope); the direction (heaviest, slowest tier among major terminals) is consistent across every third-party source found and undisputed by the project (its own Hyper 3 blog post frames performance as the thing needing fixing).
- Bundled Electron unpatched since 2022 build: inferred from release date + no releases since. VERIFIED by inference, not by inspecting the binary.
- "FileCR: last updated June 11, 2026": third-party download site page-refresh date, contradicted by GitHub releases. FALSE as a release claim.
- Verdict implied by the above: effectively dormant — 3.5 years without a release, one housekeeping commit in 20 months, unfixed breakage on the current macOS beta — but not archived, and the plugin tail keeps a cosmetic pulse. Serious-contender status in 2026: no.

CORRECTIONS

Method: Hyper is not installed on this machine (checked /Applications, ~/Applications, PATH — absent), so every check below is against the project's own repo, release/commit/issue APIs, hyper.is, and the npm registry, fetched 2026-08-18.

Absence claims, each tested:

- "No account, login, or telemetry-gated features" — held. hyper.is mentions no accounts, login, cloud sync, or pricing anywhere.
- "Hyper 4 was never released" — held. `releases/latest` returns v3.4.1 (2023-01-08); the only v4 artifacts are prereleases v4.0.0-canary.2 through canary.5 (last 2023-07-13), all flagged prerelease.
- "No settings GUI; everything lives in the JS config file" — held. Neither hyper.is nor the README describes any settings UI; configuration is presented as `.hyper.js` keys only.
- "Releases: none [2025-2026] / no stable since 2023-01-08 / no canary since 2023-07-13" — held. Releases API shows nothing after v4.0.0-canary.5 (2023-07-13).
- "One commit on the default branch in the whole 2025-2026 window... No feature work" — held. `commits?since=2025-01-01` on `canary` (the default branch) returns exactly one commit: da0c401d, 2026-05-21, "chore: switch package management to pnpm (#8184)", trailer `Co-authored-by: Cursor Agent <cursoragent@cursor.com>` confirmed in the raw commit message.
- "Issue #8101 open, no maintainer response" — held as of 2026-08-18. State: open; 2 comments, both from users with author_association NONE (corneliusroemer 2025-07-18, adrena11n 2025-08-07). Worth adding: the first comment points to a maintained community fork, github.com/quine-global/hyper, as the workaround — a fact the brief omits.
- "AI/agent story: None; no AI mentions on hyper.is or repo" — held. hyper.is contains zero mentions of AI/GPT/Claude/Copilot/agents; README likewise (grepped).
- "No meaningful community AI plugin exists" — held. npm search across "hyper gpt", "hyper claude", "hyper copilot", "hyper ai plugin", "hyper openai", and `keywords:hyper-plugin ai` returns nothing relevant — only unrelated packages (Univer hyperlink libs, enquirer) and cosmetic Hyper plugins.
- "No blocks, no command/output structure, no agent runtime, no MCP, no permission model" — held. No trace on the site, README, or config surface.
- "No built-in SSH manager, no session restore, no command palette, no settings UI" — held, with one footnote: the config exposes `defaultSSHApp` (register Hyper as the OS handler for ssh:// links), which is protocol-handler registration, not an SSH manager, so the claim stands.
- "No account/cloud anything — nothing to log into, nothing synced" — held.
- "Bundled Electron dates from the 2022 build; no security updates since" — held, and upgradeable from "inference" to inspection: v3.4.1's package.json pins electron 20.3.6 (a November 2022 build; Electron 20 reached end-of-life 2023) and xterm 4.19.0. With no release since, the shipping binary necessarily still carries it.
- "Flagship plugins last published 2022" — held. npm `time.modified`: hyperpower 2022-06-18, hypercwd 2022-06-18, hyper-pane 2022-06-18, hyper-search 2022-05-05.
- Cosmetic 2026 trickle — held. hyper-liquid-glass modified 2026-07-16; @jonaskahn/hyper-kit modified 2026-08-10.

REFUTED (one claim, plus its ledger row):

- "v3.4.0/3.4.1 (the current build) added Sixel image display and initial multiple-profiles support (`profiles` / `defaultProfile` config keys)" — REFUTED. These are Hyper 4 canary features and have never shipped in a stable release. Evidence: (1) the v3.4.0 release notes themselves say "No major changes in this one, mostly dependency updates and few fixes. The major/breaking changes are included in the v4 canary release instead"; (2) v3.4.1's package.json contains no xterm-addon-image (the Sixel path) — the canary branch pins xterm-addon-image 0.5.0 with xterm 5.3.0, while v3.4.1 ships xterm 4.19.0; (3) `profiles` and `defaultProfile` appear in the canary branch's app/config/config-default.json and nowhere in the v3.4.1 tree. The ledger row "Sixel + profiles in v3.4.x ... VERIFIED (secondhand rendering)" is therefore wrong — the secondhand source attributed canary changelog content to the stable release. Net effect on the brief's verdict: it strengthens it — the shipping build has even less than claimed.

Stale-check on 2025-2026 dated claims (all re-verified 2026-08-18):

- "~44.7k stars, 944 open issues, 100 open PRs" — not stale: API shows 44,693 stars and a combined open issues+PRs count of 1,044, exactly consistent with 944 + 100.
- "Still the latest release in August 2026" — not stale, re-confirmed today.
- "2026-05-21 pnpm commit is the sole 2025-2026 commit" — not stale, re-confirmed today.
- "#8101 no maintainer reply ... could change" — has not changed; still no maintainer/member comment.
- medevel "library of AI plugins in 2026" — the brief's treatment as false is correct per today's registry state.
- Repo is not archived (API: archived: false) — consistent with "dormant but not archived".

Nothing else was refuted: of the brief's absence claims, one was refuted (Sixel/profiles misattributed to the shipping v3.4.x build — an absence in fact, not a presence) and every other absence claim held.

## 8. Terminal.app

IDENTITY
- Apple Terminal.app, version 2.15 (build 470.2), as bundled with macOS 26.6.1 "Tahoe" (build 25G76) — read from Info.plist on this machine.
- macOS only. Ships with the OS; free; no account, login, or telemetry opt-in. Closed-source Apple proprietary code; no public engine — a private AppKit codebase (TT* classes), universal x86_64 + arm64e, Apple-signed, lives under SIP in /System/Applications/Utilities.
- Identifies as TERM_PROGRAM=Apple_Terminal (+ TERM_PROGRAM_VERSION, TERM_SESSION_ID). Emulation modes in binary: xterm, xterm-16color, xterm-256color (default TERM), vt100, vt52, ansi, dumb. macOS terminfo has `nsterm` at colors#256; no `nsterm-direct` entry ships.

HEADLINE FEATURES
- Profiles: 12 bundled `.terminal` plist profiles (Basic, Clear Dark, Clear Light, Grass, Homebrew, Man Page, Novel, Ocean, Pro, Red Sands, Silver Aerogel, Solid Colors); import/export as files; factory default profile is now "Clear Dark" (settings.plist), 120×30 grid with BackgroundBlur 0.5 — the Liquid Glass look.
- Marks & bookmarks (since OS X 10.11, 2015): prompt lines auto-marked on Return (`keyDown:withAutoMarkLine:` — a keyboard heuristic, not OSC 133), Select Between Marks, Clear to Previous Mark/Bookmark, Insert Bookmark, mark navigation.
- Window groups: save/restore named sets of windows, incl. a Startup Window Group.
- Secure Keyboard Entry: menu toggle wrapping EnableSecureEventInput (`_isCGSecureInputEnabled`), blocking other processes from reading keystrokes.
- AppleScript: full dictionary (Terminal.sdef — 13 commands incl. `do script` and `get URL` ssh:// handling; window/tab/"settings set" classes, 71 properties). The only automation surface it has.
- SF Mono bundled inside the app (14 files); SFMono-Terminal.ttf contains Powerline glyphs — U+E0A0 branch and U+E0B0 arrow verified present in the cmap (U+E0B4 rounded absent).
- cwd tracking via represented URL (file:// from the shell), inherited by new tabs/windows; shown in titles.
- Split panes (Cmd-D): stacked views of the same session for scrollback review — not independent side-by-side shells.
- New Remote Connection browser (ssh); man-page integration ("Open man Page", Man Page profile); Data Detectors on selected text (soft-linked framework); OS-level window restoration with scrollback.

RECENT (2025–2026)
- 2025-06-09..16 (WWDC 25): first major redesign announced — Liquid Glass theming, 24-bit color, Powerline font support ([MacRumors](https://www.macrumors.com/2025/06/16/apples-terminal-app-macos-tahoe/), [Macworld](https://www.macworld.com/article/2809620/macos-26-includes-a-new-look-for-the-terminal-app.html)).
- 2025-07-26: truecolor confirmed working in the Tahoe beta by [termstandard/colors #69](https://github.com/termstandard/colors/issues/69); same report: colored/curly underline still unsupported.
- 2025-09-15: macOS 26 Tahoe GA ships Terminal 2.15 — Clear Dark/Clear Light profiles, Clear Dark default, SF Mono default, 120×30 default window, background blur ([9to5Mac](https://9to5mac.com/2025/09/09/apple-confirms-macos-tahoe-26-launch-date-september-15/), [MacRumors 50-features](https://www.macrumors.com/2025/09/24/all-the-new-macos-tahoe-features/)).
- 26.1–26.6.1 (through 2026-08): no Terminal-specific changes found in point-release notes — UNVERIFIED absence.
- Note the lag: truecolor arrived ~9 years after iTerm2/kitty had it; the 24-year-old baseline moved once, in one release.

AI/AGENT STORY
- None. No AI, agent, or assistant integration of any kind. Strings sweep of the binary finds no Apple Intelligence, FoundationModels, Writing Tools, or Siri hooks. No MCP, no agent panes, no command suggestion, no natural-language anything. Automation ceiling is AppleScript `do script` (which types into a tab) — no permission model, no gating, no observation of what a script runs beyond the shell itself. Apple put its 2025-26 AI into Xcode and system features, none into Terminal.

DELIBERATE ABSENCES
- Apple states no reasoning publicly — these are silences, not documented refusals (no roadmap, no issue tracker). Absent as of 2.15:
- Ligatures: not rendered. Bundled SF Mono carries a GSUB table, but the renderer does not apply ligature substitution (third-party consensus; not testable from strings) — UNVERIFIED at render level.
- OSC 8 hyperlinks: no hyperlink/OSC-8 handling evidence in the binary; third-party matrices list it unsupported.
- Inline images: no sixel, no iTerm2 inline-image, no kitty graphics protocol (strings negative for all three).
- OSC 133 semantic prompt zones: absent — marks are a Return-key heuristic, so output written without a keypress is never delimited.
- Colored/curly underlines: unsupported even post-Tahoe (termstandard #69).
- Independent split panes, tmux control mode, GPU-renderer claims, config-file configuration (defaults/plist only), any non-macOS port: all absent.
- Terminfo honesty gap: truecolor works but macOS ships no `nsterm-direct`, and default TERM stays xterm-256color — capability outruns advertisement.

EVIDENCE LEDGER
- Version 2.15/470.2, macOS 26.6.1, signing, arch — BINARY (Info.plist, codesign, sw_vers).
- 12 bundled profiles; Clear Dark default; 120×30; BackgroundBlur 0.5 — BINARY (Resources/Initial Settings plists).
- Marks/bookmarks menu items and auto-mark-on-Return mechanism — BINARY (MainMenu.loctable, `AutoMarkPromptLines`, `keyDown:withAutoMarkLine:` strings).
- Window groups, Secure Keyboard Entry internals, split-pane classes, Data Detectors soft-link, cwd/represented-URL keys — BINARY (strings).
- AppleScript surface: 13 commands, 4 classes, 71 properties — BINARY (Terminal.sdef).
- SF Mono bundled; Powerline U+E0A0/U+E0B0 present, U+E0B4 absent; GSUB present — BINARY (cmap/table parse of SFMono-Terminal.ttf).
- Truecolor support in Tahoe — BINARY corroboration (`truecolor`, `supportsDirectColor`, `DirectColor` strings) + THIRD PARTY ([termstandard/colors #69](https://github.com/termstandard/colors/issues/69)).
- COLORTERM=truecolor actually exported to shells — UNVERIFIED: the string `COLORTERM` exists in the binary, but my live probe (AppleScript `do script` env capture) was blocked by automation permissions on this machine, and the termstandard reporter also left it unconfirmed.
- TERM default xterm-256color — BINARY (strings; profile TerminalType unset ⇒ app default) + longstanding Apple behavior; not re-verified live for 2.15 (same blocked probe).
- nsterm colors#256, no nsterm-direct — BINARY (infocmp on this machine).
- Redesign scope, dates, Tahoe GA 2025-09-15 — THIRD PARTY ([MacRumors](https://www.macrumors.com/2025/06/16/apples-terminal-app-macos-tahoe/), [9to5Mac](https://9to5mac.com/2025/09/09/apple-confirms-macos-tahoe-26-launch-date-september-15/), [Macworld](https://www.macworld.com/article/2809620/macos-26-includes-a-new-look-for-the-terminal-app.html)); Apple publishes no Terminal release notes.
- Ligatures not rendered — THIRD PARTY consensus; UNVERIFIED against the running renderer.
- No OSC 8 / images / OSC 133 — BINARY (negative strings sweeps; absence-of-evidence grade) + THIRD PARTY matrices ([tmuxai.dev](https://tmuxai.dev/terminal-compatibility/), [hyperlinks gist](https://gist.github.com/egmontkob/eb114294efbcd5adb1944c9f3cb5feda)).
- No AI hooks — BINARY (negative strings sweep for intelligence/foundation-model/writing-tools symbols).
- Split panes = same-session views — THIRD PARTY/longstanding documented behavior; binary shows TTSplitView/closePane but not the semantics; not re-verified live.
- No Terminal changes in 26.1–26.6.1 — UNVERIFIED (no source found either way).
- Machine state: Terminal.app was launched briefly during the failed probe and quit afterward; no files or preferences were modified.

CORRECTIONS

All checks were re-run against the real binary on this machine (macOS 26.6.1 / 25G76, Terminal 2.15 / 470.2 — both re-confirmed via sw_vers and Info.plist) and against the project's own docs (docs/COMPETITIVE-SPEC.md §"Apple Terminal.app" at line 203, which calls it "the baseline" and contradicts nothing below).

REFUTED (1):

1. "AppleScript: … The only automation surface it has." — REFUTED. Terminal.app's Info.plist declares three additional programmatic entry points, none of which involve AppleScript:
   - Three CFBundleURLTypes: `ssh`, `telnet`, and `x-man-page` URL schemes — `open ssh://host` from any process starts a session with no AppleScript and no automation consent.
   - Four NSServices: "New Terminal at Folder", "New Terminal Tab at Folder" (`newTerminalAtFolder`), "Open man Page in Terminal" (`openManPage`), "Search man Page Index in Terminal" (`searchManPages`).
   - Executable document types: `com.apple.terminal.shell-script` (`.command`/`.tool`, executed on open, e.g. `open script.command`) and `com.apple.terminal.settings` (`.terminal`, applied on open).
   "Automation ceiling is AppleScript `do script`" in AI/AGENT STORY is fair as a ceiling; "only automation surface" in HEADLINE FEATURES is wrong.

CONFIRMED (each verified on this machine unless noted):

- No public engine / closed-source, under SIP, arm64e+x86_64, Apple-signed — held.
- No `nsterm-direct` terminfo entry ships; `nsterm` colors#256 — held. (infocmp: "couldn't open terminfo file /usr/share/terminfo/6e/nsterm-direct"; nsterm reads colors#256.)
- Marks are a Return-key heuristic, not OSC 133 — held. (`AutoMarkPromptLines` and `keyDown:withAutoMarkLine:` present; zero `133;`/semantic/FinalTerm strings.)
- Split panes are same-session views, not independent shells — held. (TTSplitView/`splitPane:`/`closePane:` present; nothing contradicting; not re-verified live, as the brief already says.)
- U+E0B4 absent from SFMono-Terminal.ttf cmap — held. (fontTools cmap parse: E0A0 present, E0B0 present, E0B4 ABSENT, GSUB present — all four match the brief.)
- No AI/agent/assistant/MCP/command-suggestion integration — held. (Negative strings sweep reproduced for intelligence/foundationmodel/writingtools/siri/mcp. One `@"INIntent"` type-encoding exists, but it is the stock NSApplicationDelegate `application:handlerForIntent:` signature AppKit conformance brings in — not an intent implementation, not a refutation.)
- Ligatures not rendered — held. (GSUB confirmed present in the bundled font, zero "ligature" strings in the binary; render-level remains unverifiable here, as the brief states.)
- No OSC 8 hyperlinks — held. (Negative strings sweep reproduced.)
- No sixel / iTerm2 inline images / kitty graphics — held. (Negative sweep for sixel|kitty|inlineimage|1337 reproduced.)
- No colored/curly underlines — held. (No undercurl/curly/underlineColor strings; the only hits were unrelated objc type encodings.)
- No tmux control mode — held.
- No GPU-renderer — held. (The binary weak-links `libswiftMetal.dylib`, but that is a transitive Swift overlay: zero MTL/CAMetalLayer strings in the binary; not a refutation.)
- No config-file configuration (defaults/plist only) — held. (`.terminal` import/export is plist, as the brief already frames it.)
- No non-macOS port — held.
- No account/login/telemetry opt-in — held.
- No Terminal-specific changes in 26.1–26.6.1 — held as UNVERIFIED, now with one corroborating datum: the version string on 26.6.1 is still 2.15 (470.2), i.e. no version bump since the Tahoe-era build the brief describes.
- COLORTERM export and live TERM default — held as UNVERIFIED, and the block reproduced exactly: an `osascript` probe hung indefinitely on the TCC automation consent dialog on this machine and was killed; Terminal.app was briefly launched by the attempt and quit afterward, no files or preferences modified (same machine-state note as the brief's own probe).

STALE-DATE CHECK (2025–2026 claims): none found stale or wrong. macOS 26.6.1 build 25G76 and Terminal 2.15/470.2 match this machine exactly; the Tahoe GA date, WWDC 25 window, and the termstandard #69 findings (truecolor strings present, underline-style strings absent) are all consistent with what the binary shows today. Incidental corroborations while checking: all 12 profile names, "Default Settings" => "Clear Dark", 120×30, BackgroundBlur 0.5, 14 font files, `vt52EmulationMode:`, `_isCGSecureInputEnabled`, and the sdef's exact 13 commands / 71 properties all verify. One nit short of a refutation: the sdef has 4 classes (`application` plus the three the brief names) — the brief's own EVIDENCE LEDGER already says 4, so only the HEADLINE FEATURES phrasing under-lists it.

## 9. Rio

# RIO TERMINAL — COMPETITIVE BRIEF (as shipped August 2026)

## 1. IDENTITY
- Rio: open-source, hardware-accelerated GPU terminal emulator "focusing to run in desktops and browsers." Solo-maintainer project (Raphael Amorim) with contributors; ~7.4k GitHub stars.
- Written in Rust. Rendering: since v0.4.0 (2026-04-29) `renderer.backend` has exactly three options — `metal` (native, macOS default), `vulkan` (native, Linux default), `wgpu` (umbrella/WebGPU, default elsewhere; required for RetroArch shader filters). wgpu is now an optional feature flag, a deliberate move toward Debian packaging. Historically Rio was "WebGPU-powered"; in 2026 that is only one of three backends.
- Platforms: macOS (10.15+ — compat restored in 0.5.25 after a wgpu upgrade broke it), Linux (X11 + Wayland; Flathub since 2025-05-19; deb/rpm), Windows (ConPTY), FreeBSD, and the browser via WebAssembly (`rioterm` on npm, canvas/DOM renderers, launched 0.5.20 / blog 2026-08-10).
- License MIT. Free; funded via GitHub Sponsors. No account, no login, no paid tier.

## 2. HEADLINE FEATURES
- GPU rendering with native Metal and Vulkan backends; damage-tracked rendering (only changed rows), idle terminals stop rendering at PTY rate (0.5.23).
- Image protocols: Sixel (full, with scrolling/positioning), iTerm2 inline images, Kitty graphics protocol (direct placements; virtual/Unicode placements; diacritic row/column encoding) — all three also live in the embeddable core. Plus Rio's own "Glyph protocol".
- Adaptive theme: `[adaptive-theme] light=…/dark=…` follows OS appearance on Web, macOS, Windows, Linux (XDG Desktop Portal color-scheme); runtime `ToggleAppearanceTheme` keybinding/command-palette action; `force-theme` override.
- Navigation modes (post-0.3.0, exactly three): `Tab` (default, GPU-rendered strip), `NativeTab` (macOS only, system tabs), `Plain` (turns off Rio's tab keybindings — the documented answer for tmux/zellij users). Options: `use-split`, `unfocused-split-opacity`, `hide-if-single` (macOS default true), `max-tab-width`, `current-working-directory`.
- Split panels + multi-window; splits laid out by Taffy since 0.3.0.
- Kitty keyboard protocol, IME/CJK support, vi mode (gained `{`/`}` paragraph motions 0.5.7), hints (TOML-configurable rules), hyperlinks, shell integration, OSC 52 clipboard, OSC 9/777 desktop notifications, OSC 9;4 progress bars, RetroArch shaders, wide color gamut, command palette (real fuzzy finder since 0.5.14), trail-cursor and custom mouse-cursor effects, spawn-or-fork process model.
- Embeddable engine: `rio-vt` crate (VT state machine, parser, grid/scrollback, selection, regex search, PTY driver, all three image protocols — no GPU/font deps) and `librio` C ABI (Swift/C/Go/Python; RioKit.xcframework). Project states rio-vt is "already used in production by companies like Lovable" and benchmarks it above `vt100` and `alacritty_terminal`.

## 3. RECENT (2025–2026)
- 2025 cadence: v0.2.5 (Jan 2025) → v0.2.37 (2025-12-19). Highlights: GoReleaser releases + RPM (2025-03-01), wgpu v25 (0.2.13, 2025-05-05), Flathub (2025-05-19), SIMD UTF-8 validation via simdutf8 + XTGETTCAP (0.2.20, 2025-06-20), configurable hint/hyperlink modifiers (0.2.24, 2025-08-03), audible/visual bell + Debian terminfo fix (0.2.30, 2025-09-13), OSC window background color (0.2.37, 2025-12-19).
- v0.3.0 (2026-04-03): ground-up rendering rewrite; native Metal backend; Taffy tab/split system; Kitty graphics + full Sixel; command palette; desktop notifications; scroll bar; runtime theme toggle; BREAKING: `TopTab`/`BottomTab`/`Bookmark` navigation modes removed, leaving `Plain`/`Tab`/`NativeTab`.
- v0.4.0 (2026-04-29): native Vulkan backend; wgpu optional; no-IR renderer (project's own benchmarks: row-damage frames 5–10× faster, scroll ~3×); dmg 16 MB → 7.11 MB; Core Text for font search/shaping on macOS.
- v0.5.0 (2026-07-27): rio-vt + librio split out. 0.5.3 (07-31): rio-vt 2.7× plain-text, 3× CJK parse speedups.
- Canario, an experimental native-macOS frontend built on librio, shipped inside the 0.5.x train: launch 0.5.11 (2026-08-05, "browser-like workflow" — colored spaces, command bar, previews, session restore), Nerd Font embedding + settings window (0.5.15), full Kitty graphics + Live Text/QR detection (0.5.16), IME, watchers (text breakpoints), picture-in-picture panels, `canario://` deep links (0.5.17), color-scheme picker (0.5.18), deep-link security hardening (0.5.19).
- 0.5.20 (2026-08-11): browser build launches; grapheme clustering (mode 2027) on by default; librio `serialize()`/`search()`. 0.5.24 (08-13): synchronized updates (CSI ?2026) make tmux redraws atomic. 0.5.25 (2026-08-15, latest): cursor-trail rewrite, macOS 10.15 restored, link-hover URI pill.
- Maturity read: still 0.x with breaking config changes (0.3.0) and self-described "rough edges expected" releases; 23 tagged releases between 2026-07-27 and 2026-08-15 — very fast, sometimes same-day-fix cadence (0.5.21→0.5.22 within an hour; two yanked-style gaps at 0.5.4/0.5.6/0.5.17 missing from the tag list vs changelog).

## 4. AI/AGENT STORY
- None. No AI, agent, LLM, MCP, or assistant feature appears in the README, docs feature list, 2025–2026 changelog, or blog. A GitHub code search for "AI" under `docs/` returns 0 hits. Canario is a native UI shell, not an AI product.
- Nearest adjacencies (infrastructure an agent product could sit on, not agent features): OSC 9;4 progress reporting, shell integration, watchers/text-breakpoints in Canario, and rio-vt/librio — whose production adopter named by the project (Lovable) is an AI company embedding the terminal engine. Rio itself gates nothing, classifies nothing, and has no permission model for commands.

## 5. DELIBERATE ABSENCES
- Multiplexing/session persistence in-core: Rio ships splits and tabs but documents `Plain` mode as "perfect if you use tmux/zellij," i.e. it defers detach/persist workflows to external multiplexers rather than building a daemon. (Session restore exists only in experimental Canario; `serialize()` is for embedders' reconnect flows.)
- Navigation surface area: 0.3.0 deliberately removed three navigation modes (`Bookmark`, `TopTab`, `BottomTab`) to simplify to three.
- wgpu-by-default: dropped as a hard dependency at 0.4.0, reasoning stated as making official Debian inclusion possible.
- AI features: absent, but NO stated refusal or philosophy found — UNVERIFIED as a deliberate stance; treat as "not built" rather than "refused."
- No stated non-goals page exists; the FAQ is troubleshooting only.

## 6. EVIDENCE LEDGER
- Binary: nothing — Rio is not installed here and installing was out of scope (limit, not finding).
- Project's own docs/site: features list incl. Sixel/iTerm2/Kitty/Glyph protocols, adaptive theme mechanics + platform list (rioterm.com/docs/features, /docs/features/adaptive-theme); current navigation modes `Tab`/`NativeTab`/`Plain` + options and the three renderer backends (rioterm.com/docs/config); full 2026 changelog incl. Canario timeline, riotermjs, grapheme clustering, CSI ?2026 (rioterm.com/changelog); rio-vt/librio scope, Lovable production claim, and benchmark claims (rioterm.com/blog/2026/07/27/rio-vt-and-librio — the perf numbers are the project's own, not independently reproduced); blog dates for Flathub/GoReleaser/riotermjs/roadmap posts (rioterm.com/blog).
- Project's own GitHub (via `gh` CLI, authoritative for dates): full release-tag list with timestamps 2025-01→2026-08-15; v0.3.0 and v0.4.0 release bodies (rewrite, Metal/Vulkan, breaking nav changes, 0.4 perf table "tested with 7e222ef…"); 2025 release bodies for 0.2.13/0.2.20/0.2.24/0.2.30/0.2.37; license=MIT, stars=7377, description; docs "AI" code-search count 0 (code search can lag — weak-negative evidence, corroborated by changelog/blog silence).
- Third party: navigation-mode history (old `Bookmark`/`CollapsedTab`/`Breadcrumb` names) partly from search-result summaries of Rio's own older docs — old names verified against the v0.3.0 breaking-change note; x-cmd/OMG!Ubuntu used only as corroboration, no claim rests on them.
- UNVERIFIED: "no AI" as a stance (absence observed, reasoning never stated); "Wide Color Gamut" beyond its listing on the features page; Canario being macOS-only long-term; whether missing tags 0.5.4/0.5.6/0.5.7/0.5.17/0.5.18-adjacent gaps were unpublished or deleted (changelog lists them, tag list lacks some); Steam Deck support (README demo only); browser build's protocol completeness vs desktop.

## CORRECTIONS

Verification run 2026-08-18 against api.github.com/repos/raphamorim/rio (tags, releases, release bodies, README), registry.npmjs.org/rioterm, `gh api search/code`, rioterm.com (docs/config, docs/features, docs/features/adaptive-theme, docs/frequently-asked-questions, changelog, blog, blog/2026/07/27/rio-vt-and-librio), and the local machine (`command -v rio`/`rioterm`, /Applications, Homebrew — nothing found).

### Refuted or corrected

1. **§3/§6 — "two yanked-style gaps at 0.5.4/0.5.6/0.5.17 missing from the tag list" — REFUTED.** The tag list is complete: GitHub's tags API returns `v0.5.4`, `v0.5.6`, `v0.5.7`, `v0.5.17` (and every other 0.5.x through v0.5.25). The real gap is one level up: those four tags have **no GitHub release object** (the releases API jumps 0.5.3→0.5.5, 0.5.5→0.5.8, 0.5.16→0.5.18). This also resolves the §6 UNVERIFIED item: not deleted tags — tags intact, releases never published for them. "Missing from the tag list" is wrong as written.
2. **§3 — "23 tagged releases between 2026-07-27 and 2026-08-15" — WRONG COUNT.** Tags in that window: 26 (v0.5.0 … v0.5.25, no gaps). Published GitHub releases in that window: 22. Neither number is 23.
3. **§3 — "configurable hint/hyperlink modifiers (0.2.24, 2025-08-03)" — STALE DATE.** v0.2.24 `published_at` is 2025-08-01T20:36Z, not 08-03.
4. **§2 — "benchmarks it above `vt100` and `alacritty_terminal`" — OVERSTATED.** The project's own rio-vt/librio post shows rio-vt winning most parsing workloads and resizing, but `vt100` wins `sgr_churn` and `alacritty_terminal` wins `unicode_wide`. "Above both on most workloads" is what the source supports.
5. **§2 sourcing nuance (claim itself held):** `ToggleAppearanceTheme` and `force-theme` do **not** appear on the adaptive-theme docs page cited in §6; they are attested in the v0.3.0 release body instead. Right claim, wrong citation.

### Absence claims confirmed

- §1 "No account, no login, no paid tier" — **held.** (README: GitHub Sponsors only; docs show nothing account-shaped.)
- §4 "No AI, agent, LLM, MCP, or assistant feature" in README/docs/changelog/blog — **held.** README grep for AI/agent/LLM/MCP/assistant: only "Sponsor" lines; changelog, features page, config page, blog index: zero mentions; `gh api search/code q='AI repo:raphamorim/rio path:docs'` → `total_count: 0`, reproduced 2026-08-18.
- §4 "Rio itself gates nothing, classifies nothing, no permission model" — **held.** (Nothing of the kind anywhere in docs/config.)
- §5 no in-core multiplexing/session persistence/daemon — **held.** Changelog for Rio proper never mentions restore/detach/daemon; "Sessions restore in full" appears only under Canario (0.5.11); `serialize()` is pitched for embedders' reconnect flows. The tmux/zellij sentence is verbatim on docs/config: "This mode is perfect if you use Rio terminal with tmux or zellij."
- §5 nav modes reduced to exactly three at 0.3.0 — **held.** v0.3.0 release body, Breaking Changes: "Removed: `TopTab`, `BottomTab`, and `Bookmark` navigation modes / Available modes: `Plain`, `Tab`, `NativeTab` (macOS only)". docs/config lists only those three today.
- §5 wgpu no longer a hard dependency, Debian reasoning — **held.** v0.4.0 body: "wgpu now is optional via feature flag… This is a movement to make rio possible for official debian"; "renderer.backend is only three options: `wgpu`, `metal` and `vulkan`."
- §5 "No stated non-goals page; FAQ is troubleshooting only" — **held.** FAQ covers exactly two topics (terminfo "unknown terminal type", tmux 256-color config); no philosophy or refusals anywhere in docs.
- §2 rio-vt "no GPU/font deps" — **held.** Blog: "Building `rio-vt` with no features pulls in **no** renderer, GPU, or font-shaping dependencies."
- §6 "Rio is not installed here" — **held**, now verified rather than assumed: no `rio`/`rioterm` on PATH, no /Applications/Rio.app, nothing in Homebrew.

### 2025–2026 dated claims spot-checked and accurate

v0.2.5 2025-01-30; GoReleaser blog 2025-03-01; 0.2.13 2025-05-05; Flathub blog 2025-05-19; 0.2.20 2025-06-20; 0.2.30 2025-09-13; 0.2.37 2025-12-19; v0.3.0 2026-04-03; v0.4.0 2026-04-29 (incl. "tested with 7e222ef…" and the 5–10×/~3×/7.11 MB figures, all in the release body); v0.5.0 2026-07-27; 0.5.3 2026-07-31; Canario at 0.5.11 2026-08-05; riotermjs blog 2026-08-10 and `rioterm` on npm (package created 2026-08-08, v0.0.1/0.0.2); 0.5.20 2026-08-11; 0.5.24 2026-08-13 (CSI ?2026 + tmux, per changelog); 0.5.25 2026-08-15 — still the latest release as of 2026-08-18 (cursor-trail rewrite, macOS 10.15 restored via weak-linked CoreGraphics, link-hover URI pill: all in the changelog entry); 0.5.21→0.5.22 gap 58 minutes (13:24:40Z→14:22:50Z); stars 7377; MIT; repo description quoted verbatim. `hide-if-single` macOS-true default and the three renderer backends with per-platform defaults match docs/config; adaptive-theme platform list (Web, macOS, Windows, Linux via XDG Desktop Portal color-scheme) matches its docs page.

## 10. Tabby

# TABBY (Eugeny/tabby) — competitive brief, as of 2026-08-18

Limit: Tabby is not installed on this machine and installing it was out of scope, so nothing below
comes from the binary. Sources are the project's GitHub README, its Releases page, the tabby-web
README, and its own issue tracker; third-party items are flagged. Do not confuse with TabbyML
(self-hosted AI coding assistant) — unrelated project, same name.

## 1. IDENTITY
- Terminal emulator + SSH + Telnet + serial client; tagline "a terminal for a more modern age."
  Formerly named Terminus. Author/primary maintainer: Eugeny Pankov.
- Platforms: Windows, macOS, Linux. Also a self-hostable browser version (tabby-web).
- Engine: Electron (Electron 38 since v1.0.228, Oct 2025). Renderer is xterm.js [UNVERIFIED this
  pass — widely reported, not confirmed from project docs here].
- License: MIT. Free; no account, login, or telemetry-gated features in the desktop app. The only
  login anywhere is OAuth to your own tabby-web instance if you opt into config sync.
- Versioning quirk: perpetually 1.0.x — latest is v1.0.235 (2026-07-22).
- Portable mode: runs as a portable app if a `data` folder sits beside the executable.

## 2. HEADLINE FEATURES
- Integrated SSH2 client with a connection manager: saved profiles, and since v1.0.235 a profile
  tree view with folder nesting. X11 forwarding, agent forwarding, port forwarding, jump/WinSCP
  tunnel support, SFTP panel, zmodem transfers.
- "Integrated encrypted container for SSH secrets and configuration" (their words): a
  master-password vault for credentials; MFA vault-password pre-population since v1.0.231.
- Serial client is first-class: saved serial connections, hexdump view; Connect/Disconnect/
  Reconnect toolbar buttons added v1.0.235.
- Config sync (the Warp-comparable piece): syncs settings to a tabby-web server. The official
  hosted endpoint app.tabby.sh was discontinued (issue #9131), so sync now requires self-hosting
  tabby-web and logging in there; client polls for remote changes and uploads on config change
  [polling detail via third party]. Since v1.0.233 sync refuses plain HTTP ("prevent MITM RCE").
- Plugins: the app itself is npm modules (tabby-terminal, tabby-settings, ...); community plugins
  are npm packages published with the `tabby-plugin` keyword, discovered and installed by click
  from a Plugin Manager inside Settings. Examples: docker connect, title-control, SFTP panel.
- Windows-native breadth: PowerShell, WSL, Git-Bash, Cygwin, cmd; positioned as a
  conhost/PuTTY replacement. Split panes, pinned tabs (v1.0.235), themes, remappable hotkeys,
  tabby:// URL scheme handler (v1.0.231).

## 3. RECENT (2025–2026)
- 2025-08-17 v1.0.226 — node-pty/conpty assertion fix.
- 2025-08-25 v1.0.227 — SSH disconnect fixes; Linux GTK symbol errors fixed.
- 2025-10-16 v1.0.228 — post-quantum SSH kex mlkem768x25519-sha256; keepalive re-enabled by
  default; Electron 38.
- 2025-11-11 v1.0.229 — SSH compression off by default; WinSCP tunnel connections.
- 2026-01-14 v1.0.230 — X11 forwarding fixes; port-forward EOF handling; Windows OpenSSH agent
  detection; auth with a specific public-key identity.
- 2026-05-03 v1.0.231 — tabby:// scheme; MFA vault pre-population; third-party-plugin quick
  connection support.
- 2026-05-04 v1.0.232 — security warning before opening clickable application URIs.
- 2026-05-07 v1.0.233 — SFTP hotkey + refresh; sync HTTPS-only; spellchecker disabled to stop
  dictionary downloads.
- 2026-05-17 v1.0.234 — security fix: command execution via crafted file names; multi-language
  auto-sudo-password incl. sudo-rs; "Export to file" context-menu item.
- 2026-07-22 v1.0.235 — security fix: Windows SFTP path traversal (GHSA-59p9-8gwf-v9v7); pinned
  tabs; profile tree; serial toolbar buttons.
- Maintenance state: active but thin. ~10 releases in 12 months with a Nov→May near-gap;
  effectively one maintainer; 74k stars, ~2.7k open issues, 6,513 commits (README, Aug 2026).
  Eugeny in discussion #10190: "the OSS model is unsustainable by design," describing solo
  crash-fixing after an SSH backend migration. tabby-web is explicitly unsupported: "I don't have
  the time to work on tabby-web and won't be able to provide help or support for it" (PRs taken).

## 4. AI/AGENT STORY
- Core ships zero AI. No AI feature appears in the README, homepage, or any 2025–2026 release
  note. No provider login, no built-in completion or command suggestion.
- Everything AI is third-party plugins riding the npm plugin system:
  - Tabby-MCP (community): an MCP server exposing ~34 tools — tab control, SSH session
    management, reading terminal output, SFTP — so external agents (Claude, etc.) can drive
    Tabby. Requires installing the plugin plus an MCP-capable agent.
  - SteffMet/tabby-vscode-agent: MCP server to control Tabby from AI agents inside VS Code.
  - Assorted LLM command-suggestion plugins exist; they are suggestion convenience, not an
    autonomous agent [third party].
- Issue #11276 (opened 2026-05-12) asks for an official/blessed MCP integration path; still open
  with no visible maintainer response as of this brief. So: agent control of Tabby exists, is
  community-maintained, and has no first-party endorsement, permissioning, or risk gating —
  an MCP agent that can "read terminal output and manage SSH sessions" has no Tabby-side
  approval layer at all.

## 5. DELIBERATE ABSENCES
- No hosted cloud service: app.tabby.sh sync was shut down rather than monetized; sync is
  self-host-only. Stated reasoning not found — the observable driver is maintainer capacity, not
  a privacy philosophy [reasoning UNVERIFIED].
- No native rewrite: issue #7689 ("eliminate Electron dependency") has stood for years while the
  project kept upgrading Electron (38 as of Oct 2025); no rewrite is planned or in progress.
  Explicit maintainer statement declining it not captured here [UNVERIFIED].
- No first-party AI and no AI roadmap item anywhere in project materials; whether that is policy
  or just absence is unstated [policy UNVERIFIED — absence itself verified].
- Privacy-motivated removals do get shipped when noticed: spellchecker disabled specifically to
  stop background dictionary downloads (v1.0.233 release note) — the closest thing to a stated
  "no phoning home" posture.

## 6. EVIDENCE LEDGER
- Electron base, MIT, platforms, SSH/serial/vault/plugin claims, portable mode, star/issue/commit
  counts: project README (github.com/Eugeny/tabby), fetched directly.
- All release items and dates in §3, incl. both 2026 CVE-class fixes and "HTTPS to prevent MITM
  RCE": project Releases page, fetched directly.
- tabby-web unsupported status, its three services (web terminal, config sync, TCP gateway),
  self-host docs: tabby-web README, fetched directly.
- app.tabby.sh discontinuation: project issue #9131 (title and user reports) via search snippet —
  project's own tracker, not fetched in full. Shutdown date not established [UNVERIFIED].
- MCP issue #11276 content/status: fetched directly (open, no maintainer reply visible).
- Tabby-MCP "34 tools" scope: mcpmarket.com listing — third party [UNVERIFIED against plugin
  source]. tabby-vscode-agent: its own GitHub README title via search.
- "OSS model is unsustainable" quote: GitHub discussion #10190 via search snippet — project's own
  tracker, not fetched in full.
- Sync polling cadence ("checks remote every minute"): DeepWiki/issue #5119 via search — third
  party [UNVERIFIED].
- xterm.js renderer, memory-usage complaints (15–27GB reports in issues #10414/#10777): issue
  tracker titles + third-party comparisons [UNVERIFIED at that magnitude].
- Nothing here came from running the binary; install was out of scope.

## CORRECTIONS

Verification pass 2026-08-18 against the live README (raw.githubusercontent.com/Eugeny/tabby/master/README.md), the Releases page, issues #9131/#7689/#11276, the tabby-web README, the GitHub repo API, and a local install check. Tabby is confirmed not installed on this machine (no binary on PATH, nothing in /Applications), so all evidence is documentary.

**Refuted or corrected:**

1. §4 "No AI feature appears in the README" — REFUTED as literally stated. The README's own plugin list includes `mcp-server`: "Model Context Protocol server integration for Tabby that seamlessly connects with AI assistants." An AI-related item does appear in the README. The narrower claim "core ships zero AI" still holds — the plugin is community code — but the README sentence is wrong.

2. §4 "has no first-party endorsement" (of MCP/agent control) — REFUTED with nuance. Listing the MCP plugin in the official README's curated plugin list is a form of first-party endorsement of the integration path. What remains true (and confirmed) is that there is no first-party *implementation*, permissioning, or risk gating, and issue #11276's request for an official path has no maintainer reply.

3. §5 "no AI roadmap item anywhere in project materials; absence itself verified" — REFUTED as worded, by the same README `mcp-server` listing: project materials do name an AI-assistant integration. "No first-party AI" holds.

4. §5 "sync is self-host-only" — REFUTED with nuance. tabby-web-based sync is indeed self-host-only (tabby-web README names no hosted instance; #9131 confirms app.tabby.sh discontinued), but the README lists a `sync-config` plugin that syncs configuration to GitHub Gist or Gitee — a hosted sync route that requires no self-hosting. "No hosted cloud service *operated by the project*" holds.

**Confirmed:**

- §1 "no account, login, or telemetry-gated features in the desktop app" — held (README mentions neither telemetry nor accounts).
- §1 "Tabby is not installed on this machine" (Limit) — held, verified directly.
- §4 issue #11276 open, opened 2026-05-12, no visible maintainer response — held (fetched directly).
- §5 "No native rewrite" — held. #7689 ("Improve performance by eliminating Electron dependency," opened 2022-12-23) is still open with no visible maintainer commitment to a rewrite.
- §5 app.tabby.sh discontinued — held, and upgraded from [UNVERIFIED snippet] to fetched: #9131 is titled "app.tabby.sh has been discontinued (config sync now needs your own tabby-web instance)", opened 2023-10-17 at v1.0.201, now closed. Shutdown date still not established.
- §2 "Integrated encrypted container for SSH secrets and configuration" — held, exact README wording.

**Dated-claim check (2025–2026):**

- "latest is v1.0.235 (2026-07-22)" — current as of 2026-08-18; Releases page shows nothing newer. Not stale.
- All §3 release versions/dates match the Releases page. (The v1.0.226–229 dates are 2025, consistent with v1.0.230 landing 2026-01-14.)
- Repo stats via API today: 73,984 stars (README's "74k" held), 6,513 commits (exact match, held), 2,856 open issues+PRs — "~2.7k open issues" is compatible once PRs are excluded; not materially stale.
- README tagline is now "Highly configurable terminal emulator, SSH and serial client for Windows, macOS and Linux"; "a terminal for a more modern age" survives as the repo's GitHub description, not the README tagline. Cosmetic, not wrong.
- Unable to re-verify this pass (left as the brief flags them): xterm.js renderer, Electron 38 specifically, Tabby-MCP "34 tools", discussion #10190 quote, sync polling cadence, memory-usage magnitudes.
