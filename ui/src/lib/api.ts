/**
 * Typed wrappers over the Rust IPC surface.
 *
 * Every call the UI makes goes through here, so the boundary has exactly one
 * definition and a rename in Rust breaks the build rather than failing at
 * runtime. The types mirror the `serde` shapes on the other side.
 *
 * This is deliberately *not* a mirror of every registered Tauri command. A wrapper
 * exists when something calls it and is deleted when nothing does — fourteen were
 * removed at once after each had sat here uncalled long enough for a survey to read
 * the file and conclude the feature existed. Restoring one is a single line against
 * a command that is still registered; keeping it against no caller is how a list of
 * function names becomes a claim about what Tervin can do. `exports.reachable.test.ts`
 * is what holds the line.
 */

import { invoke, Channel } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

// ------------------------------------------------------------------ types

export type BlockStatus =
  | "running"
  | "succeeded"
  | "failed"
  | "interrupted"
  | "unknown";

export type Severity = "error" | "warning" | "info" | "hint";

export interface TestSummary {
  runner: string;
  passed: number;
  failed: number;
  skipped: number;
}

export interface BlockSummary {
  id: string;
  pane_id: string;
  thread_id: string | null;
  command: string;
  cwd: string;
  host: string;
  project: string | null;
  started_at: string;
  duration_ms: number | null;
  exit_code: number | null;
  status: BlockStatus;
  bookmarked: boolean;
  tags: string[];
  note: string | null;
  output_total: number;
  output_truncated: boolean;
  git_branch: string | null;
  error_count: number;
  warning_count: number;
  tests: TestSummary | null;
  ports: number[];
  preview: string;
}

/**
 * A note attached to a range of lines in one Block's output.
 *
 * `first_line` and `last_line` are 1-based and inclusive, counted over the text
 * `blockOutput` returns — which is the text the panel draws, escape sequences already
 * removed. They mean nothing against anything else, which is why an annotation always
 * carries the Block it was written on.
 */
export interface Annotation {
  id: string;
  block_id: string;
  first_line: number;
  last_line: number;
  text: string;
  created_at: string;
}

/** A trigger's name and the line it matched, read back out of an annotation. */
export interface CapturedMatch {
  /** The trigger's own name, as the user typed it into Settings. */
  trigger: string;
  /** The matched line, cut to what a note holds — the full line is the one above it. */
  text: string;
}

/**
 * Read a capture out of an annotation's text, or `null` for a note somebody wrote.
 *
 * A trigger that names `capture` leaves its match on the Block as an ordinary
 * annotation, written by `capture_note` in `trigger_capture.rs` — the same sentence the
 * notice rail says for a single match of a trigger that asked to say so. There is no column recording who wrote a
 * note, and this is not one either: what is drawn from this is a *rendering of those
 * words*, so a note typed by hand in exactly that form is drawn the same way and is not
 * being mislabelled — the label says no more than the sentence does.
 *
 * Anything that does not parse is drawn whole, which is what an annotation is.
 */
export function capturedMatch(text: string): CapturedMatch | null {
  // Non-greedy, so a name that itself contains the phrase does not swallow the line.
  const found = /^Trigger “(.+?)” matched: ([\s\S]+)$/.exec(text);
  return found ? { trigger: found[1]!, text: found[2]! } : null;
}

export interface ParsedDiagnostic {
  severity: Severity;
  message: string;
  path: string | null;
  line: number | null;
  column: number | null;
  source: string | null;
}

export interface Block extends Omit<BlockSummary, "preview"> {
  shell: string | null;
  ended_at: string | null;
  output: {
    inline: string;
    spill_path: string | null;
    total_bytes: number;
    truncated: boolean;
  };
  git: {
    repo_root: string | null;
    branch: string | null;
    dirty: boolean | null;
    head_sha: string | null;
  };
  parsed: {
    paths: { path: string; line: number | null; exists: boolean }[];
    urls: string[];
    ports: number[];
    diagnostics: ParsedDiagnostic[];
    tests: TestSummary | null;
    error_count: number;
    warning_count: number;
  };
  artifacts: string[];
}

export interface BlockFilter {
  text?: string | null;
  project?: string | null;
  cwd_prefix?: string | null;
  host?: string | null;
  /**
   * The branch checked out when the command ran, as the shell hook reported it.
   *
   * What was recorded, never what is checked out now — which is why a Block from a
   * branch that has since been deleted is still findable by its name.
   */
  branch?: string | null;
  /**
   * A runtime id. Blocks are reached through the Threads that runtime ran, so a Block
   * from a plain pane — which has no Thread — is excluded by any agent filter.
   */
  agent?: string | null;
  thread_id?: string | null;
  pane_id?: string | null;
  statuses?: BlockStatus[];
  tags?: string[];
  command_contains?: string | null;
  bookmarked_only?: boolean;
  /** Only Blocks whose output parsed into at least one error, whatever they exited with. */
  errors_only?: boolean;
  since?: string | null;
  until?: string | null;
  sort?: "newest_first" | "oldest_first" | "longest_first";
  limit?: number;
  offset?: number;
}

export type ChangeKind =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "type_changed"
  | "untracked"
  | "unmerged";

export type StageState =
  | "staged"
  | "unstaged"
  | "both"
  | "untracked"
  | "ignored"
  | "conflicted";

export interface FileStatus {
  path: string;
  original_path: string | null;
  stage: StageState;
  index_change: ChangeKind | null;
  worktree_change: ChangeKind | null;
}

export interface RepoStatus {
  root: string;
  branch: string | null;
  head_sha: string | null;
  detached: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  files: FileStatus[];
  dirty: boolean;
  operation_in_progress: string | null;
}

export type DiffLineKind = "context" | "added" | "removed" | "no_newline";

export interface DiffLine {
  kind: DiffLineKind;
  content: string;
  old_lineno: number | null;
  new_lineno: number | null;
}

export interface Hunk {
  old_start: number;
  old_lines: number;
  new_start: number;
  new_lines: number;
  section: string | null;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  old_path: string | null;
  kind: ChangeKind;
  binary: boolean;
  hunks: Hunk[];
  added_lines: number;
  removed_lines: number;
  raw_header: string[];
}

export type DiffMode = "unstaged" | "staged" | "working_tree";

export type RiskLevel = "low" | "moderate" | "high" | "critical";

export interface RiskAssessment {
  level: RiskLevel;
  categories: string[];
  reasons: string[];
  side_effects: string[];
  matched_rule: string | null;
  /** False when a decision here cannot actually stop the action. */
  enforceable: boolean;
}

/**
 * One command out of a line, as Tervin Rules' own classifier holds it.
 *
 * There is no TypeScript parser behind any of this and there must not be one. The
 * split, the program, the arguments and the tier all come out of `rules_engine`,
 * because a second parser written to draw a strip would eventually disagree with the
 * one that classifies an agent's commands — and the disagreement would be invisible
 * in the one place a user is deciding whether to press Return.
 */
export interface ParsedCommand {
  /** The command's own text, as the split produced it. */
  raw: string;
  /** The program, with any leading path removed: `/bin/rm` is `rm`. */
  program: string;
  /** `VAR=value` prefixes lifted off the front, which carry intent of their own. */
  env: [string, string][];
  /**
   * The first argument that is not a flag.
   *
   * Not called a subcommand, and the interface must not call it one either: it *is*
   * the subcommand for `git push` and `npm publish`, and for `rm -rf /tmp/x` it is
   * `/tmp/x`, which is a path. The Rust field carries the same warning.
   */
  first_argument: string | null;
  /**
   * Every argument, in the order it was written, with what the classifier read it as.
   *
   * One ordered list rather than a list of flags and a list of operands, because a
   * surface draws these left to right and the groups drawn back to back are a command
   * line nobody typed: `kubectl apply -f k8s/ --context prod-cluster` regrouped reads
   * `apply -f --context k8s/ prod-cluster`, which separates `--context` from the value
   * that makes the line critical.
   */
  arguments: Argument[];
  /** True when the command could not be tokenised, e.g. an unbalanced quote. */
  unparsed: boolean;
  /** What the rules make of this command on its own. */
  risk: RiskAssessment;
}

/** What the classifier took a token for. `first` is the same token as `first_argument`. */
export type ArgumentRole = "first" | "flag" | "operand";

export interface Argument {
  text: string;
  role: ArgumentRole;
}

/**
 * What Tervin Rules makes of a line that has been typed and not run.
 *
 * Every `risk` here arrives with `enforceable` false, and that is the point of the
 * surface rather than an accident of it: Tervin gates an agent's tool calls and gates
 * nothing a user types into their own shell. The copy says "observed" because the
 * value says so — see `commands::command_inspect`.
 */
export interface CommandInspection {
  commands: ParsedCommand[];
  /** The line as a whole, which is the most dangerous of its parts. */
  line: RiskAssessment;
  /**
   * Reasons the line has that no command in it has.
   *
   * `curl … | sh` is what this exists for: both rows classify low on their own and the
   * composition is remote code execution, so a strip drawing only rows would have
   * nothing to say about the one line most likely to have been pasted from a web page.
   */
  cross_command_reasons: string[];
  /**
   * The one plain-English sentence Guided mode may draw under this line.
   *
   * Usually `null`, and that is the design rather than a shortfall: `rules_engine`'s
   * `explain` answers only where it can restate a rule that matched or a program Tervin
   * already models, and says nothing for everything else. A surface that filled the gap
   * with a sentence of its own would be the second parser this whole interface avoids —
   * and a Guided mode with a line under every command is the chatty one `DESIGN.md`
   * forbids. Never more than one sentence; the Rust side declines rather than truncates.
   */
  explanation: string | null;
  /** Set when an alias meant the classifier read something other than what is typed. */
  expansion: Expansion | null;
  /**
   * What the tiers were read without: an alias table Tervin could not read, or a zsh
   * global alias in this line that it declines to apply. Empty is the ordinary case.
   */
  caveats: string[];
}

/**
 * Read a typed line the way the classifier reads it, without running it.
 *
 * `cwd` is not decoration here either: `rm -rf .` deleting the whole project is a
 * different sentence from `rm -rf .` deleting a directory, and the classifier needs
 * the directory to tell them apart. Null falls back to the project root.
 */
export const commandInspect = (line: string, cwd: string | null) =>
  invoke<CommandInspection>("command_inspect", { line, cwd });

export type ApprovalScope =
  | { scope: "once" }
  | { scope: "task"; thread_id: string }
  | { scope: "workspace" };

/**
 * Where one named path lands, relative to what the agent was given.
 *
 * A closed set, and ordered least alarming to most on the host side — the same order
 * `Reach` declares in `crates/rules-engine/src/blast.rs`. Nothing here is a severity: it
 * says where something is, and the risk level beside it says what to think of it.
 */
export type Reach =
  | "inside_worktree"
  | "inside_project"
  | "inside_home"
  | "elsewhere"
  | "system_root";

/** The phrase to put beside a path. The host's own words, so both surfaces agree. */
export const REACH_LABEL: Record<Reach, string> = {
  inside_worktree: "in this worktree",
  inside_project: "in the project, outside this worktree",
  inside_home: "in your home directory",
  elsewhere: "outside the project",
  system_root: "in a system directory",
};

/**
 * The colour role for a risk level, matching what `RiskLevel::tone` says in Rust.
 *
 * Low gets no colour at all. The interface does not light up for ordinary work, which
 * is what keeps the colour meaning something when it does appear.
 *
 * Here rather than in each surface that draws a level, and a table rather than a chain
 * of comparisons, because both halves of that were a real defect. Four surfaces wrote
 * this mapping out by hand and a fifth wrote `tone-${level}` instead — and `tone-high`
 * exists in no stylesheet, so every row in the approval queue drew in the default muted
 * and a critical request looked like a low one. A `Record` keyed on the union means a
 * level added on the Rust side and mirrored into {@link RiskLevel} fails the type check
 * here, rather than drawing grey in whichever surfaces nobody remembered to update.
 */
const RISK_TONE: Record<RiskLevel, string> = {
  low: "muted",
  moderate: "amber",
  high: "amber",
  critical: "red",
};

/** The `tone-`, `dot-` and `--tervin-` suffix for a risk level. See {@link RISK_TONE}. */
export function riskTone(level: RiskLevel): string {
  return RISK_TONE[level];
}

/** One path a command named, and where it landed. */
export interface NamedPath {
  /** Exactly as written on the command line. */
  text: string;
  /** The same path folded against the working directory, lexically. */
  resolved: string;
  reach: Reach;
  /** The segment that named it also carried a flag that descends into it. */
  recursive: boolean;
}

/**
 * A named reason the real reach is wider than the list of paths.
 *
 * These are not warnings and must never be styled as a severity. They are the reason the
 * list below them is a floor rather than a ceiling, and a surface that renders the paths
 * without these is claiming a precision the host explicitly refused.
 */
export type Widening =
  | { kind: "unparsed" }
  | { kind: "glob"; text: string }
  | { kind: "substitution"; text: string }
  | { kind: "recursive"; program: string };

/**
 * Where a command is pointed, and what could not be told about it.
 *
 * **What the command names, never what it will touch.** `rm -rf build` names one path
 * and destroys everything under it. There is deliberately no file count anywhere in this
 * type: a number under an Approve button that Tervin cannot support from a string is the
 * false precision that makes a person stop reading the rest of the sheet.
 */
export interface BlastRadius {
  named: NamedPath[];
  widenings: Widening[];
}

export interface ApprovalRequest {
  id: string;
  action: string;
  kind: string;
  cwd: string;
  host: string;
  thread_id: string | null;
  actor: string;
  risk: RiskAssessment;
  /**
   * Where the action is pointed. Absent on a request stored by a build that predates
   * it, which reads as no paths and no widenings — nothing drawn, rather than a claim
   * that the command touches nothing.
   */
  blast?: BlastRadius;
  reason: string;
  interceptable: boolean;
  /**
   * When the thing that asked stops waiting, if it ever does.
   *
   * **Absent means it waits for as long as you take** — an ACP agent blocked on
   * `session/request_permission`, or Claude Code's `can_use_tool` bridge. Present means
   * Claude Code's `PreToolUse` hook, whose client gives up after five seconds, so a
   * person reading a queue will usually arrive after it has passed.
   *
   * A surface must not draw the two the same way. Offering Approve on an expired hook
   * request as though it would reach the agent is the untruth the host's `Unanswered`
   * decision exists to prevent, arriving one layer up.
   */
  holds_until?: string | null;
  created_at: string;
  available_scopes: ApprovalScope[];
}

/** The sentence a widening shows. One per variant, never assembled from parts. */
export function wideningSentence(widening: Widening): string {
  switch (widening.kind) {
    case "unparsed":
      return "Part of this line could not be read, because quotes do not balance, so any path in it is not in the list below.";
    case "glob":
      return `\`${widening.text}\` is expanded by the shell, so what it names is decided after Tervin has looked.`;
    case "substitution":
      return `\`${widening.text}\` is a substitution, so what it names is decided by the shell and could be anywhere.`;
    case "recursive":
      return `\`${widening.program}\` was given a recursive flag, so it reaches everything beneath the paths below, not only the paths themselves.`;
  }
}

/**
 * Whether anything the command named landed outside the worktree the agent was given.
 *
 * False when nothing was placed, which is **not** "nothing is at risk" — a line made
 * entirely of substitutions places nothing and may name the whole disk. Read the
 * widenings beside it.
 */
export function leavesTheWorktree(blast: BlastRadius | undefined): boolean {
  return (blast?.named ?? []).some((p) => p.reach !== "inside_worktree");
}

export type Decision =
  | { decision: "allow"; reason: string; matched_rule?: string }
  | { decision: "require_approval"; request: ApprovalRequest }
  | { decision: "deny"; reason: string; matched_rule?: string };

export interface PolicyRule {
  id: string;
  name: string;
  pattern: Record<string, unknown>;
  effect: "allow" | "require_approval" | "deny";
  reason: string;
  enabled: boolean;
}

export interface AuditRecord {
  id: string;
  ts: string;
  thread_id: string | null;
  actor: string;
  action: string;
  phase: string;
  decision: string | null;
  authority: string | null;
  scope: string | null;
  risk: string | null;
  detail: string | null;
}

export type CapabilityLevel =
  | { level: "supported" }
  | { level: "partial"; note: string }
  | { level: "unsupported"; reason: string }
  | { level: "unknown" };

export interface Capabilities {
  tier: "structured" | "enhanced_cli" | "generic_terminal" | "conversational";
  plan_mode: CapabilityLevel;
  resume: CapabilityLevel;
  tool_events: CapabilityLevel;
  file_edits: CapabilityLevel;
  native_permission_bridge: CapabilityLevel;
  mcp: CapabilityLevel;
  hooks: CapabilityLevel;
  subagents: CapabilityLevel;
  /**
   * Whether the runtime hands over the *words* of its reasoning, not a measure of it.
   *
   * The distinction is the whole point of the field. Claude Code reasons and reports
   * how much — a `thinking` block, a signature, and a `thinking_delta` every hundred
   * tokens or so, every one of them carrying an empty string. So the control that
   * offers to show reasoning is not offered there at all, rather than offered and then
   * apologised for once pressed.
   */
  reasoning_text: CapabilityLevel;
  image_input: CapabilityLevel;
  cost_reporting: CapabilityLevel;
  model_selection: CapabilityLevel;
  remote_execution: CapabilityLevel;
  multi_turn: CapabilityLevel;
  /**
   * Whether two turns can be in flight in one session. Every adapter currently says
   * no, each for its own reason, and the reason is what the composer shows when it
   * has to refuse a prompt — so a limit is read before it is met.
   */
  concurrent_turns: CapabilityLevel;
  interrupt: CapabilityLevel;
}

export interface AgentProfile {
  id: string;
  name: string;
  runtime_id: string;
  binary: string;
  /**
   * The address this profile talks to, when it names a model endpoint rather than an
   * agent.
   *
   * Absent on every profile that launches a process, which is why each read is
   * guarded. An endpoint profile has no `binary` and no `env` — it starts nothing —
   * so this is the only thing it has to describe itself with, and a row that read
   * only the other two drew it as a bare name.
   */
  endpoint?: string | null;
  args: string[];
  env: Record<string, string>;
  /**
   * Names of variables read from the environment Tervin was launched in.
   *
   * Names only — the values are never sent here and never written to `agents.toml`.
   * Absent on a profile that names none, which is why every read of it is guarded.
   */
  secrets_from_env?: string[];
  model?: string | null;
  permission_mode?: string | null;
  badge?: string | null;
  sensitive: boolean;
}

export interface Discovery {
  runtime_id: string;
  display_name: string;
  available: boolean;
  version: string | null;
  path: string | null;
  notes: string[];
  capabilities: Capabilities;
}

export interface ImportCandidate {
  profile: AgentProfile;
  source: string;
}

/**
 * What the user configured. Read from disk, so it always arrives.
 *
 * Kept apart from {@link AgentsDiscovery} on purpose: probing the machine is slow and
 * can fail, and when the two travelled together a failed probe meant a user with five
 * configured profiles was told they had none.
 */
/** One option in a launch control, exactly as the adapter defines it. */
export interface LaunchChoice {
  value: string;
  label: string;
  note?: string | null;
}

/**
 * What a runtime accepts at launch.
 *
 * Never assembled in the UI. A control offering a choice the runtime would reject
 * is worse than one offering none, so the adapter that drives the runtime is the
 * only thing that says what it takes. An empty list hides the control.
 */
export interface LaunchOptions {
  models: LaunchChoice[];
  efforts: LaunchChoice[];
  /**
   * Permission modes selectable before a Thread starts.
   *
   * Not the same as the modes a live session reports. Plan mode only means
   * anything at launch: an agent proposes a plan by calling `ExitPlanMode`, and it
   * only does that when it started in plan mode. A Thread launched in `auto` can
   * never produce one, so the Plan surface stays empty however long you wait.
   */
  modes: LaunchChoice[];
}

export interface AgentsOverview {
  profiles: AgentProfile[];
  default_profile: string | null;
  /** Keyed by runtime id. Present on this call because the composer draws before any probe. */
  launch_options: Record<string, LaunchOptions>;
  /**
   * What each runtime is, keyed by runtime id, from the adapter's own declaration.
   *
   * Here rather than on {@link Discovery} for the reason `launch_options` is: the
   * composer's picker draws before anything has been probed, and a marker that arrives
   * a second later is one the reader has already decided without. A runtime the map
   * does not name is a profile pointing at an adapter that is not registered — read as
   * nothing rather than as a guess.
   */
  tiers: Record<string, Capabilities["tier"]>;
  /** Resolved paths, because they differ by platform. Never hard-code them. */
  profiles_path: string;
  mcp_path: string;
}

/**
 * A configuration file changed on disk and was re-read.
 *
 * Arrives on `config://reloaded`. `agents.toml`, `terminals.toml` and `mcp.json` are
 * edited by hand, and until this existed an edit did nothing until the next launch.
 */
