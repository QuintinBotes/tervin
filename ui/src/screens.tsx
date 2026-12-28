/**
 * The screens harness: the real workspace in a browser, with the backend answered by fixtures.
 *
 * Dev only. `ui/screens.html` loads this, `scripts/screens.mjs` (`pnpm screens`) photographs
 * it, and `vite build` never sees it because its inputs are named. It exists so the redesign
 * can be compared with `specs/048-redesign-shadcn/design/screens/*.png` by looking, which no
 * test does.
 *
 * `@tauri-apps/api/mocks` replaces `window.__TAURI_INTERNALS__`, so every call in
 * `lib/api.ts` reaches `answer` below and every `listen` reaches the mock event bus. Nothing
 * in the app is stubbed or patched. A command with no fixture rejects, which is the state the
 * jsdom harness already mounts in, and the app reports it as it would for a real failure.
 *
 * Terminal output is fed through the pane's own output channel, and command cards are made
 * the way the host makes them: OSC 133 marks in the bytes and `block://started` and
 * `block://finished` events, which `TerminalPane` pairs by ordinal.
 *
 * What this cannot show: the macOS title bar and traffic lights, a real shell and its
 * prompt, WKWebView's font rendering, and anything the host decides (a real Thread's
 * events, real diffs). The data is shaped like the design's, not taken from a session.
 */
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import type * as api from "./lib/api";
import { signedMarksIn } from "./signedmarks.harness";

type Scenario = {
  surface: "terminal" | "board" | "agents" | "review" | "settings";
  appearance: "dark" | "light";
  /** One transcript per pane, in spawn order. */
  panes: Transcript[];
  split?: boolean;
  secondTab?: boolean;
  waiting?: boolean;
  palette?: boolean;
  agentsColumn?: boolean;
  fullPage?: boolean;
};

type Command = { cmd: string; out: string; exit: number | null; ms: number };
/**
 * `agent` is what the pane's Thread runs in its own subprocesses, which never touch the PTY:
 * `AgentBlocks` reports each as a Block with the pane id `thread:<id>` (spec 049, US7).
 */
type Transcript = { cwd: string; branch: string; commands: Command[]; agent?: Command[] };

const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const HOME = "/Users/dev";
const API = `${HOME}/code/shop-api`;
const WEB = `${HOME}/code/shop-web`;
const DOCS = `${HOME}/code/docs`;

const RED = "\x1b[31m";
const DIM = "\x1b[2m";
const GREEN = "\x1b[32m";
const OFF = "\x1b[0m";

const API_PANE: Transcript = {
  cwd: API,
  branch: "fix/checkout-retry",
  commands: [
    { cmd: "git status --short", out: " M src/checkout/retry.ts\n M tests/checkout.test.ts", exit: 0, ms: 100 },
    {
      cmd: "npm test",
      // 45 lines, as the design's card has: the suites that passed, then the four lines `Main.html` draws.
      out: [
        ...Array.from({ length: 41 }, (_, i) => `${GREEN}PASS${OFF} tests/suite-${String(i + 1).padStart(2, "0")}.test.ts`),
        `${RED}FAIL tests/checkout.test.ts${OFF}`,
        "  \u00d7 retries a declined card once (5012 ms)",
        `    ${DIM}Timeout: exceeded 5000 ms waiting for payment mock${OFF}`,
        "Tests: 23 passed, 1 failed, 24 total",
      ].join("\n"),
      exit: 1,
      ms: 8400,
    },
    {
      cmd: 'claude "fix the flaky checkout test"',
      out: [
        `${GREEN}\u2713${OFF} Read tests/checkout.test.ts`,
        `${GREEN}\u2713${OFF} Read src/checkout/retry.ts`,
        `${GREEN}\u2713${OFF} Edited src/checkout/retry.ts ${DIM}+12 \u22124${OFF}`,
        `${DIM}The mock resolves after the retry timer fires. Advancing the timer before the assertion.${OFF}`,
        "",
        "$ npm test -- checkout",
        `${DIM}RUNS tests/checkout.test.ts${OFF}`,
      ].join("\n"),
      exit: null,
      ms: 180_000,
    },
  ],
  // `Main.html`'s nested card: claude-1 running the checkout tests, six seconds in.
  agent: [{ cmd: "npm test -- checkout", out: "RUNS tests/checkout.test.ts", exit: null, ms: 6000 }],
};