export interface ConfigReloaded {
  file: "profiles" | "terminals" | "mcp";
  /** Already abbreviated by the host. The real location differs by platform. */
  path: string;
  /**
   * Whether the new contents are in force.
   *
   * False means the file did not parse and what Tervin was already using is unchanged,
   * so there is nothing to refetch — see the handler in `App.tsx`. It is also false for
   * `mcp.json`, which nothing holds in memory: every agent session reads that file when
   * it starts, so a reload there reports rather than replaces.
   */
  applied: boolean;
  /** A sentence for the notice rail, when there is something a person needs to know. */
  notice: string | null;
}

/** What Tervin found installed. Arrives later than {@link AgentsOverview}, or not at all. */
export interface AgentsDiscovery {
  discovered: Discovery[];
  import_candidates: ImportCandidate[];
}

/**
 * One runtime's blind spot: how much it has sent that no adapter could classify.
 *
 * A runtime with nothing unclassified is absent from the list rather than present with
 * a zero. `CONTRIBUTING.md` requires the adapter to keep what it cannot model, and this
 * is the count of what it kept — so the number growing is the first sign a runtime
 * changed its protocol under Tervin.
 */
export interface UnclassifiedRuntime {
  runtime_id: string;
  /** What the runtime calls itself, falling back to the id. */
  runtime_name: string;
  count: number;
  /** The newest example's summary — the adapter's own line about what it could not read. */
  newest_summary: string;
  newest_ts: string;
  /** Pass to {@link eventRawPayload}. Null when the adapter stashed no body. */
  raw_pointer: string | null;
  /**
   * Whether the stored body had anything stripped before it was written.
   *
   * Null means nothing is stored under `raw_pointer` at all, which is not the same as
   * `false`: a payload shown without the mark claims to be the runtime's own words.
   */
  raw_redacted: boolean | null;
}

/** A kind of instruction file, named after the tool that established it. */
export type InstructionKind =
  | "agents"
  | "claude_md"
  | "claude_local"
  | "cursor_rules"
  | "copilot_instructions"
  | "gemini_md"
  | "windsurf_rules"
  | "cline_rules";

export type InstructionScope =
  | { scope: "user" }
  | { scope: "project_root" }
  | { scope: "nested"; relative_dir: string };

export interface InstructionFile {
  path: string;
  kind: InstructionKind;
  scope: InstructionScope;
  bytes: number;
}

/**
 * Whether a runtime will actually read a file Tervin found.
 *
 * `unknown` is a real answer, not a placeholder: a generic ACP agent may read
 * anything or nothing, and guessing would be worse than saying so.
 */
export type Readership =
  | { readership: "native"; evidence: string }
  | { readership: "ignored" }
  | { readership: "injectable" }
  | { readership: "unknown" };

export interface InForce {
  file: InstructionFile;
  readership: Readership;
}

export type McpConfigKind =
  | "project_mcp_json"
  | "claude_json"
  | "codex_toml"
  | "gemini_settings";

export interface McpConfigFile {
  path: string;
  kind: McpConfigKind;
  /** Names only. Commands and environment are deliberately never read. */
  servers: string[];
  error: string | null;
}

export interface DiscoveredInstructions {
  files: InstructionFile[];
  mcp: McpConfigFile[];
  /** True when the search was capped, so the list is a sample rather than all of it. */
  truncated: boolean;
}

export interface McpAdoption {
  name: string;
  source: string;
  conflicts: boolean;
}

export interface ProjectInstructions {
  discovered: DiscoveredInstructions;
  adoptable: McpAdoption[];
  project_root: string;
}

export interface PermissionState {
  mode: string;
  tervin_can_intercept: boolean;
  explanation: string;
  denials: string[];
}

/** A mode the running session will accept. Reported, never assumed. */
export interface SessionMode {
  id: string;
  name: string;
  description?: string | null;
}

/** One execution of one of the user's own hooks. */
export interface HookRun {
  name: string;
  event: string;
  exit_code: number;
  outcome: string;
  message?: string | null;
  /** True for Tervin's own permission gate, not the user's configuration. */
  is_tervin: boolean;
}

export interface SessionMetadata {
  resume_id: string | null;
  model: string | null;
  permission_mode: string | null;
  runtime_version: string | null;
  tools: string[];
  mcp_servers: { name: string; status: string }[];
  slash_commands: string[];
  instruction_sources: string[];
  /** The user's own hooks, as they actually ran. */
  hook_runs: HookRun[];
  /**
   * Where this Thread is working, as the runtime reports it.
   *
   * Not the pane's directory and not necessarily the one Tervin asked for. Every
   * path an agent reads or writes is relative to this, and a Thread pointed at the
   * wrong directory looks exactly like one pointed at the right directory right up
   * until it edits something.
   */
  cwd?: string | null;
  /**
   * The modes this session offers. Empty means the runtime reported none, and the
   * UI shows no mode control rather than guessing at one.
   */
  modes: SessionMode[];
}

export type ThreadState =
  | "idle"
  | "starting"
  | "awaiting_input"
  | "understanding"
  | "planning"
  | "reading"
  | "editing"
  | "executing"
  | "testing"
  | "waiting_for_permission"
  | "waiting_for_external_tool"
  | "review_required"
  | "completed"
  | "failed"
  | "interrupted"
  | "disconnected"
  | "unknown";

export interface TervinEvent {
  id: string;
  thread_id: string | null;
  ts: string;
  agent: {
    runtime_id: string;
    display_name: string;
    tier: string;
    model?: string;
    version?: string;
  };
  project: string | null;
  cwd: string | null;
  summary: string;
  raw: { kind: string; pointer: string; byte_len: number; redacted: boolean } | null;
  links: Record<string, unknown>[];
  payload: { type: string } & Record<string, unknown>;
}

export interface ThreadInfo {
  thread_id: string;
  profile_id: string;
  runtime_id: string;
  running: boolean;
  /**
   * Whether the next prompt continues this Thread instead of starting a new one.
   *
   * Not the same question as `running`, and they disagree on Codex: each turn there is
   * its own `codex exec resume`, so no process is alive between turns while the session
   * stays perfectly resumable. The composer keys on this; `running` still answers "is
   * there something to stop".
   */
  accepts_input: boolean;
  /**
   * Whether a prompt sent right now would be refused because a turn is in flight.
   *
   * Narrower than "the agent is working", which `state` already answers. Claude accepts
   * a prompt mid-answer — it joins the same stdin — so this stays false there.
   */
  turn_active: boolean;
  metadata: SessionMetadata;
  permissions: PermissionState;
  capabilities: Capabilities;
  diagnostics: { severity: Severity; message: string; at: string }[];
}

export interface Expansion {
  original: string;
  expanded: string;
  applied: { name: string; expansion: string }[];
}

export interface ShellAliases {
  aliases: Record<string, string>;
  functions: string[];
  global_aliases: Record<string, string>;
  shell: string | null;
  notes: string[];
  /**
   * Whether the shell was actually asked.
   *
   * Distinguishes "you have no aliases" from "Tervin could not read them" — the same
   * empty list otherwise. It matters because alias discovery is how a second agent
   * account gets found, so a silent failure means never learning a profile was there.
   */
  enumerated: boolean;
}

export interface IntegrationStatus {
  shell: "zsh" | "bash" | "fish" | "power_shell" | "nushell";
  script_written: boolean;
  script_path: string;
  installed: boolean;
  rc_path: string | null;
  /**
   * The line a manual install would add — or, for `vendor_autoload`, the file it
   * would write. `mechanism` is what tells the two apart; the string alone
   * cannot, and reading it as a line for nushell would describe an install
   * Tervin does not perform.
   */
  proposed_line: string;
  mechanism: "source_line" | "vendor_autoload";
}

/**
 * A shell Tervin has no completion driver for, and what still completes without one.
 *
 * Two fields rather than a sentence because the two halves are drawn apart: Settings
 * puts `shell` in the same column the integration rows put theirs in, and `reason` in
 * the wide one beside it. The Rust side builds the joined sentence itself, for the
 * notice — see `UndrivableShell::notice` — so nothing here reassembles one.
 */
export interface UndrivableShell {
  /** The shell as the user would name it: `nushell`, `PowerShell`. */
  shell: string;
  /** Why it was not asked, and what completes anyway. Never a bare "not supported". */
  reason: string;
}

/**
 * Which process owns this session's pseudo-terminals — `SupervisorStatus` in Rust.
 *
 * Two shapes in one, and the fields are exclusive on purpose. `daemon` carries the socket
 * a daemon actually answered a handshake on; `window` carries the reason it is this
 * process instead, because "in-process" on its own cannot tell a Tervin that never looked
 * for a daemon from one that found a daemon it could not speak to. Something has to be
 * drawn for either, so neither half is optional in practice — only in the shape.
 */
export interface SupervisorStatus {
  kind: "daemon" | "window";
  /** Where the daemon was reached. Non-null exactly when `kind` is `daemon`. */
  socket: string | null;
  /** Why panes are owned by this window. Non-null exactly when `kind` is `window`. */
  reason: string | null;
  /**
   * Why the connection to that daemon is no longer usable, once it is not.
   *
   * The kind stays `daemon`: a daemon still owns the panes, and what changed is that
   * this window cannot reach it. A row that showed only the socket after this was set
   * would be claiming a working connection.
   */
  lost: string | null;
}

export interface ShellEnvironment {
  shell: string | null;
  integration: IntegrationStatus[];
  aliases: ShellAliases;
  project_root: string;
  home: string | null;
  notices: string[];
  /**
   * The completion degradation, when there is one — null for zsh, bash and fish.
   *
   * Null is not "completion works": it is "there is a driver for this shell", which is
   * all that can be known without asking one. Whether the shell has anything registered
   * is `ShellCompletions.support`, and that is only true of a line that was completed.
   */
  completion: UndrivableShell | null;
  /**
   * Who owns the pseudo-terminals behind this window's panes.
   *
   * A fact about the session rather than about a pane — every pane in a window has the
   * same supervisor — which is why it arrives with the environment and not with a spawn.
   */
  supervisor: SupervisorStatus;
  /**
   * The version this build was compiled as, for Settings → About — nothing else in
   * the product shows it. Read out of the Rust binary's own manifest rather than
   * from `package.json`, which is a different file whose version nobody bumps.
   */
  version: string;
}

// --------------------------------------------------------------- onboarding

/**
 * What Tervin observed on this machine, for the import step of first run.
 *
 * Every field is optional in the strict sense, and that is the shape rather than a
 * convention: `onboarding.rs` omits the key entirely for a source that is not on this
 * machine, so a machine without VS Code produces an object with no `vscode` in it. Read
 * a present key as "there is something to show" — there is no shape here that can draw
 * a row saying zero.
 *
 * Which is also why nothing below is a count. Every quantity a screen puts on the
 * page has to be the `length` of one of these lists, so "6 folders added" can only ever
 * be six paths the user can also see. A count field arriving here would be a number
 * nobody reading the screen could check.
 */
export interface OnboardingSurvey {
  /** Agent installs found and not adopted — two Claude accounts arrive as two entries. */
  profiles?: ImportCandidate[];
  agents?: AgentFound[];
  shell?: ShellFound;
  prompt?: PromptFinding[];
  ssh?: SshFound;
  multiplexers?: MultiplexerSession[];
  project?: ProjectFound;
  vscode?: VsCodeFound;
  /** One entry per terminal on this machine that keeps a palette in a file. */
  palettes?: PaletteImport[];
  /** Folders an agent has already been run in. Each one exists right now. */
  folders?: FolderFound[];
}

/**
 * The sixteen ANSI colours of one terminal, or the reason there are not sixteen.
 *
 * A refused entry is still an entry, which is the one place this response deliberately
 * breaks the "absent means not there" rule above, and for the same reason that rule
 * exists: a terminal Tervin found and would not import from has to say so, or a list of
 * three terminals that skips the fourth reads as one that checked it and found nothing.
 *
 * The colours are what a prompt framework draws itself out of, so they are exact or they
 * are not offered — `session_manager::palette` converts only from sRGB and refuses any
 * other colour space by name.
 */
export interface PaletteImport {
  source: "iterm2" | "ghostty" | "alacritty" | "terminal_app";
  /** The application's own spelling of its name, e.g. `iTerm2`. */
  display_name: string;
  /** The file the colours were read from. The evidence for the row. */
  path: string;
  /** The profile inside that file, when the format has profiles in it. */
  profile?: string;
  outcome: PaletteOutcome;
}

export type PaletteOutcome =
  /** Sixteen `#rrggbb` colours in ANSI order: eight normal, then eight bright. */
  | { state: "read"; colors: string[]; notes?: string[] }
  /** The file is there and Tervin will not offer what is in it. */
  | { state: "refused"; reason: string };

export interface AgentFound {
  runtime_id: string;
  display_name: string;
  /** Read from the runtime's own capabilities, so the badge cannot outlive them. */
  tier: Capabilities["tier"];
  presence: AgentPresence;
  /**
   * Whatever the probe wanted the user to know, verbatim and in its own order.
   *
   * Drawn under the row on step 2. Codex's is why: an install that answered `--version`
   * still carries "Tervin reads Codex but cannot gate it", and a tier badge with that
   * sentence left off is a claim about what Tervin can hold.
   */
  notes?: string[];
}

/**
 * What a probe concluded. There is deliberately no "absent" — an agent whose absence
 * was established is not in the survey at all, so the only two things this can say are
 * "it is here" and "Tervin could not tell". The second must never be drawn as the first
 * or as a missing agent: it is an open question, and the reason says whose.
 */
export type AgentPresence =
  | { state: "installed"; version?: string; path?: string }
  | { state: "unknown"; reason: string };

export interface ShellFound {
  shell?: IntegrationStatus["shell"];
  /** `$SHELL` itself, which is what the version came from. */
  program?: string;
  /** The first line of `--version`, verbatim. Absent means the shell did not answer. */
  version?: string;
  /** Tervin's hook, for the shell the user actually runs. */
  integration?: IntegrationStatus;
  installed?: ShellProfile[];
}

/** One thing found in the prompt setup, and the file that says so. */
export interface PromptFinding {
  kind: "framework" | "theme";
  /** The framework's own name, or the theme exactly as the rc file spells it. */
  name: string;
  source: string;
}

export interface SshFound {
  hosts: SshHostFound[];
  /** Includes that could not be read, reported rather than quietly skipped. */
  warnings?: string[];
  config_path: string;
}

/** One host, as read. Nothing here was reached — see `ssh_probe` for that. */
export interface SshHostFound {
  alias: string;
  /** What `ssh <alias>` would connect to, resolved by the config itself. */
  target: string;
  source_file?: string;
}

export interface ProjectFound {
  root: string;
  /** True when the walk stopped at its limit, so the index holds part of the tree. */
  truncated: boolean;
}

export interface VsCodeFound {
  settings_path?: string;
  font_family?: string;
  font_size?: number;
  tab_size?: number;
  /**
   * The file, and deliberately not what is in it.
   *
   * The bindings crossed this boundary once and no component ever drew them: a command
   * id from another application does not name anything Tervin can do, so there is no row
   * for a chord to go into. Step 2 names the path and says nothing was mapped, which is
   * the whole of what the flow does with the file.
   */
  keybindings_path?: string;
  /** Files that were found and could not be read, which is not the same as absent. */
  notes?: string[];
}

/** One folder somebody has already worked in, and where Tervin learned about it. */
export interface FolderFound {
  /**
   * The directory as it is on disk, and the only value that may be sent back to be
   * remembered. {@link display} has a `~` in it and opens nothing.
   */
  path: string;
  /** The same path with the home prefix replaced, for display only. */
  display: string;
  /** The project list this came out of, abbreviated. */
  source: string;
}

// ------------------------------------------------------ onboarding: applying

/**
 * What the user left ticked on the second step of first run.
 *
 * Item by item, never a flag meaning "all of it". The host applies exactly this and
 * re-reads nothing, so an import cannot apply something that was not on the screen when
 * the question was asked.
 *
 * The two halves of the import are split by who owns the destination, and this carries
 * only the host's half. The terminal font and an imported palette are settings rows the
 * running workspace owns and rewrites whole — a second writer would lose whichever
 * update landed first — so those are applied in `applyOnboardingChoices` through the
 * setters that already own them.
 */
export interface OnboardingChoices {
  /**
   * Agent installs to carry across, exactly as the survey offered them.
   *
   * The profile is sent back as it arrived, which is what keeps a key out of
   * `agents.toml`: an alias reading `ANTHROPIC_API_KEY=sk-… claude` arrives with the
   * *name* in `secrets_from_env` and no value anywhere, so there is nothing here to
   * write down.
   */
  profiles: AgentProfile[];
  /** Absolute paths — {@link FolderFound.path}, never `display`. */
  folders: string[];
}

/** One accepted item and what became of it. */
export interface AppliedItem {
  /** The checklist row this answers, so a summary line ties back to the box ticked. */
  id: string;
  label: string;
  detail?: string;
  outcome: ApplyOutcome;
}

/**
 * Where an accepted item went, or why it did not go anywhere.
 *
 * There is deliberately no "applied" without a destination: a line that said only
 * "done" is the shape of claim this product refuses, because the reader cannot open it.
 */
export type ApplyOutcome =
  | { state: "wrote"; path: string }
  | { state: "failed"; reason: string };

export interface ApplyReport {
  items: AppliedItem[];
  /**
   * The workspace database, abbreviated.
   *
   * Resolved by the host rather than written down here: the location differs by
   * platform, and a summary that said `~/.config/tervin` would name a directory that
   * does not exist on macOS. It is what the rows applied on this side name.
   */
  settings_path: string;
}

export interface CommandError {
  message: string;
  code: string;
}

// --------------------------------------------------------------- terminal

/**
 * A Thread for an agent the user started in a pane, as the backend records it.
 *
 * Mirrors the `Thread` struct's fields that the UI needs. Arrives on
 * `thread://observed` before any of the Thread's events, because the events are
 * dropped for a Thread the UI has not been told about.
 */
export interface ObservedThread {
  id: string;
  agent: {
    runtime_id: string;
    display_name: string;
    tier: string;
    model?: string;
    version?: string;
  };
  state: ThreadState;
  task_title: string;
  project: string | null;
  cwd: string;
  /** The pane it is running in. Its presence is what marks a Thread read-only. */
  pane_id: string | null;
  /** The agent's own session id — what `claude --resume` takes. */
  resume_id: string | null;
}

/**
 * `clipboard://requested` — a program in a pane asked to write the system clipboard
 * through OSC 52.
 *
 * Named by the pane id `pty_spawn` returned, not the one the store keys panes by, so
 * this is filtered inside `TerminalPane` like `pane://cwd` rather than centrally.
 * `host` is whatever OSC 7 last said about that pane, or `local`; it is what an
 * "always allow" answer is remembered about, because the pane travels to another
 * machine the moment someone types `ssh` and the grant must not travel with it.
 */
export interface ClipboardWriteRequest {
  paneId: string;
  host: string;
  /** The OSC 52 selection target: `c` for the clipboard, `p` for the X primary. */
  selection: string;
  /** The bytes as text, lossily decoded — a clipboard write is text. */
  text: string;
  /** Length in bytes, which is not `text.length` once the payload is not ASCII. */
  bytes: number;
}

/**
 * `clipboard://read-refused` — a program asked to *read* the system clipboard.
 *
 * Tervin never answers one, and this event is the entirety of what happens instead:
 * there is no field here that could become a reply.
 */
export interface ClipboardReadRefusal {
  paneId: string;
  host: string;
  selection: string;
}

/** The kind of environment a command line handed a pane to — `NestedKind` in Rust. */
export type NestedKind = "ssh" | "container" | "cluster" | "subshell" | "elevated";

/**
 * `pane://integration` — what a pane can currently see of the shell at its prompt.
 *
 * Named by the pane id `pty_spawn` returned rather than the one the store keys panes
 * by, so this is filtered inside `TerminalPane` like `pane://cwd`.
 *
 * Three states and only one of them is a conclusion. `reporting` follows an OSC 133
 * mark that actually arrived — the builder starts in that state and never announces
 * it, so every one of these is evidence. `entered` is a hypothesis about a command
 * line: `ssh build-server` *may* reach a host that already loads the hook. `unreported`
 * is the confirmation — bytes came back from inside that command with no mark attached,
 * so nothing in the pane is marking command boundaries any more.
 *
 * `target` is the token a person typed and `configuredTarget` is what `~/.ssh/config`
 * says that token means. Neither is an observation of a machine, which is why neither
 * is ever called `host`: that name belongs to OSC 7, from a shell that is running.
 */
export type PaneIntegrationEvent =
  | { paneId: string; state: "reporting"; host: string }
  | PaneNestedEvent;

/** The two states that describe a command line, carrying what it named. */
export interface PaneNestedEvent {
  paneId: string;
  state: "entered" | "unreported";
  kind: NestedKind;
  /** The host, container, image or user the command line named, as typed. */
  target: string | null;
  /** What the user's own SSH config expands `target` to, for an alias it names. */
  configuredTarget: string | null;
  /** The shell the far side will run, when the command line named one. */
  shell: string | null;
  /** The command line that took the prompt elsewhere, as the shell reported it. */
  command: string;
}

export interface SpawnRequest {
  cwd?: string | null;
  cols: number;
  rows: number;
  program?: string | null;
  args?: string[];
  env?: [string, string][];
  thread_id?: string | null;
}

export interface SpawnResponse {
  pane_id: string;
  shell: string | null;
  /** Whether the shell hook will load in this pane. */
  integration_installed: boolean;
  /**
   * Why it did not, when it did not.
   *
   * Two different sentences arrive here and they are different kinds of statement. A
   * shell Tervin launched and could not inject into is a conclusion: no marks will
   * come. A pane opened to run a command — `ssh`, tmux, an agent CLI — is only a
   * statement of what Tervin did not do, because the far side may load a hook of its
   * own. `pane://integration` is what settles the second.
   */
  integration_note: string | null;
}

/**
 * Open a pane. `onOutput` receives raw terminal bytes.
 *
 * The payload arrives as an `ArrayBuffer` rather than a string: terminal output
 * is bytes, and decoding it to UTF-16 and back on every frame would both cost
 * time and corrupt a multi-byte character split across two reads.
 */
export async function ptySpawn(
  request: SpawnRequest,
  onOutput: (bytes: Uint8Array) => void,
): Promise<SpawnResponse> {
  const channel = new Channel<ArrayBuffer | number[]>();
  channel.onmessage = (message) => {
    onOutput(
      message instanceof ArrayBuffer
        ? new Uint8Array(message)
        : Uint8Array.from(message as number[]),
    );
  };
  return invoke<SpawnResponse>("pty_spawn", { request, onOutput: channel });
}

/**
 * Where a reattached pane's replay stopped and its live stream started.
 *
 * Arrives on the pane's own output channel rather than as an event, and that is not
 * an implementation detail: a Tauri channel numbers its messages and delivers them in
 * that order, so this lands after the last replayed byte and before the first live
 * one. Anything on a second transport could arrive in the middle of the replay, which
 * would put the line the user reads above output it is meant to sit under.
 */
export interface ReplayBoundary {
  kind: "replayed";
  pane_id: string;
  /** Output bytes the daemon replayed, all delivered before this arrived. */
  bytes: number;
  /**
   * Why the replay is less than everything the pane wrote, if it is.
   *
   * The daemon's own sentence, shown as it was written. `null` is a claim — the
   * daemon still held all of it — and the UI has nothing of its own to add either way.
   */
  missing: string | null;
}

export interface AttachResponse {
  pane_id: string;
  /**
   * Whether the supervisor reports the child still running.
   *
   * `false` is an answer rather than a failure: the daemon watched this pane finish
   * and still remembers it. Either way there is nothing to take over, and the caller
   * starts a shell instead.
   */
  alive: boolean;
}

/**
 * Take over a pane a previous Tervin process opened.
 *
 * `onOutput` receives what the daemon buffered, then the boundary, then whatever the
 * pane says next — one channel, in that order. The two shapes are told apart by what
 * arrives: terminal output is bytes and a boundary is an object, so a message that is
 * neither an `ArrayBuffer` nor an array of numbers is the statement about the stream.
 *
 * Rejects when there is nothing to attach to — no daemon, or a pane it never had —
 * and the message is the supervisor's own reason.
 */
export async function ptyAttach(
  paneId: string,
  cwd: string | null,
  onOutput: (bytes: Uint8Array) => void,
  onReplayed: (boundary: ReplayBoundary) => void,
): Promise<AttachResponse> {
  const channel = new Channel<ArrayBuffer | number[] | ReplayBoundary>();
  channel.onmessage = (message) => {
    if (message instanceof ArrayBuffer) {
      onOutput(new Uint8Array(message));
    } else if (Array.isArray(message)) {
      onOutput(Uint8Array.from(message));
    } else {
      onReplayed(message);
    }
  };
  return invoke<AttachResponse>("pty_attach", { paneId, cwd, onOutput: channel });
}

/**
 * `pane://supervisor-lost`: this window can no longer reach the process holding a pane.
 *
 * A separate event from `pane://exited` because it is a separate fact, and the two are
 * the opposite claims about the same screen. An exit is a child that finished, with a
 * status Tervin watched it finish with. This is the connection to the supervisor ending
 * — the child may still be running, somewhere this window cannot see. Nothing here
 * carries an exit code, and there is none to carry.
 */
export interface SupervisorLost {
  /** The supervisor's own id for the pane, which is what a pane matches on. */
  pane_id: string;
  /** Why the connection ended, in the words of whichever half noticed. */
  reason: string;
}

/**
 * `pane://secure-input`: this pane started, or stopped, reading input it does not echo.
 *
 * A `sudo` prompt, `ssh` asking for a passphrase, `read -s`. The host reads it off the
 * pty master's line discipline, which is the only place the answer exists — the window
 * cannot see it, and for a daemon-supervised pane the fd is not even in this process.
 *
 * The id is the backend's, as on `pane://exited`, so the listener lives with the pane
 * component that knows both ids.
 */
export interface PaneSecureInput {
  paneId: string;
  active: boolean;
}

/**
 * What OSC 9;4 said — ConEmu's taskbar-progress sequence, `ProgressState` in Rust.
 *
 * The number is always the program's own, out of the 100 the sequence itself
 * defines; Tervin passes it through and derives nothing. The states without a
 * `percent` field have none to give: nothing determinate may be drawn from
 * `indeterminate`, and `error` and `paused` carry a number only when the program
 * stated one.
 */
export type PaneProgress =
  | { state: "clear" }
  | { state: "percent"; percent: number }
  | { state: "error"; percent: number | null }
  | { state: "indeterminate" }
  | { state: "paused"; percent: number | null };

/**
 * `pane://progress` — a program in this pane stating its own progress.
 *
 * Named by the pane id `pty_spawn` returned, so this is filtered inside
 * `TerminalPane` like `pane://cwd`. Live output only: a replayed buffer never
 * produces one, because the process whose number it was has already moved on —
 * or gone.
 */
export interface PaneProgressEvent {
  paneId: string;
  progress: PaneProgress;
}

export const ptyWrite = (paneId: string, data: Uint8Array) =>
  invoke<void>("pty_write", { paneId, data: Array.from(data) });

export const ptyResize = (paneId: string, cols: number, rows: number) =>
  invoke<void>("pty_resize", { paneId, cols, rows });

export const ptyClose = (paneId: string) => invoke<void>("pty_close", { paneId });

// ----------------------------------------------------------------- blocks

export const blocksQuery = (filter: BlockFilter) =>
  invoke<BlockSummary[]>("blocks_query", { filter });

/**
 * One whole Block, or `null` for an id the store no longer holds.
 *
 * The reason to ask for one rather than read the list: a `BlockSummary` carries
 * `error_count` and `warning_count` and not the diagnostics they count. The parsed
 * bodies — message, path, line, column, source — are on the full row, which is what the
 * diagnostics dock renders and why this command stopped being unwired.
 *
 * It is a round trip and a whole Block each time, including that Block's inline output,
 * so callers ask about the Blocks they are about to draw rather than about a list.
 */
export const blockGet = (blockId: string) => invoke<Block | null>("block_get", { blockId });

/** Full output, already stripped of escape sequences by the same routine as the preview. */
export const blockOutput = (blockId: string) => invoke<string>("block_output", { blockId });

export const blockSetBookmark = (blockId: string, bookmarked: boolean) =>
  invoke<void>("block_set_bookmark", { blockId, bookmarked });

/**
 * Attach a note to a Block, or take one off.
 *
 * Clearing sends `null` and never `""`. The column is nullable and the note is indexed
 * into FTS5 alongside the command and the output, so an empty string would be an
 * annotation of nothing that the index carries around for the life of the Block.
 */
export const blockSetNote = (blockId: string, note: string | null) =>
  invoke<void>("block_set_note", { blockId, note });

export const blockTagsAll = () => invoke<string[]>("block_tags_all");

/**
 * Annotations on a Block, in the order they appear in its output.
 *
 * Only a Block's output has them. A region of live scrollback has no anchor that
 * survives a reflow or a restore, so there is no pane-scoped call here to reach for.
 * The refusal is deliberate, not pending.
 */
export const annotationList = (blockId: string) =>
  invoke<Annotation[]>("annotation_list", { blockId });

/**
 * Attach a note to lines `firstLine` to `lastLine`, 1-based and inclusive.
 *
 * Returns nothing on purpose. The panel re-reads `annotationList` afterwards, so what it
 * draws is what the database holds — an echo of the write would look identical whether
 * the row landed or not.
 */
export const annotationAdd = (
  blockId: string,
  firstLine: number,
  lastLine: number,
  text: string,
) => invoke<void>("annotation_add", { blockId, firstLine, lastLine, text });

export const annotationRemove = (id: string) => invoke<void>("annotation_remove", { id });

/**
 * The machines Blocks have been recorded on, most recent first.
 *
 * What the History host filter is built from. Recorded hosts and not the SSH config:
 * a configured host nothing has run on would be a filter with nothing behind it, and
 * on a machine that has never connected anywhere this comes back with one entry or
 * none — which is why the control is absent rather than empty.
 */
export const blockHostsAll = () => invoke<string[]>("block_hosts_all");

/**
 * The branches Blocks have been recorded on, most recent first.
 *
 * Deliberately not `gitBranches`, which lists what the repository has *now*. Work done
 * on a branch outlives the branch, and the one somebody comes back looking for is very
 * often the one that was merged and deleted — so a control built from this offers it and
 * a control built from git would hide it.
 */
export const blockBranchesAll = () => invoke<string[]>("block_branches_all");

/**
 * The agent runtimes that have actually produced events, most recent first.
 *
 * From what has run rather than from what is configured: a runtime that is installed and
 * set up but has never been used is a filter with no answer behind it.
 */
export const blockAgentsAll = () => invoke<string[]>("block_agents_all");

/** One prompt or agent reply found by search. */
export interface PromptHit {
  event_id: string;
  thread_id: string | null;
  /** `user.prompted` or `agent.message`. */
  kind: string;
  text: string;
  ts: string;
  runtime_id: string;
  project: string | null;
}

/**
 * Search past prompts and agent replies.
 *
 * The gap this fills: a shell keeps command history, and no agent keeps a searchable
 * record of what you asked it — sessions end and the conversation goes with them.
 * Reasoning passages are excluded, because they would swamp a search for something you
 * actually wrote.
 */
export const promptsSearch = (query: string, limit: number) =>
  invoke<PromptHit[]>("prompts_search", { query, limit });

export interface RetentionInfo {
  /** Days of agent history kept. Zero means nothing is pruned. */
  days: number;
  default_days: number;
}

export const historyRetention = () => invoke<RetentionInfo>("history_retention");

/** Change the window, pruning immediately. Returns how many events went. */
export const historySetRetention = (days: number) =>
  invoke<number>("history_set_retention", { days });

/**
 * Which system notifications Tervin posts.
 *
 * Three switches rather than one, and the split is the point. The single "notifications
 * off" people reach for would take the approval banner with it — the one notification
 * that is a question rather than a report. An agent blocked on a permission nobody saw
 * sits there, and under Claude Code it is worse: the `PreToolUse` hook gives up after
 * five seconds and the tool runs anyway. Silencing a finished build and silencing a
 * question about a command about to run are not the same request.
 */
export interface NotificationPrefs {
  /** A command that ran over thirty seconds finishing while you were somewhere else. */
  longCommand: boolean;
  /** An agent asking for permission. */
  approval: boolean;
  /** A Thread reaching a state it will not leave. */
  threadEnd: boolean;
}

/**
 * What macOS said when Tervin asked to be allowed to post.
 *
 * `notAsked` is not a quieter `refused`: the permission prompt is asked for on the first
 * post, so an application that has had nothing to say has genuinely not been answered.
 * `unknown` is every development build — a process with no application bundle has no
 * notification centre to ask — and is also what an errored answer reads as, because "the
 * system did not say" is not the same claim as "the user said no".
 */
export type NotificationAuthorisation = "notAsked" | "granted" | "refused" | "unknown";

/**
 * The switches, and whether the system is going to honour them.
 *
 * `systemNotice` is the half that keeps this from being three silent disabled controls.
 * Where macOS has been told to deliver nothing from Tervin, a switch here decides
 * nothing, and a surface that drew it anyway would be claiming a control it does not
 * have — the honesty rule pointed at a preference instead of at a capability.
 */
export interface NotificationSettings {
  prefs: NotificationPrefs;
  authorisation: NotificationAuthorisation;
  /** What to say above the switches, or null when there is nothing to add. */
  systemNotice: string | null;
}

/**
 * Who asked for a run.
 *
 * The same four actors Tervin Rules distinguishes, because a ledger that grouped them
 * differently from the gate that classified them would answer "who did this" in a
 * different vocabulary than the one that decided whether they were allowed to.
 */
export type LedgerActor =
  | { kind: "human" }
  | { kind: "agent"; runtime_id: string }
  | { kind: "trigger"; name: string }
  | { kind: "external"; tool: string };

/**
 * Whether anything was actually stopping a run, and what it decided.
 *
 * **`observed` is not a weaker `enforced_*`.** It means Tervin watched the action go past
 * and could not have prevented it, and a surface that renders the two the same way is
 * telling the user they have a gate they do not have. `ungated` is different again: it is
 * the absence of a question, not a decision to allow.
 *
 * `enforced_unanswered` is never a refusal. Nobody decided it — Tervin held the action
 * for a person and let go before one answered — and rendering it as a denial attributes a
 * decision to somebody who never took one.
 */
export type LedgerGate =
  | "enforced_allow"
  | "enforced_deny"
  | "enforced_unanswered"
  | "observed"
  | "ungated";

/** How a run ended. `unobserved` is not a failure: nothing was seen to fail. */
export type LedgerOutcome = "ok" | "failed" | "interrupted" | "unobserved" | "refused";

/** One thing that ran, with its position in the chain and its seal. */
export interface SealedRun {
  id: string;
  parent_id: string | null;
  actor: LedgerActor;
  /** The command line, or the prompt that opened the turn. */
  intent: string;
  cwd: string;
  repo_root: string | null;
  worktree: string | null;
  branch: string | null;
  started_at: string;
  ended_at: string;
  /** Null where no exit status was observed, which is not the same as zero. */
  exit_code: number | null;
  outcome: LedgerOutcome;
  gate: LedgerGate;
  thread_id: string | null;
  block_id: string | null;
  cost_json: string | null;
  /** Position in the chain, from 1. */
  seq: number;
  prev_hash: string;
  hash: string;
}

/**
 * What a verification pass found.
 *
 * `broken` names **one** row — the first that does not agree. Every row after a break
 * fails too, because that is what a chain does, so a list would report one edit as
 * hundreds of problems and bury the only one anybody can act on.
 */
export type LedgerVerification =
  | { result: "intact"; checked: number }
  | { result: "broken"; checked: number; at_seq: number; run_id: string; detail: string };

export const ledgerRecent = (limit?: number) =>
  invoke<SealedRun[]>("ledger_recent", { limit });

/**
 * Walk the whole ledger and check its seals.
 *
 * **Tamper-evident, not signed.** Nothing built on this may call the result a signature
 * or describe the ledger as proof against a determined local attacker: anything that can
 * write the database can recompute the whole chain. What an intact result means is that
 * the file has not been edited by something that did not know how — the realistic threat
 * to a local file, and a real thing to be able to say.
 */
export const ledgerVerify = () => invoke<LedgerVerification>("ledger_verify");

/** Whether a gate could actually have stopped the action it decided about. */
export function gateWasEnforceable(gate: LedgerGate): boolean {
  return gate === "enforced_allow" || gate === "enforced_deny" || gate === "enforced_unanswered";
}

/**
 * The words a ledger row is read with. The host's own vocabulary, one phrase each.
 *
 * `ungated` says "nothing asked", not "allowed" — the two are a decision and the absence
 * of one, and collapsing them is how a record of what Tervin did becomes a claim about
 * what Tervin decided.
 */
export const GATE_LABEL: Record<LedgerGate, string> = {
  enforced_allow: "Allowed by a gate",
  enforced_deny: "Refused by a gate",
  enforced_unanswered: "Held, and nobody answered",
  observed: "Observed, not gated",
  ungated: "Nothing asked",
};

export const OUTCOME_LABEL: Record<LedgerOutcome, string> = {
  ok: "Succeeded",
  failed: "Failed",
  interrupted: "Interrupted",
  unobserved: "Ended, unobserved",
  refused: "Never ran",
};

export const notificationSettings = () => invoke<NotificationSettings>("notification_settings");

/**
 * Record all three switches together.
 *
 * All three rather than one at a time, because the host stores them as one row: a
 * per-switch call would read, modify and write, and two of them racing would drop one of
 * the answers. Returns the settings as they now stand, so the caller renders what was
 * stored rather than what it sent.
 */
export const notificationSettingsSave = (prefs: NotificationPrefs) =>
  invoke<NotificationSettings>("notification_settings_save", { prefs });

/** One entry in a directory listing. */
export interface DirEntry {
  name: string;
  path: string;
  is_dir: boolean;
  hidden: boolean;
  /**
   * True where git's own ignore rules were observed to exclude it. Reported rather
   * than filtered, `hidden`'s reasoning one field down: the explorer can offer to show
   * these without a second round trip. Separate facts — `.gitignore` itself is hidden
   * and not ignored.
   *
   * Only git's rules, and only inside a repository. A `.ignore` file is ripgrep's
   * convention and marks nothing. When the host could not read an entry's type, only
   * the directory bit degrades to false — a directory-only rule like `target/` then
   * under-claims, but a name rule still matches and still marks it.
   */
  ignored: boolean;
  symlink: boolean;
}

/**
 * List one directory for the file explorer.
 *
 * One level at a time on purpose: a tree that reads a whole repository up front spends
 * seconds inside `node_modules` before drawing anything.
 */
export const fsListDir = (path: string | null) =>
  invoke<DirEntry[]>("fs_list_dir", { path });

/** One text file, read whole. */
export interface TextFile {
  /** Where the read went after symlinks, which is not always the path that was asked for. */
  path: string;
  bytes: number;
  text: string;
  /**
   * Why this file cannot be written, or `null` when a write handle opened on it.
   *
   * An observation rather than a permission bit: the host opens the file for writing
   * and closes it again without changing a byte, so `null` means writing was seen to
   * work a moment ago. A mode check would have called a file on a read-only mount, a
   * file another account owns and a file macOS has locked all writable, and the panel
   * would have drawn an editor over each of them.
   *
   * It is not a promise about the save that follows — the file can change under Tervin
   * between the two. What it decides is whether an editor is offered at all.
   */
  not_writable: string | null;
}

/**
 * Read one text file out of the open project, for the file viewer.
 *
 * Confined by the same helper `fs_list_dir` uses, so the explorer and the viewer
 * cannot disagree about what is inside the project. A file that is not UTF-8, or is
 * over the host's cap, is refused by name rather than returned in part.
 *
 * Every one of those refusals is a sentence saying which file and why, and each is the
 * "within limits" of a viewer that opens any file: the caller's job is to show it, never
 * to swallow it into an empty panel. `MarkdownView` draws them verbatim.
 */
export const fsReadText = (path: string) => invoke<TextFile>("fs_read_text", { path });

/** What a save did: the file the bytes went into, and how many of them. */
export interface WrittenFile {
  path: string;
  bytes: number;
}

/**
 * Write one text file back into the open project, from the file panel's editor.
 *
 * The same containment as the read above and deliberately not a second one — the tree
 * the explorer lists, the file the panel reads and the file this writes have to be the
 * same tree, and this is the one where a disagreement costs a file rather than a view.
 *
 * `expected` is the file exactly as it was read. The host compares it against what is on
 * disk now and refuses the write when they differ, so an edit made against a copy that
 * something else has since replaced is reported rather than applied over the top of it.
 * The comparison is the whole text and not its length: a one-character substitution is
 * the most likely edit anybody makes, and a length check waves every one of them past.
 *
 * Nothing is created. A path naming no file is refused, because the panel is only ever
 * looking at a file the explorer already listed.
 *
 * Every refusal is the host's own sentence naming the file and the reason — not
 * writable, outside the project, no longer a file, changed underneath — and the caller's
 * job is to show it and keep the buffer.
 */
export const fsWriteText = (path: string, expected: string, text: string) =>
  invoke<WrittenFile>("fs_write_text", { path, expected, text });

/** What a file on disk is now, relative to what the panel opened. */
export type OpenFileState = "as_opened" | "differs" | "gone";