/**
 * Main's pane once `claude` has finished, which the design never draws: its card is released
 * and nests the agent's own commands (spec 049, US7). Not a design comparison; it is the one
 * place the nesting is seen in a browser.
 */
const API_FINISHED: Transcript = {
  ...API_PANE,
  commands: API_PANE.commands.map((c) => (c.exit === null ? { ...c, exit: 0 } : c)),
  agent: [
    { cmd: "npm test -- checkout", out: "Tests: 24 passed, 0 failed, 24 total", exit: 0, ms: 6100 },
    { cmd: "git diff --stat", out: " src/checkout/retry.ts | 16 ++++++++++------", exit: 0, ms: 100 },
  ],
};

const API_WAITING: Transcript = {
  cwd: API,
  branch: "fix/checkout-retry",
  commands: [
    { cmd: "git rebase main", out: "Successfully rebased and updated refs/heads/fix/checkout-retry.", exit: 0, ms: 1200 },
    { cmd: "npm test -- checkout", out: "Tests: 24 passed, 0 failed, 24 total", exit: 0, ms: 6100 },
  ],
};

const WEB_PANE: Transcript = {
  cwd: WEB,
  branch: "main",
  commands: [
    {
      cmd: "git log --oneline -3",
      out: "a41c9e2 Fix tax rounding on gift cards\n7be0d13 Add CartSummary snapshot test\n19f4a77 Bump vite to 5.4",
      exit: 0,
      ms: 100,
    },
    {
      cmd: "npm run dev",
      out: [
        "VITE v5.4.2  ready in 412 ms",
        "  \u279c  Local:   http://localhost:5173/",
        "14:28:07 [vite] hmr update /src/cart/CartSummary.tsx",
        "14:31:52 [vite] hmr update /src/cart/CartSummary.tsx",
      ].join("\n"),
      exit: null,
      ms: 720_000,
    },
  ],
};

const SCENARIOS: Record<string, Scenario> = {
  Main: { surface: "terminal", appearance: "dark", panes: [API_PANE, WEB_PANE], secondTab: true },
  TerminalSplit: { surface: "terminal", appearance: "dark", panes: [API_PANE, WEB_PANE], split: true },
  Approval: { surface: "terminal", appearance: "dark", panes: [API_WAITING, WEB_PANE], secondTab: true, waiting: true },
  ApprovalLight: { surface: "terminal", appearance: "light", panes: [API_WAITING, WEB_PANE], secondTab: true, waiting: true },
  Board: { surface: "board", appearance: "dark", panes: [API_PANE], waiting: true },
  Agents: { surface: "agents", appearance: "dark", panes: [API_PANE], waiting: true },
  Review: { surface: "review", appearance: "dark", panes: [API_PANE], waiting: true },
  Settings: { surface: "settings", appearance: "dark", panes: [API_PANE], fullPage: true },
  Palette: { surface: "terminal", appearance: "dark", panes: [API_WAITING, WEB_PANE], secondTab: true, waiting: true, palette: true },
  Narrow: { surface: "terminal", appearance: "dark", panes: [API_WAITING, WEB_PANE], secondTab: true, waiting: true },
  Wide: { surface: "terminal", appearance: "dark", panes: [API_PANE, WEB_PANE], split: true, agentsColumn: true },
  Nested: { surface: "terminal", appearance: "dark", panes: [API_FINISHED, WEB_PANE], secondTab: true },
};

const name = new URLSearchParams(location.search).get("s") ?? "Main";
const scenario = SCENARIOS[name] ?? SCENARIOS.Main!;
const notes: string[] = [];
if (!SCENARIOS[name]) notes.push(`unknown scenario ${name}, drew Main`);

const THREADS = {
  claude1: "thr_claude_1",
  codex1: "thr_codex_1",
  claude2: "thr_claude_2",
  aider: "thr_aider",
  claude3: "thr_claude_3",
} as const;

function task(
  id: string,
  title: string,
  repo: string,
  status: string,
  thread: string | null,
  spec: string | null = null,
): api.TaskCard {
  return {
    task: {
      id,
      project_root: `${HOME}/code/${repo}`,
      spec_id: spec,
      key: id.toUpperCase(),
      title,
      body: "",
      status,
      role_id: null,
      execution_mode: "single_agent",
      isolation: "worktree",
      branch: null,
      worktree: null,
      port: null,
      thread_id: thread,
      created_at: ago(600),
      updated_at: ago(30),
      archived_at: null,
    } as api.Task,
    criteria: [],
  };
}