/** What registering a watch established. Mirrors `open_files::WatchedFile`. */
export interface WatchedFile {
  /** The resolved path, which is the key every event about this file will name. */
  path: string;
  /**
   * Whether anything is watching this file.
   *
   * False is not an error and is not a reason to close the panel. The check at Save is
   * unchanged — the host still compares the whole file and still refuses a write over
   * somebody else's edit — so what a false costs is the early warning and nothing else.
   * A caller must not draw a "watching" state from it.
   */
  watching: boolean;
  /**
   * Why not, in the words of whoever refused: the operating system's sentence where the
   * operating system refused, and the host's where the host did. `null` when `watching`.
   */
  not_watching: string | null;
  /**
   * What the file on disk already was, relative to the text passed in.
   *
   * `"differs"` here is the file having changed between the read and this call, which is
   * a real race and is answered at once rather than waited for. `null` when nothing could
   * be read, because then nothing is known.
   */
  state: OpenFileState | null;
}

/**
 * Watch one open file, so a change is noticed while it is open rather than at Save.
 *
 * Narrower than it sounds, and deliberately: this watches the files the panel has on
 * screen, never the tree. The explorer's refusal to watch a directory stands, for the
 * reasons it gives — a watcher on a repository is a permanent cost, and rows that move
 * while you read them are worse than rows a few seconds old.
 *
 * `expected` is the file exactly as it was read, the same string {@link fsWriteText}
 * takes. The host hashes the caller's copy rather than re-reading the file, because a
 * fresh read would take whatever is on disk at that instant as the baseline and a change
 * made in between would never be reported.
 *
 * Registration is explicit at both ends: this on open, {@link fsWatchClose} on close.
 * The set is what the panel is showing, and the host bounds it — a caller that stops
 * closing files is refused with a sentence rather than silently unwatched.
 */
export const fsWatchOpen = (path: string, expected: string) =>
  invoke<WatchedFile>("fs_watch_open", { path, expected });

/**
 * Stop watching a file the panel has closed.
 *
 * Answers whether anything was watching it. Closing a path nothing was watching is not
 * an error — a file whose watch the host refused is closed exactly like one whose watch
 * it established.
 */
export const fsWatchClose = (path: string) => invoke<boolean>("fs_watch_close", { path });

/** How much can honestly be said about who changed a file. */
export type Attribution = "worktree" | "shared" | "unattributed";

/** One Thread named in an attribution. Mirrors `open_files::AttributedThread`. */
export interface AttributedThread {
  thread_id: string;
  runtime_id: string;
  runtime_name: string;
  /** The branch of the checkout Tervin cut, when this is that kind of claim. */
  branch: string | null;
  /**
   * Whether the Thread is still running.
   *
   * A worktree kept because it held uncommitted work outlives its Thread, so a checkout
   * can be named after nothing is writing to it. That is a weaker claim and the
   * `sentence` below already says so.
   */
  running: boolean;
}

/** Who changed a file, as far as it can be told. Mirrors `open_files::ChangeAttribution`. */
export interface ChangeAttribution {
  confidence: Attribution;
  /** The Threads this names. Empty for `"unattributed"`. */
  threads: AttributedThread[];
  /**
   * The whole claim as one sentence, already weakened to fit `confidence`.
   *
   * Printed verbatim, as a refusal is. The host composes it because the calibration is
   * the honesty decision — "is the only Thread working in it" and "may have changed it"
   * are the same facts at two strengths — and a caller assembling that sentence from the
   * fields above would be re-taking a decision that has been taken.
   */
  sentence: string;
}

/** One watched file moved. Mirrors `open_files::OpenFileChanged`. */
export interface OpenFileChanged {
  path: string;
  state: OpenFileState;
  /** What is on disk now. `null` for `"gone"`, which has no length. */
  bytes: number | null;
  /** RFC3339, when the host noticed — not when the change was made. */
  ts: string;
  attribution: ChangeAttribution;
}

/**
 * A file the panel has open changed on disk.
 *
 * Only ever about a file {@link fsWatchOpen} registered. `"as_opened"` arrives on the way
 * back — a change that was undone, which is what a `git checkout` of an agent's work
 * looks like from here — so a warning raised can also be cleared.
 */
export const FILE_CHANGED_EVENT = "file://changed";

// -------------------------------------------------------------------- git

export const gitStatus = (path?: string) =>
  invoke<RepoStatus | null>("git_status", { path: path ?? null });

/** One local branch. Mirrors `git_service::Branch`. */
export interface Branch {
  name: string;
  /**
   * The repository's own answer to which branch is checked out.
   *
   * Carried rather than worked out from `gitStatus`, because the two questions differ
   * exactly where it matters: a detached HEAD has no branch at all, and a comparison
   * by name would mark whichever branch happened to point at the same commit.
   */
  is_head: boolean;
  upstream: string | null;
  last_commit_sha: string | null;
  last_commit_subject: string | null;
  last_commit_date: string | null;
}

/**
 * Every local branch in the open project, newest ref order as git reports it.
 *
 * One `git for-each-ref` per call, which is why every caller reads this when a surface
 * opens rather than on a keystroke: a call per character is a subprocess per character.
 * Outside a repository the answer is an empty list rather than an error.
 */
export const gitBranches = () => invoke<Branch[]>("git_branches");

/**
 * The most recent commits in the open project, newest first.
 *
 * `Commit` is declared with the search types below, because the host reads this same
 * log for both readers and `external` has to mean one thing in both. The host clamps
 * `limit` at 500 and answers with an empty list outside a repository. One `git log`
 * subprocess per call, so the same rule as `gitBranches` applies to when it is asked.
 */
export const gitLog = (limit: number) => invoke<Commit[]>("git_log", { limit });

/**
 * The diffs in one working tree.
 *
 * `path` is a git pathspec inside that tree; `root` is the tree itself, and defaults to
 * the project. The second argument exists because a Thread's edits are not in the
 * project checkout at all — Review points this at the Thread's own worktree, which is
 * the only reading under which the surface says anything true about an agent's work.
 * Rust confines it to the project or to a worktree Tervin cut and still holds.
 */
export const gitDiff = (mode: DiffMode, path?: string, root?: string) =>
  invoke<FileDiff[]>("git_diff", { mode, path: path ?? null, root: root ?? null });

export const gitStage = (paths: string[]) => invoke<void>("git_stage", { paths });

export const gitUnstage = (paths: string[]) => invoke<void>("git_unstage", { paths });

/** Stage or revert selected hunks, in the same tree the diff was read from. */
export const gitApplyHunks = (
  path: string,
  mode: DiffMode,
  hunks: number[],
  reverse: boolean,
  cached: boolean,
  root?: string,
) =>
  invoke<void>("git_apply_hunks", {
    path,
    mode,
    hunks,
    reverse,
    cached,
    root: root ?? null,
  });

/** One Thread's recorded claim on one file. */
export interface ThreadClaim {
  thread_id: string;
  runtime_id: string;
  /** What the runtime calls itself, or its id where this build does not know it. */
  runtime_name: string;
  /** RFC3339, when Tervin recorded the change. */
  ts: string;
}

/** Who changed one file, and who else did. */
export interface PathAttribution {
  /** Repository-relative, the same spelling `gitDiff` uses. */
  path: string;
  author: ThreadClaim;
  /**
   * Every other Thread that also changed the file, newest first.
   *
   * Non-empty is an overlap. Tervin surfaces it and stops: there is nothing here that
   * merges or resolves two agents' work, and there is not meant to be.
   */
  also: ThreadClaim[];
}

/**
 * Which Thread changed each file, from the recorded event stream.
 *
 * File-level, because that is what the events carry: `patch.applied` has no line
 * ranges. A file changed some other way — an agent editing through a shell command, a
 * pane Tervin can only watch — is absent rather than attributed to whichever Thread was
 * running.
 *
 * `root` is the working tree the paths are read against, and must be the one `gitDiff`
 * was given: a claim recorded inside a Thread's worktree is not a claim about the
 * project's copy of the same file, and answering as though it were would name a Thread
 * as the author of an edit it never made to that tree.
 */
export const reviewAttribution = (root?: string) =>
  invoke<PathAttribution[]>("review_attribution", { root: root ?? null });

// ------------------------------------------------------------------ rules

export const rulesList = () => invoke<PolicyRule[]>("rules_list");
export const rulesPending = () => invoke<ApprovalRequest[]>("rules_pending");

/**
 * What Tervin Rules would do with a command that has not run yet.
 *
 * `expansion` is set when an alias meant the classifier read something other than the
 * text it was handed — the risk of `deploy` is entirely the risk of what `deploy` is
 * aliased to, so the gate reads the expansion and returns it rather than applying it
 * silently.
 */
export interface EvaluationResult {
  decision: Decision;
  expansion: Expansion | null;
}

/**
 * Ask Tervin Rules about a command before anything is written anywhere.
 *
 * Deliberately not [`commandInspect`], which is the other half of the same engine and
 * the honest one for a line a user typed: nothing can stand between a shell and the
 * keys pressed at its prompt, so every assessment that comes back from there is marked
 * unenforceable. This route is for the case where Tervin itself decides whether the
 * bytes are written — a step in a sequence the user asked Tervin to run — and there
 * `enforceable` is true because a denial here means the command genuinely does not run.
 *
 * `require_approval` puts a request in the rules engine's pending set, which means
 * every caller owes it an answer: a request raised and abandoned stays in the list
 * `rules_pending` serves and in the sheet the user sees. `steprunner.ts` resolves its
 * own on every path out.
 *
 * `trigger` is the *name* of the trigger asking, for the one caller where nobody is —
 * `lib/triggers.ts`, running the command a matched trigger asked for. The host composes
 * the request's actor from it, so the sheet says `trigger “Rust error”` under "Who
 * requested this" instead of naming a user who typed nothing. A name rather than an
 * actor string on purpose: this boundary cannot be used to attribute a command to an
 * agent or to the user. Null, the default, is the user.
 *
 * `sequence` says the caller will submit this line into a pane if it is allowed, which is
 * `lib/steprunner.ts` and only that. It changes no actor: what it changes is that the
 * host records the decision, so the ledger Run written when that command ends can name
 * the gate it passed instead of saying no rule asked about it. False, the default, is a
 * caller whose allow is not followed by bytes at a prompt — `runZellijVerb` in `store.ts`
 * — and for those the host records nothing. The three together are the host's `Asker`,
 * whose doc carries the argument for each.
 */
export const rulesEvaluate = (
  command: string,
  cwd: string | null,
  trigger: string | null = null,
  sequence = false,
) => invoke<EvaluationResult>("rules_evaluate", { command, cwd, trigger, sequence });

export const rulesResolve = (requestId: string, outcome: Record<string, unknown>) =>
  invoke<{ result: string; command: string | null }>("rules_resolve", {
    requestId,
    outcome,
  });

/**
 * A permission was answered somewhere the workspace could not see it happen.
 *
 * Arrives on `rules://resolved` from the macOS notification banner, which carries
 * Approve and Deny and runs the same `rules_resolve` path this module's own button
 * does. The workspace re-reads its pending set when a Thread *asks* for a permission
 * and never learned when one stopped being pending, because until that banner existed
 * every answer came from here — so without this the sheet stays on screen asking a
 * question that has already been answered.
 *
 * `result` is null when nothing was decided, which is the honest case rather than the
 * exceptional one: dismissing a banner is not answering it, and `notice` is then the
 * sentence saying so.
 *
 * `command` is the rest of `resolve_request`'s answer, carried because the window
 * republishes this into `lastApprovalAnswer` — the same place a decision taken in the
 * sheet lands — and a caller waiting on the request reads both fields. A verdict without
 * the command would tell a waiter an action was approved without saying which one.
 */
export interface ApprovalResolved {
  requestId: string;
  result: string | null;
  command: string | null;
  notice: string | null;
}

export const APPROVAL_RESOLVED_EVENT = "rules://resolved";

export const auditRecent = (limit: number) =>
  invoke<AuditRecord[]>("audit_recent", { limit });

// ----------------------------------------------------------------- agents

export const agentsOverview = () => invoke<AgentsOverview>("agents_overview");
export const agentsDiscovery = () => invoke<AgentsDiscovery>("agents_discovery");

/**
 * How much each runtime has sent that Tervin could not classify.
 *
 * Counted over the whole event store rather than over the Threads this session has
 * loaded, so the number does not shrink because the app restarted.
 */
export const agentsUnclassified = () =>
  invoke<UnclassifiedRuntime[]>("agents_unclassified");

/**
 * The body a runtime actually sent, behind an event's raw pointer.
 *
 * Null means nothing is stored under that pointer — the adapter kept no body, or
 * retention has pruned it. Whether what comes back was redacted is carried separately,
 * on the event and on {@link UnclassifiedRuntime}, and has to be shown with it.
 */
export const eventRawPayload = (pointer: string) =>
  invoke<string | null>("event_raw_payload", { pointer });

/** Instruction files and MCP config other tools already wrote into this project. */
export const projectInstructions = () =>
  invoke<ProjectInstructions>("project_instructions");

export const agentsSaveProfiles = (
  profiles: AgentProfile[],
  defaultProfile: string | null,
) =>
  invoke<string>("agents_save_profiles", { profiles, defaultProfile });

/**
 * Register an agent that speaks the Agent Client Protocol.
 *
 * Any such agent gets the full structured integration — plans, tool events, and a
 * real permission gate — without Tervin knowing anything about it in advance.
 */
/**
 * Who stopped an action, in the only three forms a bundle can honestly report.
 *
 * `tervin_rules` is Tervin's own gate, which is in front of whoever picks the work up
 * as well — one arbiter serves every adapter. `runtime` is the agent's own permission
 * system, which says nothing at all about the next agent's. `unattributed` is a refusal
 * read back out of a briefing somebody edited: still a refusal, with no gate named, and
 * kept rather than guessed at.
 */
export type RefusedBy = "tervin_rules" | "runtime" | "unattributed";

/** One action that did not run, and what the next agent needs to know about why. */
export interface Refusal {
  /** The action as the gate named it — a command line, or a tool name. */
  action: string;
  by: RefusedBy;
  reason: string | null;
  /**
   * The agent this happened to, when it happened before the Thread the bundle came
   * from. `null` means it happened in that Thread.
   */
  carried_from: string | null;
}

/** A portable handoff built from a Thread's recorded work. */
export interface ContextBundle {
  task: string | null;
  origin: string;
  outcome: string;
  plan: string[];
  files_touched: string[];
  commands: { command: string; exit_code: number | null; excerpt: string | null }[];
  tests: string[];
  problems: string[];
  /**
   * The whole chain's refusals, not this Thread's share of them.
   *
   * A Thread started from another agent's briefing carries that agent's refusals into
   * its own bundle, so a handoff that has moved three times still arrives with the wall
   * the first agent hit — see `crates/agent-runtime/src/handoff.rs`.
   */
  refusals: Refusal[];
  last_message: string | null;
  /** The agent that had this work before the Thread the bundle was built from. */
  carried_from: string | null;
  /**
   * An earlier briefing carried whole, because its headings had been edited.
   *
   * The honest fallback rather than a failure: nothing in the record is lost, only the
   * filing, and `omissions` says so.
   */
  carried_briefing: string | null;
  omissions: string[];
}

export interface HandoffResponse {
  /** Ready to send as the first prompt of a new Thread. */
  prompt: string;
  summary: string;
  bundle: ContextBundle;
}

/**
 * Turn a Thread's work into a briefing another agent can read.
 *
 * The point of a provider-neutral event stream: what Claude Code did can be handed to
 * an ACP agent or a local model without either knowing the other exists.
 */
export const threadHandoff = (threadId: string) =>
  invoke<HandoffResponse>("thread_handoff", { threadId });

export const agentsAddAcp = (displayName: string, binary: string, args: string[]) =>
  invoke<Discovery>("agents_add_acp", { displayName, binary, args });

/**
 * Register a model endpoint, and write its address to `agents.toml`.
 *
 * Anything speaking the OpenAI dialect, local or remote. The loopback addresses those
 * servers document as defaults are already probed at startup; this is for an address
 * that is not one of them.
 *
 * `apiKeyEnv` is the *name* of an environment variable, not a key: the name is what
 * gets stored, and its value is read from the environment Tervin was launched in.
 * `apiKey` is still here for a value held only by the running session — nothing on
 * that path reaches disk.
 */
export const agentsAddLocalModel = (
  displayName: string,
  baseUrl: string,
  apiKey: string | null,
  apiKeyEnv: string | null,
) =>
  invoke<Discovery>("agents_add_local_model", {
    displayName,
    baseUrl,
    apiKey,
    apiKeyEnv,
  });

export interface ThreadStartRequest {
  profile_id?: string | null;
  cwd?: string | null;
  prompt: string;
  attachments?: Record<string, unknown>[];
  model?: string | null;
  effort?: string | null;
  permission_mode?: string | null;
  task_title?: string | null;
  resume_id?: string | null;
  /**
   * Run in the project's working tree instead of a checkout of this Thread's own.
   *
   * Absent means isolated, which is the decision rather than the default: a worktree
   * per Thread is what lets two agents edit one repository at once. Sharing is asked
   * for per Thread because it costs that guarantee.
   */
  share_worktree?: boolean;
}

/** The git worktree Tervin cut for one Thread. */
export interface ThreadWorktree {
  /** The top of the checkout, as git resolved it. */
  path: string;
  /** Where the agent was actually launched — `path` plus the project's own offset. */
  cwd: string;
  /** The repository it was cut from. */
  repo: string;
  branch: string;
}

/**
 * Where a Thread's edits land, and — when they land where everything else does — why.
 *
 * Mirrors `ThreadPlacement` in `crates/tervin-app/src/commands.rs`, including the
 * `kind` tag. Not every project can have a worktree per Thread (no repository, no
 * commits, a git that refused), and each of those is a value with a reason rather
 * than a silent fallback: "the agent has a checkout of its own" and "the agent is
 * editing the files you are looking at" are different situations and the interface
 * has to be able to say which one is happening.
 */
export type ThreadPlacement =
  | { kind: "isolated"; worktree: ThreadWorktree }
  | { kind: "shared"; path: string; reason: string };

export interface ThreadStartResponse {
  thread_id: string;
  profile_id: string;
  runtime_id: string;
  capabilities: Capabilities;
  permissions: PermissionState;
  /** Where this Thread's edits go, and the reason when they go into your own tree. */
  placement: ThreadPlacement;
  /**
   * Attachments that do not exist in the Thread's worktree, left pointing where they
   * were and named here. Pointing an agent at a file that is not there is worse than
   * pointing it at one it may not open; doing either silently is worse than both.
   */
  attachment_notices: string[];
}

export const threadStart = (request: ThreadStartRequest) =>
  invoke<ThreadStartResponse>("thread_start", { request });

/**
 * Continue a Thread. Returns a notice per attachment that could not be rebased.
 *
 * Same rewrite and same notices as `threadStart`: a file attached to a reply is
 * pointed at the Thread's own checkout when it exists there, and named when it does
 * not. A reply that attached a main-tree path to an agent confined to a worktree is
 * either refused or answered from a copy of the file the agent is not editing, and
 * neither of those says anything on screen unless this does.
 */
export const threadSend = (
  threadId: string,
  content: string,
  attachments: Record<string, unknown>[] = [],
) => invoke<string[]>("thread_send", { threadId, content, attachments });

export const threadInterrupt = (threadId: string) =>
  invoke<void>("thread_interrupt", { threadId });

/**
 * What became of a Thread's worktree when the Thread ended.
 *
 * Mirrors `WorktreeOutcome` in `crates/tervin-app/src/commands.rs`. Tervin never passes
 * `--force`, so `kept` is git refusing to throw away uncommitted work and is the reason
 * this is a value with a path in it rather than a `void`: the checkout that survives has
 * to be nameable by whoever has to decide about it.
 */
export type WorktreeOutcome =
  | { kind: "none" }
  | { kind: "removed"; path: string; branch: string }
  | { kind: "branch_kept"; path: string; branch: string; reason: string }
  | {
      kind: "kept";
      path: string;
      branch: string;
      /** Files git reports as changed there; null when git could not be asked again. */
      uncommitted: number | null;
      reason: string;
    };

/**
 * End a Thread: shut the session down and decide about its worktree.
 *
 * Not `threadInterrupt`, which stops the turn in flight and leaves the session open.
 * This is the one call that retires a checkout, and until something invoked it every
 * Thread ever started left a worktree and a `tervin/` branch behind for good.
 */
export const threadStop = (threadId: string) =>
  invoke<WorktreeOutcome>("thread_stop", { threadId });

/** A worktree Tervin cut for a Thread and has not removed. */
export interface KeptWorktree {
  path: string;
  branch: string;
  /**
   * True while this process still holds the worktree for a Thread.
   *
   * It is also exactly what Tervin may read: the git commands accept a directory the
   * registry holds, so a checkout kept from a previous run is listed here and cannot be
   * opened in Review. Naming it on the strength of its branch would make the shape of a
   * path the check.
   */
  in_use: boolean;
  /** Files git reports as changed there; null when git could not be asked. */
  uncommitted: number | null;
}

/**
 * Every Thread worktree the open repository still has on disk.
 *
 * Read from git rather than from the registry, so a checkout kept because it held
 * uncommitted work is still listed after a restart. Never forcing a removal means these
 * accumulate; this is what makes that visible instead of leaving it to be found.
 */
export const threadWorktrees = () => invoke<KeptWorktree[]>("thread_worktrees");

/**
 * A Thread as the database holds it, which is the only place one survives a window.
 *
 * Not a `ThreadView`: there is no session behind it, no capabilities to report and no
 * events loaded. It is the record that a Thread existed, what it was for, and what state
 * it was last written in — enough to draw a Deck row and to open its timeline.
 */
export interface StoredThread {
  id: string;
  agent: { runtime_id: string; display_name: string; model?: string | null };
  state: ThreadState;
  task_title: string;
  cwd: string;
  project?: string | null;
  worktree?: string | null;
  resume_id?: string | null;
  created_at: string;
  updated_at: string;
  /**
   * Whether this Thread ever proposed a plan.
   *
   * Answered by the event store rather than written onto the Thread row, because it is a
   * fact about the events — a flag on the row would be a second place to disagree about
   * whether a plan exists. The Deck offers a route to the Plan surface on the strength of
   * it, and only on the strength of it.
   */
  has_plan: boolean;
}

/**
 * The Threads this project has run, most recently touched first.
 *
 * The Deck is built from the store's in-memory map, which a window fills as Threads
 * start — so a relaunched window said "No agent Threads yet" beside a database holding
 * ten. Every row this returns names a process that is gone; the caller marks them so.
 */
/**
 * Forget one Thread: its row, its events, and everything they reached through.
 *
 * Blocks survive. A command an agent ran is the same kind of thing as one you ran, and
 * forgetting the conversation is not a reason to lose the command history it produced.
 */
/**
 * Write a revised plan back to the file the agent wrote it to.
 *
 * A Thread is named, never a path: the host takes the path from that Thread's own
 * `plan.proposed` link, so this cannot be pointed anywhere. Answers with the path it
 * wrote, which is what the surface says back.
 */
export const planSave = (threadId: string, text: string) =>
  invoke<string>("plan_save", { threadId, text });

/**
 * The plan file this Thread wrote, read back from disk.
 *
 * `planSave` writes the file and appends no event, so `plan.proposed`'s `raw_text` stays
 * the agent's *first* proposal for ever — and the Plan surface, which reconstructs from
 * events, showed a revised and saved plan as the original on the next mount. This is
 * where the surface gets what the plan says now.
 *
 * `null` for the two ordinary absences: a Thread whose plan named no file, and a file
 * that is no longer there. Both mean the same thing to the caller — fall back to the
 * event. Not `fsReadText`, which is confined to the open project and correctly refuses a
 * path under the user's home.
 */
export const planRead = (threadId: string) =>
  invoke<string | null>("plan_read", { threadId });

/**
 * Give a Thread a name of your own, replacing the one taken from its first prompt.
 *
 * Answers with the name as it was stored — trimmed — which is what the caller draws, so
 * a row cannot end up showing something the record does not hold. Refuses a blank name
 * and one past the Deck's column, both by reason rather than by silently accepting it.
 */
export const threadRename = (threadId: string, title: string) =>
  invoke<string>("thread_rename", { threadId, title });

export const threadForget = (threadId: string) =>
  invoke<number>("thread_forget", { threadId });

/** Forget every Thread. Answers how many events were removed. Blocks survive. */
export const threadsForgetAll = () => invoke<number>("threads_forget_all");

export const threadsRecent = (limit?: number) =>
  invoke<StoredThread[]>("threads_recent", { limit: limit ?? null });

export const threadSetPermissionMode = (threadId: string, mode: string) =>
  invoke<void>("thread_set_permission_mode", { threadId, mode });

export const threadInfo = (threadId: string) =>
  invoke<ThreadInfo | null>("thread_info", { threadId });

export const threadEvents = (threadId: string, limit: number) =>
  invoke<TervinEvent[]>("thread_events", { threadId, limit });

// ------------------------------------------------------ environment & settings

export const environment = () => invoke<ShellEnvironment>("environment");

/**
 * What Tervin can see of this machine, read once by the screen that shows it.
 *
 * Expensive on the host side — it probes every agent, asks the login shell for its
 * aliases, and asks tmux and zellij what they are holding — so this is asked for on
 * open and not polled. It changes nothing: the survey reads, and slice 19.4 is where
 * anything gets applied.
 *
 * Nothing it returns has left the machine. The SSH hosts in particular are read from
 * `~/.ssh/config` and not contacted; probing a hundred of them because a screen opened
 * would be a port scan of the user's own infrastructure.
 */
export const onboardingSurvey = () => invoke<OnboardingSurvey>("onboarding_survey");

/**
 * Apply exactly what was left ticked, and say where every write landed.
 *
 * The only call in the whole flow that changes this machine. It takes the accepted
 * items themselves rather than a token meaning "what you found", so nothing the user
 * was not shown can be applied, and nothing that was not accepted is opened at all.
 */
export const onboardingApply = (choices: OnboardingChoices) =>
  invoke<ApplyReport>("onboarding_apply", { choices });

export const shellIntegrationInstall = (shell: string) =>
  invoke<Record<string, unknown>>("shell_integration_install", { shell });

export const shellIntegrationUninstall = (shell: string) =>
  invoke<boolean>("shell_integration_uninstall", { shell });

/**
 * What installing the hook on the far side of a pane would do, before any of it is done.
 *
 * Two kinds of text, and the difference is the whole of the consent. `install_script` is
 * what runs, and it is what the sheet shows: the destinations, the fenced block, the hook,
 * and the sentence saying nothing else on that host is read or changed. `install_text` is
 * what Tervin types into the pane — the same script carried as one encoded line, because
 * the prompt it is handed to belongs to a shell nobody here has identified. Rust asserts
 * the second decodes to the first, so a sheet cannot describe one install and send another.
 */
export interface RemoteIntegrationPlan {
  shell: string;
  /** Where the hook lands, with `$HOME` left for the far side to expand. */
  script_path: string;
  /** The startup file the loader goes into. For bash this names a choice, not a path. */
  rc_path: string;
  /** The install, as `sh` — the text shown before anything is sent. */
  install_script: string;
  uninstall_script: string;
  /** The exact bytes typed into the pane, newline included. Nothing here adds to them. */
  install_text: string;
  uninstall_text: string;
  /**
   * Where this shell's hook already is, on **this** machine.
   *
   * Nothing to do with the remote and never sent to one. A second shell started at a
   * pane's own prompt is running on this disk, so there is nothing to install — the
   * repair is to read the file the pane's first shell already read.
   */
  local_script_path: string;
  /**
   * The line that reads it, or null for a shell that takes no line.
   *
   * Null is nushell alone: `source` resolves while nushell parses, so a line naming a
   * file is a startup error rather than a no-op if it ever moves. A nested nushell is
   * also the one that keeps forming Blocks without the hook, so nothing is withheld.
   */
  local_loader: string | null;
  /**
   * What still has to be true before the hook this install writes will load.
   *
   * The other half of the install, and the half the sheet used to leave out. Writing
   * the file is not the capability: the loader stays inert until the connection
   * carries `LC_TERVIN`, and the shell already at the prompt read its startup files
   * before any of this ran. Generated in Rust beside the loader it describes, so the
   * sentence cannot drift from the mechanism.
   */
  marker_requirement: string;
}

/**
 * Where an install is being offered, in the words `pane://integration` used.
 *
 * Not cosmetic: it picks the startup file. `docker exec -it api bash` starts an
 * interactive non-login bash, which reads `$HOME/.bashrc` and none of the login
 * files an `ssh` bash reads — so an install rendered for the wrong one writes real
 * files that nothing on the far side will ever open. Omitted by the Settings row,
 * which is showing an uninstall for a host and has no pane to ask.
 */
export type RemoteDestination = "ssh" | "container";

export const remoteIntegrationPlan = (
  shell: string,
  destination: RemoteDestination | null = null,
) => invoke<RemoteIntegrationPlan>("remote_integration_plan", { shell, destination });

export const aliasesReload = () => invoke<ShellAliases>("aliases_reload");

/** One thing the shell offered, and whatever it said about it. */
export interface ShellCompletion {
  value: string;
  /** compsys's or fish's own description, where it gave one. */
  description: string | null;
}

/**
 * One shell's answer, and how much of an answer it is.
 *
 * `support` is the honesty rule made structural on the Rust side, and it has to
 * survive the crossing: bash on a stock macOS returns `Partial` with a note saying
 * why it has nothing, and a menu that read only `candidates` would draw that as an
 * ordinary empty list with no reason attached.
 */
export interface ShellCompletions {
  candidates: ShellCompletion[];
  support: CapabilityLevel;
  /**
   * The program Tervin ran to read these flags, when it ran one.
   *
   * Null for every answer that came out of a shell, which is every answer unless
   * `--help` parsing has been turned on in Settings. When it is set, a binary was
   * executed to produce this — so the menu says which, rather than presenting a
   * program's account of itself as something the user's completion system knew.
   */
  help_program: string | null;
}

/**
 * What the user's own shell would offer for a partial command line.
 *
 * `cwd` is not decoration: `git checkout ` completes to the branches of the
 * repository it was asked from and to nothing at all outside one, so the pane's
 * directory is half the question. Null falls back to the project root.
 */
export const shellComplete = (line: string, cwd: string | null) =>
  invoke<ShellCompletions>("shell_complete", { line, cwd });

/**
 * The `shell_complete` failure that means the shell it resolved was gone before it ran.
 *
 * **Not the shell-with-no-driver case.** A nushell or PowerShell user, or one with
 * `$SHELL` unset, never reaches this code at all: `CompletionCache::complete_as_shell`
 * answers that with `Ok` and a `ShellCompletions` whose `support.level` is
 * `unsupported`, so the menu draws it from the reason like every other shortfall, and
 * the Settings row and the notice state the standing version. That arm returns `Ok`
 * on purpose — it is the one place the `--help` fallback can run for the users it was
 * written for — so making this code carry that case would mean returning `Err` from it
 * and silently taking the fallback away from them again.
 *
 * What it does mean: `completion_shell` found a `zsh` (or a bash, or a fish) and the
 * driver could not find the same binary a moment later, which needs a search path or a
 * filesystem that changed between the two resolutions. `commands.rs` returns four codes
 * and the other three describe the *attempt*: it timed out, the driver could not read
 * the reply, the pty or the process failed. This one describes the shell that was
 * supposed to answer, so `CompletionMenu` shows its reason verbatim — a whole sentence
 * ending in what still completes — instead of prefixing "could not complete this line",
 * which would blame a line that nothing was ever asked about.
 */
export const COMPLETION_UNSUPPORTED = "completion_unsupported";

/**
 * Where the user's answer about `--help` parsing is kept.
 *
 * Spelled the same way in `commands.rs`, which is the only other place that reads it;
 * there is no shared source for a key across the two languages, so the pair is held
 * together by a test on each side. Absent means off, and nothing writes a default row,
 * so "off" and "never asked" stay distinguishable in the database while behaving
 * identically.
 */
export const HELP_PARSING_KEY = "completion.help_parsing";

export const settingsGet = (key: string) =>
  invoke<string | null>("settings_get", { key });

export const settingsSet = (key: string, value: string) =>
  invoke<void>("settings_set", { key, value });

/**
 * Where the user's answer about update checks is kept.
 *
 * Spelled the same way as `update::CONSENT_KEY` in `crates/tervin-app/src/update.rs`,
 * the only other place that uses it — the same cross-language arrangement as
 * `HELP_PARSING_KEY` above, held together by a test on each side. Absent means off,
 * and nothing writes a default row, so "off" and "never asked" stay distinguishable
 * in the database while behaving identically: no request.
 */
export const UPDATE_CHECK_KEY = "updates.check";

/**
 * What a completed update check says. Every sentence here was composed in Rust —
 * `update::report` — so the Rust tests hold the wording and this side only prints it.
 */
export interface UpdateReport {
  /** The version this build was compiled as. */
  current: string;
  /** The release GitHub named. */
  latest: string;
  /** Whether `latest` is numerically ahead of `current`. */
  newer: boolean;
  /** Both versions, and the install route — or the admission it cannot be told. */
  sentence: string;
  /**
   * The upgrade command for the detected route, or every route when it is unknown.
   * Empty when there is nothing to upgrade to.
   */
  upgrade_commands: string[];
}

/**
 * Ask GitHub for the latest release. The consent gate is on the Rust side — the
 * command reads the stored answer before any socket opens and refuses without it —
 * so calling this with the switch off is safe and comes back as that refusal, not
 * as a request.
 */
export const updateCheck = () => invoke<UpdateReport>("update_check");

/** One hole in a saved command. */
export interface SavedParameter {
  name: string;
  /** Prefilled when present, so the common case is one keystroke. */
  default: string | null;
}

/**
 * A saved command with its holes already parsed.
 *
 * Parsed in Rust, not here: a second implementation of what counts as a hole would
 * eventually disagree about `${HOME}` or `awk '{print $1}'`, and the disagreement would
 * show up as a corrupted command.
 */
export interface SavedCommandView {
  id: string;
  name: string;
  template: string;
  description: string | null;
  uses: number;
  parameters: SavedParameter[];
}

export const savedCommands = () => invoke<SavedCommandView[]>("saved_commands");

export const savedCommandUpsert = (name: string, template: string, description: string) =>
  invoke<void>("saved_command_upsert", { name, template, description });

export const savedCommandDelete = (id: string) => invoke<void>("saved_command_delete", { id });

/** Fill the holes and note the use. Returns the line to type. */
export const savedCommandRender = (
  id: string,
  template: string,
  values: [string, string][],
) => invoke<string>("saved_command_render", { id, template, values });

export const workspaceSave = (id: string, name: string, json: string) =>
  invoke<void>("workspace_save", { id, name, json });

export const workspaceLoad = (id: string) =>
  invoke<string | null>("workspace_load", { id });

/**
 * Every saved workspace row as `[id, name]`, most recently written first.
 *
 * Names only: a launch configuration is a whole pane tree and the list that draws them
 * needs the labels. `workspaceLoad` fetches the document for the one being opened.
 */
export const workspaceList = () => invoke<[string, string][]>("workspace_list");

export const workspaceDelete = (id: string) => invoke<void>("workspace_delete", { id });

/**
 * Save a pane's visible history, keyed by the pane id the session records.
 *
 * `program` is stored alongside it so a load cannot hand a local shell's output to what
 * is now an SSH session.
 *
 * `paneId` is a second and different id — the backend's, naming the live pty this body
 * was serialised from — and it is here so the host can refuse. A pane reading input it
 * does not echo has a password on its screen, and the host declines to store that screen
 * whatever the window believed when it serialised it. Null for a pane with no session,
 * which has also never run anything. Rejection is the answer, not silence: this returns
 * a rejected promise carrying the reason.
 */
export const scrollbackSave = (
  paneKey: string,
  paneId: string | null,
  program: string | null,
  cwd: string | null,
  body: string,
) => invoke<void>("scrollback_save", { paneKey, paneId, program, cwd, body });

/** Load a pane's saved history. Null when none was saved, or the program differs. */
export const scrollbackLoad = (paneKey: string, program: string | null) =>
  invoke<string | null>("scrollback_load", { paneKey, program });

/**
 * Tell the backend whether the terminal background is dark.
 *
 * Programs that enabled DEC mode 2031 are sent a report when this changes, and any
 * program asking `CSI ? 996 n` is answered with it. Returns how many panes were told.
 */
export const colorSchemeSet = (dark: boolean) =>
  invoke<number>("color_scheme_set", { dark });

/** What the operating system is set to. */
export type SystemAppearance = "light" | "dark";

/**
 * The event the host emits when the OS light/dark setting changes.
 *
 * Tauri's own, not Tervin's — hence the scheme, where every other event in this file
 * is `thing://verb`. It is emitted per window from the platform's appearance
 * notification, and its payload is the theme name as a bare string.
 */
export const THEME_CHANGED_EVENT = "tauri://theme-changed";

/**
 * Ask the host which way round the operating system is set.
 *
 * Rejects where it cannot be read — an old macOS, a platform whose runtime does not
 * answer — rather than guessing dark. The caller treats that as "not observed" and
 * leaves the user's chosen theme alone, which is the only honest reading of it.
 */
export const systemAppearance = () => invoke<SystemAppearance>("system_appearance");

/**
 * One row of the macOS section: what it is about, and how much of it Tervin does.
 *
 * `detail` is never a claim on its own. It says what the row is — "a banner carrying
 * Approve and Deny" — and `level` says whether Tervin does that, so the two are drawn
 * together or neither is drawn. A row whose level is `unsupported` carries the reason
 * in the level itself, which is the type's whole purpose.
 */
export interface MacosRow {
  /** Stable across releases: the React key and the row's test id. */
  id: string;
  label: string;
  detail: string;
  level: CapabilityLevel;
}

export interface MacosGroup {
  title: string;
  rows: MacosRow[];
}

/**
 * The macOS section as the host reports it.
 *
 * `groups` is empty off the platform, and `not_applicable` is the sentence that replaces
 * it. Twenty rows explaining that Linux has no Dock would be twenty copies of one fact,
 * and one of them — following the system appearance — would be a false absence.
 */
export interface MacosStatus {
  on_macos: boolean;
  /** The Rust `std::env::consts::OS` string, so the sentence names the real platform. */
  platform: string;
  not_applicable: string | null;
  groups: MacosGroup[];
}

/**
 * What Tervin's macOS integration is, row by row.
 *
 * Read once when the section opens rather than held in the store: nothing here changes
 * while the window is up except the light/dark observation, and that has its own event.
 */
export const macosStatus = () => invoke<MacosStatus>("macos_status");

/**
 * Put the number of agents waiting on you on the Dock icon.
 *
 * The count is sent rather than asked for, and that is what makes the badge and the
 * waiting chip one number instead of two that agree: `threadsNeedingUser` is the single
 * derivation, and the host decides only what the platform is handed — zero clears the
 * badge rather than drawing a zero on the icon.
 */
export const dockBadgeSet = (count: number) => invoke<void>("dock_badge_set", { count });

/**
 * The system-wide chord that summons the window, and whether the OS took it.
 *
 * `registered` is set from the operating system's answer and never from the fact that
 * a chord is stored, which is why a chord can be present with `registered` false: the
 * user chose it, something else already holds it, and Settings says so rather than
 * showing a setting that does nothing. `problem` carries what the system said.
 */
export interface HotkeyStatus {
  /** The chord as an accelerator — `keymap.ts` translates it both ways. */
  accelerator: string | null;
  registered: boolean;
  problem: string | null;
}

/** What the host has registered right now. */
export const hotkeyStatus = () => invoke<HotkeyStatus>("hotkey_status");

/**
 * Take a chord system-wide, or give it up with `null`.
 *
 * Rejects when the operating system will not give Tervin the chord, and nothing is
 * stored in that case — the hotkey that was already working keeps working. What
 * acceptance proves is that the registration was taken, not that the chord will arrive:
 * a combination the window server keeps for itself can be accepted and then swallowed,
 * which nothing on either side of this call can observe.
 */
export const hotkeySet = (accelerator: string | null) =>
  invoke<HotkeyStatus>("hotkey_set", { accelerator });

/** One command from your history, ranked and with its last outcome. */
export interface CommandSuggestion {
  command: string;
  uses: number;
  age_hours: number;
  /** True when the most recent run failed. */
  failed_last_time: boolean;
}

/**
 * Search every command Tervin has recorded.
 *
 * What a shell's `Ctrl-R` cannot do: it searches one shell's history, on one machine, with
 * no idea whether the command worked. This spans panes and projects and says whether it
 * succeeded last time.
 */
export const commandHistory = (query: string, project: string | null, limit = 40) =>
  invoke<CommandSuggestion[]>("command_history", { query, project, limit });

/** A directory offered for `cd`, ranked by match and frecency. */
export interface DirSuggestion {
  path: string;
  name: string;
  visits: number;
  age_hours: number;
  /** True when the directory no longer exists. */
  missing: boolean;
}

/**
 * Directories a pane has actually sat in, ranked for `query`.
 *
 * An empty query gives "where I usually am"; a typed one gives "the thing I mean".
 */
export const recentDirectories = (query: string, limit = 30) =>
  invoke<DirSuggestion[]>("recent_directories", { query, limit });

/** Forget a directory that no longer exists. */
export const forgetDirectory = (path: string) =>
  invoke<void>("forget_directory", { path });

/** Forget saved history for panes the session no longer contains. */
export const scrollbackRetain = (paneKeys: string[]) =>
  invoke<number>("scrollback_retain", { paneKeys });

export const setProjectRoot = (path: string) =>
  invoke<string>("set_project_root", { path });