const TASKS: api.TaskCard[] = [
  task("t-1", "Add idempotency key to refund endpoint", "shop-api", "ready_for_agent", null),
  task("t-2", "Remove unused feature flags", "shop-web", "ready_for_agent", null),
  task("t-3", "Document webhook retries", "docs", "ready_for_agent", null),
  task("t-4", "Fix flaky checkout test", "shop-api", "in_progress", THREADS.claude1),
  task("t-5", "Migrate orders.status to enum", "shop-api", "in_progress", THREADS.codex1, "spec-orders"),
  task("t-6", "Cart summary shows wrong tax on gift cards", "shop-web", "in_progress", THREADS.claude2),
  task("t-7", "Rename PaymentIntent to PaymentSession", "shop-api", "in_review", THREADS.claude3, "spec-payments"),
  task("t-8", "Tidy README install steps", "docs", "in_review", THREADS.aider),
  task("t-9", "Pin Node version in CI", "shop-api", "done", null),
  task("t-10", "Fix typo in checkout error copy", "shop-web", "done", null),
];

const APPROVAL: api.ApprovalRequest = {
  id: "req_push",
  action: "git push --force-with-lease origin fix/checkout-retry",
  kind: "command",
  cwd: API,
  host: "local",
  thread_id: THREADS.claude1,
  actor: "claude-1",
  risk: {
    level: "high",
    categories: [],
    reasons: ["Force push can overwrite commits on the remote branch."],
    side_effects: [],
    matched_rule: "git push --force*",
    enforceable: true,
  },
  // Tervin's own sentence, as in `app.approval.inline.dom.test.tsx`. The request carries no
  // field for the agent's stated reason, so the design's quoted reason has nothing to draw.
  reason: "Force push can overwrite commits on the remote branch.",
  interceptable: true,
  created_at: ago(2),
  available_scopes: [{ scope: "once" }, { scope: "task", thread_id: THREADS.claude1 }, { scope: "workspace" }],
} as api.ApprovalRequest;

function line(kind: api.DiffLineKind, content: string, oldNo: number | null, newNo: number | null): api.DiffLine {
  return { kind, content, old_lineno: oldNo, new_lineno: newNo };
}

const SESSION_DIFF: api.FileDiff = {
  path: "src/payments/session.ts",
  old_path: null,
  kind: "modified",
  binary: false,
  added_lines: 3,
  removed_lines: 3,
  raw_header: [],
  hunks: [
    {
      old_start: 14,
      digest: "d252",
      old_lines: 7,
      new_start: 14,
      new_lines: 7,
      section: "export async function createSession(order: Order)",
      lines: [
        line("context", "  const amount = toMinorUnits(order.total);", 14, 14),
        line("removed", "  const intent = await gateway.paymentIntents.create({", 15, null),
        line("added", "  const session = await gateway.paymentSessions.create({", null, 15),
        line("context", "    amount,", 16, 16),
        line("context", "    currency: order.currency,", 17, 17),
        line("removed", '    metadata: { orderId: order.id, intent: "checkout" },', 18, null),
        line("added", '    metadata: { orderId: order.id, session: "checkout" },', null, 18),
        line("context", "  });", 19, 19),
        line("removed", "  return { id: intent.id, secret: intent.client_secret };", 20, null),
        line("added", "  return { id: session.id, secret: session.client_secret };", null, 20),
      ],
    },
  ],
};

function stub(path: string, added: number, removed: number): api.FileDiff {
  return {
    path,
    old_path: null,
    kind: "modified",
    binary: false,
    added_lines: added,
    removed_lines: removed,
    raw_header: [],
    hunks: [
      {
        old_start: 1,
        digest: "d284",
        old_lines: 1,
        new_start: 1,
        new_lines: 1,
        section: null,
        lines: [line("removed", "// PaymentIntent", 1, null), line("added", "// PaymentSession", null, 1)],
      },
    ],
  };
}

const WORKTREE = `${HOME}/.tervin/worktrees/shop-api-payment-session`;
const PAYMENTS_DIFF = [
  SESSION_DIFF,
  stub("src/payments/webhook.ts", 9, 9),
  stub("src/payments/types.ts", 14, 11),
  stub("tests/payments/session.test.ts", 21, 16),
  stub("src/payments/index.ts", 4, 4),
  stub("src/payments/refund.ts", 8, 6),
  stub("src/checkout/pay.ts", 10, 5),
  stub("src/checkout/confirm.ts", 9, 4),
  stub("docs/payments.md", 6, 3),
];