/**
 * Move the project root to the project enclosing a pane's working directory.
 *
 * The root follows the focused pane's cwd, and resolves to the repository around it:
 * `cd src/` inside a project does not re-root the window at `src/`. Returns the root
 * now in force, or `null` when the window did not move — the common answer, since most
 * `cd`s stay inside the project already open, and the deliberate one for `/`, the home
 * directory, and a Thread's own worktree.
 *
 * Show what comes back, not what was asked for.
 */
export const followProjectRoot = (cwd: string) =>
  invoke<string | null>("follow_project_root", { cwd });

/**
 * `link://opened`: a `tervin://` link, or "Open in Tervin", named something.
 *
 * The host has already decided everything a link is allowed to cause — the verb, the
 * path, the containment check, whether the Thread exists — and refused it outright if it
 * was not allowed to cause anything. So this is not a request, it is a report of what has
 * already happened: a `project` arrives *after* `open_project` has changed the root the
 * host answers about, which is why the window's four refreshes have to follow rather than
 * ask.
 *
 * A `thread` is the other half and nothing has happened on the host's side at all: a
 * Thread's timeline is a surface, and the host has none. The event is the whole of the
 * action there.
 */
export type LinkOpened =
  | { kind: "project"; path: string }
  | { kind: "thread"; threadId: string };

export const LINK_OPENED_EVENT = "link://opened";

// --------------------------------------------------- the project's .tervin/

/** A kind of thing a committed `.tervin/` directory can hold. */
export type WorkspaceMember =
  | "workflow"
  | "notebook"
  | "saved_commands"
  | "layout"
  | "triggers";

/** One command line a file would run, with the name its author gave it. */
export interface WorkspaceCommand {
  name: string | null;
  command: string;
}

export interface WorkspaceEntry {
  /** Relative to `.tervin/`, which is how the file is named in the repository. */
  path: string;
  member: WorkspaceMember;
  name: string;
  description: string | null;
  /**
   * Every command line in the file, unrendered: a workflow's steps, a notebook's cells,
   * a `commands.toml` entry's template. Empty for a member that carries none — a layout
   * is panes and holds no command at all.
   *
   * Empty for a `triggers.toml` too, which is not the same as its holding no command
   * lines: a trigger's are in {@link triggers}, beside the pattern that fires them.
   */
  commands: WorkspaceCommand[];
  /** What a `triggers.toml` holds. Empty for every other member. */
  triggers: WorkspaceTrigger[];
  /** How many panes a launch configuration would open; null for everything else. */
  panes: number | null;
  bytes: number;
}

/**
 * One trigger the project committed.
 *
 * Not a {@link WorkspaceCommand}, because a trigger is not a line somebody will choose
 * to run: it is a pattern, and a list of things that happen when output matches it —
 * three that run nothing, one that is a command, and one that is a prompt which can
 * carry the matched command's output to a provider. A row showing only the command
 * would hide the last of those, which is the one a project's reader has most reason to
 * see.
 */
export interface WorkspaceTrigger {
  name: string;
  /** The regular expression, unrendered: what decides *when* the actions happen. */
  pattern: string;
  /** False for a trigger the file itself switched off. Listed, and matching nothing. */
  enabled: boolean;
  actions: TriggerAction[];
}

/** A file in `.tervin/` that could not be used, with the host's sentence saying why. */
export interface WorkspaceProblem {
  path: string;
  member: WorkspaceMember;
  sentence: string;
}

/**
 * What the user has said about this project's `.tervin/`.
 *
 * `stale` is an answer that no longer applies: it was given, and the files have changed
 * since. Nothing acts on it — it exists so the second question can say why it is being
 * asked again rather than looking like the first one was lost.
 */
export type WorkspaceConsent =
  | { state: "unasked" }
  | { state: "given"; at: string }
  | { state: "stale"; at: string };

export interface WorkspaceDirectory {
  project_root: string;
  /** False when the project has no `.tervin/` at all, which is not an empty one. */
  present: boolean;
  entries: WorkspaceEntry[];
  problems: WorkspaceProblem[];
  /** True when discovery stopped at one of its caps, so the lists are partial. */
  truncated: boolean;
  command_count: number;
  consent: WorkspaceConsent;
  /**
   * The project's own triggers that are enabled and not running, with the reason.
   *
   * Here rather than on the notice rail, where the same report for the user's own
   * triggers goes: a pattern in `.tervin/` that will not compile is the mistake of
   * whoever committed it, and a cloned repository must not be able to put a line in
   * front of somebody who has just opened a project.
   */
  trigger_problems: TriggerProblem[];
  /** The fingerprint this listing was read at, handed back with an answer. */
  digest: string;
}

/**
 * List what the open project's `.tervin/` holds.
 *
 * Reading only. A `.tervin/` arrives with `git clone` and every file in it is a command
 * line, so this route has no way to run any of it — the host's discovery starts no
 * process, and a test in `block-engine` fails the build if a write or a spawn appears
 * on it.
 */
export const workspaceDir = () => invoke<WorkspaceDirectory>("workspace_dir");

/**
 * Record, or withdraw, the answer about this project's `.tervin/`.
 *
 * `digest` is the fingerprint of the listing the user was looking at. Granting is
 * refused with code `workspace_changed` if the directory has changed since it was read,
 * so an answer cannot land on files that arrived after it was given.
 */
export const workspaceDirConsent = (granted: boolean, digest: string) =>
  invoke<WorkspaceDirectory>("workspace_dir_consent", { granted, digest });

// ---------------------------------------------------------------- triggers

/**
 * Where a trigger came from. `project` is a `.tervin/` trigger, which arrives with a
 * clone from whoever wrote it and is therefore not the same kind of thing as one the
 * user typed here.
 */
export type TriggerSourceKind = "global" | "project";

/**
 * What a trigger asks for when it matches.
 *
 * `attach_output` on `start_thread` is the per-trigger opt-in that lets matched output
 * become part of a prompt. It is on the action rather than on the trigger because it is
 * the only thing here that can send text anywhere, and a default that is anything but
 * `false` would be Tervin attaching output the user did not.
 *
 * False is a refusal rather than a quieter version of the same action: nothing is
 * started and `lib/triggers.ts` says which trigger asked without asking to attach. What
 * the action is for is turning a failed command into an agent task, and a Thread with
 * no output in it is a different and much smaller claim under the same name.
 */
export type TriggerAction =
  | { action: "highlight" }
  | { action: "notify" }
  | { action: "capture" }
  | { action: "run"; command: string }
  | { action: "start_thread"; prompt: string; attach_output: boolean };

/** A regular expression over output, and what a match asks for. */
export interface Trigger {
  id: string;
  name: string;
  /** Matched against one line at a time with escape sequences already off, so `^` and
   * `$` mean the ends of a line as it is read. */
  pattern: string;
  enabled: boolean;
  actions: TriggerAction[];
  source: TriggerSourceKind;
}

/** A trigger that is stored and not running, with the host's sentence saying why. */
export interface TriggerProblem {
  id: string;
  name: string;
  sentence: string;
}

export interface TriggerSet {
  /** Every trigger as stored, in the user's order, including any that did not compile. */
  triggers: Trigger[];
  /**
   * The open project's own triggers, from `.tervin/triggers.toml`, as read.
   *
   * Beside the user's rather than mixed into them, and not editable: they belong to a
   * file in a repository, and Tervin does not write `.tervin/`. Empty for most projects.
   */
  project: Trigger[];
  /**
   * What stands for the open project's `.tervin/`, which is what decides whether the
   * `run` and `start_thread` actions of the triggers above are dispatched. Read fresh
   * when one of them fires, so this is what stood a moment ago rather than a promise.
   */
  project_consent: WorkspaceConsent;
  problems: TriggerProblem[];
  /** How many are compiled and would be matched against output — both sets, and not the
   * same number as `triggers.length`, which is what `problems` explains. */
  in_force: number;
  max_enabled: number;
  max_stored: number;
  /** Set when the stored set could not be read at all. An empty `triggers` means "none
   * written"; this is what keeps it from also meaning "none readable". */
  unreadable: string | null;
}

/** One match: which trigger, which line of the stripped output, and the span on it. */
export interface TriggerHit {
  trigger_id: string;
  trigger_name: string;
  trigger_index: number;
  /** 1-based over the output as `blockOutput` returns it, which is what a gutter numbers. */
  line: number;
  text: string;
  start: number;
  end: number;
  /** The line was longer than the scanner reads and `text` is only its head. */
  truncated: boolean;
}

export interface TriggerTest {
  /** Why the pattern was not compiled. Null and an empty `matches` is a working pattern
   * that found nothing, which is a different answer. */
  problem: string | null;
  matches: TriggerHit[];
  suppressed: number;
  sample_truncated: boolean;
}

/**
 * One trigger matching one line of one pane's output, as the host reports it.
 *
 * `blockId` and `line` are null together. They mean there is no Block to point at — a
 * pane opened as `ssh host` never forms one — rather than that the match had no
 * position: with no Block there is no stored output for a line number to count
 * against, and a number that names no row is worse than none.
 */
export interface TriggerFired {
  paneId: string;
  blockId: string | null;
  triggerId: string;
  triggerName: string;
  line: number | null;
  /** The matched line with escape sequences already off: the text a reader saw. */
  text: string;
  /**
   * Whether this trigger asked for the line in the notice rail.
   *
   * Read out of the set in force when the match was handled, for `run`'s reason below.
   * `lib/triggers.ts` says nothing for a match without it — the rail used to carry one
   * line for every match whatever the trigger asked for, which made the action a switch
   * that changed nothing, and let a committed `.tervin/` trigger put its author's name
   * and a line of the reader's own output on screen with no disclosure anywhere.
   *
   * Not gated by {@link TriggerFired.withheld}: saying so runs nothing and sends nothing.
   */
  notify: boolean;
  /**
   * What this trigger's `run` actions ask to be run, in the order they were written.
   *
   * Read out of the compiled set *in force when the match was handled*, so a trigger
   * deleted between the match and this event asks for nothing. Carried here rather than
   * looked up in the renderer because a second copy of the set could disagree with the
   * one that actually matched — in the direction of running a command the user had just
   * removed.
   *
   * **Nothing has been run when this arrives.** `lib/triggers.ts` puts each command to
   * Tervin Rules and submits it at the pane's prompt only if a rule or a person allows
   * it. Empty for every trigger that does not name `run`, which is nearly all of them.
   */
  run: string[];
  /**
   * What this trigger's `start_thread` actions ask for, in the order they were written.
   *
   * Read out of the set in force when the match was handled, for `run`'s reason. The
   * ones that did not ask to attach output are carried too, and deliberately: they are
   * refused by name in `lib/triggers.ts`, and a payload that dropped them would leave
   * the renderer unable to tell a trigger that asked and said no from one that never
   * asked at all.
   *
   * **Nothing has been sent anywhere when this arrives**, and nothing can be yet: the
   * output this attaches does not exist until the Block the match happened in finishes.
   */
  startThread: TriggerThreadStart[];
  /**
   * Set when this trigger came from the project's `.tervin/` and that directory is not
   * enabled, in which case `run` and `startThread` above are empty.
   *
   * Null for every other match, including one from a committed trigger that only
   * reports: nothing was held back from those, and saying otherwise would be Tervin
   * claiming to have stopped something it never had.
   *
   * The counts and not the command lines. What the renderer needs is a sentence naming
   * the trigger and pointing at the one control that changes the answer; the lines
   * themselves are in the `.tervin/` panel, beside the pattern that fires them.
   */
  withheld: TriggerWithheld | null;
}

/** Why a committed trigger's `run` and `start_thread` did not travel with a match. */
export interface TriggerWithheld {
  /**
   * `stale` means the directory was enabled and the files have changed since — a `git
   * pull`. Told apart from never having answered, because it reads differently to
   * somebody watching a trigger they enabled stop working.
   */
  reason: "unasked" | "stale";
  /** How many `run` actions were held back. */
  run: number;
  /** How many `start_thread` actions were held back. */
  startThread: number;
}

/** One `start_thread` action, as `trigger://fired` carries it. */
export interface TriggerThreadStart {
  /** The trigger author's own words. Tervin never composes or edits this. */
  prompt: string;
  /**
   * Whether the matched command's output may be attached to that prompt.
   *
   * False starts nothing at all — see {@link TriggerAction}. It is the only consent
   * there is for output leaving the machine on a trigger's say-so, so it is read as
   * written and never defaulted.
   */
  attachOutput: boolean;
}

/** Event carrying one match. */
export const TRIGGER_FIRED_EVENT = "trigger://fired";

/**
 * Matches one pane found and did not report, because it had already reported as many
 * within the last second as Tervin reports.
 *
 * Carried so the rail can say so rather than letting matches go missing in silence.
 * The count travels for a surface that wants the number and is deliberately not in the
 * sentence: a notice per chunk carrying a different number is the same flood one layer
 * up.
 */
export interface TriggersSuppressed {
  paneId: string;
  count: number;
}

export const TRIGGERS_SUPPRESSED_EVENT = "trigger://suppressed";

/**
 * The user's own triggers, the project's, and how much of the two is running.
 *
 * A trigger in force is matched against every open pane's output, and a match arrives
 * as {@link TRIGGER_FIRED_EVENT}. A trigger that names `notify` gets one line in the
 * notice rail, rewritten with a count while it keeps matching rather than one line per
 * matched line; one that does not is matched in silence, which is what the action means.
 *
 * The project's come from a committed `.tervin/triggers.toml` and are not editable
 * here — Tervin does not write `.tervin/`. They match exactly as the user's own do,
 * because matching runs nothing. What waits for the directory's answer is the two
 * actions that leave the pane; a match whose actions were held back arrives with
 * {@link TriggerFired.withheld} set, and `lib/triggers.ts` says which trigger and why.
 *
 * A trigger that names `capture` also leaves the match on the Block it happened in, as
 * an annotation on the line that matched — see {@link capturedMatch}. That needs a
 * Block: a pane that never opens one, which is any pane without shell integration, is
 * matched and notified and has nothing to write a note on.
 *
 * A trigger that names `run` has its command put to Tervin Rules and, if a rule or a
 * person allows it, submitted at the prompt of the pane the match happened in — see
 * `lib/triggers.ts`. Nothing runs on the strength of the trigger existing.
 *
 * A trigger that names `start_thread` **and** sets `attach_output` starts a Thread once
 * the Block it matched in has finished, carrying that Block's command and output as an
 * explicit attachment — also `lib/triggers.ts`. Without the opt-in nothing is started
 * and nothing is sent; with no Block there is no output to attach and nothing is started
 * either. Both are said in the notice rail rather than being silently skipped.
 */
export const triggersList = () => invoke<TriggerSet>("triggers_list");

/**
 * Replace the whole set, and put the compiled result in force.
 *
 * A pattern that does not compile does not refuse the save — it comes back in
 * `problems`, named, and matches nothing. What is refused whole, with a sentence and a
 * code, is a set that cannot be reported per trigger at all: `duplicate_trigger`,
 * `unnamed_trigger`, `too_many_triggers`, and `not_a_global_trigger` for one marked as
 * having come from the project's `.tervin/`, which is a set read from the project and
 * not stored here.
 */
export const triggersSave = (triggers: Trigger[]) =>
  invoke<TriggerSet>("triggers_save", { triggers });

/**
 * Try a pattern against pasted output, with nothing behind it.
 *
 * No pane, no file, no process: the sample is fed to the same scanner a pane's output
 * goes through, so the line numbers and spans are the ones a real match would carry.
 */
export const triggersTest = (pattern: string, sample: string) =>
  invoke<TriggerTest>("triggers_test", { pattern, sample });

/**
 * The subject {@link TriggerTest.problem} is written about.
 *
 * A pattern being tried out in a field has no name yet, so the host reports it by a
 * borrowed phrase that reads as one sentence — "This trigger did not compile and matches
 * nothing: …". That is right where the field is on screen and wrong in a refusal that has
 * to say which of several rows it is about, so `Triggers.tsx` swaps the prefix for the
 * trigger's own name.
 *
 * Mirrors `PATTERN_UNDER_TEST` in `crates/tervin-app/src/commands.rs`, and
 * `api.triggers.test.ts` reads that file and fails if the two part company. The swap is
 * written to pass an unrecognised sentence through whole either way: the engine's wording
 * is the part worth keeping.
 */
export const PATTERN_UNDER_TEST = "This trigger";

// --------------------------------------------------------------- workflows

/**
 * Which of the two forms a workflow file is written in.
 *
 * `warp` is Warp's own published format — one `command:`, however many lines it spans,
 * so one Block and nothing to halt. `steps:` is Tervin's addition and is the sequence
 * that stops at the first step which does not succeed. Carried rather than collapsed
 * because presenting them as the same thing would describe a Warp file in words its
 * author never used.
 */
export type WorkflowFormat = "warp" | "steps";

/**
 * One hole a workflow asks to have filled.
 *
 * There is no type here, and that is Warp's format rather than an omission: an argument
 * carries a name, a description and a default, and nothing says whether it is a number,
 * a path or a branch. Tervin does not invent one — a value is text, substituted as
 * written and never shell-quoted.
 */
export interface WorkflowParameter {
  name: string;
  default: string | null;
  description: string | null;
}

/** One workflow the project committed, as the surface that offers it needs it. */
export interface WorkflowView {
  /** Relative to `.tervin/`, which is how the repository names it and how it is asked for. */
  path: string;
  name: string;
  description: string | null;
  tags: string[];
  format: WorkflowFormat;
  /** The commands as written, holes and all. */
  steps: WorkspaceCommand[];
  parameters: WorkflowParameter[];
  /** Declared under `arguments:` and mentioned by no command — a typo the author cannot otherwise see. */
  unused_arguments: string[];
  /** Top-level keys in the file this build does not act on. */
  unrecognised: string[];
  source_url: string | null;
  /** Shells the author says these are valid for; empty means any. */
  shells: string[];
  bytes: number;
}

export interface WorkflowList {
  project_root: string;
  present: boolean;
  workflows: WorkflowView[];
  /** Workflow files that could not be read, with the parser's own sentence. */
  problems: WorkspaceProblem[];
  truncated: boolean;
  consent: WorkspaceConsent;
  digest: string;
}

/** One step with its holes filled: exactly the line a run would submit. */
export interface FilledStep {
  name: string | null;
  command: string;
  /**
   * Holes still standing in this line. An unfilled hole is left visible on purpose, so
   * the command fails at the prompt instead of running with an argument missing.
   */
  unfilled: string[];
}

/** A workflow with its holes filled — the lines a run submits, and nothing else. */
export interface WorkflowPlan {
  path: string;
  name: string;
  format: WorkflowFormat;
  steps: FilledStep[];
  /** Every hole still standing anywhere in the plan, each named once. */
  unfilled: string[];
  digest: string;
}

/** Every workflow in the open project's `.tervin/`, and the answer that stands for it. */
export const workflows = () => invoke<WorkflowList>("workflows");

/**
 * Fill a workflow's holes and get back the lines a run would submit.
 *
 * The gate on `.tervin/`: it is refused with code `workspace_not_enabled` until the
 * directory has been read and enabled, and again after any of it changes. `path` is
 * matched against the listing rather than opened, so a name that is not one of the
 * workflows found comes back as `no_such_workflow`.
 *
 * Nothing runs here. What comes back is text, which a surface shows before a step of it
 * goes anywhere near a prompt.
 */
export const workflowPlan = (path: string, values: [string, string][]) =>
  invoke<WorkflowPlan>("workflow_plan", { path, values });

// --------------------------------------------------------------- notebooks

/** One notebook in `.tervin/notebooks/`, as a listing needs it. */
export interface NotebookEntry {
  /** Relative to `.tervin/`: how the repository names the file, and the handle every
   *  other notebook command takes. */
  path: string;
  /** The document's first heading, or its file name where it has none. */
  name: string;
  /** How many runnable cells. Command lines, and said as such in the interface. */
  cells: number;
  /** How many runs the file records a reference to. */
  runs: number;
  bytes: number;
}

export interface NotebookList {
  project_root: string;
  present: boolean;
  notebooks: NotebookEntry[];
  /** Notebook files that could not be read at all — too large, or not text. */
  problems: WorkspaceProblem[];
  truncated: boolean;
  consent: WorkspaceConsent;
  digest: string;
}

/** One run of a cell, as the *file* records it. This is what a save writes back. */
export interface NotebookRunRef {
  block_id: string;
  at: string | null;
  exit_code: number | null;
  status: string | null;
  /** The command as it was submitted, which is not always the cell's text today. */
  command: string;
  /** Lines inside the reference this build does not act on, carried so a later
   *  version's field survives being opened by this one. */
  unrecognised: string[];
}

/**
 * What a run reference resolves to now.
 *
 * `block` is the Block speaking: every field on it came out of this machine's history.
 * `unresolved` is the *file* speaking, and it is deliberately not called "aged out" —
 * retention is one reason an id resolves to nothing and a reference that arrived with a
 * pull from another machine is another, and Tervin cannot tell them apart.
 */
export type NotebookRunEvidence =
  | {
      kind: "block";
      block_id: string;
      command: string;
      status: BlockStatus;
      exit_code: number | null;
      started_at: string;
      duration_ms: number | null;
      /** The head of what it printed, escape sequences already removed. */
      preview: string;
      output_bytes: number;
      preview_truncated: boolean;
    }
  | {
      kind: "unresolved";
      block_id: string;
      command: string;
      status: string | null;
      exit_code: number | null;
      at: string | null;
    };

/**
 * One part of a notebook.
 *
 * A cell carries both the document fields — `info`, `command`, `runs` — and the
 * display-only ones. Saving hands these objects straight back: the host reads the
 * document out of them and ignores the rest, so a panel cannot save a notebook that
 * differs from the one it was showing.
 */
export type NotebookSegment =
  | { kind: "prose"; text: string }
  | {
      kind: "cell";
      /** Position among the cells, which is the handle `notebookPlan` takes. */
      index: number;
      info: string;
      command: string;
      runs: NotebookRunRef[];
      /** What each reference in `runs` resolves to, in the same order. */
      evidence: NotebookRunEvidence[];
    };

export interface NotebookView {
  path: string;
  title: string | null;
  segments: NotebookSegment[];
  /** Parts of the file that could not be read as a cell or a reference, with the line
   *  each starts on. Someone hand-edited that line and is the reader of this. */
  problems: { line: number; detail: string }[];
  bytes: number;
  consent: WorkspaceConsent;
  digest: string;
  /** References the per-cell cap dropped on the write that produced this view. */
  runs_dropped: number;
}

/** The exact line running one cell would submit. */
export interface NotebookPlan {
  path: string;
  cell: number;
  name: string;
  command: string;
  digest: string;
}

/** Every notebook the open project committed, and the answer that stands for it. */
export const notebooks = () => invoke<NotebookList>("notebooks");

/**
 * Open one notebook, with every recorded run resolved against the Blocks store.
 *
 * Not gated: reading a document is reading. What consent gates is {@link notebookPlan},
 * so a notebook that arrived with a clone can be read in full and run by nobody.
 */
export const notebookOpen = (path: string) =>
  invoke<NotebookView>("notebook_open", { path });

/**
 * Write a notebook back to its file, and get back what the file then holds.
 *
 * The answer is read from disk rather than echoed, so what the panel shows afterwards is
 * the notebook in the repository — including the part that surprises people, which is
 * that writing into `.tervin/` makes the answer about the directory stale.
 *
 * `document` is `{segments}`; the display-only fields on a cell are ignored.
 */
export const notebookSave = (path: string, document: { segments: NotebookSegment[] }) =>
  invoke<NotebookView>("notebook_save", { path, document });

/**
 * The line running one cell would submit, read from the file as it is now.
 *
 * The gate a notebook shares with a workflow: refused with code `workspace_not_enabled`
 * until this project's `.tervin/` has been read and enabled, and again after any of it
 * changes — which includes a notebook Tervin itself just saved.
 *
 * Nothing runs here. The line comes back, the panel shows it, and it goes through Tervin
 * Rules on its way to the pane like anything else that runs.
 */
export const notebookPlan = (path: string, cell: number) =>
  invoke<NotebookPlan>("notebook_plan", { path, cell });

// --------------------------------------------------------------- export

/**
 * Where an exported document went, and what went into it.
 *
 * There is no second shape for a hosted destination and there is not going to be: the
 * account, the server and the share link are refused permanently, so an export is a file
 * on this machine and the honest thing a surface can report about one is the path it was
 * written to.
 */
export interface Export {
  /** The file that was written, absolute, with any `~/` already expanded by the host. */
  path: string;
  bytes: number;
  /** Recorded runs whose output is in the file. Zero for a workflow, which has none. */
  runs_written: number;
  /**
   * Recorded runs whose output is *not* in the file — the Block is not on this machine,
   * or it is and what it printed could not be read. The file says which for each one.
   */
  runs_unresolved: number;
}

/**
 * Write a workflow's YAML to a file the user named.
 *
 * `destination` is an absolute path, which is what the save dialog returns; a relative
 * one is refused rather than resolved against wherever Tervin was started from. The bytes
 * are the committed file's, copied rather than re-serialised.
 */
export const workflowExport = (path: string, destination: string) =>
  invoke<Export>("workflow_export", { path, destination });

/**
 * Write a notebook's markdown to a file the user named, optionally with what its runs
 * printed.
 *
 * `includeOutput` is the one route by which command output is written into a document.
 * The committed notebook in `.tervin/` never carries any — it keeps a reference to each
 * run — so a surface offering this has to say what it is putting in the file before it is
 * written, and the file says it again afterwards.
 */
export const notebookExport = (path: string, destination: string, includeOutput: boolean) =>
  invoke<Export>("notebook_export", { path, destination, includeOutput });

/**
 * What the host did with a path it was asked to open.
 *
 * A path outside the project is a question rather than a failure, so it comes back as
 * a value. `path` is always where the request *resolved* to after symlinks — which is
 * what a prompt has to show, since a link inside the project can name anywhere.
 */
export type OpenOutcome =
  | { kind: "opened"; path: string }
  | { kind: "needs_confirmation"; path: string; reason: string };

/**
 * Open a path with the user's own default application for that file type.
 *
 * Not `@tauri-apps/plugin-opener`: the webview's grant for that was `**`, every file
 * on disk, because a capability scope is static JSON and the project root is chosen
 * at runtime. The host decides instead, where the root is known, and `confirmed`
 * carries the user's answer back when it asked.
 */
export const openPath = (path: string, confirmed = false) =>
  invoke<OpenOutcome>("open_path", { path, confirmed });

/**
 * Show a path in Finder, with the item selected.
 *
 * The same host-side decision `openPath` makes, over a strictly smaller action: a reveal
 * puts a window on a directory listing and selects the item, so nothing is executed and
 * no handler is chosen from an extension. It is asked the same way and answers the same
 * `OpenOutcome`, including `needs_confirmation` for a path outside the project.
 */
export const revealPath = (path: string, confirmed = false) =>
  invoke<OpenOutcome>("reveal_path", { path, confirmed });

/**
 * Write a theme to a file under Tervin's config directory, and answer with the path.
 *
 * The path is returned rather than known here because `config_dir` is
 * platform-dependent; the editor shows what came back, so what a user is told is the
 * file that exists. The argument is the document `themeFileText` produced — the host
 * stores those bytes and does not re-serialise them.
 */
export const themeExport = (theme: string) => invoke<string>("theme_export", { theme });

/**
 * Read a theme file back, given a path the user chose in the open dialog.
 *
 * The text comes back only if the host could see it was a theme document. A path that
 * is not one produces an error naming the file rather than its contents, which is what
 * keeps this from being a way to read any file on the machine.
 */
export const themeImport = (path: string) => invoke<string>("theme_import", { path });

/**
 * Read the sixteen ANSI colours out of a `.terminal` file exported from Terminal.app.
 *
 * The same reader the onboarding palette survey uses, so the two cannot come to read
 * the same file differently. A refusal — a colour in Generic RGB, a profile that sets
 * no ANSI colours — arrives as data in `outcome`, because it is an answer the editor
 * shows and the user acts on, not a failure of the call. No byte of the file itself
 * ever comes back: sixteen `#rrggbb` strings or a sentence.
 */
export const themeImportTerminal = (path: string) =>
  invoke<PaletteImport>("theme_import_terminal", { path });

/** An image the user chose, ready to become a `data:` URL for a canvas to decode. */
export interface ThemeImage {
  mime: string;
  base64: string;
}

/**
 * Read an image the user chose, for palette generation.
 *
 * The webview cannot read a path itself, so the bytes cross the boundary once, whole,
 * bounded by an extension table and a size cap on the host side. Decoding happens here
 * on a canvas — the host has no image decoder and does not pretend to.
 */
export const themeImage = (path: string) => invoke<ThemeImage>("theme_image", { path });

// ------------------------------------------------------------ connections

export interface ShellProfile {
  id: string;
  name: string;
  program: string;
  args: string[];
  env: [string, string][];
  cwd: string | null;
  integration: ShellIntegration;
}

/**
 * What Tervin can report from a shell, and why.
 *
 * The note is always present and is meant to be shown as written. It replaced a
 * boolean, which rendered "most of a Block arrives" and "Tervin cannot read this
 * shell at all" as the same chip.
 *
 * `unverified` is not a weaker `partial`. It is the absence of a claim: a hook is
 * injected, nothing has ever watched what comes back, and saying so is the only
 * honest thing available. fish and PowerShell are both this, because neither is
 * installed on any machine that has run Tervin's tests.
 */
export interface ShellIntegration {
  level: "observed" | "partial" | "unverified" | "no_integration";
  note: string;
}

export interface SshHostInfo {
  alias: string;
  hostname: string | null;
  user: string | null;
  port: number | null;
  identity_file: string | null;
  proxy_jump: string | null;
  proxy_command: string | null;
  forward_agent: boolean | null;
  request_tty: string | null;
  source_file: string | null;
  is_pattern: boolean;
  /**
   * Forward declarations, each as the config wrote it (`"8080 localhost:80"`).
   *
   * Accumulated across every matching block, unlike the first-wins scalars above,
   * because that is ssh's own rule for these keys. Optional only because fixtures
   * written before the fields existed still have to type-check; the Rust side
   * always sends all three, empty when the config declares none.
   */
  local_forwards?: string[];
  remote_forwards?: string[];
  dynamic_forwards?: string[];
}

/**
 * One managed forward connection's process, as the host observed it just now.
 *
 * Two states and deliberately no third: `running` is `try_wait` having returned
 * nothing at the moment of the answer, and `exited` carries the status the kernel
 * reported plus ssh's own last words. There is no "forwards established" state
 * because ssh does not report one — the invocation carries `ExitOnForwardFailure`
 * so a connection whose forwards failed becomes an observable exit instead of a
 * live process claiming a tunnel it does not have.
 */
export type ForwardState = { state: "running"; pid: number } | { state: "exited"; detail: string };

export interface ForwardRun {
  alias: string;
  state: ForwardState;
}

/** Start the ssh connection carrying a host's declared forwards: `ssh -N <alias>`. */
export const sshForwardStart = (alias: string) => invoke<ForwardRun>("ssh_forward_start", { alias });

/** Stop it: the child is killed and reaped, and the answer is what was observed. */
export const sshForwardStop = (alias: string) => invoke<ForwardRun>("ssh_forward_stop", { alias });

/** Every forward connection this window's process holds, each observed at answer time. */
export const sshForwardsStatus = () => invoke<ForwardRun[]>("ssh_forwards_status");

/**
 * What the file explorer can claim about SFTP — declared in Rust so the note is a
 * `CapabilityLevel::Partial`, which cannot exist without one. Shown verbatim.
 */
export const sftpCapability = () => invoke<CapabilityLevel>("sftp_capability");

export interface MultiplexerSession {
  program: "tmux" | "zellij";
  name: string;
  detail: string | null;
  attached: boolean;
}

export interface SerialDevice {
  path: string;
  label: string;
}

export interface WslDistribution {
  name: string;
  is_default: boolean;
}

/**
 * What Tervin learned about reaching an SSH host.
 *
 * `open.connect_ms` is the time to establish TCP — **not** SSH round-trip time. SSH
 * exposes no round-trip time, so a number labelled "latency" would be a measurement of
 * something else. The UI repeats the distinction rather than smoothing it over.
 */
export type Reachability =
  | { state: "multiplexed" }
  | { state: "open"; connect_ms: number }
  | { state: "refused" }
  | { state: "timeout" }
  | { state: "unresolved" }
  | { state: "skipped"; reason: string };

/**
 * Whether a host's key is loaded in the SSH agent.
 *
 * Tervin never stores a passphrase. The problem worth solving is narrower: knowing a
 * connection is about to ask for one, before it asks. Identity is established by
 * fingerprint, computed from the *public* key, so no private key is ever read.
 */
export type KeyStatus =
  | { status: "loaded"; comment: string }
  | { status: "not_loaded"; path: string }
  | { status: "no_identity_named" }
  | { status: "cannot_fingerprint"; path: string; reason: string }
  | { status: "unknown" };

/** One call for every host: `ssh-add -l` is a single question. */
export const sshKeyStatus = () => invoke<[string, KeyStatus][]>("ssh_key_status");

/** Probe one host, on demand. Never called for a whole config at once. */
export const sshProbe = (alias: string) => invoke<Reachability>("ssh_probe", { alias });

export interface Connections {
  shells: ShellProfile[];
  ssh_hosts: SshHostInfo[];
  ssh_warnings: string[];
  multiplexers: MultiplexerSession[];
  serial: SerialDevice[];
  wsl: WslDistribution[];
  /**
   * What attaching a tmux session as native tabs can and cannot do, stated by the
   * backend from what its tests exercised. The note is shown verbatim beside the
   * button it gates — never summarised into a promise.
   */
  tmux_control_mode: CapabilityLevel;
  /**
   * The same claim for zellij. The bound in its note is upstream's, not a stage:
   * zellij has no control-mode equivalent for an attach-as-tabs to speak, so the
   * note names what listing and attach are and why the mapping stops there.
   */
  zellij: CapabilityLevel;
}

/** What a pane can be attached to. Mirrors `session_manager::SessionKind`. */
export type SessionKind =
  | { kind: "shell"; profile_id: string }
  | { kind: "ssh"; alias: string }
  | { kind: "multiplexer"; program: "tmux" | "zellij"; session: string }
  | { kind: "serial"; device: string; baud: number }
  | { kind: "wsl"; distribution: string }
  | { kind: "command"; program: string; args: string[] };

export interface LaunchSpec {
  program: string;
  args: string[];
  cwd: string | null;
  env: [string, string][];
  description: string;
}

export const connections = () => invoke<Connections>("connections");

// ---------------------------------------------------------------- tmux control mode

/** A tmux window as an attach reports it — one Tervin tab. */
export interface TmuxCcWindow {
  id: string;
  name: string;
  active: boolean;
}

/**
 * A tmux pane as an attach reports it — one Tervin split. `paneId` is the backend
 * id Tervin minted for it; every write, resize and close names that id through the
 * same `pty_*` commands ordinary panes use, and the backend routes it to tmux.
 */
export interface TmuxCcPane {
  paneId: string;
  tmuxId: string;
  window: string;
  active: boolean;
  width: number;
  height: number;
  left: number;
  top: number;
  /** The pane's directory as the tmux server reported it at attach. */
  path: string;
}

export interface TmuxCcAttached {
  connectionId: string;
  session: string;
  windows: TmuxCcWindow[];
  panes: TmuxCcPane[];
}

/**
 * Something the tmux side did on its own, delivered on `tmuxcc://event`.
 *
 * `ended` deliberately has no field an exit status could ride in: the control-mode
 * stream stopping says nothing about the processes in the session, which keep
 * running under the tmux server.
 */
export type TmuxCcEvent =
  | { kind: "windowAdd"; connectionId: string; window: string }
  | { kind: "windowClose"; connectionId: string; window: string; paneIds: string[] }
  | { kind: "windowRenamed"; connectionId: string; window: string; name: string }
  | { kind: "ended"; connectionId: string; reason: string | null; paneIds: string[] };

/**
 * Attach a tmux session in control mode: a tab per window, a split per pane.
 *
 * `cols`/`rows` state this client's size to tmux, whose layout stays its own —
 * stage one honours the split structure, not the exact geometry, and the
 * capability note on {@link Connections.tmux_control_mode} says so.
 */
export const tmuxCcAttach = (session: string, cols: number, rows: number) =>
  invoke<TmuxCcAttached>("tmux_cc_attach", { session, cols, rows });

/**
 * Bind where one control-mode pane's bytes go. The first thing the channel carries
 * is the pane's current screen, then the live stream — raw bytes both, exactly as
 * `ptySpawn`'s output channel is.
 */
export async function tmuxCcOpenPane(
  paneId: string,
  onOutput: (bytes: Uint8Array) => void,
): Promise<void> {
  const channel = new Channel<ArrayBuffer | number[]>();
  channel.onmessage = (message) => {
    onOutput(
      message instanceof ArrayBuffer
        ? new Uint8Array(message)
        : Uint8Array.from(message as number[]),
    );
  };
  return invoke<void>("tmux_cc_open_pane", { paneId, onOutput: channel });
}

/**
 * Detach one control-mode connection. The session keeps running under tmux; the
 * `ended` event follows on the stream itself, so the panes hear about it the same
 * way they would if the server had hung up.
 */
export const tmuxCcDetach = (connectionId: string) =>
  invoke<void>("tmux_cc_detach", { connectionId });

/**
 * One thing zellij's CLI can carry to a running session from outside it.
 *
 * Mirrors `session_manager::zellij::Verb`, whose serde tag and casing this shape is:
 * `the_json_the_window_sends_is_the_verb_the_host_runs` decodes exactly these objects on
 * the Rust side, and `palette.zellij.dom.test.tsx` asserts the palette sends them. The
 * two halves of one wire format, each held where it lives — nothing in the tree crosses
 * this boundary, which is the arrangement `ipc.registered.test.ts` describes for command
 * names and the reason a mismatch would otherwise be found by a user pressing a row.
 *
 * A verb rather than a command line, deliberately. What the host runs is the argv it
 * builds from this value; a line sent from here would have to be parsed back apart, and
 * whatever came out the other side would be *a* command rather than the one that was
 * gated.
 *
 * The read verbs `query-tab-names` and `dump-layout` are not here: reads have their own
 * command, {@link zellijQueryTabs}, and a verb that could be either would make this
 * union a way to ask the actuator for a read.
 */
export type ZellijVerb =
  | { kind: "new_tab"; name: string | null }
  | { kind: "new_pane" }
  | { kind: "rename_tab"; name: string }
  | { kind: "go_to_tab_name"; name: string };

/**
 * The exact command line a verb becomes: what Tervin Rules is asked about, and what the
 * approval sheet shows when it is asked.
 *
 * Asked of the host rather than rendered here, because the host is where the argv is
 * built. A second rendering in TypeScript would be a second answer to "what is about to
 * run", and the one a person approves has to be the same one.
 *
 * Not "what the audit records", which this said and which was not true of these lines:
 * `evaluate_action` writes rows for a command Tervin will submit into a pane, and this is
 * an argv on a zellij socket — so a row the rules allow leaves no record. See
 * `runZellijVerb` in `store.ts`, which is the only caller and carries the whole of that
 * argument.
 */
export const zellijActionLine = (session: string, verb: ZellijVerb) =>
  invoke<string>("zellij_action_line", { session, verb });

/**
 * Run one verb against one zellij session, returning whatever zellij printed.
 *
 * The actuator, and it is ungated on the host side exactly as `pty_write` is — the
 * decision is made before the call, by {@link rulesEvaluate} over
 * {@link zellijActionLine}'s line. Nothing else in `ui/src` may call this: a caller that
 * reached it without the gate would be an action taken on somebody's session with nobody
 * asked, and — since an allowed line leaves no audit row — with nothing anywhere to say
 * it happened.
 */
export const zellijAction = (session: string, verb: ZellijVerb) =>
  invoke<string>("zellij_action", { session, verb });

/**
 * The names of a session's tabs, in tab order.
 *
 * A read, and ungated for the reason `list-sessions` is: it starts nothing and changes
 * nothing. What is gated is going to one of them.
 */
export const zellijQueryTabs = (session: string) =>
  invoke<string[]>("zellij_query_tabs", { session });

/** One pane of an imported zellij layout. Mirrors `zellij_layout::ImportedPane`. */
export interface ImportedPane {
  /** The title the layout gave it, or null where it gave none. */
  name: string | null;
  /** Where it opens, with the layout's and the tab's `cwd` already inherited into it. */
  cwd: string | null;
  /**
   * The command line the layout would have run, as one shell-quoted string.
   *
   * Typed at the pane's prompt and left there — the same rule a launch configuration's
   * command follows, and for the stronger version of the same reason: a layout arrives
   * with a `git clone`, so reading its command out is not consent to run it.
   */
  command: string | null;
}

/**
 * A pane, or a split of panes, as the host read it out of a layout file.
 *
 * Mirrors `zellij_layout::ImportedNode`, whose serde tag and casing this shape is —
 * `the_json_that_crosses_ipc_is_the_tree_ui_src_lib_panes_draws` pins it on the Rust
 * side. `direction` and the tree's own two words are `./panes.ts`'s spelling on purpose,
 * so the value becomes a `PaneNode` without a translation step in between: a translation
 * step is where a pair like row/column gets one arm swapped, and a swapped arm draws a
 * plausible layout that is not the file's.
 */
export type ImportedNode =
  | ({ type: "leaf" } & ImportedPane)
  | {
      type: "split";
      direction: "row" | "column";
      /** One fraction per child, summing to 1. */
      fractions: number[];
      children: ImportedNode[];
    };