function profile(id: string, name: string, runtime: string): api.AgentProfile {
  return { id, name, runtime_id: runtime, binary: runtime, args: [], env: {}, sensitive: false };
}

const ENVIRONMENT: api.ShellEnvironment = {
  shell: "/bin/zsh",
  integration: [],
  aliases: { aliases: {}, functions: [], global_aliases: {}, shell: "zsh", notes: [], enumerated: true },
  project_root: API,
  project_key: API,
  home: HOME,
  notices: [],
  completion: null,
  supervisor: { kind: "window", socket: null, reason: null, lost: null },
  version: "2.2.0",
};

const REPO: api.RepoStatus = {
  root: API,
  branch: "fix/checkout-retry",
  head_sha: "a41c9e2",
  detached: false,
  upstream: "origin/fix/checkout-retry",
  ahead: 1,
  behind: 0,
  files: [],
  dirty: true,
  operation_in_progress: null,
};

/** The fixture each command is answered with. Absent means the call rejects. */
const FIXTURES: Record<string, (args: Record<string, unknown>) => unknown> = {
  ui_log: () => null,
  dock_badge_set: () => null,
  settings_get: () => null,
  settings_set: () => null,
  workspace_save: () => null,
  workspace_load: () => null,
  workspace_list: () => [],
  scrollback_save: () => null,
  scrollback_load: () => null,
  scrollback_retain: () => null,
  color_scheme_set: () => 0,
  system_appearance: () => scenario.appearance,
  git_identity: () => ({ name: "Dev", email: "dev@example.com" }),
  environment: () => ENVIRONMENT,
  follow_project_root: () => API,
  set_project_root: () => API,
  workspace_dir: () => ({
    project_root: API,
    present: false,
    entries: [],
    problems: [],
    truncated: false,
    command_count: 0,
    consent: { state: "unasked" },
    policy: null,
    trigger_problems: [],
    digest: "",
  }),
  blocks_query: () => [],
  // The host's page: where it starts, the lines above it, whether only the pane holds the
  // rest, then the bytes. Every transcript here fits one page.
  block_output_page: ({ blockId }) => {
    const bytes = new TextEncoder().encode(outputs.get(String(blockId)) ?? "");
    const page = new Uint8Array(24 + bytes.length);
    page.set(bytes, 24);
    return page.buffer;
  },
  tasks_list: () => [],
  terminal_profiles: () => ({ path: `${HOME}/.tervin/profiles.toml`, default_profile: null, profiles: [] }),
  threads_recent: () => [],
  agents_overview: (): api.AgentsOverview => ({
    profiles: [profile("claude", "Claude Code", "claude-code"), profile("codex", "Codex", "codex")],
    default_profile: "claude",
    launch_options: {},
    tiers: {},
    model_selection: {},
    profiles_path: `${HOME}/.tervin/agents.toml`,
    mcp_path: `${HOME}/.tervin/mcp.json`,
  }),
  git_status: (args) =>
    String(args.path ?? "").includes("shop-web")
      ? { ...REPO, root: WEB, branch: "main", ahead: 0, upstream: "origin/main" }
      : REPO,
  git_branches: () => [],
  rules_pending: () => (scenario.waiting ? [APPROVAL] : []),
  rules_list: () => [
    { id: "r1", name: "git push --force*", pattern: { match: "prefix", prefix: "git push --force" }, effect: "require_approval", reason: "Force push can overwrite commits on the remote branch.", enabled: true, source: "built_in" },
    { id: "r2", name: "npm test*", pattern: { match: "prefix", prefix: "npm test" }, effect: "allow", reason: "Tests only read the tree.", enabled: true, source: "built_in" },
    { id: "r3", name: "rm -rf /*", pattern: { match: "prefix", prefix: "rm -rf /" }, effect: "deny", reason: "Recursive delete.", enabled: true, source: "user" },
  ],
  audit_recent: () => [],
  audit_unrecorded: () => [],
  task_list: () => TASKS,
  spec_list: () => [],
  role_list: () => [],
  gate_list: () => [],
  thread_worktrees: (): api.KeptWorktree[] => [
    { path: WORKTREE, branch: "refactor/payment-session", in_use: true, uncommitted: 9 },
  ],
  git_diff: (args) => (args.root === WORKTREE ? PAYMENTS_DIFF : []),
  review_attribution: (args) =>
    args.root === WORKTREE
      ? PAYMENTS_DIFF.map((d) => ({
          path: d.path,
          author: { thread_id: THREADS.claude3, runtime_id: "claude-code", runtime_name: "Claude Code", ts: ago(70), task_key: null, role_name: null, role_colour: null },
          also: [],
        }))
      : [],
  // The host's own rows (`crates/tervin-app/src/macos.rs`), labels and summaries verbatim.
  notification_settings: () => ({
    prefs: {
      longCommand: true, approval: true, threadEnd: true, program: false,
      longCommandSecs: 30,
      password: true,
      sounds: { approval: false, password: false, threadEnd: false, longCommand: false, program: false },
      dockBounce: false,
      quietHours: { on: false, from: "22:00:00", to: "07:00:00" },
    },
    authorisation: "granted",
    systemNotice: null,
  }),
  macos_status: () => ({
    on_macos: true,
    platform: "macos",
    not_applicable: null,
    groups: [
      {
        title: "Notifications",
        rows: [
          { id: "notify_approval", label: "Agent needs approval", detail: "A banner carrying Deny and Open thread; approving is done in Tervin.", level: { level: "partial", note: "Nobody has observed one from the built app." } },
          { id: "notify_thread_end", label: "Thread finished or failed", detail: "One notification per Thread, with the outcome in the body.", level: { level: "partial", note: "Nobody has observed one from the built app." } },
          { id: "notify_long_command", label: "Long command completed", detail: "For a command that ran longer than the length you choose below, while Tervin was in the background.", level: { level: "partial", note: "Nobody has observed one from the built app." } },
          { id: "notify_program", label: "A program asks to notify you", detail: "Off until you turn it on. A program in a pane that sends OSC 9, 99 or 777 always reaches the notice rail; this also raises a macOS banner.", level: { level: "partial", note: "Nobody has observed one from the built app." } },
        ],
      },
    ],
  }),
  hotkey_status: () => ({ accelerator: null, registered: false, problem: null }),
  quick_terminal_status: () => null,
  ctl_status: () => ({
    enabled: false,
    listening: false,
    socket: null,
    mode: "spawned",
    agent_teams: { enabled: false, level: { level: "partial", note: "Not seen with a real team." } },
  }),
  // The design's three tools: two found, one not.
  agents_discovery: () => ({
    discovered: [
      { runtime_id: "claude-code", display_name: "Claude Code", available: true, version: null, path: "/opt/homebrew/bin/claude", notes: [], capabilities: {} },
      { runtime_id: "codex", display_name: "Codex", available: true, version: null, path: "/opt/homebrew/bin/codex", notes: [], capabilities: {} },
      { runtime_id: "gemini", display_name: "Gemini CLI", available: false, version: null, path: null, notes: [], capabilities: {} },
    ],
    import_candidates: [],
  }),
  agents_unclassified: () => [],
  saved_commands: () => [],
  saved_prompts: () => [],
  variable_sets: () => [],
  mcp_servers: () => ({ path: "mcp.json", servers: [], left: [], problem: null }),
  triggers_list: () => [],
  history_retention: () => null,
  system_load: () => null,
  toolchain: () => null,
  path_index_status: () => null,
  ledger_recent: () => [],
  run_list: () => [],
  pty_write: () => null,
  pty_write_not_run: () => null,
  pty_resize: () => null,
  pty_close: () => null,
  fs_watch_open: () => null,
  fs_watch_close: () => null,
};