/** One tab of an imported layout. Mirrors `zellij_layout::ImportedTab`. */
export interface ImportedTab {
  /**
   * The tab's name in the layout, or null where it named none. Null rather than
   * zellij's own "Tab #1": that numbering is not in the file, and inventing it here
   * would put a name on screen the layout never gave.
   */
  name: string | null;
  /** The tab's `cwd`, already inherited into every pane below it. */
  cwd: string | null;
  root: ImportedNode;
}

/** A zellij layout, read as geometry. Mirrors `zellij_layout::LayoutImport`. */
export interface ZellijLayoutImport {
  /** What the notes call this layout: the path, abbreviated. */
  source: string;
  tabs: ImportedTab[];
  /**
   * One sentence per thing the file asked for that the import does not carry — a plugin
   * pane, a floating pane, a swap layout. Empty when the tree is the whole of the file.
   * Shown as written: they are the difference between an import a user can trust and
   * one they have to diff by eye.
   */
  notes: string[];
}

/**
 * Read a zellij layout file into a pane tree, or throw the sentence saying why not.
 *
 * The one zellij route that never touches zellij: a layout is a KDL file, and importing
 * one is reading geometry rather than emulating anything. So it works on a machine with
 * no zellij installed, and nothing here is conditioned on the zellij capability.
 *
 * The refusal is the host's own sentence — it names the file and ends "Nothing was
 * imported." — and it is shown as written rather than summarised.
 */
export const zellijLayoutImport = (path: string) =>
  invoke<ZellijLayoutImport>("zellij_layout_import", { path });

export const connectionLaunchSpec = (kind: SessionKind, cwd?: string) =>
  invoke<LaunchSpec>("connection_launch_spec", { kind, cwd: cwd ?? null });

/**
 * A connection the user has named. Mirrors `session_manager::ConnectionProfile`.
 *
 * The label is Tervin's own and is not the SSH alias — that stays inside `kind`,
 * because `ssh` reads the same config Tervin read and re-passing a host, user or
 * port from a copy taken at save time diverges the moment a `Match` block applies.
 * There is nothing secret here and there never will be.
 */
export interface ConnectionProfile {
  id: string;
  label: string;
  kind: SessionKind;
  /** Only for the kinds that let Tervin choose; the backend refuses the others. */
  cwd?: string | null;
}

export interface SavedConnection {
  profile: ConnectionProfile;
  /** What it runs, resolved now — so a row cannot preview one command and open another. */
  spec: LaunchSpec;
  remote: boolean;
}

export interface SavedConnections {
  profiles: SavedConnection[];
  /** A sentence per stored row this version could not read. Shown as written. */
  unreadable: string[];
}

export const connectionProfiles = () => invoke<SavedConnections>("connection_profiles");

export const connectionProfileSave = (profile: ConnectionProfile) =>
  invoke<SavedConnections>("connection_profile_save", { profile });

export const connectionProfileDelete = (id: string) =>
  invoke<SavedConnections>("connection_profile_delete", { id });

// --------------------------------------------------- terminal profiles

/**
 * One named terminal. Mirrors `session_manager::TerminalProfile`.
 *
 * Not an agent profile, which is `AgentProfile` above and names which agent account
 * runs. This names what a *pane* is: a shell, its arguments, where it starts, what it
 * carries in the environment, and what it looks like. Both are stored as TOML in the
 * same directory and both are called profiles, which is why the UI never says
 * "profile" on its own about either.
 */
export interface TerminalProfile {
  id: string;
  name: string;
  /** Absent means the user's login shell, resolved when the pane opens. */
  program?: string | null;
  args?: string[];
  cwd?: string | null;
  /** Additions to the inherited environment. Nothing here removes a variable. */
  env?: Record<string, string>;
  /** Overrides the workspace theme for panes opened from this profile. */
  theme_id?: string | null;
  font_family?: string | null;
  font_size?: number | null;
}

export interface TerminalProfileConfig {
  /**
   * Where the set is kept, resolved by the host.
   *
   * The config directory differs by platform, so this is never composed here. Settings
   * invites the user to edit this file by hand, and an invitation naming the wrong path
   * is worse than none.
   */
  path: string;
  /** The profile a new pane opens with. Absent means the login shell. */
  default_profile?: string | null;
  profiles: TerminalProfile[];
}

/**
 * What a profile opens, with the login shell left unresolved.
 *
 * `program: null` is not a missing answer: it is "your login shell", which `pty_spawn`
 * opens in the process that is about to run it. Passing it through as absent is what
 * keeps a profile following a shell the user later changes.
 */
export interface TerminalLaunch {
  program: string | null;
  args: string[];
  cwd: string | null;
  env: [string, string][];
  description: string;
}

export const terminalProfiles = () => invoke<TerminalProfileConfig>("terminal_profiles");

/** Errors carry the reason as a sentence for the user, not a code. */
export const terminalProfilesSave = (
  profiles: TerminalProfile[],
  defaultProfile: string | null,
) => invoke<string>("terminal_profiles_save", { profiles, defaultProfile });

export const terminalProfileLaunchSpec = (id: string, cwd?: string | null) =>
  invoke<TerminalLaunch>("terminal_profile_launch_spec", { id, cwd: cwd ?? null });

// ------------------------------------------------------------ path index

export type Want = "any" | "files" | "dirs";

export interface Completion {
  path: string;
  is_dir: boolean;
  score: number;
  /** Character indices in `path` that matched, for highlighting. */
  positions: number[];
}

export interface IndexStatus {
  root: string;
  files: number;
  directories: number;
  truncated: boolean;
  duration_ms: number;
}

/**
 * Re-walk the project and replace the file index.
 *
 * The one piece of background work the interface can ask for, which is why the Tasks
 * surface offers it: the other producer — the history prune — runs on the host's own
 * schedule and has nothing to press. `path_index_rebuild` starts the walk through the
 * same task producer the startup walk uses, so the row it makes is the same row, and it
 * arrives here over `task://changed` rather than being reported by this call's return.
 *
 * Explicit rather than watched, per the command's own note: a filesystem watcher on a
 * large tree costs more than it saves.
 */
/**
 * What the file index currently holds, without rebuilding it.
 *
 * Read by the explorer's search so a result list can say what it searched. "No matches"
 * and "no matches in the 24,318 files this walk reached" are different claims, and only
 * the second is one the index can support: the walk caps entries, depth and wall-clock
 * time, so a file the search never saw is a routine outcome rather than an error. The
 * caller shows `truncated` whenever it is set, match or no match, because a list drawn
 * from a partial index may not present itself as a whole answer.
 *
 * Cheap: it reads the immutable snapshot completion already reads and touches no
 * filesystem, which is why the explorer can ask on every query rather than caching a
 * number that goes stale the moment a rebuild lands.
 */
export const pathIndexStatus = () => invoke<IndexStatus>("path_index_status");

export const pathIndexRebuild = () => invoke<IndexStatus>("path_index_rebuild");

export const pathComplete = (
  query: string,
  want: Want = "files",
  relativeTo?: string | null,
  limit = 12,
) =>
  invoke<Completion[]>("path_complete", {
    query,
    want,
    relativeTo: relativeTo ?? null,
    limit,
  });

/**
 * Find the `@` that starts a path reference before the cursor.
 *
 * Mirrors `file_index::at_path_query` so the composer can decide whether to open
 * the picker without a round trip on every keystroke. Only a `@` at the start or
 * after whitespace counts, so an email address does not open a file picker.
 */
export function atPathQuery(
  input: string,
  cursor: number,
): { at: number; query: string } | null {
  const before = input.slice(0, Math.min(cursor, input.length));
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1] ?? "")) return null;
  const query = before.slice(at + 1);
  if (/\s/.test(query)) return null;
  return { at, query };
}

// ------------------------------------------------------- universal search

/**
 * One commit, as `git log` reports it.
 *
 * `external` is true when the commit carries no Tervin trailer, which is the whole
 * reason the host reads the log rather than the UI: agent and external work must be
 * visibly distinct from the user's own.
 */
export interface Commit {
  sha: string;
  short_sha: string;
  subject: string;
  author_name: string;
  author_email: string;
  date: string;
  external: boolean;
}

/**
 * Where one hit came from.
 *
 * `sessions` never produces a hit. It is in the list because the original spec asks
 * for it and the history schema has no session record to search, and a source that is
 * named and unavailable is the only way to say that without either faking it or
 * quietly dropping it.
 */
export type SearchSource = "blocks" | "prompts" | "files" | "commits" | "sessions";

/**
 * What one source had to say, present whether or not it found anything.
 *
 * `unavailable` is why the source answered nothing at all — a directory that is not a
 * repository, a database that could not be read. `partial` is narrower and is the
 * honest half of a bounded search: the source *was* searched, but not in full, so
 * `matches: 0` is not evidence of absence. A section rendering "no matches" without
 * reading these two says something it does not know.
 */
export interface SourceReport {
  source: SearchSource;
  matches: number;
  unavailable: string | null;
  partial: string | null;
}

/** One thing a search found, carrying whatever that surface already draws. */
export type SearchHit =
  | { kind: "block"; block: BlockSummary }
  | { kind: "prompt"; prompt: PromptHit }
  | { kind: "file"; file: Completion }
  | { kind: "commit"; commit: Commit };

/**
 * Hits, and the account of where they came from.
 *
 * `hits` arrives source by source in the order of `sources`, not merged by relevance:
 * a FTS5 rank, a fuzzy path score and a commit date are not comparable numbers, and
 * ordering them as though they were would be a claim about relevance nobody computed.
 */
export interface SearchResults {
  hits: SearchHit[];
  sources: SourceReport[];
}

/**
 * The eight narrowings a search can carry.
 *
 * **No source answers all eight.** A path in the project index has no branch and no exit
 * status; an event has a runtime, a project and a time and nothing else; a commit has an
 * author and a date. A source asked something it cannot answer comes back as *not
 * searched* with `unavailable` naming the filter — never searched-and-ignored, which
 * would list rows under a filter that did not apply to them.
 *
 * `kinds` is the spec's "content type": which sources to ask at all. A source left out
 * of a non-empty list is not reported, because the user is the one who left it out.
 */
export interface SearchFilters {
  project?: string | null;
  branch?: string | null;
  host?: string | null;
  agent?: string | null;
  /** RFC3339, as the host parses it. */
  since?: string | null;
  until?: string | null;
  statuses?: BlockStatus[];
  tags?: string[];
  /** The spec's "Errors": a narrowing of Blocks, not a source of its own. */
  errors_only?: boolean;
  kinds?: SearchSource[];
}

/**
 * Search Blocks, agent history, project files and commits in one pass.
 *
 * `limit` is per source rather than overall, so one noisy store cannot crowd the
 * others out of the answer.
 */
export const searchAll = (query: string, limit = 20, filters: SearchFilters = {}) =>
  invoke<SearchResults>("search_all", { request: { query, limit, filters } });

// ------------------------------------------------------------------ tasks

/**
 * What kind of background work a task is.
 *
 * A closed set on both sides: `tervin_core::task::TaskKind` gains a variant together
 * with the code that produces one, so a kind arriving here that this union does not
 * name means the host is newer than the interface rather than that a task was
 * mis-typed.
 */
export type TaskKind = "project_index" | "history_retention";

export type TaskState = "running" | "succeeded" | "failed" | "cancelled";

/**
 * How much a task has done, as its source counts it.
 *
 * A count and the word for what was counted, and **no total** — the absence is the
 * whole reason the type exists, and the argument for it is in
 * `crates/tervin-core/src/task.rs`. Nothing on this side may divide by anything to
 * turn it into a fraction, because there is no denominator to divide by: a bar drawn
 * from an invented one is a picture of a number Tervin does not have.
 */
export interface TaskProgress {
  done: number;
  /** `files`, `events`. The source's own word, already plural and lower case. */
  unit: string;
}

/** One unit of background work. `tervin_core::task::Task`. */
export interface Task {
  id: string;
  kind: TaskKind;
  /** One line naming this work: which project was indexed, not "Indexing". */
  title: string;
  state: TaskState;
  started_at: string;
  /** Absent for exactly as long as it is running. */
  ended_at?: string | null;
  /** Why a failure failed, or the caveat on a success that was not complete. */
  detail?: string | null;
  /**
   * The count the source reported, where it reported one.
   *
   * Absent rather than zero for a task whose source counted nothing — the host skips
   * the field rather than sending a `0`, because a zero would be a measurement and it
   * would be wrong. A row with no progress draws no progress.
   */
  progress?: TaskProgress | null;
}

/**
 * Background work this session, newest first.
 *
 * Read once when the workspace mounts, because the two producers Tervin has both run
 * before there is a window to announce to: the startup index walk and the retention
 * prune are finished and in this list before `task://changed` can carry anything.
 */
export const tasksList = () => invoke<Task[]>("tasks_list");

/**
 * Where a task change arrives, carrying the whole task each time.
 *
 * One event for started, finished and everything between — `tasks.rs` explains why
 * that is one name rather than a pair — so a listener that re-renders from the
 * payload cannot end up showing half an update.
 */
export const TASK_EVENT = "task://changed";

// ------------------------------------------------------- external control

/**
 * External control as the running process reports it: the switch, and the socket.
 *
 * Two fields because they are two questions. `enabled` is the stored choice and the
 * gate both external routes read; `listening` comes from what is actually running,
 * never from that row — a bind that failed is exactly where the two part company —
 * and `socket` is the path exactly when something is listening on it.
 */
export interface CtlStatus {
  /**
   * The switch: what the user chose, and the row both external routes are gated on —
   * the socket, and the two AppleScript verbs the built app declares. This is what the
   * Bridge checkbox draws, because it is the thing the checkbox turns.
   */
  enabled: boolean;
  /**
   * Whether a socket is bound right now, which is an observation about one of those
   * two routes and not the switch. `enabled` without this is a real state — a bind
   * that failed at launch — and Bridge says so in words rather than leaving a box
   * unticked over a transport that is still open.
   */
  listening: boolean;
  socket: string | null;
}

/** External control as the host knows it: the switch, and whether a socket is bound. */
export const ctlStatus = () => invoke<CtlStatus>("ctl_status");

/**
 * Turn external control on or off, live.
 *
 * The answer is the state that now exists rather than an echo of the request: on is
 * a real listener before the setting says so, and a bind that failed comes back as
 * an error with the setting still off.
 */
export const ctlSet = (enabled: boolean) => invoke<CtlStatus>("ctl_set", { enabled });

/**
 * Where a `tervin ctl open-tab` arrives, carrying `{ cwd: string | null }`.
 *
 * The host has already held the directory to the same containment rule a
 * `tervin://project` link passes, so the listener has nothing left to decide about
 * the path; null is "the window chooses".
 */
export const CTL_OPEN_TAB_EVENT = "ctl://open-tab";

/**
 * Where AppleScript's `run workflow` arrives, carrying `{ name, path }`.
 *
 * `path` is relative to `.tervin/` — the spelling the Workflows surface names its own
 * entries by — because the listener hands it straight to `setWorkflowsOpen`'s focus and
 * a second spelling would be a row that opens nothing.
 *
 * The host resolved the name against the files on disk and refused an unknown or an
 * ambiguous one before emitting, so what arrives is a workflow that existed a moment
 * ago. It is still only an *opening*: the surface lists every line and submits nothing
 * until somebody presses Run, which is the whole reason the dictionary has this verb
 * instead of `do script`.
 */
export const SCRIPTING_RUN_WORKFLOW_EVENT = "scripting://run-workflow";

/**
 * The window is about to be hidden by the close button, carrying nothing.
 *
 * On macOS the red button no longer ends the process — it puts the window away and the
 * shells in its panes go on running. That is the behaviour people expect from a Mac
 * application, and it takes one thing away that the workspace was relying on: `pagehide`
 * fires for a window being torn down and not for one being hidden, so the debounced
 * session write would silently stop being flushed and a layout changed in the last 1.2
 * seconds before a close would be lost every time.
 *
 * So this is the second signal for the same job rather than a new feature, and the two
 * listeners do the same thing. The host emits it *before* it hides, which is what makes
 * the asynchronous save survivable: a hidden webview keeps running, so the write
 * finishes normally — it is only a window that is already gone that has nowhere to
 * receive the event.
 */
export const WINDOW_HIDDEN_EVENT = "window://hidden";

// -------------------------------------------------------------- ui logging

/**
 * Send a UI message to Tervin's log.
 *
 * Fire-and-forget and never throwing: this is what gets called when something has
 * already gone wrong, so it must not be able to make things worse.
 */
export function uiLog(
  level: "error" | "warn" | "info" | "debug",
  message: string,
  detail?: string,
): void {
  try {
    void invoke("ui_log", { level, message, detail: detail ?? null }).catch(() => {});
  } catch {
    // No bridge (a plain browser). Nothing to do.
  }
}

// ----------------------------------------------------------------- events

/**
 * Make releasing a subscription unable to throw and unable to reject.
 *
 * `UnlistenFn` is typed `() => void`, and it is not one: Tauri's `_unlisten` is an
 * `async` function, so calling it returns a promise that rejects when the release
 * fails. Nothing in the type says so, which is why every caller here released with a
 * bare `un()` and none of them caught anything. When the release did fail — the
 * webview's own `unregisterListener` reading `listeners[eventId].handlerId` on an
 * entry that is already gone — the rejection had nowhere to land and reached
 * `main.tsx`'s `unhandledrejection` handler, which drew it to the user as a fault.
 *
 * It is not a fault, and that is the reason this swallows rather than reports. The
 * goal of an unsubscribe is "no more events for this subscription"; a release that
 * fails because the listener is already gone has reached exactly that goal, and a
 * release that fails because the bridge went away is a window on its way out with
 * nothing left to deliver to. Neither is a lost capability and neither is anything a
 * person could act on, so it is recorded at `debug` — for whoever is reading the log
 * about something else — and the app carries on. Do not turn this back into a throw.
 */
function releasable(unlisten: UnlistenFn, event: string): UnlistenFn {
  const noted = (error: unknown) =>
    uiLog("debug", `Releasing the subscription to "${event}" failed`, String(error));
  return () => {
    try {
      // Typed `void`, actually a promise. Both shapes are handled rather than only the
      // one the current version of Tauri returns, so a release that goes back to being
      // synchronous — or that throws before it ever awaits — is still covered. Duck
      // typed rather than `instanceof Promise`, because the check is "is there a
      // rejection to catch", which is true of any thenable.
      const released = unlisten() as unknown as PromiseLike<void> | undefined;
      if (typeof released?.then === "function") released.then(undefined, noted);
    } catch (error) {
      noted(error);
    }
  };
}

/**
 * Subscribe to a backend event.
 *
 * Never rejects, and neither does the unsubscribe it resolves to — see
 * {@link releasable} for that half, which was missing while this sentence claimed it.
 * A subscription can fail for exactly one interesting reason — the window's capability
 * file does not grant `core:event:allow-listen` — and that failure used to surface as
 * a wall of unhandled promise rejections that buried the actual cause. Now it is
 * logged once, in words, and the app keeps running with that one feed dead.
 */
/**
 * What the operating system says about a file being dragged over the window.
 *
 * The one place the real paths exist. WebKit hands the *page* a filename and no location
 * — measured, with a real Finder drag, and written down in `lib/filedrop.ts` — while wry
 * reads `NSFilenamesPboardType` on the way past and Tauri forwards it here. `position` is
 * in **physical** pixels, which is why every caller divides by `devicePixelRatio` before
 * asking the document about it.
 */
export type FileDragEvent =
  | { type: "enter"; paths: string[]; position: { x: number; y: number } }
  | { type: "over"; position: { x: number; y: number } }
  | { type: "drop"; paths: string[]; position: { x: number; y: number } }
  | { type: "leave" };

/**
 * Subscribe to that, for the window this code is running in.
 *
 * `getCurrentWebview().onDragDropEvent` rather than {@link on}, because these events are
 * addressed to a webview rather than broadcast, and the targeted subscription is the one
 * the Tauri API documents for them. The failure mode and the shape of the answer are
 * otherwise the same as {@link on}: it never rejects, and a dead feed costs that feature
 * and nothing else.
 */
export function onFileDrag(handler: (event: FileDragEvent) => void): Promise<UnlistenFn> {
  return import("@tauri-apps/api/webview")
    .then((mod) => mod.getCurrentWebview().onDragDropEvent((e) => handler(e.payload as FileDragEvent)))
    .then(
      (unlisten) => releasable(unlisten, "tauri://drag-drop"),
      (error: unknown) => {
        uiLog(
          "error",
          "Could not subscribe to file drags",
          `${String(error)}\n\nIf this mentions an ACL, the window capability file is missing a permission.`,
        );
        return () => {};
      },
    );
}

export function on<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
  return listen<T>(event, (e) => handler(e.payload)).then(
    (unlisten) => releasable(unlisten, event),
    (error: unknown) => {
      uiLog(
        "error",
        `Could not subscribe to "${event}"`,
        `${String(error)}\n\nIf this mentions an ACL, the window capability file is missing a permission.`,
      );
      // A no-op unsubscribe, so callers' cleanup paths stay uniform.
      return () => {};
    },
  );
}