type OutputChannel = {
  onmessage: (message: ArrayBuffer | { kind: "marks"; marks: string[] }) => void;
};
const spawned: { backendId: string; channel: OutputChannel; transcript: Transcript }[] = [];
const missing = new Set<string>();
/** What the store would answer for each Block, by id. */
const outputs = new Map<string, string>();

// WebGL in the headless shell runs on SwiftShader and drew the grid without its text, so
// the DOM renderer is pinned: the key Settings writes, and the last rung of the app's own
// fallback ladder. Cell metrics match; glyph rasterisation is Chromium's, not WKWebView's.
localStorage.setItem("tervin.renderer.force", "dom");
// The first-run page would cover every screen: the key `closeWelcome` writes.
localStorage.setItem("tervin.welcomed", "1");
mockWindows("main");
mockIPC(
  (cmd, args) => {
    const payload = (args ?? {}) as Record<string, unknown>;
    if (cmd === "pty_spawn") {
      const transcript = scenario.panes[spawned.length] ?? scenario.panes[0]!;
      const backendId = `pane_${spawned.length + 1}`;
      spawned.push({ backendId, channel: payload.onOutput as OutputChannel, transcript });
      return { pane_id: backendId, shell: "zsh", integration_installed: true, integration_note: null };
    }
    const fixture = FIXTURES[cmd];
    if (fixture) return fixture(payload);
    missing.add(cmd);
    return Promise.reject(new Error(`screens: no fixture for ${cmd}`));
  },
  { shouldMockEvents: true },
);

const OSC = (body: string) => `\x1b]133;${body}\x07`;
const PROMPT = `${OSC("A")}\x1b[2m$\x1b[0m ${OSC("B")}`;

/**
 * When command `i` started: one after another, the last ending now (or running since its
 * `ms`), a second apart. The agent's commands are timed inside the transcript's last command,
 * which is what nesting joins on.
 */
function startOf(t: Transcript, c: Command, i: number): number {
  if (t.agent?.includes(c)) {
    // Inside the transcript's last command: a minute after it started, a minute apart.
    const last = t.commands[t.commands.length - 1]!;
    return NOW - last.ms + 60_000 * (t.agent.indexOf(c) + 1);
  }
  let end = NOW;
  for (let j = t.commands.length - 1; j > i; j--) end -= t.commands[j]!.ms + 1000;
  return end - c.ms;
}

function summary(paneId: string, t: Transcript, c: Command, i: number, finished: boolean): api.BlockSummary {
  const exit = finished ? c.exit : null;
  outputs.set(paneId.startsWith("thread:") ? `agent_b${i}` : `${paneId}_b${i}`, c.out.replace(/\n/g, "\r\n") + "\r\n");
  return {
    id: `${paneId}_b${i}`,
    pane_id: paneId,
    thread_id: c.cmd.startsWith("claude") ? THREADS.claude1 : null,
    command: c.cmd,
    cwd: t.cwd,
    host: "local",
    project: t.cwd,
    started_at: new Date(startOf(t, c, i)).toISOString(),
    duration_ms: exit === null ? null : c.ms,
    exit_code: exit,
    status: exit === null ? "running" : exit === 0 ? "succeeded" : "failed",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: c.out.length,
    output_truncated: false,
    git_branch: t.branch,
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: c.out.split("\n")[0] ?? "",
  } as api.BlockSummary;
}

/** Write one pane's transcript, then report its Blocks the way `handle_block_events` does. */
async function play(pane: (typeof spawned)[number]): Promise<void> {
  const { backendId, channel, transcript } = pane;
  await emit("pane://cwd", { paneId: backendId, cwd: transcript.cwd, host: null });
  let bytes = "";
  for (const c of transcript.commands) {
    bytes += `${PROMPT}${c.cmd}\r\n${OSC("C")}${c.out.replace(/\n/g, "\r\n")}\r\n`;
    if (c.exit !== null) bytes += OSC(`D;${c.exit}`);
  }
  if (transcript.commands.every((c) => c.exit !== null)) bytes += PROMPT;
  channel.onmessage({ kind: "marks", marks: signedMarksIn(bytes) });
  channel.onmessage(new TextEncoder().encode(bytes).buffer);
  for (const [i, c] of transcript.commands.entries()) {
    await emit("block://started", summary(backendId, transcript, c, i, false));
  }
  for (const [i, c] of transcript.commands.entries()) {
    if (c.exit !== null) await emit("block://finished", summary(backendId, transcript, c, i, true));
  }
  for (const [i, c] of (transcript.agent ?? []).entries()) {
    const agent = { ...summary(`thread:${THREADS.claude1}`, transcript, c, i, c.exit !== null), id: `agent_b${i}`, thread_id: THREADS.claude1 };
    await emit(c.exit === null ? "block://started" : "block://finished", agent);
  }
}

const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(what: string, ok: () => boolean, ms = 10_000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (ok()) return true;
  notes.push(`gave up waiting for ${what}`);
  return false;
}

function observed(id: string, title: string, runtime: string, display: string, state: api.ThreadState, cwd: string, paneId: string | null): api.ObservedThread {
  return {
    id,
    agent: { runtime_id: runtime, display_name: display, tier: "1" },
    state,
    task_title: title,
    project: cwd,
    cwd,
    pane_id: paneId,
    resume_id: null,
  };
}

function pressChord(key: string, shiftKey = false): void {
  const target = document.querySelector(".xterm-helper-textarea") ?? document.body;
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`, metaKey: true, shiftKey, bubbles: true, cancelable: true }),
  );
}

/** The height a full-page capture needs: the tallest scrolling column, unrolled. */
function contentHeight(): number {
  let extra = 0;
  for (const el of document.querySelectorAll<HTMLElement>("*")) {
    const overflow = getComputedStyle(el).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && el.scrollHeight > el.clientHeight + 4) {
      extra = Math.max(extra, el.scrollHeight - el.clientHeight);
    }
  }
  return window.innerHeight + extra;
}

async function stage(): Promise<void> {
  const { useWorkspace } = await import("./lib/store");
  const store = useWorkspace.getState;
  await until("the first pane's shell", () => spawned.length >= 1);

  if (scenario.split) {
    pressChord("d");
    await until("the split pane's shell", () => spawned.length >= 2);
  }
  if (scenario.secondTab) {
    const first = store().activeTabId;
    // ⌘T, New tab since spec 051.
    pressChord("t");
    await until("the second tab's shell", () => spawned.length >= 2);
    if (first) store().setActiveTab(first);
  }
  for (const pane of spawned) await play(pane);

  const windowPane = (backendId: string) =>
    Object.values(store().panes).find((p) => p.backendId === backendId)?.id ?? null;
  const apiPane = windowPane("pane_1");
  store().observeThread(
    observed(THREADS.claude1, "Fix flaky checkout test", "claude-code", "Claude Code", scenario.waiting ? "waiting_for_permission" : "executing", API, "pane_1"),
    apiPane,
  );
  store().observeThread(observed(THREADS.claude2, "Cart summary shows wrong tax on gift cards", "claude-code", "Claude Code", "editing", WEB, null));
  store().observeThread(observed(THREADS.codex1, "Migrate orders.status to enum", "codex", "Codex", scenario.waiting ? "awaiting_input" : "reading", API, null));
  store().observeThread(observed(THREADS.aider, "Tidy README install steps", "observed", "aider", "executing", DOCS, null));
  store().observeThread(observed(THREADS.claude3, "Rename PaymentIntent to PaymentSession", "claude-code", "Claude Code", "completed", API, null));
  if (scenario.waiting) useWorkspace.setState({ pendingApprovals: [APPROVAL] });

  // Notices the harness causes (the renderer pin, a command with no fixture) are the harness
  // talking, not the design, and are kept off the screen. Every other notice stays.
  const harnessNotice = (n: unknown) => /Renderer pinned|screens: no fixture/.test(JSON.stringify(n));
  const strip = () => {
    const { notices } = useWorkspace.getState();
    if (notices.some(harnessNotice)) useWorkspace.setState({ notices: notices.filter((n) => !harnessNotice(n)) });
  };
  strip();
  useWorkspace.subscribe(strip);
  // The design's pinned Agents panel; the Threads column is the palette's to open.
  if (scenario.agentsColumn) useWorkspace.setState({ agentsPanelPinned: true });
  store().setSurface(scenario.surface);
  if (scenario.palette) store().setPalette(true);

  // Lazy surfaces fetch their chunk and then their data; a second is the ceiling for both
  // against a warm dev server, and the capture is of whatever is drawn by then.
  await sleep(1500);
  await frame();
  await frame();
  if (missing.size > 0) notes.push(`rejected (no fixture): ${[...missing].sort().join(" ")}`);
  (window as unknown as { __screensReady: unknown }).__screensReady = {
    notes,
    contentHeight: scenario.fullPage ? contentHeight() : undefined,
  };
}

// The default theme is a fixed dark, not the system's, so light is chosen the way Settings
// chooses it, before the workspace mounts.
if (scenario.appearance === "light") {
  const { useWorkspace } = await import("./lib/store");
  useWorkspace.getState().setAppearance({ theme: "light" });
}
await import("./main");
void stage().catch((e: unknown) => {
  notes.push(`staging failed: ${String(e)}`);
  (window as unknown as { __screensReady: unknown }).__screensReady = { notes };
});
