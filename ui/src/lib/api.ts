/**
 * Typed wrappers over the Rust IPC surface.
 *
 * Every call the UI makes goes through here, so the boundary has exactly one
 * definition and a rename in Rust breaks the build rather than failing at
 * runtime. The types mirror the `serde` shapes on the other side.
 *
 * This is deliberately *not* a mirror of every registered Tauri command. A
 * wrapper exists when something calls it and is deleted when nothing does:
 * fourteen were removed at once after each had sat here uncalled long enough
 * for a survey to read the file and conclude the feature existed. Restoring
 * one is a single line against a command that is still registered; keeping it
 * against no caller is how a list of function names becomes a claim about what
 * Tervin can do. `exports.reachable.test.ts` is what holds the line.
 */

import { invoke, Channel } from "@tauri-apps/api/core";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { Screen } from "../terminal/screen";
// The board's transition table lives in `lib/board.ts`, which mirrors
// `crates/tervin-work/src/status.rs`. `TaskStatus` is re-exported from here so a caller
// that already imports `api` does not import the same union from two modules, and so
// there is still only one list of the eight words.
import type { TaskStatus } from "./board";
import { outputRead } from "./outputread";
import { t } from "./strings";

export type { TaskStatus };

// ------------------------------------------------------------------ types

export type BlockStatus =
  | "running"
  | "succeeded"
  | "failed"
  | "interrupted"
  | "unknown";

/** A status in the interface's language. A notebook's comes out of a file, so another word is shown as written. */
export function blockStatusWord(status: string): string {
  switch (status) {
    case "running": return t("blockStatus.running");
    case "succeeded": return t("blockStatus.succeeded");
    case "failed": return t("blockStatus.failed");
    case "interrupted": return t("blockStatus.interrupted");
    case "unknown": return t("blockStatus.unknown");
    default: return status;
  }
}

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
  /** What names this hunk to `git_apply_hunks`; empty where it cannot be applied. */
  digest: string;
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

export type DiffMode =
  | "unstaged"
  | "staged"
  | "working_tree"
  | { range: { base: string; candidate: string } };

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
  get inside_worktree() { return t("api.inThisWorktree"); },
  get inside_project() { return t("api.inTheProjectOutsideThis"); },
  get inside_home() { return t("api.inYourHomeDirectory"); },
  get elsewhere() { return t("api.outsideTheProject"); },
  get system_root() { return t("api.inASystemDirectory"); },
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

/** The `tone-` and `dot-` suffix for a risk level. See {@link RISK_TONE}. */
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
   * The agent waits for the answer and then acts itself, and nothing in its protocol confirms that
   * a refusal stopped it (ACP 2). `interceptable` stays true, because the answer does reach it.
   */
  unconfirmed?: boolean;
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
  /**
   * Asked under `Answering::HumanOnce`: only Allow once or Deny answers it. Absent on a
   * request from a build that predates it, which reads as an ordinary request.
   */
  once_only?: boolean;
  /** The token limit that stopped this, where one did (#111). */
  limit?: { task_id: string; used: number; limit: number } | null;
  /** The `tool_use_id` of the call this holds, where the runtime gave one (#851). */
  call_id?: string;
  /** How the runtime split the command (spec 003). Text for the person: it decided nothing. */
  stages?: CommandStage[];
  /** What publish-guard said without refusing (spec 026). Absent is not "checked and clean". */
  scan_notice?: string;
}

/** Mirrors `CommandStage` in `crates/rules-engine/src/policy.rs`. */
export interface CommandStage {
  argv: string[];
  /** False where the runtime said its words are not the whole stage. */
  complete: boolean;
  /** Its place in the command as the runtime counts them, from one. */
  position?: number;
  /** The runtime's own word for where a stage stands, absent where it plainly needs an answer. */
  resolution?: string;
  /** The always-allow rule the runtime suggests, by its label. Tervin never writes one. */
  suggested_prefix?: string;
}

/** The sentence a widening shows. One per variant, never assembled from parts. */
export function wideningSentence(widening: Widening): string {
  switch (widening.kind) {
    case "unparsed":
      return t("api.partOfThisLineCould");
    case "glob":
      return t("api.isExpandedByTheShell", { text: widening.text });
    case "substitution":
      return t("api.isASubstitutionSoWhat", { text: widening.text });
    case "recursive":
      return t("api.wasGivenARecursiveFlag", { program: widening.program });
  }
}

/**
 * Whether the request asks the person to attach a read of a browser preview an agent asked for
 * (spec 034 US3): the host puts it as a tool call whose action starts with the verb.
 */
export function attachesARead(request: ApprovalRequest): boolean {
  return request.kind === "tool_call" && request.action.startsWith("browser-read ");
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

/** How a rule a person writes matches a line, tagged as `rules_engine::Pattern` serialises. */
export type DraftPattern =
  | { match: "exact"; command: string }
  | { match: "prefix"; prefix: string }
  | { match: "program"; program: string }
  | { match: "regex"; pattern: string };

/** A built-in rule may instead be the classifier's own checks, with no pattern to show; a
 * project's rule may name one request over the control socket (spec 040 Part C). */
export type RulePattern =
  | DraftPattern
  | { match: "classified" }
  | { match: "control"; request: string };

/** What a built-in rule is about, one Settings switch each (`rules_engine::RuleCategory`). */
export type RuleCategory =
  | "deleting_files"
  | "git_history"
  | "installing_packages"
  | "publishing_packages"
  | "sudo"
  | "ssh_keys"
  | "network";

export interface PolicyRule {
  id: string;
  name: string;
  pattern: RulePattern;
  effect: "allow" | "require_approval" | "deny";
  reason: string;
  enabled: boolean;
  /** Who may take it away: the person's own, shipped with Tervin, or the project's file. */
  source: "user" | "built_in" | "project";
  /** Absent on a person's own rule. */
  category?: RuleCategory;
  /** The project a `.tervin/policy.yaml` rule speaks for; absent on every other. */
  within?: string;
}

/** What Tervin Rules would answer for a line, with nothing run, held or recorded. */
export interface RulePreview {
  decision: "allow" | "ask" | "deny";
  reason: string;
  /** The rule that decided, when one did. */
  rule: string | null;
  /** The classifier's check that asks, when no rule did. */
  check: string | null;
  /** Tervin's reading of the line, observed: not what decided. */
  risk: RiskAssessment;
  sentence: string | null;
  /** The line the rules read, when an alias changed it. */
  expansion: string | null;
}

/**
 * A project's `.tervin/policy.yaml`, as it was just read and put in force. `root` is the project
 * it was read from, the one an answer names; `problem` is why what is in force is not what was
 * read, when a record could not be written.
 */
export type ProjectPolicy =
  | { state: "absent"; root: string; path: string; problem: string | null }
  | { state: "unusable"; root: string; path: string; reason: string; problem: string | null }
  | {
      state: "read";
      root: string;
      path: string;
      text: string;
      digest: string;
      rules: PolicyRule[];
      approved: boolean;
      problem: string | null;
    };

/**
 * What the window sends to add a rule: never an id or a source, which the host assigns and
 * refuses to be sent. Deny is the only effect this build adds (spec 006).
 */
export interface RuleDraft {
  name: string;
  pattern: DraftPattern;
  effect: "deny";
  reason: string | null;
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
  /** Why the host could not save this row, on one it could not. */
  unrecorded?: string | null;
  /** On a `decided` row, when its one request was written; absent where it cannot be paired. */
  asked_at?: string | null;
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
  /** Whether a conversation can be copied into another worktree, leaving the original as it was. */
  fork: CapabilityLevel;
  /** Whether the agent has its own way to shorten a conversation, and Tervin knows it. */
  compact: CapabilityLevel;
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
  /** Whether a prompt can be put into the running turn; what the composer's steer reads. */
  steer: CapabilityLevel;
  /** Whether a held prompt can be relayed to a channel and answered there; drawn in Bridge. */
  channel_relay: CapabilityLevel;
  /** Whether Tervin can say which Agent Skills this runtime loads (spec 038). `unsupported` everywhere until a surface lists them. */
  skills: CapabilityLevel;
  interrupt: CapabilityLevel;
  /** Whether its agent can go on when Tervin closes (#911). */
  hold: CapabilityLevel;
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
  /** Secrets its agent uses by a local address and is never given (#916, #1028). Names only. */
  secret_addresses?: SecretAddress[];
  /** Whether a new Thread under it goes on when Tervin closes (#911). Absent is off. */
  keep_on_quit?: boolean;
  model?: string | null;
  permission_mode?: string | null;
  badge?: string | null;
  sensitive: boolean;
  /** The ACP version a person confirmed for it. Absent is 1. Only the host writes it. */
  acp_protocol?: number;
}

/**
 * Which of three answers a discovery gave: found, not found, or could not be checked.
 * "Observed" is found (located, spawned, or an endpoint that answered), never "answered".
 */
export type Presence = { kind: "observed" } | { kind: "absent" } | { kind: "unproven"; reason: string };

export interface Discovery {
  runtime_id: string;
  display_name: string;
  /** Ready to start, which each adapter decides its own way. Implies `presence` is observed. */
  available: boolean;
  presence: Presence;
  /** RFC 3339 UTC, taken when this row's last probe returned. */
  checked_at: string;
  version: string | null;
  path: string | null;
  notes: string[];
  capabilities: Capabilities;
  /** A model endpoint's counts and names (spec 009). Absent on every other runtime. */
  endpoint?: EndpointObservation;
}

// ------------------------------------------------------- model providers (spec 009)

/** `models.rs`'s `ProviderId`: one lowercase word each, held by a test on the Rust side. */
export type ProviderId = "anthropic" | "openai" | "google" | "meta" | "local";

/** Which of a row's two tests a press asks for. The host refuses one the row does not offer. */
export type TestAction = "request" | "cli_status";

/** What a row's button will do, decided by the host so the label and the act cannot differ. */
export type TestPlan =
  | { kind: "request"; host: string; path: string; variable: string }
  | { kind: "cli"; command: string };

/** A variable by name and presence in Tervin's own environment. Never its value. */
export interface VariableStatus {
  name: string;
  set: boolean;
  /** Ids of the agent profiles whose `secrets_from_env` names it. */
  named_by: string[];
}

/** `located` is null where Tervin has not read the login shell's PATH and so did not look. */
export interface CliPresence {
  binary: string;
  located: Located | null;
}

/** What a model endpoint's probe established beside its presence. No address, no reason. */
export interface EndpointObservation {
  /** How many models the answer listed; 0 unless it answered. */
  models: number;
  /** The product its reply proved, if any. */
  product: string | null;
  /** A key variable the endpoint names that was unset, by name. */
  unset_key_variable: string | null;
}

export interface EndpointRow {
  runtime_id: string;
  name: string;
  /** The endpoint's origin, never its configured base URL; null where nothing answered. */
  address: string | null;
  presence: Presence;
  observation: EndpointObservation | null;
}

export interface ProviderRow {
  provider: ProviderId;
  name: string;
  runtimes: string[];
  variable: VariableStatus | null;
  cli: CliPresence | null;
  tests: TestPlan[];
  endpoints: EndpointRow[];
}

export interface ProvidersStatus {
  rows: ProviderRow[];
  /** Display names of registered agents whose provider is set in their own configuration. */
  own_configuration: string[];
  /** When the cached discovery the endpoint rows come from was taken; null before one. */
  discovered_at: string | null;
}

export type TestOutcome =
  | "answered"
  | "refused"
  | "undecided"
  | "signed_in"
  | "not_signed_in"
  | "variable_unset"
  | "variable_unusable"
  | "could_not_check";

/** One press's answer. Nothing in it is filled from a key or from a CLI's own output. */
export interface TestResult {
  kind: "request" | "cli";
  outcome: TestOutcome;
  /** Listed in this reply. */
  models: number;
  /** The reply said there are more than it listed. */
  more: boolean;
  reason: string | null;
  from: "tervin" | "login_shell" | null;
  /** RFC 3339, when the reply arrived. */
  checked_at: string;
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
  /**
   * The efforts this *model* accepts, where the runtime names them per model.
   *
   * Absent or empty means {@link LaunchOptions.efforts} still applies; it is never a
   * claim that the model has no efforts. Codex is why this exists: its catalogue
   * publishes a different set of reasoning levels for each model, so no one list can
   * describe the runtime. One level only — a choice inside `efforts` carries none.
   */
  efforts?: LaunchChoice[];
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
  /**
   * The adapter's own sentence for an empty `models`, drawn where the picker would be.
   * Null beside a list, and beside a declared refusal, whose reason is the sentence.
   */
  models_absent?: string | null;
  efforts: LaunchChoice[];
  /**
   * Permission modes selectable before a Thread starts.
   *
   * Not the same as the modes a live session reports. Plan mode only means
   * anything at launch: an agent proposes a plan by calling `ExitPlanMode`, and it
   * does that to leave plan mode. A Thread launched in `auto` produces one only if
   * the agent enters plan mode itself.
   */
  modes: LaunchChoice[];
}

/** Mirrors `AcpProfile` in `crates/tervin-app/src/acp_version.rs`. History, never a capability. */
export interface AcpProfile {
  profile_id: string;
  runtime_id: string;
  version: number;
  /** What starts it, quoted as a shell would read it. */
  program: string;
  last_session_at: string | null;
  first_answer_at: string | null;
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
  /**
   * Whether each runtime can be told a model, keyed by runtime id: the adapter's own
   * declaration, never an observation. Here for the reason `tiers` is, so a surface that
   * draws a model can leave it out for a runtime that declared it cannot take one before
   * any probe has run. A runtime the map does not name has declared nothing, which is no
   * refusal.
   */
  model_selection: Record<string, CapabilityLevel>;
  /** The runtimes that speak the Agent Client Protocol. */
  acp_runtimes?: string[];
  /** Each profile of one: the version it is asked for, and what was seen of it. */
  acp?: AcpProfile[];
  /** Whether each runtime can fork a Thread, as {@link model_selection} is. Absent is "not known". */
  forks?: Record<string, CapabilityLevel>;
  /** Whether each runtime takes a picture with a prompt, as {@link model_selection} is. Absent is "not known". */
  image_input?: Record<string, CapabilityLevel>;
  /**
   * The program names the host knows as agents, for telling a saved pane that can start one
   * (#434). Absent is "not known", never "none".
   */
  agent_programs?: string[];
  /** Mirrors `commands::RoutingInUse`. Absent is "not known", never "no rules". */
  routing?: RoutingInUse;
  /** Resolved paths, because they differ by platform. Never hard-code them. */
  profiles_path: string;
  mcp_path: string;
}

/** The routing rules in force, and why the file on disk cannot be them, as one answer. */
export interface RoutingInUse {
  rules: number;
  /** How many of {@link rules} the file switches off. */
  off: number;
  default_runtime: string | null;
  problem: string | null;
}

/**
 * A configuration file changed on disk and was re-read.
 *
 * Arrives on `config://reloaded`. `agents.toml`, `terminals.toml` and `mcp.json` are
 * edited by hand, and until this existed an edit did nothing until the next launch.
 */
export interface ConfigReloaded {
  /** `settings` is `settings.toml`, applied by the host into the rows the window reads (#333). */
  file: "profiles" | "terminals" | "mcp" | "settings";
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
  /** The one window that records in the settings history what a saved `settings.toml` changed. */
  recorder: string | null;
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
  | { readership: "after_trust"; evidence: string }
  | { readership: "ignored"; evidence?: string }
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

/** `agent_runtime::skills::Scope`: under the home, or under the project root. */
export type SkillScope = "user" | "project";

/** One row of `HOST_SKILL_DIRS`: a directory one host is documented to read, and where that was read. */
export interface SkillHostDir {
  runtime_id: string;
  host: string;
  scope: SkillScope;
  dir: string;
  source: string;
  read: string;
}

export interface Skill {
  name: string;
  description: string;
  folder: string;
  scope: SkillScope;
  dir: string;
  /** The runtimes whose rows cover `dir`. */
  read_by: string[];
  files: { path: string; bytes: number }[];
  /** Counted; Tervin runs none of them. */
  script_count: number;
  frontmatter: string;
  digest: string;
}

export interface SkillProblem {
  path: string;
  scope: SkillScope;
  reason: string;
}

/** `DirState`, flattened beside the directory: every state the host can send. */
export type SkillSearched = { scope: SkillScope; dir: string } & (
  | { state: "absent" }
  | { state: "read" }
  | { state: "partial" }
  | { state: "unreadable"; detail: string }
  | { state: "inside_project" }
);

export interface DiscoveredSkills {
  skills: Skill[];
  problems: SkillProblem[];
  searched: SkillSearched[];
  project_digest: string;
  project_whole: boolean;
}

export interface SkillsView {
  discovered: DiscoveredSkills;
  hosts: SkillHostDir[];
  project_root: string;
  /** The project as `ShellEnvironment.project_key` names it. */
  project_key: string;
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
  /** The input the hook answered to run in place of the call's own (#824). */
  updated_input?: Record<string, unknown>;
}

/** One event Tervin's own hook is registered on, and whether a valid call for it arrived. */
export interface TervinHookEvent {
  event: string;
  fired: boolean;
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
   * Each event Tervin's own hook is registered on for this session, and whether a valid
   * payload for it has reached Tervin. The panel's "fired" is this flag and nothing else:
   * a `HookRun` from a Tervin hook that answered with silence carries no marker. Absent
   * from a host built before it was sent.
   */
  tervin_hook_events?: TervinHookEvent[];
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
  /** The protocol version this session's handshake settled on, as observed. */
  protocol?: ProtocolSeen | null;
  /**
   * The plugins the runtime says it loaded, by name. Shown as a list and never judged:
   * every Claude Code session names its built-ins here, so what a sentence may say about
   * one waits on the owner. Absent from a host built before it was read.
   */
  plugins?: string[];
  /** The skills the runtime says it found, by name (spec 038 T014): found, not used. */
  skills?: string[];
  /** Muse: whether Tervin started it with `--trust-workspace`. Null where nothing asks. */
  workspace_trusted?: boolean | null;
}

/** Mirrors `agent_runtime::ProtocolSeen`. */
export interface ProtocolSeen {
  family: "acp";
  requested: string | null;
  negotiated: string | null;
  first_answer_at?: string | null;
  last_session_at: string;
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
  /** Set by the window when the host could not store it, so this copy is the only one. */
  unstored?: true;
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
  /** Where Tervin put this Thread, as `thread_start` answered it. */
  placement: ThreadPlacement;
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
  /** What the board calls this project. Sent back with a new Task (`taskCreate`). */
  project_key: string;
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

/** `clipboard://read-asked`: a program asks to read the clipboard. The text stays in the host (#1025). */
export interface ClipboardReadAsked {
  id: number;
  paneId: string;
  host: string;
  /** Null where the host may not ask yet, and the person may let it. */
  bytes: number | null;
}

/** `clipboard://read-refused`: nothing was handed over, and why. `Refusal` in `clipboard_read.rs`. */
export interface ClipboardReadRefusal {
  paneId: string;
  host: string;
  reason:
    | "not-in-front"
    | "no-place-to-ask"
    | "unknown-host"
    | "no-command"
    | "bad-request"
    | "no-text"
    | "too-large"
    | "timed-out"
    | "program-gone"
    | "clipboard-changed";
}

/** Answer question `id`. A yes that hands nothing over fails, and says why. */
export const clipboardReadAnswer = (id: number, allow: boolean) =>
  invoke<void>("clipboard_read_answer", { id, allow });

/** The kind of environment a command line handed a pane to — `NestedKind` in Rust. */
export type NestedKind = "ssh" | "mosh" | "container" | "cluster" | "subshell" | "elevated";

/**
 * `pane://integration` — what a pane can currently see of the shell at its prompt.
 *
 * Named by the pane id `pty_spawn` returned rather than the one the store keys panes
 * by, so this is filtered inside `TerminalPane` like `pane://cwd`.
 *
 * Four states and only one of them is a conclusion. `reporting` follows an OSC 133
 * mark that actually arrived — the builder starts in that state and never announces
 * it, so every one of these is evidence. `entered` is a hypothesis about a command
 * line, and nothing has come back from inside it yet. `unreported`
 * is the confirmation — bytes came back from inside that command with no mark attached,
 * so nothing in the pane is marking command boundaries any more.
 *
 * `partial` is the fourth and it is about this pane's own shell rather than about
 * somewhere else: the marks are still arriving and not all of them are. `missing` says
 * which half went, because the two cost different things — see `MissingMark`.
 *
 * `unsigned` and `secret_printed` are about marks that do arrive and are not believed; see
 * [`PaneUnbelievedEvent`].
 *
 * `target` is the token a person typed and `configuredTarget` is what `~/.ssh/config`
 * says that token means. Neither is an observation of a machine, which is why neither
 * is ever called `host`: that name belongs to OSC 7, from a shell that is running.
 */
export type PaneIntegrationEvent =
  | { paneId: string; state: "reporting"; host: string }
  | PaneUnbelievedEvent
  | PanePartialEvent
  | PaneNestedEvent;

/**
 * Which of the shell's own marks this pane was observed to stop sending.
 *
 * An observation about the byte stream and never a reading of a configuration file,
 * which is what lets it cover causes nobody predicted — and why neither arm can name
 * a program. Tervin saw a mark go missing; it did not see what removed it.
 *
 * - `prompt_end` — a command started with no `133;B` behind it. Blocks still form;
 *   what is lost is everything keyed to where on screen the prompt ended.
 * - `command_boundary` — a prompt was drawn, output followed, and the next prompt
 *   mark arrived with neither an end mark nor a command mark in between. Nothing is
 *   being recorded.
 */
export type MissingMark = "prompt_end" | "command_boundary";

/** The state that describes this pane's own shell going half-quiet. */
export interface PanePartialEvent {
  paneId: string;
  state: "partial";
  missing: MissingMark;
  /** Whatever OSC 7 last said, on the same terms as `reporting`'s. */
  host: string;
}

/**
 * The two states in which prompt marks arrive and Tervin records nothing from them (#161).
 *
 * - `unsigned`: whole prompts are marked and no mark carries this pane's signature, so any
 *   program could have printed them. A shell on another host, or one started inside this one.
 * - `secret_printed`: this pane's shell printed the secret it signs with.
 */
export interface PaneUnbelievedEvent {
  paneId: string;
  state: "unsigned" | "secret_printed";
}

/** The states that describe a command line, carrying what it named. */
export interface PaneNestedEvent {
  paneId: string;
  /** `set_up`: the shell inside was sent the line that makes it report, and does (#994). */
  state: "entered" | "unreported" | "set_up";
  kind: NestedKind;
  /** The host, container, image or user the command line named, as typed. */
  target: string | null;
  /** What the user's own SSH config expands `target` to, for an alias it names. */
  configuredTarget: string | null;
  /** The shell the far side will run, when the command line named one. */
  shell: string | null;
  /** The command line that took the prompt elsewhere, as the shell reported it. */
  command: string;
  /** Whether {@link farShellOffer} may be asked about this shell. */
  canSetUp: boolean;
}

/** One label in a pane's header, and what it was taken from (#1010). */
export interface Seen {
  text: string;
  from: string;
}

/** What a pane's own shell said its programs run in. Null is "nothing to say", never "there is none". */
export interface PaneRunsIn {
  python: Seen | null;
  node: Seen | null;
  kube: Seen | null;
}

/** Ask that of one pane. The host opens a kubeconfig only where `kube` is true. */
export const paneRunsIn = (paneId: string, kube: boolean) =>
  invoke<PaneRunsIn>("pane_runs_in", { paneId, kube });

/** The line that sets up the shell inside a pane's own, whole, for the person to read (#994). */
export interface FarShellOffer {
  line: string;
  /** The command that led to that shell, and the shell it names if it names one. */
  command: string;
  shell: string | null;
  waitSeconds: number;
}

/** Make the line for the shell inside this pane's own. Rejects where no prompt is seen waiting. */
export const farShellOffer = (paneId: string) => invoke<FarShellOffer>("far_shell_offer", { paneId });

/** Send the line that was shown, which the host compares, and wait for the shell to answer it. */
export const farShellSetUp = (paneId: string, line: string) =>
  invoke<void>("far_shell_set_up", { paneId, line });

/** What a shell that was set up offers for the line at its prompt (#1033). That machine's text. */
export interface FarShellOffers {
  /** The line as far as the cursor, as that shell has it. */
  line: string;
  /** Whole words, each going on from the line's last one. */
  names: string[];
  /** There were more than the host reads. */
  cut: boolean;
}

/** Ask it. Rejects where its prompt does not have the keys, or it did not answer. */
export const farShellComplete = (paneId: string) => invoke<FarShellOffers>("far_shell_complete", { paneId });

/** Type the rest of a word it offered, with no Return. Rejects where the line changed since. */
export const farShellFill = (paneId: string, rest: string) =>
  invoke<void>("far_shell_fill", { paneId, rest });

/** Everything one press of Copy does with a picture pasted into a pane that `ssh` took to a host (#979). */
export interface PictureSheet {
  alias: string;
  resolved: string;
  hostKeys: string[];
  path: string;
  bytes: number;
  sha256: string;
  commandLine: string;
  crosses: string[];
}

/** A PNG or JPEG the last drop on this window carried, in base64. Rejects for any other path. */
export const droppedImage = (path: string) => invoke<{ media_type: string; data: string }>("dropped_image", { path });

/** Make a pasted picture a file on this Mac, or say what copying it to the pane's host would do. */
export const paneImageOffer = (paneId: string, data: string) =>
  invoke<{ kind: "here"; path: string; unseen: boolean } | { kind: "host"; sheet: PictureSheet }>("pane_image_offer", {
    paneId,
    data,
  });

/** Copy the picture as the sheet said, which the host composes again. False where the pane has left that host since. */
export const paneImageCopy = (paneId: string, sheet: PictureSheet, data: string) =>
  invoke<boolean>("pane_image_copy", { paneId, sheet, data });

export interface SpawnRequest {
  /** A {@link VariableSet} to start it with, by id. */
  variable_set?: string;
  cwd?: string | null;
  /** Where a shell starts instead when `cwd` has gone; absent, it is left to land in `$HOME`. */
  fallback_cwd?: string | null;
  cols: number;
  rows: number;
  program?: string | null;
  args?: string[];
  env?: [string, string][];
  thread_id?: string | null;
  /** The place `tervin ctl split-pane` holds for this pane; see {@link CtlWindowAct.split}. */
  split_token?: string | null;
  /** Measure emoji and joined characters by grapheme cluster; see `lib/graphemes`. */
  graphemes?: boolean;
}

export interface SpawnResponse {
  pane_id: string;
  shell: string | null;
  /** Whether the shell hook will load in this pane. */
  integration_installed: boolean;
  /**
   * Why it did not, when it did not.
   *
   * A shell Tervin launched and could not inject into, or a pane opened to run a command:
   * `ssh`, tmux, an agent CLI. No Block forms in either, because only a shell Tervin gave
   * the pane's secret to can sign a mark (#161).
   */
  integration_note: string | null;
  /** The shell was started in `fallback_cwd`, because `cwd` was not there. */
  fell_back?: boolean;
}

/**
 * Which prompt marks in the output that comes next the pane's own shell signed, as they are
 * written after `133;`. Sent before those bytes and only when there are any.
 */
interface SignedMarks {
  kind: "marks";
  marks: string[];
}

/**
 * Terminal bytes, with the OSC 133 payloads in them that count (#161).
 *
 * The host checks the signatures and this window cannot, so a mark that is not named here is
 * output, whatever it looks like.
 *
 * `parsed` is to be called once these bytes are, or are never going to be: until then the host
 * counts them as waiting, and has the program wait where that is too many (#1073).
 */
export type OnOutput = (bytes: Uint8Array, signedMarks?: string[], parsed?: () => void) => void;

/** The last byte this window gets of a pane, unless the pane comes back: it is moving (#980). */
interface Held {
  kind: "held";
  /** Which move: one said for a move that is over can be read during the next. */
  move: number;
}

/** The pane's program waits for this window, and the host asks what it has parsed. */
interface Waiting {
  kind: "waiting";
}

export type OutputChannel = Channel<ArrayBuffer | number[] | SignedMarks | ReplayBoundary | Held | Waiting>;

/** One pane's output, told apart from the statements about it by shape: bytes are bytes. */
export function outputChannel(
  onOutput: OnOutput,
  onReplayed?: (boundary: ReplayBoundary) => void,
  onHeld?: (move: number) => void,
): OutputChannel {
  const channel: OutputChannel = new Channel();
  const read = outputRead((total) => invoke<void>("pty_output_read", { channel: channel.id, total }));
  let signed: string[] | undefined;
  channel.onmessage = (message) => {
    if (message instanceof ArrayBuffer || Array.isArray(message)) {
      const marks = signed;
      signed = undefined;
      const bytes = message instanceof ArrayBuffer ? new Uint8Array(message) : Uint8Array.from(message);
      const size = bytes.length;
      onOutput(bytes, marks, () => read.parse(size));
    } else if (message.kind === "marks") {
      signed = message.marks;
    } else if (message.kind === "held") {
      onHeld?.(message.move);
    } else if (message.kind === "waiting") {
      read.say();
    } else {
      onReplayed?.(message);
    }
  };
  return channel;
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
  onOutput: OnOutput,
  onHeld?: (move: number) => void,
): Promise<SpawnResponse> {
  return invoke<SpawnResponse>("pty_spawn", {
    request,
    onOutput: outputChannel(onOutput, undefined, onHeld),
  });
}

/**
 * Where one pane sits, for a program's banner. Mirrors `macos::notify::program::Place`.
 *
 * No title: a pane's and a tab's can both be the program's own words.
 */
export interface PanePlace {
  /** The host's id for the pane's session. */
  paneId: string;
  tab: number;
  pane: number;
  /** Where it is in words, for a pane `tab` and `pane` do not place: floating, docked, in a space. */
  at?: string;
  sshProfile?: string;
  /** The person muted this pane's tab (#1011). */
  muted?: boolean;
}

/** Every pane's place, replacing what the host last had. */
export const panePlacesSet = (places: PanePlace[]) => invoke<void>("pane_places", { places });

/** One notice given since Tervin opened, in its own words. Mirrors `past_notices::Past`. */
export interface PastNotice {
  id: number;
  kind: "approval" | "password" | "threadEnd" | "longCommand" | "program";
  title: string;
  body: string;
  at: string;
  /** Its tab or project was muted, so macOS was given nothing. */
  muted: boolean;
}

/** Newest first. In the host's memory only, so it is empty at each launch. */
export const noticesPast = () => invoke<PastNotice[]>("notices_past");

/** Go to what a past notice was about. The host has moved to a pane; a Thread is this window's to open. */
export const noticeOpen = (id: number) =>
  invoke<{ to: "pane" | "gone" | "nowhere" } | { to: "thread"; id: string }>("notice_open", { id });

/** The projects whose notices macOS is not given. Kept on this Mac, never in the project. */
export interface NoticeMutes {
  open: string;
  openMuted: boolean;
  muted: string[];
}

export const noticeMutes = () => invoke<NoticeMutes>("notice_mutes");
/** Mutes the open project. Refused where `project`, the one that was drawn, is not the open one any more. */
export const noticeProjectMute = (project: string) => invoke<NoticeMutes>("notice_project_mute", { project });
export const noticeProjectUnmute = (project: string) =>
  invoke<NoticeMutes>("notice_project_unmute", { project });
/** The host's ids of the panes that are in a muted project. */
export const noticeMutedPanes = () => invoke<string[]>("notice_muted_panes");
export const NOTICE_MUTES_EVENT = "notice://mutes";
export const NOTICE_LISTED_EVENT = "notice://listed";

/** Which of Tervin's own screens and outside services are on for the project in front (#1070). */
export interface ProjectExtras {
  /** The folder they are kept for, which a change names back. Null where no project is open. */
  project: string | null;
  /** False where what is stored could not be read, so every screen is on and every service off. */
  readable: boolean;
  screens: { id: string; on: boolean }[];
  services: { id: string; on: boolean }[];
}

export const projectExtrasGet = () => invoke<ProjectExtras>("project_extras_get");
/** Something an agent could load here. */
export interface AgentSwitch {
  id: string;
  name: string;
  /** The marketplace a plugin is from. */
  from: string | null;
  /** What is asked for when Tervin starts the agent. */
  on: boolean;
  /** Why it has no switch: it is always kept, or a start cannot carry its name. */
  fixed: "kept" | "name" | null;
  /** Whether the last start had it. Null where that is not known. */
  seen: boolean | null;
}

export interface AgentSwitches {
  host: "claude" | "codex" | "tervin";
  kind: "plugin" | "mcp" | "skill";
  rows: AgentSwitch[];
  /** Why the list is not whole. */
  problem: string | null;
}

/** What the agents Tervin starts could have in the project in front. Runs each agent's own list. */
export const projectExtrasAgents = () => invoke<AgentSwitches[]>("project_extras_agents");
/** Refused where `project`, the folder that was drawn, is not the one in front any more. */
export const projectExtrasSet = (project: string, extra: string, on: boolean) =>
  invoke<ProjectExtras>("project_extras_set", { project, extra, on });
export const PROJECT_EXTRAS_EVENT = "project://extras";

/** The sound a notice makes. Mirrors `notice_sound::SoundRow`. */
export interface NoticeSound {
  /** `default` is macOS's own notification sound, `own` the copy of the person's file. */
  name: string;
  /** 10 to 100. Not used for `default`, whose volume Tervin cannot set. */
  volume: number;
  system: string[];
  own: boolean;
  /** Why the chosen one cannot be played, and what is heard in its place. */
  problem: string | null;
}

export const noticeSound = () => invoke<NoticeSound>("notice_sound");
/** Changes only what is named. */
export const noticeSoundSave = (change: { name?: string; volume?: number }) =>
  invoke<NoticeSound>("notice_sound_save", change);
/** The host opens the dialog and copies the file; no path crosses. */
export const noticeSoundChoose = () => invoke<NoticeSound>("notice_sound_choose");
export const noticeSoundPlay = () => invoke<void>("notice_sound_play");
/** Dictation (#1037), `dictation.rs`. The window names the session, and `dictation://said` answers it. */
export type DictationSaid = { session: string } & (
  | { kind: "heard"; text: string }
  | { kind: "closed" }
  | { kind: "ended"; why: DictationWhy; text: string | null }
);
export type DictationWhy =
  | { kind: "done" | "limit" | "password" | "paneGone" | "window" | "microphone" }
  | { kind: "failed"; reason: string };
export interface DictationLanguage {
  tag: string;
  onThisMac: boolean;
}
/** Asks macOS's own questions, and answers with the language it will listen for. Nothing is open yet. */
export const dictationStart = (session: string, paneId: string | null, language: string) =>
  invoke<string>("dictation_start", { session, paneId, language });
export const dictationOpen = (session: string) => invoke<void>("dictation_open", { session });
/** Answers whether the host still had that session. */
export const dictationStop = (session: string, keep: boolean) => invoke<boolean>("dictation_stop", { session, keep });
/** Types `text` at the pane's prompt with no Return, or is refused where it is not at one. */
export const dictationType = (paneId: string, text: string) => invoke<void>("dictation_type", { paneId, text });

export type CommandLineNever = "tmux" | "other_shell" | "key_taken";
export type CommandLineRefused =
  | "control"
  | "lines"
  | "line_breaks"
  | "too_long"
  | "not_now"
  | "not_emptied"
  | "changed";
export type CommandLineAnswer =
  | { said: "ready" | "not_now" | "ran" | "unknown" }
  | { said: "never"; why: CommandLineNever }
  | { said: "refused"; why: CommandLineRefused };
/**
 * Whether the pane's shell could take a line now, with `text` null; with text, have it run exactly
 * that, once. `unknown` is "it may have run", and nothing sends it again.
 */
export const commandLine = (paneId: string, text: string | null) =>
  invoke<CommandLineAnswer>("command_line", { paneId, text });
export const dictationLanguages = () => invoke<DictationLanguage[]>("dictation_languages");

export const NOTICE_SOUND_FALLBACK_EVENT = "notice://sound-fallback";

/** The backend id of the pane this window's keyboard is in, or null for none (#1006). */
export const paneLookedAt = (paneId: string | null) => invoke<void>("pane_looked_at", { paneId });

/** `pane://agent-paused`: Tervin paused the idle agent in a pane, or let it go on. */
export interface PaneAgentPausedEvent {
  paneId: string;
  paused: boolean;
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
  /** Bytes the daemon replayed, all delivered before this arrived. */
  bytes: number;
  /**
   * Why the replay is less than everything the pane wrote, if it is.
   *
   * The daemon's own sentence, shown as it was written. `null` is a claim — the
   * daemon left nothing out — and the UI has nothing of its own to add either way.
   */
  missing: string | null;
  /** Whether the replay ended on the alternate screen. Not who is drawing it, or whether anyone is. */
  alternate_screen: boolean;
  /** The columns and rows the replay was laid out for. */
  size: [number, number];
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
  /**
   * Whether the pane is reading input it does not echo.
   *
   * Here as well as in `pane://secure-input`, because an event and this answer arrive in
   * either order and the pane is written to on the strength of this one.
   */
  secure_input: boolean;
}

/**
 * Take over a pane a previous Tervin process opened.
 *
 * `size` is the grid this window draws the pane at. The daemon resizes the pane to it
 * and sends a screen laid out for it, so it has to be the terminal's own at the time.
 *
 * `onOutput` receives the pane as the daemon has it, then the boundary, then whatever the
 * pane says next — one channel, in that order.
 *
 * Rejects when there is nothing to attach to — no daemon, or a pane it never had —
 * and the message is the supervisor's own reason.
 */
export async function ptyAttach(
  paneId: string,
  cwd: string | null,
  size: { cols: number; rows: number },
  onOutput: OnOutput,
  onReplayed: (boundary: ReplayBoundary) => void,
  onHeld?: (move: number) => void,
): Promise<AttachResponse> {
  return invoke<AttachResponse>("pty_attach", {
    paneId,
    cwd,
    size: [size.cols, size.rows],
    onOutput: outputChannel(onOutput, onReplayed, onHeld),
  });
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

/**
 * What OSC 7501 said — the Program Status Protocol, `ProgramStatus` in Rust.
 *
 * The program's own claim about itself. Any process can print it, including one on a
 * remote host, and Tervin cannot check it, so nothing drawn from this may read as
 * Tervin's word. One member per state revision 0.4 of the protocol defines.
 */
export type ProgramStatus =
  | { state: "idle" }
  | { state: "working" }
  | { state: "done" }
  | { state: "blocked" }
  | { state: "error" };

/**
 * What a chunk of output did to a pane's program status, `ProgramStatusChange` in Rust.
 *
 * `prompt_started` is not a report: a shell prompt began after the last one, which is
 * where the protocol ends the claim of a program that was killed before it could say so.
 */
export type ProgramStatusChange =
  | { change: "reported"; status: ProgramStatus }
  | { change: "withdrawn" }
  | { change: "prompt_started" };

/**
 * `pane://program-status` — a program in this pane stating its own status.
 *
 * Named by the backend's pane id and live output only, as `pane://progress` is.
 */
export interface PaneProgramStatusEvent {
  paneId: string;
  change: ProgramStatusChange;
}

/**
 * `origin` is the dispatch these bytes are, from {@link EvaluationResult.origin}, and
 * `triggerMatch` the match that asked for them, from {@link TriggerFired.match}.
 */
export const ptyWrite = (
  paneId: string,
  data: Uint8Array,
  origin: number | null = null,
  triggerMatch: number | null = null,
) => invoke<void>("pty_write", { paneId, data: Array.from(data), origin, triggerMatch });

/**
 * The write that carried dispatch `origin` ran as another command (#666), so the host files the
 * Block that would have been its without the dispatch's name or approval.
 */
export const ptyWriteNotRun = (origin: number) => invoke<void>("pty_write_not_run", { origin });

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

/**
 * The line a mistyped command was probably meant to be (#973), or null: nothing was close, two
 * names were, or the command ran on another machine. Worked out on this one; nothing is sent.
 */
export const commandCorrection = (blockId: string) => invoke<string | null>("command_correction", { blockId });

/** A page of a Block's stored output, its escape sequences on (`block_output_page`). */
export interface OutputPage {
  /** The byte the page starts at, which is the next call's `before`; 0 at the beginning. */
  start: number;
  /** Lines of output above the page. */
  linesAbove: number;
  bytes: Uint8Array;
  /** Only the pane it ran in can draw this output, and `bytes` is empty (`OutputPage::pane_only`). */
  paneOnly: boolean;
}

/** The page ending at byte `before`, or the last one. Raw bytes: three `u64`s, then the page. */
export async function blockOutputPage(blockId: string, before: number | null): Promise<OutputPage> {
  const answer = await invoke<ArrayBuffer | number[]>("block_output_page", { blockId, before });
  const wire = answer instanceof ArrayBuffer ? new Uint8Array(answer) : Uint8Array.from(answer);
  const head = new DataView(wire.buffer, 0, 24);
  return {
    start: Number(head.getBigUint64(0, true)),
    linesAbove: Number(head.getBigUint64(8, true)),
    paneOnly: head.getBigUint64(16, true) !== 0n,
    bytes: wire.subarray(24),
  };
}

/** Write one Block's command and whole output to a file. The host composes the text from the id. */
export const blockExport = (blockId: string, destination: string) =>
  invoke<Export>("block_export", { blockId, destination });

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

/** Only a stored reply can establish that a connector worked. */
export interface IntegrationTest {
  at: string;
  words: string;
  ok: boolean;
}

/** Settings needs the variable's name and presence. Its value stays with the host. */
export interface IntegrationRow {
  kind: string;
  display: string;
  /** One of the seven outside trackers, which are drawn under Board sync. */
  tracker: boolean;
  /** The host the person named, `""` while there is none; `null` where the host is fixed. */
  host: string | null;
  host_example: string | null;
  hosts: string[];
  sends: string[];
  variable: string;
  variable_words: string;
  variable_set: boolean;
  last_test: IntegrationTest | null;
  connected: boolean;
  note: string;
  proxy: string | null;
}

/** A failed post belongs in the log alongside successful deliveries. */
export interface Delivery {
  id: number;
  event: string;
  channel: string;
  destination_host: string;
  posted_at: string;
  outcome: string;
  ok: boolean;
  thread_id: string | null;
  task_id: string | null;
}

/** Sending command text requires a separate choice from sending the event. */
export interface SlackCells {
  approval: boolean;
  runFailed: boolean;
  gateRefused: boolean;
  threadEnd: boolean;
  longCommand: boolean;
  includeCommand: boolean;
}

/** When macOS notices wait: times of day as a clock shows them, over midnight or not. */
export interface QuietHours {
  on: boolean;
  from: string;
  to: string;
}

/**
 * Which system notifications Tervin posts, and how.
 *
 * Three switches rather than one, and the split is the point. The single "notifications
 * off" people reach for would take the approval banner with it — the one notification
 * that is a question rather than a report. An agent blocked on a permission nobody saw
 * sits there, and under Claude Code it is worse: the `PreToolUse` hook gives up after
 * five seconds and the tool runs anyway. Silencing a finished build and silencing a
 * question about a command about to run are not the same request.
 */
export interface NotificationPrefs {
  /** A command that ran `longCommandSecs` or longer finishing while you were somewhere else. */
  longCommand: boolean;
  /** How long a command must run before it is worth a notice, on Slack too (#976). */
  longCommandSecs: number;
  /** An agent asking for permission. */
  approval: boolean;
  /** A Thread reaching a state it will not leave. */
  threadEnd: boolean;
  /**
   * A program in a pane asking to notify you (OSC 9, 99, 777). Off until turned on; the
   * notice rail shows every one either way.
   */
  program: boolean;
  /** A command asking for a password in a pane you are away from. */
  password: boolean;
  /** Which kinds make a sound. All off until switched on. */
  sounds: Record<"approval" | "password" | "threadEnd" | "longCommand" | "program", boolean>;
  /** The Dock icon bounces once with a notice. */
  dockBounce: boolean;
  quietHours: QuietHours;
  /**
   * The Slack column (spec 015). Optional here only because a row stored before it existed
   * has none; the host always sends it, every cell off until switched on.
   */
  slack?: SlackCells;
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
 * have — the honesty rule pointed at a preference instead of at a capability. It says
 * nothing about Slack, whose cells are posted by Tervin itself.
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
  | { kind: "external"; tool: string }
  /** A `.tervin/sidecars.toml` program Tervin started, named by the nonce it was handed (spec 041). */
  | { kind: "sidecar"; name: string }
  /** The program of an extension the person installed, by the extension's id (spec 058). */
  | { kind: "extension"; id: string }
  /** Run in a pane opened for a Thread, and matched to no dispatch (#307). Names nobody. */
  | { kind: "unresolved" }
  /** A kind this build cannot read (#304). Never drawn as a known actor. */
  | { kind: "unreadable" };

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
  | "ungated"
  /** A stored word this build cannot read (#195). Never drawn as a known gate. */
  | "unreadable";

/** How a run ended. `unobserved` is not a failure: nothing was seen to fail. */
export type LedgerOutcome = "ok" | "failed" | "interrupted" | "unobserved" | "refused" | "unreadable";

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
  /**
   * The board Task this run was caused by, and the Spec that Task was launched under.
   *
   * Both are inside the hash chain, per spec 8.3, and both are null on every row written
   * before phase 3 and on every row a person's own command writes. They are declared here
   * because the window is inside the trust boundary and reads the row as the struct sends
   * it; a reader outside the process is served by `disclosure::run_row`, which withholds
   * both on purpose and says why.
   */
  task_id: string | null;
  spec_hash: string | null;
  /**
   * The Role a Task launch ran under, by id and by the name it had then (spec 005). Inside the
   * chain as the two above, null on every row written before spec 005 and on every row with no
   * Role behind it, and withheld by `disclosure::run_row` for the same reason.
   */
  role_id: string | null;
  role_name: string | null;
  /** Position in the chain, from 1. */
  seq: number;
  prev_hash: string;
  hash: string;
}

/** A bounded ledger page, newest first; the cursor is the last row's sequence. */
export interface RunFilter {
  task_id?: string | null;
  spec_hash?: string | null;
  limit: number;
  cursor?: string | null;
}

/** The stored Block, without BlockSummary's flattened presentation fields. */
export type TraceBlock = Pick<Block,
  | "id" | "pane_id" | "thread_id" | "command" | "cwd" | "host" | "shell" | "project"
  | "started_at" | "ended_at" | "duration_ms" | "exit_code" | "status" | "output"
  | "git" | "tags" | "note" | "bookmarked"
> & {
  session_id: string;
  artifacts: string[];
  parsed: Omit<Block["parsed"], "paths"> & {
    paths: { path: string; line: number | null; column: number | null; exists: boolean }[];
  };
};

/** Read-only assembly: one sealed Run, its named Block and its Thread's events. */
export interface Trace {
  run: SealedRun;
  block: TraceBlock | null;
  events: TervinEvent[];
  /** Orbit's own timeline is outside the seal and absent on older traces. */
  reported?: OrbitTimelineLine[] | null;
  /** What a sidecar's own Run kept on a Task's board, dropped ones too; outside the seal (#829). */
  findings?: KeptFinding[];
  /** What another hook did to the Run's command, from the audit log; outside the seal (#824). */
  rewritten?: string;
  event_rows_read: number;
  event_limit: number;
  event_limit_reached: boolean;
  thread_present: boolean;
  /**
   * Present only when the Block ran `scripts/warden.mjs` (spec 019 US3): the steps the script
   * wrote into `run.json`, or `run: null` with the path it was looked for at.
   */
  warden: {
    looked_at: string;
    run: {
      endpoint_sentence: string | null;
      steps: {
        name: string;
        argv: string[] | null;
        exit: number | null;
        last_line: string;
        duration_ms: number | null;
        refused_because: string | null;
      }[];
    } | null;
  } | null;
}

export const runList = (filter: RunFilter) => invoke<SealedRun[]>("run_list", { filter });
export const runTrace = (id: string) => invoke<Trace>("run_trace", { id });
export const runTraceMarkdown = (id: string) => invoke<string>("run_trace_markdown", { id });
/** The same trace as an unsigned in-toto v1 Statement (spec 023 US4); copied, never sent. */
export const runTraceStatement = (id: string) => invoke<string>("run_trace_statement", { id });

/**
 * What a verification pass found.
 *
 * `broken` names **one** row — the first that does not agree. Every row after a break
 * fails too, because that is what a chain does, so a list would report one edit as
 * hundreds of problems and bury the only one anybody can act on.
 */
export type LedgerVerification =
  /**
   * `head` is the last row walked, null for an empty ledger. Since #155 it is also the end
   * the ledger recorded; rows cut together with that record still cannot be told apart.
   */
  | { result: "intact"; checked: number; head?: { seq: number; hash: string } | null }
  | { result: "broken"; checked: number; at_seq: number; run_id: string; detail: string }
  /**
   * A row whose seal cannot decide, which is not a row that failed its seal.
   *
   * It carries the byte the canonical form separates fields with, so its bytes can be
   * read as more than one set of fields and a matching hash proves nothing about it.
   * Drawn apart from `broken` because "somebody changed this row" is a claim nothing
   * here observed.
   */
  | {
      result: "unsealable";
      checked: number;
      at_seq: number;
      run_id: string;
      field: string;
      detail: string;
    }
  /**
   * A row whose gate, outcome or actor kind this build cannot read (#195, #304). Neither
   * intact nor broken: the seal is over a word this build does not hold.
   */
  | {
      result: "unreadable";
      checked: number;
      at_seq: number;
      run_id: string;
      field: string;
      detail: string;
    }
  /**
   * Every row present verifies, and the last of them is not the end the ledger recorded
   * beside its rows (#155). A disagreement, not a cause: a cut at the tail and a rewritten
   * record of the end read the same.
   */
  | {
      result: "end_mismatch";
      checked: number;
      recorded_seq: number | null;
      last_seq: number | null;
      detail: string;
    };

/** A ledger row, with who refused it and why where the audit log says. The seal covers neither. */
export interface LedgerRow extends SealedRun {
  refusal?: { by: string; detail: string };
  /** What another hook did to the command, where one answered on it (#824). */
  rewritten?: string;
}

export const ledgerRecent = (limit?: number) =>
  invoke<LedgerRow[]>("ledger_recent", { limit });

/**
 * Walk the whole ledger and check its seals.
 *
 * **Tamper-evident, not signed.** Nothing built on this may call the result a signature
 * or describe the ledger as proof against a determined local attacker: anything that can
 * write the database can recompute the whole chain. What an intact result means is that
 * every row present agrees with the one before it, so an edit inside the chain by something
 * that did not recompute it is named. Rows removed from the end are named against the end
 * the ledger recorded, a record that anything able to write the file can rewrite too.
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
  get enforced_allow() { return t("api.allowedByAGate"); },
  get enforced_deny() { return t("api.refusedByAGate"); },
  get enforced_unanswered() { return t("api.heldAndNobodyAnswered"); },
  get observed() { return t("api.observedNotGated"); },
  get ungated() { return t("api.nothingAsked"); },
  get unreadable() { return t("api.aGateThisBuildCannot"); },
};

export const OUTCOME_LABEL: Record<LedgerOutcome, string> = {
  get ok() { return t("api.succeeded"); },
  get failed() { return t("api.failed"); },
  get interrupted() { return t("api.interrupted"); },
  get unobserved() { return t("api.endedUnobserved"); },
  get refused() { return t("api.neverRan"); },
  get unreadable() { return t("api.anEndingThisBuildCannot"); },
};

/** A row's ending in words. `ok` with no exit status is a runtime's report, not a success seen. */
export function outcomeLabel(run: Pick<SealedRun, "outcome" | "exit_code">): string {
  return run.outcome === "ok" && run.exit_code === null ? t("api.endedNoExitStatus") : OUTCOME_LABEL[run.outcome];
}

export const notificationSettings = () => invoke<NotificationSettings>("notification_settings");

/** `state::NOTIFICATIONS_KEY`: the row {@link SETTING_CHANGED_EVENT} names. */
export const NOTIFICATIONS_KEY = "notifications.enabled";

/** Store what changed, desktop and Slack: the host merges it into the settings as they are now. */
export const notificationSettingsSave = (change: RowChange) =>
  invoke<void>("notification_settings_save", { change });

/** Opening Settings must be able to show the last answer without sending a request. */
export const integrationList = (kind: string | null = null) =>
  invoke<IntegrationRow[]>("integration_list", { kind });

/**
 * The host resolves the variable so its value never has to pass through the window. `host` is
 * for a service reached at a host the person names, and `null` for the rest.
 */
export const integrationSave = (kind: string, variable: string, host: string | null) =>
  invoke<IntegrationRow>("integration_save", { kind, variable, host });

/** Only an explicit test press authorises a request to the connector's host. */
export const integrationTest = (kind: string) => invoke<IntegrationRow>("integration_test", { kind });

/** The log needs the host's record because an enabled switch cannot prove delivery. */
export const notificationList = () => invoke<Delivery[]>("notification_list");

/** Spec 042: the SCF server and the name of the variable its token is in. Never the token. */
export interface ScfSettings {
  url: string | null;
  token_env: string | null;
}

/** One of SCF's reads, as `forge-cli --json` printed it: SCF's rows, whole, with provenance. */
export interface ScfRead {
  /** `scf-cli` or `forge-cli`: the name that ran. */
  cli: string;
  kind: string;
  observed_by: string;
  recorded_at: string;
  rows: Array<Record<string, unknown>>;
}

/** The four reads `forge-cli` has. There is no list of runs. */
export type ScfCommand = "board" | "specs" | "approvals" | "runs";

export const scfSettingsGet = () => invoke<ScfSettings>("scf_settings_get");

/** Saves a URL and a variable's name; the host refuses a token pasted into the name. */
export const scfSettingsSave = (url: string, tokenEnv: string) =>
  invoke<ScfSettings>("scf_settings_save", { url, tokenEnv });

/** One press, one spawn of SCF's command line, one Ledger row. */
export const scfRead = (command: ScfCommand, argument: string | null) =>
  invoke<ScfRead>("scf_read", { command, argument });

/** What SCF takes as an answer, in its own words. */
export type ScfAction = "approve" | "reject" | "request_changes" | "escalate";

/** One SCF approval as it was read: SCF's request and context, whole, and what may be pressed. */
export interface ScfApproval {
  id: string;
  server: string;
  read_at: string;
  approval: Record<string, unknown>;
  context: Record<string, unknown>;
  /** Why SCF would refuse this token's answer, in SCF's words. */
  cannot_decide: string | null;
  /** SCF said neither that this token may answer nor that it may not. */
  decider_unsaid: boolean;
  /** SCF's votes, whole. An older SCF gives none a `counted`. */
  votes: Array<Record<string, unknown>>;
  /** Why the votes could not be read, which is not the same as none. */
  votes_unread: string | null;
  /** Whether a deciding token was held for the read. */
  held: boolean;
  actions: ScfAction[];
  /** Handed back with a press: the host reads again and sends nothing where it differs. */
  digest: string;
}

/** What one press came to. `unseen` is sent with no answer seen: neither of the other two. */
export interface ScfSent {
  state: "recorded" | "refused" | "unseen" | "not_sent";
  words: string;
}

/** Whether the host holds a deciding token, and for which server. Never the token. */
export interface ScfDeciding {
  server: string;
  held: boolean;
  /** Handed back with a paste: the host keeps nothing where the server is another now. */
  digest: string;
}

/** Hold a pasted deciding token in the host's memory. No command gives it back. */
export const scfDecidingHold = (token: string, shown: string) =>
  invoke<ScfDeciding>("scf_deciding_hold", { token, shown });

export const scfDecidingForget = () => invoke<ScfDeciding>("scf_deciding_forget");

export const scfDecidingHeld = () => invoke<ScfDeciding>("scf_deciding_held");

// --------------------------------------------- a secret by a local address (#916)

/** Where one secret goes, in names: never its value. */
export interface SecretAddress {
  name: string;
  host: string;
  address_env: string;
}

/** One secret that is held or was used: `profile`'s for `host`. Never the value, a path or a query. */
export interface SecretAddressState {
  profile: string;
  host: string;
  held: boolean;
  threads: number;
  last: { at: string; thread: string; method: string; outcome: string | null } | null;
}

export const secretAddressState = () => invoke<SecretAddressState[]>("secret_address_state");

/**
 * Put `route` on a profile and hold `value` in the host's memory. No command gives it back. `seen`
 * is the profile as it was drawn, and one that has changed since is refused.
 */
export const secretAddressSet = (seen: AgentProfile, route: SecretAddress, value: string) =>
  invoke<SecretAddressState[]>("secret_address_set", { seen, route, value });

export const secretAddressForget = (profileId: string, host: string) =>
  invoke<SecretAddressState[]>("secret_address_forget", { profileId, host });

export const secretAddressRemove = (profileId: string, host: string) =>
  invoke<SecretAddressState[]>("secret_address_remove", { profileId, host });

// --------------------------------------------- the MCP servers in mcp.json (#1018)

/** What the add form holds: names of variables, and never a value of one. */
export interface McpForm {
  name: string;
  transport: "stdio" | "http" | "sse";
  command: string;
  args: string[];
  env_from: string[];
  url: string;
  token_env: string;
}

export interface McpSignedIn {
  id: string;
  /** The server's address without its query. */
  server: string;
  issuer: string;
  scopes: string[];
  at: string;
  /** It was refused since, and only the person can renew it. */
  again: boolean;
  /** Renewed, and the Keychain did not take it: gone when Tervin closes. */
  unsaved: boolean;
}

export interface McpServerRow {
  name: string;
  /** Handed back with a press on the row, so that it is about what was drawn. */
  rev: string;
  transport: McpForm["transport"];
  at: string;
  disabled: boolean;
  token_env: string | null;
  sign_in: McpSignedIn | null;
}

export interface McpServersView {
  path: string;
  servers: McpServerRow[];
  /** Sign-ins to an address no entry has any more. */
  left: McpSignedIn[];
  problem: string | null;
}

export interface McpSheet {
  ticket: string;
  server: string;
  issuer: string;
  opens: string;
  exchanges: string;
  registers: string | null;
  scopes: string[];
}

export type McpFound =
  | { kind: "answers"; older: boolean; signed_in: boolean }
  | ({ kind: "sign_in" } & McpSheet);

export type McpRevoked = "yes" | "not_offered" | "failed" | "nothing";

export interface McpFilled {
  form: McpForm;
  notes: string[];
}

export interface McpElsewhere {
  name: string;
  source: string;
}

export interface McpChoices {
  published: { title: string; publisher: string; page: string; reaches: string; note: string; form: McpForm }[];
  elsewhere: McpElsewhere[];
}

export interface McpRegistryPage {
  asked: string;
  servers: { name: string; version: string; description: string; page: string | null; ways: McpFilled[] }[];
  more: boolean;
}

export const mcpServers = () => invoke<McpServersView>("mcp_servers");
export const mcpServerAdd = (form: McpForm) => invoke<McpServersView>("mcp_server_add", { form });
export const mcpServerRemove = (name: string, rev: string) =>
  invoke<McpRevoked | null>("mcp_server_remove", { name, rev });
export const mcpServerOlder = (name: string, rev: string) =>
  invoke<McpServersView>("mcp_server_older", { name, rev });
/** Asks the server, and reads its sign-in where it wants one. Opens nothing. */
export const mcpLook = (name: string, rev: string) => invoke<McpFound>("mcp_look", { name, rev });
/** Opens the browser, and answers when the person is back, cancelled or took too long. */
export const mcpSignIn = (ticket: string, clientId: string | null) =>
  invoke<McpServersView>("mcp_sign_in", { ticket, clientId });
export const mcpSignInCancel = () => invoke<void>("mcp_sign_in_cancel");
export const mcpSignOut = (id: string) => invoke<McpRevoked>("mcp_sign_out", { id });
export const mcpChoices = () => invoke<McpChoices>("mcp_choices");
export const mcpChoiceFound = (name: string, source: string) =>
  invoke<McpFilled>("mcp_choice_found", { name, source });
/** One request to the address the person typed. */
export const mcpRegistryRead = (address: string, words: string) =>
  invoke<McpRegistryPage>("mcp_registry_read", { address, words });

/** One press, three or four reads of SCF, one Ledger row. */
export const scfApproval = (id: string) => invoke<ScfApproval>("scf_approval", { id });

/** One person's press: at most one decision sent. `shown` is the digest of the read on screen. */
export const scfDecide = (id: string, action: ScfAction, note: string | null, shown: string) =>
  invoke<ScfSent>("scf_decide", { id, action, note, shown });

/** What Start in SCF would send for one Task, whole but for an SCF task the person may name. */
export interface ScfStartSheet {
  server: string;
  body: {
    objective: string;
    /** Absent where the Task has no text of its own. */
    description?: string;
    acceptance_criteria: Array<{ id: string; text: string }>;
    repo_targets: Array<{ repo: string }>;
  };
  /** What was asked of SCF from this Task before, as the press is checked against. */
  link: ScfLink | null;
  digest: string;
}

/** What SCF was last asked to run for one Task. */
export interface ScfLink {
  server: string;
  /** The one the person named, or the one SCF made where they named none. */
  scf_task_id: string | null;
  /** The last run SCF said it accepted, and null where it has said so of none. */
  run_id: string | null;
  workflow_run_id: string | null;
  at: string;
  /** When a start was sent whose answer was not seen, if none was seen since. */
  unseen_at: string | null;
}

/** Reads this machine only. */
export const scfStartSheet = (taskId: string) =>
  invoke<ScfStartSheet>("scf_start_sheet", { taskId });

/**
 * One person's press: one request, and only of the sheet whose digest is handed back. With no SCF
 * task named, SCF makes one.
 */
export const scfStart = (taskId: string, scfTaskId: string | null, shown: string) =>
  invoke<ScfSent>("scf_start", { taskId, scfTaskId, shown });

/** Tervin as a runner of the saved SCF server (#328), before anything is pressed. */
export interface ScfRunnerState {
  server: string;
  registered: { id: string; observed_by: string; at: string } | null;
  /** The run this window holds a lease of. */
  holding: string | null;
  digest: string;
}

/** One run and the one repository it is on, read before it is leased. */
export interface ScfLeaseSheet {
  server: string;
  run_id: string;
  title: string;
  repo: string;
  status: string;
  summary: string | null;
  digest: string;
}

/** A leased run beside its Task. `lost` is the lease, never the work. */
export interface ScfLease {
  server: string;
  run_id: string;
  repo: string;
  base_branch: string;
  base_commit: string;
  branch: string;
  at: string;
  state: "held" | "sending" | "sent" | "given_back" | "unseen" | "lost";
  words: string;
}

/** What Send to SCF would send: the commits as a diff, and the rest of the body whole. */
export interface ScfResultSheet {
  server: string;
  run_id: string;
  repo: string;
  branch: string;
  base: string;
  head: string | null;
  /** Every commit that would go, newest first, each with its own change. */
  commits: Array<{ id: string; author: string; committer: string; message: string; files: FileDiff[] }>;
  files: FileDiff[];
  /** Files no commit holds, which stop the sending. */
  uncommitted: string[];
  body: {
    status: string;
    summary: string;
    /** Only what Tervin observed: a field it did not see is absent. */
    attestation: { model?: string; tool_calls: string[]; isolation?: string };
  };
  blocked: string | null;
  digest: string;
}

/** Sends nothing. */
export const scfRunnerState = () => invoke<ScfRunnerState>("scf_runner_state");

export const scfRunnerRegister = (shown: string) => invoke<ScfSent>("scf_runner_register", { shown });

/** The runners SCF has for this token's person. `here` is the one this Tervin registered. */
export interface ScfRunnerList {
  server: string;
  runners: Array<{ id: string; name: string; observed_by: string; here: boolean }>;
  digest: string;
}

/** One press, one read of SCF. */
export const scfRunnerList = () => invoke<ScfRunnerList>("scf_runner_list");

/** One person's press: a runner that was listed is removed, which ends a run it holds. */
export const scfRunnerRemove = (runnerId: string, shown: string) =>
  invoke<ScfSent>("scf_runner_remove", { runnerId, shown });

/** Reads one run and its board task. Nothing is leased. */
export const scfLeaseLook = (runId: string) => invoke<ScfLeaseSheet>("scf_lease_look", { runId });

/** One person's press: the run that was shown is leased, and filed as a Task. */
export const scfLeaseTake = (runId: string, shown: string) =>
  invoke<{ sent: ScfSent; task_id: string | null; task_key: string | null }>("scf_lease_take", { runId, shown });

/** Reads this machine only. */
export const scfResultSheet = (taskId: string) => invoke<ScfResultSheet>("scf_result_sheet", { taskId });

/** One person's press: the commits that were shown, once. */
export const scfResultSend = (taskId: string, shown: string) =>
  invoke<ScfSent>("scf_result_send", { taskId, shown });

/** One person's press: the run ends in SCF as failed, with no work sent. */
export const scfLeaseGiveBack = (taskId: string, shown: string) =>
  invoke<ScfSent>("scf_lease_give_back", { taskId, shown });

/** What SCF says of the run now. */
export const scfLeaseAsk = (taskId: string) => invoke<ScfSent>("scf_lease_ask", { taskId });

/** Follow one run's events into a read-only Thread, drawn as SCF's. */
export const scfFollow = (runId: string) => invoke<StoredThread>("scf_follow", { runId });

/** Stop following, by the run's id or the Thread it is drawn in. The run in SCF is not touched. */
export const scfUnfollow = (id: string) => invoke<boolean>("scf_unfollow", { id });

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

/** The bytes of a PNG, JPEG, GIF or WebP in the project, or the host's sentence for why not (#1014). */
export const fsReadPicture = (path: string) => invoke<ArrayBuffer>("fs_read_picture", { path });

/** Page `page` of a PDF, counted from one: the number of pages in four bytes, and then a PNG. */
export const fsPdfPage = (path: string, page: number) => invoke<ArrayBuffer>("fs_pdf_page", { path, page });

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

/**
 * Make an empty file or folder in `dir`, and answer its path. Refused where the name is
 * already taken: none of these three replaces anything, and each refusal is the host's own
 * sentence.
 */
export const fsCreate = (dir: string, name: string, folder: boolean) =>
  invoke<string>("fs_create", { dir, name, folder });

/** Rename an entry in the folder it is in, and answer its new path. */
export const fsRename = (path: string, name: string) =>
  invoke<string>("fs_rename", { path, name });

/** Move an entry to macOS's Trash. Refused where there is none, and never deleted instead. */
export const fsTrash = (path: string) => invoke<void>("fs_trash", { path });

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

/**
 * Who git would put on a commit made here. Mirrors `git_service::Identity`.
 *
 * Both fields are null far more often than they look: a clone on a machine with no global
 * identity has neither, and a directory that is not a repository has neither. Null is
 * therefore drawn as *no name*, never as an empty one: a blank where a person's name goes
 * reads as a person whose name is nothing.
 */
export interface GitIdentity {
  name: string | null;
  email: string | null;
}

/**
 * The identity git would commit with in the open project.
 *
 * One `git config` subprocess per field, so this is read when the project changes rather
 * than on a keystroke, which is the rule {@link gitBranches} states. The host confines `path`
 * to the project the way {@link gitStatus} is confined.
 */
export const gitIdentity = (path?: string) =>
  invoke<GitIdentity>("git_identity", { path: path ?? null });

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

/** `drawn` is the `root` of the status the paths came from, and the host refuses any other. */
export const gitStage = (drawn: string, paths: string[]) => invoke<void>("git_stage", { drawn, paths });

export const gitUnstage = (drawn: string, paths: string[]) => invoke<void>("git_unstage", { drawn, paths });

/**
 * Stage or revert selected hunks, in the same tree the diff was read from. Each is named by
 * its `digest`, and the host refuses with `diff_changed` when the file changed since (#156).
 */
export const gitApplyHunks = (
  path: string,
  mode: DiffMode,
  hunks: string[],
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
  /** The key of the Task on this board whose Thread this is, or null where none is. */
  task_key: string | null;
  /** The Role that Task holds now: its current assignment, not who made the change. */
  role_name: string | null;
  role_colour: string | null;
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

// ------------------------------------------------------------------ Review's git views

/** One checkout of this project, and whose it is. Mirrors `Checkout` in `review_git.rs`. */
export interface Checkout {
  /** The path that names it to the host; null is the project's own checkout. */
  root: string | null;
  task_key: string | null;
  task_id: string | null;
  role_name: string | null;
  thread_id: string | null;
  /** Null where this window does not hold the Thread. */
  runtime_name: string | null;
  /** Whether its session can take another prompt, as observed in this window. */
  live: boolean;
}

/** Mirrors `OverlapReport`. */
export interface OverlapReport {
  /** RFC3339, when git was asked. */
  observed_at: string;
  rows: { path: string; changed_in: Checkout[] }[];
  /** Checkouts git could not be asked about, in git's words. */
  unread: { checkout: Checkout; why: string }[];
}

/** Which files more than one live checkout of this project changed, per git. */
export const overlapReport = () => invoke<OverlapReport>("overlap_report");

/** Mirrors `proofmesh::Reach`: Proofmesh's words about what a change reaches (#340). */
export interface ProofmeshReach {
  base: string;
  head: string;
  snapshot: string | null;
  commit: string | null;
  changed_symbols: number;
  dependents: number;
  neither_count: number;
  neither: {
    name: string; path: string; line: number; relation: string; basis: string;
    on_name: string; on_path: string; on_line: number;
  }[];
  tests: string[];
  tests_incomplete: string[];
  limitations: string[];
  uncommitted: boolean;
}

/** What one checkout's committed change reaches, per Proofmesh; `root` null is the project. */
export const proofmeshReach = (root: string | null) =>
  invoke<ProofmeshReach>("proofmesh_reach", { root });

/** Which `cb` Tervin would ask, or why it has none. Mirrors `circuit_breaker::Found`. */
export interface BreakerFound {
  path: string | null;
  version: string | null;
  problem: string | null;
}

export const circuitBreakerFound = () => invoke<BreakerFound>("circuit_breaker_found");

/**
 * circuit-breaker's session in one checkout (spec 022). Mirrors `circuit_breaker::Reading`.
 * `status` is `cb status --json` as `cb` printed it, so every field in it is `cb`'s.
 */
export type BreakerReading =
  | { kind: "none" }
  | { kind: "unread"; reason: string }
  | {
    kind: "open";
    version: string | null;
    status: BreakerStatus;
    /** What `cb check-stop` answered, in the clause the merge queue draws too. */
    words: string;
    /** The Block Tervin saw run what a record names; a record not here is the agent's word. */
    experiments_seen: Record<string, string>;
    gates_seen: Record<string, string>;
  };

export interface BreakerStatus {
  state: string;
  since?: string;
  treeNow?: string | null;
  hypotheses?: { id: string; claim: string; blames?: string; cites?: string | null; undocumented?: string | null;
    status?: string; verdict?: { verdict: string } | null; acknowledged?: unknown }[];
  experiments?: { id: string; hypothesis?: string | null; command: string; exit: number; classification?: string }[];
  verification?: { diffHash?: string | null;
    gates?: Record<string, { result: string; evidence?: string | null; by?: string }> } | null;
}

/** `project` is the one drawn, refused if another is open; `root` null is that project; `message` is what the Thread there said last. */
export const circuitBreakerSession = (project: string, root: string | null, message: string | null) =>
  invoke<BreakerReading>("circuit_breaker_session", { project, root, message });

/** Mirrors `circuit_breaker::Phase`; a null `state` is a session that could not be read. */
export interface BreakerPhase {
  thread_id: string;
  state: string | null;
  since: string | null;
  problem: string | null;
}

export const circuitBreakerPhases = () => invoke<BreakerPhase[]>("circuit_breaker_phases");

/** One entry of circuit-breaker's own log. Every field but these two depends on the event. */
export type BreakerLogEntry = { at?: unknown; event?: unknown } & Record<string, unknown>;

/** The log of the session that was open during a Run, or null where Tervin cannot say one was. */
export const circuitBreakerRunLog = (runId: string) =>
  invoke<BreakerLogEntry[] | null>("circuit_breaker_run_log", { runId });

/** What only a person may tell the session. Answers with what `cb` said. */
export const circuitBreakerVerb = (project: string, root: string | null, verb: "acknowledge" | "interrupt" | "end", hypothesis: string | null) =>
  invoke<string>("circuit_breaker_verb", { project, root, verb, hypothesis });

/**
 * Which map an Unknot answer was read from, and by which Unknot (spec 021). Mirrors
 * `unknot::UnknotMap`. Every Unknot row draws "per unknot <version> at <mapped_commit>", and a
 * stale map is drawn stale.
 */
export interface UnknotMap {
  version: string;
  mapped_commit: string | null;
  head: string | null;
  stale: boolean;
}

/** Mirrors `unknot::UnknotStatus`. */
export interface UnknotStatus {
  map: UnknotMap;
  mode: string | null;
  /** Unknot's own record of a run in progress; null when none is. */
  active_run: unknown;
  campaigns: { id: string; status: string; objective: string }[];
  slices: { id: string; campaign_id: string; state: string; risk: string }[];
}

/** One fact's source, as `unknot graph node` printed it. */
export interface UnknotProvenance {
  source_type: string;
  source_ref: string;
  extractor: string;
  confidence: string;
}

/** Mirrors `unknot::UnknotReach`: who imports or calls one path, per Unknot's map. */
export interface UnknotReach {
  map: UnknotMap;
  path: string;
  /** The map holds no node at this path. */
  outside_map: boolean;
  importers: string[];
  edge_count: number;
  /** Unknot cut the list at its `--limit` or its node cap. */
  cut: boolean;
  hub: { rank: number; listed: number; edge_type: string } | null;
  /** The importer the person opened; `provenance` null where Unknot holds no such node. */
  expanded: { id: string; provenance: UnknotProvenance[] | null } | null;
}

/** Mirrors `unknot::UnknotArchitecture`: hubs and cycles, reads that start no Unknot run. */
export interface UnknotArchitecture {
  map: UnknotMap;
  edge_type: string;
  hubs: { id: string; n: number }[];
  /** As Unknot wrote them: `{size, members, cycles, cycles_truncated, cut}`. */
  cycles: { size?: number; members?: string[]; cycles_truncated?: boolean; cut?: unknown }[];
}

/** Mirrors `unknot::UnknotExplain`: the ten answers under Unknot's own keys, in its order. */
export interface UnknotExplain {
  map: UnknotMap;
  id: string;
  answers: { key: string; answer: unknown }[];
  alternatives: unknown;
}

/** Mirrors `unknot::UnknotFinding`. */
export interface UnknotFinding {
  id: string;
  title: string;
  kind: string;
  risk: string;
  priority: number | null;
  evidence: { label: string; summary: string; source_ref: string | null }[];
}

/** Mirrors `unknot::UnknotDiagnosis`. */
export interface UnknotDiagnosis {
  map: UnknotMap;
  ran_at: string;
  findings: UnknotFinding[];
}

/** Mirrors `unknot::UnknotCampaign`: a campaign, and the Tasks the plan gate would file. */
export interface UnknotCampaign {
  map: UnknotMap;
  id: string;
  objective: string;
  selected: unknown;
  alternatives: unknown;
  rationale: unknown;
  slices: { id: string; state: string; risk: string; objective: string }[];
  proposed: { title: string; body: string }[];
  /** `unknot:<CMP-id>`, what makes approving twice file once. */
  plan_id: string;
}

/** Mirrors `unknot::UnknotBundle`: a proof bundle Unknot's verifier wrote, as on disk. */
export interface UnknotBundle {
  run_id: string;
  slice_id: string;
  path: string;
  diff: string;
  obligations: {
    id: string;
    kind: string;
    status: string;
    evidence: unknown;
    human: boolean;
    description: string;
  }[];
  uncertainties: string;
  recovery: string;
  recorded: boolean;
}

/** Unknot's map of the open project. Two short processes; nothing is written. */
export const unknotStatus = () => invoke<UnknotStatus>("unknot_status");

/** Who imports `path`; `expand` opens one importer's provenance, on the person's click. */
export const unknotReach = (path: string, expand: string | null = null) =>
  invoke<UnknotReach>("unknot_reach", { path, expand });

/** Unknot's hubs and cycles. */
export const unknotArchitecture = () => invoke<UnknotArchitecture>("unknot_architecture");

/** `unknot explain <F-id>`. */
export const unknotExplain = (finding: string) =>
  invoke<UnknotExplain>("unknot_explain", { finding });

/** `unknot diagnose`: records a run in `.unknot/`, so only ever on a press. */
export const unknotDiagnose = () => invoke<UnknotDiagnosis>("unknot_diagnose");

/** An Unknot campaign with its slices and proposed Tasks. */
export const unknotCampaign = (campaign: string) =>
  invoke<UnknotCampaign>("unknot_campaign", { campaign });

/** Write the campaign's Spec file, refused where one is already there. */
export const unknotCampaignSpec = (campaign: string) =>
  invoke<SpecSummary>("unknot_campaign_spec", { campaign });

/** The newest proof bundle for a slice, recorded once in the ledger as Unknot's report. */
export const unknotBundle = (slice: string) => invoke<UnknotBundle>("unknot_bundle", { slice });

/** The slice a Task's body names in its first line, `From Unknot slice <id> of <CMP-id>`. */
export function unknotSliceOf(body: string): { slice: string; campaign: string } | null {
  const match = /^From Unknot slice (\S+) of (\S+)/.exec(body.split("\n", 1)[0] ?? "");
  return match ? { slice: match[1]!, campaign: match[2]! } : null;
}

/** Mirrors `proofmesh_watch::Freshness`: how stale Proofmesh's snapshot is, and its watch (#343). */
export interface ProofmeshFreshness {
  /** The project this describes; a Start names it back and is refused once another is open. */
  project: string;
  state: "current" | "behind" | "indexing" | "failed" | "unknown";
  line: string;
  watch: { command: string | null; running: boolean; note: string; last: string | null; budget: string };
}

/** The open project's snapshot staleness. Starts nothing. */
export const proofmeshFreshness = () => invoke<ProofmeshFreshness>("proofmesh_freshness");
/** Start `proofmesh watch` for the open project; `expected` is only compared with it. */
export const proofmeshWatchStart = (expected: string) =>
  invoke<ProofmeshFreshness>("proofmesh_watch_start", { expected });
export const proofmeshWatchStop = () => invoke<ProofmeshFreshness>("proofmesh_watch_stop");

/** A place in a text, counted from zero, in UTF-16 units. */
export interface LanguagePosition {
  line: number;
  character: number;
}
export interface LanguageProblem {
  from: LanguagePosition;
  to: LanguagePosition;
  severity: "error" | "warning" | "information" | "hint";
  message: string;
  source: string | null;
}
export interface LanguageReport {
  problems: LanguageProblem[];
  more: number;
  /** The server did not say which text this is about. */
  unnumbered: boolean;
}
/** Exactly what a start would run. */
export interface LanguageOffer {
  program: string;
  real: string | null;
  args: string[];
  folder: string;
  does: string;
}
/** Mirrors `language_server::Row`: the bar under the file panel's editor (#989). */
export interface LanguageRow {
  server: string | null;
  state: "none" | "absent" | "unproven" | "off" | "idle" | "starting" | "running" | "stopped";
  why: string | null;
  offer: LanguageOffer | null;
  on: boolean;
  version: number | null;
  report: LanguageReport | null;
  busy: string | null;
  said: string | null;
  refused: string | null;
  hover: boolean;
  definition: boolean;
  formatting: boolean;
}
/** Mirrors `language_server::Edit`: one replacement in the text that was asked about. */
export interface LanguageEdit {
  from: LanguagePosition;
  to: LanguagePosition;
  text: string;
}
export interface LanguagePart {
  markdown: boolean;
  text: string;
}
export interface LanguagePlace {
  path: string;
  at: LanguagePosition;
  /** Why the panel does not open it. */
  closed: string | null;
}
/** Starts no server. `look` is a press, and may start the login shell to find one. */
export const lspState = (path: string, look: boolean) => invoke<LanguageRow>("lsp_state", { path, look });
/** The person's yes to exactly what they were shown, or with null their no. */
export const lspSwitch = (path: string, shown: Pick<LanguageOffer, "program" | "args" | "folder"> | null) =>
  invoke<LanguageRow>("lsp_switch", { path, shown });
/** Hand over the text on screen, or with null say the panel left the file. */
export const lspSync = (path: string, text: string | null, saved: boolean) =>
  invoke<LanguageRow>("lsp_sync", { path, text, saved });
export const lspAsk = (path: string, version: number, what: "hover" | "definition", at: LanguagePosition) =>
  invoke<{ parts: LanguagePart[]; places: LanguagePlace[] }>("lsp_ask", { path, version, what, at });
/** What a running server would change to format the numbered text. It changes nothing itself. */
export const lspFormat = (path: string, version: number, tabSize: number, insertSpaces: boolean) =>
  invoke<LanguageEdit[]>("lsp_format", { path, version, tabSize, insertSpaces });
export const onLanguageServerChanged = (handler: () => void): Promise<UnlistenFn> =>
  listen("lsp://changed", () => handler());

/** Mirrors `sidecar::BoundFile`: a repository file a sidecar's command line names, and its hash. */
export interface SidecarFile {
  path: string;
  sha256: string;
}
/** Mirrors `sidecar::SidecarRow` (spec 041). */
export interface SidecarRow {
  name: string;
  /** The whole command line, as Tervin Rules read it. */
  command: string;
  cwd: string | null;
  restart: "never" | "on_failure";
  running: boolean;
  note: string;
  stopped: string | null;
  /** Each condition for a start that does not hold now, in Tervin's words. */
  unmet: string[];
  files: SidecarFile[];
}
/** Mirrors `sidecar::SidecarList`. */
export interface SidecarList {
  project: string;
  shown: string;
  digest: string;
  problem: string | null;
  rows: SidecarRow[];
  capability: string;
  not_covered: string;
}
export type SidecarStarted = { state: "running" } | { state: "held"; request_id: string };

/** The open project's sidecars. Starts nothing. */
export const sidecarList = () => invoke<SidecarList>("sidecar_list");
/** Start one, for exactly what the listing showed; a hold goes to the approval sheet. */
export const sidecarStart = (list: SidecarList, row: SidecarRow) =>
  invoke<SidecarStarted>("sidecar_start", {
    name: row.name,
    shown: { project: list.project, digest: list.digest, files: row.files },
  });
export const sidecarStop = (name: string) => invoke<void>("sidecar_stop", { name });
/** What it printed, as its own words, or null when Tervin has not started it. */
export const sidecarLog = (name: string) => invoke<string | null>("sidecar_log", { name });

export interface SidecarBadge {
  target: string;
  text: string;
  tone: "neutral" | "info" | "warn";
}
export type SidecarFormField = { name: string; label?: string; required?: boolean } & (
  | { type: "string" | "number" | "integer" | "boolean" }
  | { type: "one-of"; options: string[] }
);
export interface SidecarForm {
  form_id: string;
  title: string;
  fields: SidecarFormField[];
}
/** What Tervin can draw for one sidecar. Only pending forms reach the window. */
export interface SidecarGroup {
  sidecar: string;
  status: { text: string; done: number | null; unit: string | null } | null;
  badges: SidecarBadge[];
  rows: {
    list: string;
    id: string;
    /** The Task it is about, by id, or null where it is drawn in Settings alone. */
    target: string | null;
    main: string;
    sub: string | null;
    tag: string | null;
  }[];
  forms: SidecarForm[];
  ended: string | null;
}
export type FormReply =
  | { state: "answered"; values: Record<string, string | number | boolean> }
  | { state: "declined" }
  | { state: "cancelled" };

export const SIDECAR_CONTRIBUTIONS_EVENT = "sidecar://contributions";
/** Mirrors `sidecar::Snapshot`. The higher number is the later one, however the two arrived. */
export interface ContributionsSnapshot {
  seq: number;
  groups: SidecarGroup[];
}
export const sidecarContributions = () => invoke<ContributionsSnapshot>("sidecar_contributions");
export const formAnswer = (sidecar: string, formId: string, answer: FormReply) =>
  invoke<void>("form_answer", { sidecar, formId, answer });

/** A host relays the question. Only the adapter that issued the id receives the answer. */
export interface ThreadFormRequest {
  thread_id: string;
  form_id: string;
  server: string;
  message: string;
  fields: SidecarFormField[];
}
export const THREAD_FORM_EVENT = "thread://form";
export const THREAD_FORM_CLOSED_EVENT = "thread://form-closed";
export const threadFormAnswer = (formId: string, answer: FormReply) =>
  invoke<void>("thread_form_answer", { formId, answer });

/** Mirrors `verification::Recipe`: a recipe an agent prepared, as the person's Proofmesh holds it (#344). */
export interface ProofmeshRecipe {
  id: string;
  state: string;
  /** Everything an approval binds, as indented JSON. */
  binding: string;
  binding_hash: string;
  expires_at: string;
}
/** Mirrors `verification::Ran`: what approving and running it printed. */
export interface ProofmeshRecipeRan {
  approved: string[];
  ran: string[];
  /** `proofmesh verification run`'s exit, not the recipe's. */
  exit_code: number | null;
}
/** Read a recipe from the person's Proofmesh. Runs nothing. */
export const proofmeshRecipe = (id: string) => invoke<ProofmeshRecipe>("proofmesh_recipe", { id });
/** Approve and run it, as the person; `bindingHash` is the binding they were shown. */
export const proofmeshRecipeRun = (id: string, bindingHash: string) =>
  invoke<ProofmeshRecipeRan>("proofmesh_recipe_run", { id, bindingHash });

/** One conflicted region, each side's lines as git wrote them. `base` is null where git
 * wrote none, which is not "empty". */
export interface ConflictBlock {
  index: number;
  ours: string;
  base: string | null;
  theirs: string;
}

/** Mirrors `ConflictedFile` in `crates/git-service/src/conflict.rs`. */
export interface ConflictedFile {
  path: string;
  /** Handed back with a resolution, so one made after the file moved is refused. */
  snapshot: string;
  binary: boolean;
  blocks: ConflictBlock[];
  /** Why its blocks cannot be resolved one at a time, when they cannot. */
  problem: string | null;
  /** Whether taking one whole side is offered. */
  whole: boolean;
  ours_exists: boolean;
  theirs_exists: boolean;
  /** Nothing in it reads as a conflict any more. */
  settled: boolean;
}

/** What is unmerged in one checkout. Mirrors `Conflicts`. */
export interface Conflicts {
  /** `token` is null for an operation Tervin does not finish; `runs` is what Continue would run. */
  operation: { label: string; token: string | null; runs: string[] } | null;
  files: ConflictedFile[];
  /** Every other tracked path that differs from HEAD. */
  changed: string[];
}

export type Choice =
  | { kind: "ours" }
  | { kind: "theirs" }
  | { kind: "both" }
  | { kind: "edited"; text: string };

/** Mirrors `Resolution`. */
export type Resolution =
  | { kind: "block"; index: number; choice: Choice }
  | { kind: "ours" }
  | { kind: "theirs" }
  | { kind: "as_it_stands" };

export interface ConflictReport {
  /** Only checkouts with something to settle. */
  checkouts: { checkout: Checkout; conflicts: Conflicts }[];
  unread: { checkout: Checkout; why: string }[];
}

/** What is unmerged in every checkout of this project. */
export const gitConflicts = () => invoke<ConflictReport>("git_conflicts");

/** Settle one block or a whole file; true once git has the file marked resolved. */
export const gitResolveConflict = (root: string | null, path: string, snapshot: string, resolution: Resolution) =>
  invoke<boolean>("git_resolve_conflict", { root, path, snapshot, resolution });

/** `git merge --continue` or `git rebase --continue`, as drawn under `token`. */
export const gitOperationContinue = (root: string | null, token: string) =>
  invoke<void>("git_operation_continue", { root, token });

export const gitOperationAbort = (root: string | null, token: string) =>
  invoke<void>("git_operation_abort", { root, token });

/** Every checkout of this project Review's git views may name, the project's own first. */
export const gitCheckouts = () => invoke<Checkout[]>("git_checkouts");

/** Mirrors `GraphCommit` in `crates/git-service/src/history.rs`. */
export interface GraphCommit {
  sha: string;
  parents: string[];
  author: string;
  date: string;
  subject: string;
  /** From a trailer in the message, which anyone can type. */
  runtime_id: string | null;
}

/** A Task on this board that a commit's own message names. Mirrors `CommitRecord`. */
export interface CommitRecord {
  task_key: string;
  /** The Role that Task holds now. */
  role_name: string | null;
  runtime_id: string;
  /** The newest Run recorded for that Task. */
  run_id: string | null;
}

export interface GraphReport {
  tips: { sha: string; checkout: Checkout }[];
  rows: (GraphCommit & { record: CommitRecord | null })[];
  capped: boolean;
}

/** The commits behind the project and every live Task. */
export const gitGraph = () => invoke<GraphReport>("git_graph");

export interface BlameReport {
  /** Consecutive lines one commit last changed; `start` counts from 1. */
  rows: { commit: GraphCommit; record: CommitRecord | null; start: number; lines: string[] }[];
  binary: boolean;
  capped: boolean;
}

/** Who last changed each line of `path`, as last committed in that checkout. */
export const gitBlame = (root: string | null, path: string) =>
  invoke<BlameReport>("git_blame_with_agent", { root, path });

/** One stash, newest first. Mirrors `Stash` in `crates/git-service/src/rewrite.rs`. */
export interface Stash {
  sha: string;
  date: string;
  subject: string;
}

export const gitStashList = () => invoke<Stash[]>("git_stash_list");

export const gitStashShow = (sha: string) => invoke<FileDiff[]>("git_stash_show", { sha });

/** Put a stash's changes into one checkout, and keep it. */
export const gitStashApply = (root: string | null, sha: string) => invoke<void>("git_stash_apply", { root, sha });

/** The same, and drop it once all of it has applied. */
export const gitStashPop = (root: string | null, sha: string) => invoke<void>("git_stash_pop", { root, sha });

/** Refused without `confirm`. */
export const gitStashDrop = (sha: string, confirm: boolean) => invoke<void>("git_stash_drop", { sha, confirm });

/**
 * One checkpoint of an agent's copy of the repo, newest first (spec 017). Mirrors
 * `Checkpoint` in `crates/git-service/src/checkpoint.rs`.
 */
export interface Checkpoint {
  sha: string;
  date: string;
  label: string;
}

export const checkpointList = (root: string) => invoke<Checkpoint[]>("checkpoint_list", { root });

/** Answers with the checkpoint of what was there before, which restoring puts back. */
export const checkpointRestore = (root: string, sha: string) => invoke<string>("checkpoint_restore", { root, sha });

/** What `block://checkpoint` carries. Mirrors `Announced` in `crates/tervin-app/src/checkpoints.rs`. */
export interface BlockCheckpoint {
  block_id: string;
  command: string;
  /** The Thread whose copy of the repo it is. */
  thread_id: string;
  /** The Thread that ran the command, or null for the person's own. */
  ran_by: string | null;
  /** That copy, as Review names it. */
  root: string;
  /** Null when none could be taken, and then `refusal` says why. */
  sha: string | null;
  refusal: string | null;
}

/** One command of a Thread and the checkpoint taken after it. */
export interface CheckpointRow {
  block_id: string;
  command: string;
  started_at: string;
  duration_ms: number | null;
  tests: TestSummary | null;
  sha: string;
  clean: boolean;
  unchanged: boolean;
  /** What changed since the checkpoint before, in git's words, where git can say. */
  changed: string | null;
}

export interface ThreadCheckpoints {
  /** The Thread's copy of the repo while Tervin holds it: where Review can restore one. */
  root: string | null;
  rows: CheckpointRow[];
}

export const checkpointBlocks = (threadId: string) =>
  invoke<ThreadCheckpoints>("checkpoint_blocks", { threadId });

/** What becomes of one commit. `message` is read for `reword` alone. */
export interface RebaseStep {
  sha: string;
  verb: "pick" | "squash" | "reword" | "drop";
  message: string;
}

/** Mirrors `RebasePlan`: the commits a rebase would replay, oldest first. */
export interface RebasePlan {
  branch: string;
  head_sha: string;
  target_sha: string;
  rows: { sha: string; subject: string; message: string }[];
  /** The one command that runs these steps; null where `problem` says why none does. */
  command_line: string | null;
  problem: string | null;
}

export interface Rebased {
  /** The branch's tip before it ran. */
  before: string;
  /** git's words where it stopped partway. */
  stopped: string | null;
}

/** What rebasing one agent's branch onto the project would replay; every commit picked where
 * `steps` is null. */
export const gitRebasePlan = (root: string, steps: RebaseStep[] | null) =>
  invoke<RebasePlan>("git_rebase_plan", { root, steps });

/** Run `steps`, refused unless they still come to the command line `shown`. */
export const gitRebaseRun = (root: string, steps: RebaseStep[], shown: string) =>
  invoke<Rebased>("git_rebase_run", { root, steps, shown });

/** What a commit is held to. Mirrors `StagedId` in `crates/git-service/src/publish.rs`. */
export interface StagedId {
  branch: string | null;
  head: string | null;
  tree: string;
}

export interface CommitView extends StagedId {
  /** The checkout it was read in, which a press sends back. */
  at: string;
  files: FileDiff[];
  identity: GitIdentity;
}

export interface Committed {
  /** Null where git ran and what it made could not be read back. */
  commit: string | null;
  output: string;
  note: string | null;
}

/** Mirrors `PushOffer`. `known` is null for a branch this clone has not seen on the remote. */
export interface PushOffer {
  branch: string;
  head: string;
  remote: string;
  urls: string[];
  address: string;
  /** Fetched from another address than it is pushed to: `known` is not about where this goes. */
  apart: boolean;
  known: string | null;
  upstream: string | null;
  count: number;
  commits: string[];
  refused: string | null;
}

export interface PushView {
  at: string;
  offer: PushOffer;
  command: string;
}

/** `landed` is false where the remote rejected it, and null where nobody saw which. */
export interface Pushed {
  landed: boolean | null;
  output: string;
  note: string | null;
}

export interface Compared {
  with: string;
  base: string;
  head: string;
  files: FileDiff[];
}

export const gitCommitOffer = (root: string | null) => invoke<CommitView>("git_commit_offer", { root });

/** Commit what is staged, refused unless it is still what was `shown`. */
export const gitCommit = (root: string | null, at: string, shown: StagedId, message: string) =>
  invoke<Committed>("git_commit", { root, at, shown, message });

/** Where the branch would be pushed. Asks no remote anything. */
export const gitPushOffer = (root: string | null) => invoke<PushView>("git_push_offer", { root });

/** Push what was `shown`, refused where it would be another push now. Never forces. */
export const gitPush = (root: string | null, at: string, shown: PushOffer) => invoke<Pushed>("git_push", { root, at, shown });

export const gitCompare = (root: string | null, name: string) =>
  invoke<Compared>("git_compare", { root, with: name });

/** Put `lines` where `count` lines are from `first`, refused unless the file is still the blob `shown` its diff ended at, in the project `drawnIn`, and none of the `unsaved` ones. */
export const gitEditLines = (path: string, shown: string, first: number, count: number, lines: string[], drawnIn: string, unsaved: string[], root?: string) =>
  invoke<void>("git_edit_lines", { path, shown, first, count, lines, drawnIn, unsaved, root: root ?? null });

/** Mirrors `BranchPullView` in `crates/tervin-app/src/pull_request/branch.rs`. */
export interface BranchPullView {
  /** The checkout it was read in, which a press sends back. */
  at: string;
  read_at: string;
  repo: string | null;
  here: string | null;
  pushed: string[];
  branch: string | null;
  base: string | null;
  /** `count` is null where this clone has not seen the base on `origin`. */
  bringing: { head: string; unpushed: number; count: number | null; commits: string[]; title: string; body: string } | null;
  existing: { number: number; url: string; title: string; state: PullRequestState; draft: boolean; base: string } | null;
  create: { base: string; command: string } | null;
  cannot: string | null;
  problem: string | null;
}

/** What a pull request from a pushed branch would hold. Asks GitHub through `gh`; opens nothing. */
export const gitPullOffer = (root: string | null, branch: string | null, base: string | null) =>
  invoke<BranchPullView>("git_pull_offer", { root, branch, base });

/** Open the pull request that was shown. One press, one `gh pr create`. */
export const gitPullCreate = (root: string | null, at: string,
  draft: { title: string; body: string; repo: string; branch: string; base: string; head: string }) =>
  invoke<{ url: string; problem: string | null }>("git_pull_create", { root, at, draft });

// ------------------------------------------------------------------ code map

/** Mirrors `CodeMapSource` in `crates/tervin-app/src/code_map.rs`. */
export type CodeMapSource = "cargo" | "node" | "graph_file" | "proofmesh";

/** Mirrors `CodeNode`. `dir` is project-relative; `""` is the root. */
export interface CodeNode {
  id: string;
  name: string;
  dir: string;
  kind: "crate" | "package" | "tsproject" | "directory";
  /** Dependencies on something that is not a member of the map: counted, never drawn. */
  external_dependencies: number;
  /** Dev-dependencies on members, listed and not drawn; the node's own name is itself. */
  dev_dependencies: string[];
}

/** Mirrors `CodeEdge`. `label` is the edge's words, never "uses". */
export interface CodeEdge {
  from: string;
  to: string;
  kind: "path_dep" | "build_dep" | "declares" | "references";
  label: string;
}

/** Mirrors `FilePair`: graphify's `EXTRACTED` links from one repository file to another. */
export interface FilePair {
  from: string;
  to: string;
  relations: Record<string, number>;
}

/** Mirrors `CodeMap`: structure only, and no file's text. */
export interface CodeMap {
  source: CodeMapSource;
  /** The project root the host read under, which is how a late answer is told apart. */
  root: string;
  read_at: string;
  origin: {
    program: string | null;
    file: string | null;
    version: string | null;
    built_at_commit: string | null;
    modified_at: string | null;
  };
  nodes: CodeNode[];
  edges: CodeEdge[];
  /** A graph file's pairs, rolled up by the window; empty for the other sources. */
  file_pairs: FilePair[];
  cannot_tell: string;
  not_drawn: Record<string, number>;
  truncated: string | null;
  outside: string[];
  /** Sentences about the read: a file refused by name, a form not read, a cycle stopped. */
  notes: string[];
}

/**
 * Read one source of the code map (spec 053). Takes no path: the host reads the project it
 * holds. The cargo source runs `cargo metadata --no-deps --offline` from the home directory,
 * so this is called on a press and never when a view opens.
 */
export const codeMapRead = (source: CodeMapSource) => invoke<CodeMap>("code_map_read", { source });

// ------------------------------------------------------------------ rules

export const rulesList = () => invoke<PolicyRule[]>("rules_list");
/** Add a deny rule; refused with the field's reason, and recorded before it is in force. */
export const rulesAdd = (draft: RuleDraft) => invoke<PolicyRule>("rules_add", { draft });
/** Remove a rule you added: false when this Tervin does not hold it. */
export const rulesRemove = (id: string) => invoke<boolean>("rules_remove", { id });
/** Switch built-in rules that ask off or on, all of them or none. */
export const rulesSwitch = (ids: string[], on: boolean) => invoke<void>("rules_switch", { ids, on });
export const rulesPending = () => invoke<ApprovalRequest[]>("rules_pending");
/** Try a line against Tervin Rules as yours; nothing runs, is held or is recorded. */
export const rulesPreview = (command: string, cwd: string | null) =>
  invoke<RulePreview>("rules_preview", { command, cwd });
/** Read the project's `.tervin/policy.yaml` and put in force what it may. */
export const rulesProject = () => invoke<ProjectPolicy>("rules_project");
/** Approve the file's bytes the window showed, or withdraw the approval with `null`. */
export const rulesProjectAnswer = (root: string, digest: string | null) =>
  invoke<ProjectPolicy>("rules_project_answer", { root, digest });

/** One file a project brings that Muse Code may load once the workspace is trusted. */
export interface MuseProjectFile {
  /** From the repository's root. */
  path: string;
  /** Where its bytes are, when a link on the way led elsewhere. */
  link: string | null;
  bytes: number;
  /** SHA-256 of its bytes. */
  digest: string;
}

/** What Muse may load in one folder, and how the person's answer stands on it (spec 003 US4.2). */
export interface MuseTrust {
  root: string;
  files: MuseProjectFile[];
  /** Why these files cannot be agreed to. */
  problems: string[];
  /** The folder the files' paths start from; empty where there is no repository. */
  repository: string;
  digest: string;
  agreeable: boolean;
  standing: "unasked" | "given" | "stale";
  at: string | null;
  /** The project whose answer stands here, for a checkout Tervin cut from it. */
  through: string | null;
  changed: string[];
  added: string[];
  removed: string[];
  revision: number;
}

/** Read what Muse may load when it is started in `root`. Runs and records nothing. */
export const museWorkspaceTrust = (root: string) =>
  invoke<MuseTrust>("muse_workspace_trust", { root });
/** Agree to exactly the files the sheet showed, or take the answer back with `null`. */
export const museWorkspaceTrustAnswer = (root: string, digest: string | null, revision: number) =>
  invoke<MuseTrust>("muse_workspace_trust_answer", { root, digest, revision });

/** One thing Proofmesh found, where it is. Its text, cleaned by the host and drawn as text. */
export interface ImpactPlace {
  name: string;
  path: string;
  line: number | null;
  /** Proofmesh found it by a name or a convention, not a resolved call. */
  inferred: boolean;
}

/** What Proofmesh found, the first of it, and whether it stopped before it had looked everywhere. */
export interface ImpactFound {
  total: number;
  at_least: boolean;
  /** Some of `total` rest on a name or a convention, so they may not reach it. */
  inferred: boolean;
  shown: ImpactPlace[];
}

/**
 * What an agent's file edit reaches, as the person's own Proofmesh has it (#342).
 *
 * `nothing` is most requests: not an edit, no Proofmesh, or a project it was never given.
 * `difference` is what Tervin saw of the agent's copy of the file beside the bytes Proofmesh read,
 * and `none_seen` is not that there is none elsewhere. An empty `subjects` is a question about the whole of `file`.
 */
export type EditImpact =
  | { state: "nothing" }
  | { state: "unanswered"; why: string }
  | {
      state: "reach";
      commit: string;
      difference: "none_seen" | "other_file" | "not_compared";
      subjects: string[];
      file: string;
      dependents: ImpactFound;
      tests: ImpactFound;
      limitations: string[];
    };

/** One declaration a file's change deletes, and what Proofmesh says uses it (#344). */
export interface Deletion {
  name: string;
  /** Its first line on the diff's old side. */
  line: number;
  /** Proofmesh's verdict on "nothing uses it". */
  verdict: "supported" | "refuted" | "inconclusive" | "invalid";
  used: number;
  users: { path: string; line: number | null }[];
  /** Why Proofmesh says it is used, when it names no place that uses it. */
  why: string | null;
  limitations: string[];
}

export type DeletionCheck =
  | { state: "nothing" }
  | { state: "unanswered"; why: string }
  | { state: "deleted"; commit: string; deleted: Deletion[] };

/** What the person's Proofmesh says of what a file's change deletes, in the mode Review draws it. */
export const reviewDeletions = (path: string, mode: DiffMode, root?: string) =>
  invoke<DeletionCheck>("review_deletions", { path, mode, root: root ?? null });

/** Information beside a waiting request, and never a reason to keep its buttons waiting. */
export const approvalImpact = (requestId: string) =>
  invoke<EditImpact>("approval_impact", { requestId });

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
  /** Names the dispatch an allow recorded, for the write that carries it out. */
  origin?: number | null;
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
 * caller whose allow is not followed by bytes at a prompt, and for those the host
 * records nothing. The three together are the host's `Asker`, whose doc carries the
 * argument for each.
 *
 * `pane` is the backend id of the pane the line would be submitted in. The host then reads
 * the pane's own directory and host, so a line in a pane that ssh'd away is not met by this
 * machine's project rules (#659).
 */
export const rulesEvaluate = (
  command: string,
  cwd: string | null,
  trigger: string | null = null,
  sequence = false,
  pane: string | null = null,
) => invoke<EvaluationResult>("rules_evaluate", { command, cwd, trigger, sequence, pane });

export const rulesResolve = (requestId: string, outcome: Record<string, unknown>) =>
  // `notice`: an approval that stood but could not be written to the audit log (#587).
  // `origin`: the dispatch an approved trigger's or step's request was filed as (#306).
  invoke<{
    result: string;
    command: string | null;
    origin?: number | null;
    notice?: string | null;
    /** On a denial: whether its audit row was written (spec 016 E9). */
    recorded?: boolean;
  }>("rules_resolve", {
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
  /** The dispatch an approval was filed as, for the runner waiting on it (#306). */
  origin?: number | null;
  notice: string | null;
  /**
   * The tool a refusal over the control socket names itself as (spec 030), and null from
   * every other producer: the banner, the menu bar and the sheet are all this window.
   */
  via: string | null;
}

export const APPROVAL_RESOLVED_EVENT = "rules://resolved";

/**
 * A command from outside was put to the person, or ended with nobody's answer (#555). The
 * pending set is re-read; `notice` is the sentence for an ending, null for an ask.
 */
export const CTL_REQUESTS_EVENT = "ctl://requests";

/**
 * The name a request from outside gave itself, read back out of the actor the host frames it
 * in (`ActionContext::external`): `null` for a tool that gave none, `undefined` for a request
 * that is not from outside at all.
 */
export function externalName(actor: string): string | null | undefined {
  if (actor === "an unnamed external tool") return null;
  const named = /^external tool \u201c([\s\S]*)\u201d$/u.exec(actor);
  return named ? named[1] : undefined;
}

/**
 * A program's macOS banner was clicked: `{ paneId }`, the backend's pane id. The host's
 * `commands::PANE_FOCUS_REQUEST_EVENT`; an event the host emits, never a command the
 * window can send.
 */
export const PANE_FOCUS_REQUEST_EVENT = "pane://focus-request";

/**
 * Spec 050: the menu bar extra asks the window to run a keymap action, `{ action }`. The
 * host sends only ids from its own `menu_bar::WINDOW_ACTIONS`, and the window runs them
 * through `runAction`, so this reaches nothing a keystroke cannot.
 */
export const MENU_ACTION_EVENT = "menu://action";

/** Spec 050: the menu bar extra marked the program notifications read. No payload. */
export const ATTENTION_CLEARED_EVENT = "pane://attention-cleared";

/** A Stop pressed in the menu bar extra has settled, `{ threadId }`, success or failure. */
export const THREAD_STOPPED_EVENT = "menu://thread-stopped";

/**
 * The approved `decided` row's detail when a fingerprint confirmed it: the host's
 * `commands::TOUCH_ID_CONFIRMED`, word for word. Read only on an approved row Tervin decided.
 */
export const TOUCH_ID_CONFIRMED = "Confirmed with Touch ID before it was put through.";

/** Whether a fingerprint confirmed this decision, as its row records it. */
export function touchIdConfirmed(row: AuditRecord): boolean {
  return row.phase === "decided" && row.decision === "approved" && row.authority === "tervin"
    && row.detail === TOUCH_ID_CONFIRMED;
}

/**
 * How long a person took to answer: an approved or denied `decided` row's time minus its
 * request's (spec 016 T025). The host pairs them by Thread and call id, and only where one
 * request has that call; otherwise `null`.
 */
export function answeredInMs(row: AuditRecord): number | null {
  if (row.phase !== "decided" || (row.decision !== "approved" && row.decision !== "denied")) return null;
  if (!row.asked_at) return null;
  const ms = Date.parse(row.ts) - Date.parse(row.asked_at);
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

export const auditRecent = (limit: number) =>
  invoke<AuditRecord[]>("audit_recent", { limit });

/** The decisions the host could not save, since it started (#441). */
export const auditUnrecorded = () => invoke<AuditRecord[]>("audit_unrecorded");

// ----------------------------------------------------------------- agents

export const agentsOverview = () => invoke<AgentsOverview>("agents_overview");
export const agentsDiscovery = () => invoke<AgentsDiscovery>("agents_discovery");

/** The ACP version `shown` asks its agent for from its next session on. Refused if it changed. */
export const agentAcpVersion = (shown: AgentProfile, version: 1 | 2) =>
  invoke<AcpProfile[]>("agent_acp_version", { id: shown.id, version, shown });

/** An agent host whose plugin list Tervin reads (spec 004). */
export type PluginHost = "claude" | "codex" | "muse";

/** What one host answered as a whole, from `host_plugins::HostAnswer`. */
export type HostAnswer =
  | { kind: "listed" }
  | { kind: "no_plugins" }
  | { kind: "not_installed" }
  | { kind: "unproven"; reason: string }
  | { kind: "failed"; reason: string }
  | { kind: "timed_out" };

export interface HostReport {
  host: PluginHost;
  answer: HostAnswer;
}

/** One plugin as one host listed it. */
export interface PluginCell {
  host: PluginHost;
  version: string;
  enabled: boolean;
  marketplace: string | null;
  /** The git URL the marketplace came from, when the host names one. */
  source_url: string | null;
  /** The names Muse gives, or the directory names under the install path's `skills/`. */
  skills: string[];
  /** The manifest family Muse read the plugin as. */
  family: string | null;
  /** Hooks and MCP servers Muse holds until they are approved. */
  review: HeldCapability[];
}

/** The id Muse approves by, and what approving it lets run. */
export interface HeldCapability {
  id: string;
  /** The definition `runs` was read from. */
  hash: string;
  runs: string;
}

export interface HostPluginRow {
  name: string;
  cells: PluginCell[];
}

export interface HostPlugins {
  hosts: HostReport[];
  rows: HostPluginRow[];
  /** Null where Muse did not say which it has. */
  muse_marketplaces: Array<{ name: string; url: string | null }> | null;
  /** Muse's skills for the open project, and its own words where it skipped them. */
  muse_skills: { names: string[]; said: string[] } | null;
  /** The same, as Codex's app-server lists them. */
  codex_skills: { names: string[]; said: string[] } | null;
  /** RFC 3339. */
  read_at: string;
}

export const hostPlugins = () => invoke<HostPlugins>("host_plugins");

// ------------------------------------------------- the stack and its partners (spec 026)

export type PartnerMode = "review" | "implement";
export type PartnerAgent = "codex" | "muse";

export interface PartnerDraft {
  mode: PartnerMode;
  agent: PartnerAgent;
  spec: string | null;
  scopes: string[];
  base: string | null;
  model: string | null;
  effort: string | null;
  timeout: number | null;
}

/** One line `stack-partner check` printed, verbatim, and its own prefix. */
export interface PartnerCheckLine {
  prefix: string;
  line: string;
}

export interface PartnerSheet {
  slug: string;
  argv: string[];
  line: string;
  branch: string | null;
  sends_to: string;
  sends: string[];
  allowed_by: PartnerCheckLine;
  /** Where the `STACK_PARTNERS` that line was printed under came from, in a sentence. */
  partners_from: string;
  confirm: boolean;
  refusal: string | null;
  ledger: string;
  requested: string[];
  /** What the sheet was drawn from, in one value: sent back on the press, and drawn nowhere. */
  mark: string;
}

export interface PartnerFinding {
  severity: "critical" | "high" | "medium" | "low";
  file: string;
  line: number;
  failing_case: string;
  evidence: string;
}

export interface PartnerResult {
  status: "done" | "partial" | "blocked";
  summary: string;
  files_changed: string[];
  checks_run: { command: string; passed: boolean }[];
  open_questions: string[];
}

export type PartnerAnswer =
  | { kind: "findings"; findings: PartnerFinding[] }
  | ({ kind: "result" } & PartnerResult)
  | { kind: "invalid"; schema: string; violation: string }
  | { kind: "missing"; last_error_line: string | null };

export interface PartnerObserved {
  branch: string;
  worktree: string;
  cut_by: string;
  sentence: string;
  paths: string[];
  differ: string | null;
}

export interface PartnerRun {
  task_id: string;
  mode: PartnerMode;
  agent: PartnerAgent;
  slug: string;
  line: string;
  started_at: string;
  running: boolean;
  stopped: boolean;
  exit: number | null;
  sentence: string | null;
  printed: string[];
  state_dir: string | null;
  looked: string | null;
  answer: PartnerAnswer | null;
  observed: PartnerObserved | null;
  sends_to: string;
}

export const partnerCheck = (taskId: string, draft: PartnerDraft) =>
  invoke<PartnerSheet>("partner_check", { taskId, draft });
export const partnerLaunch = (taskId: string, shown: { draft: PartnerDraft; slug: string; line: string; mark: string }) =>
  invoke<void>("partner_launch", { taskId, shown });
/** Stops the run `slug` names, and no newer run a stale window has not seen. */
export const partnerStop = (taskId: string, slug: string) => invoke<void>("partner_stop", { taskId, slug });
export const partnerAnswer = (taskId: string) => invoke<PartnerRun | null>("partner_answer", { taskId });
export const onPartnerChanged = (handler: () => void): Promise<UnlistenFn> =>
  listen("partner://changed", () => handler());

export type DoctorPrefix = "ok" | "warn" | "missing" | "info" | "over_budget" | "heading" | "other";

export interface StackDoctorView {
  version: string | null;
  lines: { prefix: DoctorPrefix; text: string }[];
  exit: number | null;
  /** Which bound stopped it, when one did. */
  note: string | null;
  config: string;
}

export interface StackToolRow {
  name: string;
  state: "installed" | "not_installed" | "unproven";
  path: string | null;
  version: string | null;
  note: string | null;
}

export interface StackStatus {
  install: string | null;
  version: string | null;
  note: string | null;
  graph: { lines: string[]; note: string | null };
  tools: StackToolRow[];
  partners: PartnerCheckLine[];
  /** Where the `STACK_PARTNERS` those lines were printed under came from, in a sentence. */
  partners_from: string;
  /** `[partner, day]` for each partner a run Tervin started was observed to work for. */
  observed: [string, string][];
}

export const stackStatus = () => invoke<StackStatus>("stack_status");
/** Starts a login shell: only on the person's press. */
export const stackDoctor = () => invoke<StackDoctorView>("stack_doctor");

/** Settings, Model providers. Sends nothing and starts no process on the host (spec 009). */
export const providersStatus = () => invoke<ProvidersStatus>("providers_status");

/**
 * One press of a provider row's Test button. The host sends one request to the host the
 * button named, or runs one CLI status verb, and returns what it established and when.
 */
export const providerTest = (providerId: ProviderId, action: TestAction) =>
  invoke<TestResult>("provider_test", { providerId, action });

/**
 * Read one runtime's model catalogue now, on a person's press (spec 003 FR-005).
 *
 * For Muse this starts `muse serve --provider echo` with its update check off, asks it for its
 * model list and closes it; every other runtime refuses, because discovery reads its models. The
 * catalogue arrives through `agentsOverview`, which the caller reads again.
 */
export const runtimeReadModels = (runtimeId: string) =>
  invoke<void>("runtime_read_models", { runtimeId });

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

/**
 * Every skill folder in the directories the host table names (spec 038). Read-only: the host
 * writes, runs and sends nothing, and no file's contents past the frontmatter cross.
 */
export const skillsList = () => invoke<SkillsView>("skills_list");

/** Instruction files and MCP config other tools already wrote into this project. */
export const projectInstructions = () =>
  invoke<ProjectInstructions>("project_instructions");

/** `was` is what the save was made from: refused where Tervin holds something else by now (#1042). */
export const agentsSaveProfiles = (
  was: Pick<AgentsOverview, "profiles" | "default_profile">,
  profiles: AgentProfile[],
  defaultProfile: string | null,
) =>
  invoke<string>("agents_save_profiles", {
    was: { profiles: was.profiles, default_profile: was.default_profile },
    profiles,
    defaultProfile,
  });

/**
 * Register an agent that speaks the Agent Client Protocol.
 *
 * Any such agent gets the full structured integration — plans, tool events, and a
 * real permission gate — without Tervin knowing anything about it in advance.
 */
/**
 * Who stopped an action, in the only four forms a bundle can honestly report.
 *
 * `tervin_rules` is Tervin's own gate, which is in front of whoever picks the work up
 * as well — one arbiter serves every adapter. `role` is the tool set of the Role the
 * agent was working under, which can change on handoff. `runtime` is the agent's own permission
 * system, which says nothing at all about the next agent's. `unattributed` is a refusal
 * read back out of a briefing somebody edited: still a refusal, with no gate named, and
 * kept rather than guessed at.
 */
export type RefusedBy = "tervin_rules" | "role" | "runtime" | "unattributed";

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

/**
 * Who a packet's test line rests on: Tervin, which waited on the process and read its status
 * and whole output, the agent's own account, or another tool's record carried in that tool's
 * packet (Stint's daemon). Mirrors `handoff::Observer`.
 */
export type Observer =
  | { kind: "tervin"; block_id: string }
  | { kind: "runtime"; name: string }
  | { kind: "foreign"; tool: string };

/** One test run in a packet. Mirrors `handoff::TestLine`. */
export interface TestLine {
  suite: string;
  passed: number;
  failed: number;
  skipped: number;
  /** `null` when nobody gave an exit status, which is Claude Code's case. */
  exit_code: number | null;
  by: Observer;
}

/** A portable handoff built from a Thread's recorded work. */
export interface ContextBundle {
  task: string | null;
  origin: string;
  outcome: string;
  plan: string[];
  files_touched: string[];
  commands: { command: string; exit_code: number | null; excerpt: string | null }[];
  tests: TestLine[];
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
  /**
   * What the leaving agent did not finish or did not do: each step its stream began and never
   * ended, then the lines the person typed. Not `omissions`, which is what Tervin did not carry.
   */
  left_out: string[];
  /** The one instruction for the next agent: proposed by the host, the person's to rewrite. */
  ask_of_next: string;
  /**
   * What of this Thread's recorded events was left out, in order, in the words of `## Not
   * included`; that section also says what no packet ever holds, which is not listed here.
   */
  cut: string[];
  /** `ceil(characters / 4)` of the prompt the host rendered; always shown with "about". */
  tokens_estimate: number;
  /** Set when the parts that are never cut are over the 2,000-token ceiling on their own. */
  over_ceiling_by: number | null;
  /**
   * Set only when this Thread began from a packet Tervin built and handed over: the prompt it
   * absorbed is the one a `handoff.received` names. Never inferred from the text.
   */
  received_from_tervin: { edited: boolean } | null;
}

export interface HandoffResponse {
  /** Ready to send as the first prompt of a new Thread. */
  prompt: string;
  summary: string;
  bundle: ContextBundle;
  /**
   * The host's name for this exact packet. Single use, gone when its Thread is forgotten,
   * and the only thing a send may name the packet by: the webview never states a source
   * Thread, a hash or whether the text was edited.
   */
  snapshot_id: string;
  cut: string[];
  tokens_estimate: number;
  over_ceiling_by: number | null;
}

/**
 * Turn a Thread's work into a briefing another agent can read.
 *
 * The point of a provider-neutral event stream: what Claude Code did can be handed to
 * an ACP agent or a local model without either knowing the other exists.
 */
export const threadHandoff = (threadId: string, askOfNext?: string, leftOut?: string[]) =>
  invoke<HandoffResponse>("thread_handoff", {
    threadId,
    askOfNext: askOfNext ?? null,
    leftOut: leftOut ?? null,
  });

/** Who receives a handoff: a Thread started for it, or one already running. */
export type HandoffTarget =
  | {
      kind: "launch";
      profile_id: string | null;
      cwd: string | null;
      model: string | null;
      effort: string | null;
      permission_mode: string | null;
      share_worktree: boolean;
    }
  | { kind: "thread"; thread_id: string };

/** A handoff that left. `handed_over` false means queued: Tervin cannot confirm it arrived. */
export interface HandoffSent {
  thread_id: string;
  prompt_event_id: string;
  handed_over: boolean;
  edited: boolean;
  tokens_estimate: number;
  /** Set when the bytes went but the receipt could not be saved. */
  receipt_problem: string | null;
}

/**
 * Send a prepared packet as the receiving agent's prompt, byte for byte.
 *
 * The packet is named only by the id `threadHandoff` returned: the host measures whether
 * `text` was edited and writes the receipt itself. No attachments, no `@path` expansion. A
 * refusal's `code` says what happened to the packet: `handoff_not_sent` (nothing went, and the
 * packet is still prepared), `handoff_forgotten` (nothing went, and the packet went with its
 * Thread, forgotten meanwhile), `handoff_possibly_sent` (spent; whether the agent received it is
 * unknown), `handoff_expired`, `handoff_busy`.
 */
export const threadHandoffSend = (snapshotId: string, text: string, target: HandoffTarget) =>
  invoke<HandoffSent>("thread_handoff_send", { snapshotId, text, target });

export const agentsAddAcp = (displayName: string, binary: string, args: string[]) =>
  invoke<Discovery>("agents_add_acp", { displayName, binary, args });

/** A package an entry has `npx` or `uvx` fetch when it is launched. */
export interface RegistryPackage {
  package: string;
  args: string[];
  env: Record<string, string>;
}

/** One platform's archive. Tervin downloads none of them. */
export interface RegistryBinary {
  archive: string;
  cmd: string;
  args: string[];
  env: Record<string, string>;
  sha256: string | null;
}

export type RegistryDistribution =
  | { kind: "npx" | "uvx"; value: RegistryPackage }
  | { kind: "binary"; value: Record<string, RegistryBinary> }
  | { kind: "other"; value: { kind: string; raw: unknown } };

/** One agent as the ACP registry publishes it. Nothing about it was observed by Tervin. */
export interface RegistryEntry {
  id: string;
  name: string;
  version: string;
  description: string;
  repository: string;
  license: string;
  license_url: string;
  icon: string;
  website: string | null;
  authors: string[];
  distributions: RegistryDistribution[];
}

export interface RegistryRead {
  url: string;
  /** RFC 3339 UTC, to the second, when the reply had arrived. */
  read_at: string;
  /** This machine, in the registry's own spelling (`darwin-aarch64`). Never sent. */
  platform: string;
  version: string;
  entries: RegistryEntry[];
  /** How many members of the index were not agents and are not in `entries`. */
  unreadable: number;
}

/**
 * One `GET` of the ACP registry's index, from the host. The host cannot tell a press from any
 * other call, so the Settings button that names the address is the only caller there may be.
 */
export const acpRegistryRead = () => invoke<RegistryRead>("acp_registry_read");

/** Whether a newer Tervin is published (#928), as the last check left it. */
export interface NewerVersion {
  on: boolean;
  build: string;
  /** RFC 3339, when the request behind `answer` went; null where there was none. */
  asked_at: string | null;
  answer:
    | { kind: "not_checked" }
    | { kind: "newer"; latest: string }
    | { kind: "none_newer"; latest: string; ahead: boolean }
    | { kind: "could_not_check"; reason: string };
}

export const newerVersionRead = () => invoke<NewerVersion>("newer_version_read");
export const newerVersionSwitch = (on: boolean) => invoke<NewerVersion>("newer_version_switch", { on });
/** One request to GitHub, and none while the switch is off. */
export const newerVersionCheck = () => invoke<NewerVersion>("newer_version_check");

/** The person's own phone, which may refuse a waiting request and never allow one (#929). */
export interface PhoneStatus {
  on: boolean;
  /** The port open on this Mac now, or null where none is. */
  port: number | null;
  problem: string | null;
  address: string | null;
  /** The `tailscale serve` line for the person to run. Tervin never runs it. */
  line: string | null;
  code: string | null;
  asking: { id: string; name: string; login: string | null } | null;
  phone: { name: string; paired_at: string; seen_at: string | null; ended: string | null } | null;
}

export const phoneStatus = () => invoke<PhoneStatus>("phone_status");
export const phoneSwitch = (on: boolean) => invoke<PhoneStatus>("phone_switch", { on });
export const phonePair = () => invoke<PhoneStatus>("phone_pair");
export const phonePairAnswer = (id: string, yes: boolean) => invoke<PhoneStatus>("phone_pair_answer", { id, yes });
export const phoneForget = () => invoke<PhoneStatus>("phone_forget");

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
  /** {@link TriggerFired.match}, for a Thread a trigger's match asked for. */
  trigger_match?: number | null;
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
  /** `tier` is what the Thread was launched in: Worktree from the composer, and the
   *  retained Plan's tier for a Board launch. Never a claim that a gate holds. */
  | { kind: "isolated"; worktree: ThreadWorktree; tier: Isolation }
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

/** A managed runtime the host started, including launches whose IPC returns a Task. */
export interface ThreadLaunched extends ThreadStartResponse {
  task_title: string;
  cwd: string;
  /** The Role a board launch started it under, as it was then; null from the composer. */
  role?: ThreadRole | null;
  /** The Thread it was forked from; null or absent for every other. */
  parent?: string | null;
  /** `idle` for a fork, which is sent nothing; `starting` for every other. */
  state?: ThreadState;
  /** Whether a Task holds it, with or without a Role. */
  on_task?: boolean;
}

let threadStarts = 0;

/** Starts this window has asked for and not been answered: their Threads are heard from first. */
export const threadStartsUnanswered = () => threadStarts;

export const threadStart = (request: ThreadStartRequest) => {
  threadStarts += 1;
  return invoke<ThreadStartResponse>("thread_start", { request }).finally(() => {
    threadStarts -= 1;
  });
};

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

/**
 * Start again, with its runtime's own resume, a Thread Tervin launched before it restarted:
 * the same Thread, in its own worktree, under the profile, mode, Role and token limit it ran
 * with. Only a press calls this, and nothing is sent to the agent. A refusal says why.
 */
export const threadResume = (threadId: string) =>
  invoke<ThreadStartResponse>("thread_resume", { threadId });

/** Where a Thread kept past a quit stands, in the host's words (#911). */
export interface HeldThread {
  thread_id: string;
  /** `lost`: what held it is gone, and nobody saw the agent end. `kept`: left as it was. */
  standing: "back" | "ended" | "lost" | "other_tervin" | "other_build" | "kept";
  said: string;
  can_stop: boolean;
  can_resume: boolean;
  /** Whether something else had the agent while Tervin was closed. */
  others: boolean;
}

/** Take back the agents that went on while Tervin was closed, and say where the others stand. */
export const threadsTakeBack = () => invoke<HeldThread[]>("threads_take_back");

/**
 * Copy a Thread's conversation into a new Thread with a worktree of its own, cut at the last
 * commit where the original runs. Uncommitted changes are not carried over, no prompt is sent and
 * the original is not touched. Only a confirmed press calls this. A refusal says why.
 */
export const threadFork = (threadId: string) =>
  invoke<ThreadStartResponse>("thread_fork", { threadId });

/**
 * Ask a Thread's agent to shorten its own conversation. Only a confirmed press calls this. That it
 * happened is the agent's to report, and is a `context.compacted` event then.
 */
export const threadCompact = (threadId: string) => invoke<void>("thread_compact", { threadId });

/** One page as text. `text` is the whole of what an attachment of it is, marked as a quotation. */
export interface WebPageText {
  title: string | null;
  address: string;
  bytes: number;
  cut: boolean;
  text: string;
}

/** Fetch a public https page. Only the press of Fetch in the web page sheet calls this. */
export const webPageFetch = (address: string) => invoke<WebPageText>("web_page_fetch", { address });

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
  /** The Role it was launched under, as it was then; absent or null where none was. */
  role?: ThreadRole | null;
  /**
   * How Tervin launched it, kept so it can be resumed after a restart. Absent for a Thread
   * Tervin did not launch, one run in a container, one stopped since, or one from before.
   */
  launch?: { profile_id: string; task_id?: string | null; can_fork?: boolean } | null;
  /** `parent` is the Thread it was forked from (#915), the one place that link is kept. */
  lineage?: { parent: string | null };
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
 * wrote, which is what the surface says back. `expected` is the text the revision was made
 * from, and a file holding anything else now is refused as `changed_on_disk` (#246).
 */
export const planSave = (threadId: string, text: string, expected: string) =>
  invoke<string>("plan_save", { threadId, text, expected });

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

/** A question an agent's runtime asked, named as `question_resolve` takes it (spec 032). */
export const agentQuestionRef = (threadId: string, questionId: string) => `${threadId}#${questionId}`;

/**
 * Whether an agent's question can be answered now, from the session that asked it. Rejects with
 * why not; what it answers with is the digest {@link questionResolve} takes back.
 */
export const agentQuestion = (questionRef: string) =>
  invoke<{ text_sha256: string }>("agent_question", { questionRef });

/**
 * The person started interacting with a question's card: focus moved into it, or a key or a
 * pointer was pressed in it. Never called on display (review round 2's correction to spec 003).
 */
export const threadQuestionEngaged = (threadId: string, questionId: string) =>
  invoke<void>("thread_question_engaged", { threadId, questionId });

export const threadInfo = (threadId: string) =>
  invoke<ThreadInfo | null>("thread_info", { threadId });

/** Part of a stored Thread, oldest first, with what was left out of it (spec 037 US9). */
export interface ThreadPage {
  events: TervinEvent[];
  /** Older stored events that are not here, heartbeats aside. */
  omitted: number;
  /** Whether some of those are tool calls or file reads, because there were too many. */
  cut: boolean;
  /** Stored rows this build could not decode. */
  unreadable: number;
  /** The event to ask `before` for what is older, or null where nothing older is left out. */
  before: string | null;
}

/**
 * A Thread's newest `limit` stored events, and of the older ones every kind not in `mayOmit`.
 * With `before`, the `limit` events just older than that one and nothing left out between them.
 */
export const threadEvents = (threadId: string, limit: number, mayOmit: string[] = [], before: string | null = null) =>
  invoke<ThreadPage>("thread_events", { threadId, limit, mayOmit, before });

/** A Thread as Markdown: the text where no file was named, or the file it was written to. */
export interface ThreadExport {
  markdown: string | null;
  path: string | null;
  bytes: number;
}

/** `thread_export`: the host renders what it recorded; `destination` is a file the person chose. */
export const threadExport = (threadId: string, destination: string | null) =>
  invoke<ThreadExport>("thread_export", { threadId, destination });

export interface PreviewRow {
  id: number;
  /** Scheme, host and port: what the grant may reach. */
  address: string;
  /** The page as first opened; a grant opens its new window here. */
  opened: string;
  driving: { thread_id: string; name: string; session: number } | null;
  /** How the driving session's last action ended, in Tervin's words; null before the first. */
  last?: string | null;
}

export const previewOpen = (address: string) =>
  invoke<PreviewRow>("preview_open", { address });

/** The person's own window on an internet site. It answers nothing to list, read or drive (#940). */
export const internetOpen = (address: string) => invoke<void>("internet_open", { address });

/** The window that keeps sign-ins (#1038), as `browser_profile.rs` answers. */
export interface BrowserProfileStatus {
  /** Why this Mac cannot keep sign-ins, or null where it can. */
  unavailable: string | null;
  /** Something is kept, whether or not it can be opened. */
  there: boolean;
  last_used_ms: number | null;
  open: boolean;
  /** Null while the window is closed, and until it has first said. */
  sites: string[] | null;
}
export const browserProfileStatus = () => invoke<BrowserProfileStatus>("browser_profile_status");
/** `make` is the person's Make the profile. Waits for Touch ID and the Keychain. */
export const browserProfileOpen = (address: string, make: boolean) =>
  invoke<void>("browser_profile_open", { address, make });
export const browserProfileForget = () => invoke<void>("browser_profile_forget");

export const driveList = () => invoke<PreviewRow[]>("drive_list");

export const driveGrant = (previewId: number, threadId: string) =>
  invoke<PreviewRow>("drive_grant", { previewId, threadId });

export const driveStop = (previewId: number) =>
  invoke<void>("drive_stop", { previewId });

/** A message one agent wrote for another, waiting for the person's Send (#1034). */
export interface AgentLetter {
  id: number;
  thread_id: string;
  /** The receiving agent in words, for a Thread this window does not list. */
  to: string;
  /** Who Tervin found wrote it, never what the caller called itself. */
  author: string;
  text: string;
  at: string;
  sending: boolean;
  /** An earlier Send failed with nothing saying that it did not arrive. */
  unsure: boolean;
}

/** The waiting messages changed. It carries nothing: read them again. */
export const AGENT_LETTERS_EVENT = "agent://letters";

export const agentLetters = () => invoke<AgentLetter[]>("agent_letters");

/** The person's Send. The host frames it as another agent's words, and keeps one it could not send. */
export const agentLetterSend = (id: number) => invoke<string[]>("agent_letter_send", { id });

export const agentLetterDiscard = (id: number) => invoke<boolean>("agent_letter_discard", { id });

/** The Thread that may read every agent and propose, or null. */
export const assistantStatus = () => invoke<string | null>("assistant_status");

export const assistantStart = (threadId: string) => invoke<void>("assistant_start", { threadId });

/** Ends `threadId` and no other: another window can have chosen another since. */
export const assistantStop = (threadId: string) => invoke<void>("assistant_stop", { threadId });

/** Another Thread is the assistant, or none. It carries nothing: ask again. */
export const ASSISTANT_EVENT = "agent://assistant";

// ------------------------------------------------------ environment & settings

export const environment = () => invoke<ShellEnvironment>("environment");

/** One pane the daemon owns, from `daemon_status`. */
export interface DaemonPane {
  pane_id: string;
  alive: boolean;
}

/**
 * Whether the daemon answers now: `reachable` only after a pane list came back, on a
 * connection of the probe's own. `no_daemon` is a window that owns its own PTYs.
 */
export type DaemonStatus =
  | { kind: "no_daemon"; reason: string }
  | { kind: "daemon"; socket: string; reachable: boolean; panes: DaemonPane[]; error: string | null };

export const daemonStatus = () => invoke<DaemonStatus>("daemon_status");

/** One terminal the background process holds: what its shell is doing, read now (#992). */
export interface KeptTerminal {
  pane_id: string;
  program: string | null;
  cwd: string | null;
  /** The tab this window shows it in, counted from 1. */
  tab: number | null;
  /** Where it is in words, for a pane the number does not place: floating, docked, in a space. */
  at?: string | null;
  /** False where the process that holds it speaks another version. */
  showable: boolean;
}

export const keptTerminals = () => invoke<KeptTerminal[]>("kept_terminals");

export const keptTerminalEnd = (paneId: string) => invoke<void>("kept_terminal_end", { paneId });

export const shellIntegrationInstall = (shell: string) =>
  invoke<Record<string, unknown>>("shell_integration_install", { shell });

export const shellIntegrationUninstall = (shell: string) =>
  invoke<boolean>("shell_integration_uninstall", { shell });

export const aliasesReload = () => invoke<ShellAliases>("aliases_reload");

/**
 * Whether `name`, typed in a pane's `shell` in `cwd`, is proven to be no program, alias, function
 * or builtin (#971). False is every other answer, "Tervin cannot tell" included. The first call
 * starts one login zsh to ask it its names; no later one starts anything.
 */
export const programMissing = (name: string, shell: string, cwd: string) =>
  invoke<boolean>("program_missing", { name, shell, cwd });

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
  /** The options on the line, each with its line of that program's help, or null for none (#1008). */
  options: { option: string; help: string | null }[];
}

/**
 * What the user's own shell would offer for a partial command line.
 *
 * `cwd` is not decoration: `git checkout ` completes to the branches of the
 * repository it was asked from and to nothing at all outside one, so the pane's
 * directory is half the question. Null falls back to the project root.
 *
 * `whileTyping` is for a question nobody pressed a key to ask (#972): the shell answers or
 * nothing does, and no program is run for its `--help`, whatever Settings says.
 */
export const shellComplete = (line: string, cwd: string | null, whileTyping = false) =>
  invoke<ShellCompletions>("shell_complete", { line, cwd, whileTyping });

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

type Fields = Record<string, unknown>;

/** `settings_file::RowChange`: what one window changed of a row that every window has a copy of. */
export type RowChange =
  | { fields: { set?: Fields; drop?: string[]; drop_if?: Fields; absent?: Fields } }
  | { list: { by: string | null; put?: unknown[]; drop?: unknown[]; front?: boolean } };

/** Change part of a row; the host merges it into what is stored. See `settingsrows.ts`. */
export const settingsMerge = (key: string, change: RowChange) =>
  invoke<void>("settings_merge", { key, change });

/** Said to every window but the one that wrote the row. */
export const SETTING_CHANGED_EVENT = "settings://changed";
/** `settings_file::Changed`. */
export interface SettingChanged {
  key: string;
  emptiesPasteHistory: boolean;
}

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
/** One file of an extension (spec 058). Mirrors `extensions::FileView`. */
export interface ExtensionFile {
  path: string;
  bytes: number;
  sha256: string;
  adds: "manifest" | "program" | "palette" | "workflow" | "commands" | "nothing";
  /** Whether the installed copy of it can be run. */
  executable: boolean;
  /** What the palette or the workflow is called. */
  name: string | null;
  commands: WorkspaceCommand[];
}

/** One thing its program may ask Tervin for. Mirrors `extension_program::AskView`. */
export interface ExtensionAsk {
  ask: string;
  /** What it lets the program do, in Tervin's words. */
  means: string;
  /** Why the author says it asks. */
  reason: string;
}

/** What macOS keeps a program from. Mirrors `extension_program::ConfinementView`. */
export interface ExtensionConfinement {
  /** Why the author says it needs the network, or null where it is kept from it. */
  network: string | null;
  /** Why the author says it cannot be confined, or null where it is. */
  unconfined: string | null;
  /** Whether Tervin saw macOS do it since it was opened. Nothing says that macOS does before that. */
  checked: boolean;
  /** Why no confined program starts here, once that is known. */
  failed: string | null;
}

/** Mirrors `extension_program::ProgramView`. */
export interface ExtensionProgram {
  command: string;
  confinement: ExtensionConfinement;
  asks: ExtensionAsk[];
}

/** An installed extension's program as it stands now. Mirrors `extension_program::ProgramRow`. */
export interface ExtensionProgramRow {
  id: string;
  command: string;
  /** Sent back with a Start, which refuses if the copy is no longer the one this was read from. */
  digest: string;
  running: boolean;
  note: string;
  unmet: string[];
  /** Null only where nothing says it: a copy that cannot be read and was never started. */
  confinement: ExtensionConfinement | null;
  /** Read with the command and the digest, so a row is never two versions at once. */
  asks: ExtensionAsk[];
  /** The asks that are switched off. */
  withdrawn: string[];
  shown: SidecarGroup | null;
}

/** The Git address and the full commit an extension's files are from. Mirrors `extension_git::Origin`. */
export interface ExtensionOrigin {
  address: string;
  commit: string;
  /** What the person wrote for it. Null in a record from before Tervin kept that. */
  revision: string | null;
  /** GitHub's number for the repository. Null is "not known". */
  repository: number | null;
}

/** Where an extension's files are read from. Mirrors `extensions::Source`. */
export type ExtensionSource = ExtensionOrigin | { folder: string };

/** One side of a changed file. Mirrors `extension_update::Side`. */
export interface ExtensionFileSide {
  bytes: number;
  sha256: string;
  executable: boolean;
}

/** A file an update changes. Mirrors `extension_update::FileChange`. */
export interface ExtensionFileChange {
  path: string;
  /** Null for a file that is new. */
  was: ExtensionFileSide | null;
  /** Null for one that is gone. */
  now: ExtensionFileSide | null;
  /** Whether `hunks` is the whole difference, and why not. */
  shown: "text" | "same_bytes" | "not_text" | "too_long" | "not_compared";
  hunks: Hunk[];
}

/** What differs from the copy in use. Mirrors `extension_update::Changes`. */
export interface ExtensionChanges {
  /** The version in use. */
  version: string;
  publisher: "same_folder" | "same_repository" | "another_repository" | "elsewhere" | "not_known";
  from: ExtensionSource | null;
  /** `off` is one the person switched off before, which stays off. */
  asks: (ExtensionAsk & { off: boolean })[];
  dropped: string[];
  command: { was: string | null; now: string | null } | null;
  files: ExtensionFileChange[];
  /** What it would reach that the version in use does not, or null. */
  wider: ExtensionConfinement | null;
  /** Why Git could not compare the text, or null. */
  not_compared: string | null;
}

/** A folder read for the person to answer about. Mirrors `extensions::Sheet`. */
export interface ExtensionSheet {
  /** Empty where `origin` is given: the host holds those files itself. */
  folder: string;
  origin: ExtensionOrigin | null;
  id: string;
  version: string;
  /** Null for data alone. */
  program: ExtensionProgram | null;
  files: ExtensionFile[];
  digest: string;
  /** Which install this replaces, as the host named it, or null for none. Sent back as it is. */
  replaces: string | null;
  /** Whether the person switched off the one it replaces, which an install leaves as it is. */
  off: boolean;
  /** Null where nothing is installed or that copy is not the one agreed to. */
  update: ExtensionChanges | null;
  /** The catalogue whose entry these files are, by their digest. Null where none was asked. */
  listed: string | null;
}

/** That a catalogue revoked an installed extension's files. Mirrors `extension_catalogue::Revocation`. */
export interface ExtensionRevocation {
  sha256: string;
  by: string;
  /** The catalogue's words. */
  reason: string;
  at: string;
  /** Whether the person turned the extension on again over this one. */
  on: boolean;
}

/** One installed extension. Mirrors `extensions::Row`. */
export interface ExtensionRow {
  id: string;
  folder: string;
  version: string;
  /** Whether Tervin has a record of installing it. One it has none for cannot be removed here. */
  ours: boolean;
  /** Why nothing of it is used, or null when it is in use. */
  problem: string | null;
  /** Whether that is because the person switched it off, and nothing else. */
  off: boolean;
  program: ExtensionProgram | null;
  files: ExtensionFile[];
  /** Only while it is in use. `registerExtensionPalettes` checks each one. */
  palettes: unknown[];
  /** Null where Tervin has no record of it, and for a copy that changed. `at` is when it was installed. */
  origin: (ExtensionSource & { at: string }) | null;
  /** The version the last update replaced, which Tervin keeps. */
  previous: { version: string; digest: string; origin: (ExtensionSource & { at: string }) | null } | null;
  revoked: ExtensionRevocation[];
}

/** The person's Ghostty config, as `ghostty_config.rs` reads it. Mirrors `ghostty_config::Config`. */
export interface GhosttyConfig {
  files: { path: string; problem: string | null }[];
  lines: GhosttyLine[];
  themes: {
    name: string;
    light: boolean;
    dark: boolean;
    lines: GhosttyLine[];
    problem: string | null;
  }[];
}

export interface GhosttyLine {
  file: number;
  line: number;
  key: string | null;
  value: string | null;
  action: string | null;
  problem: string | null;
}

export const ghosttyConfig = () => invoke<GhosttyConfig>("ghostty_config");

export type OtherTerminal = "iterm2" | "terminal" | "alacritty";

/** `#rrggbb`, or null where the file does not say. */
export interface OtherTerminalColours {
  ansi: (string | null)[];
  foreground: string | null;
  cursor: string | null;
  background: string | null;
  /** Whether one was given in another space than sRGB and is read as sRGB. */
  other_space: boolean;
}

/** Another terminal's settings in Tervin's words (#1015): `Found` in `other_terminals.rs`. */
export interface OtherTerminalFound {
  files: { path: string; problem: string | null }[];
  settings: { name: string; field: string; value: string | number | boolean; note: string }[];
  keys: { name: string; keys: string; action: string; note: string }[];
  profiles: {
    name: string;
    main: boolean;
    opens: boolean;
    font_family: string | null;
    font_size: number | null;
    cwd: string | null;
    command: { shown: string; program: string | null; args: string[]; why: string | null } | null;
    colours: OtherTerminalColours | null;
  }[];
  left: { at: string; names: string[]; why: string }[];
}

/** Null when the person chose no file. The host opens the dialog, so no path is given here. */
export const otherTerminalSettings = (app: OtherTerminal, choose: boolean) =>
  invoke<OtherTerminalFound | null>("other_terminal_settings", { app, choose });

export const extensionList = () => invoke<ExtensionRow[]>("extension_list");

/** Read a folder: what is in it and a digest of all of it. Installs nothing. */
export const extensionInspect = (folder: string) =>
  invoke<ExtensionSheet>("extension_inspect", { folder });

/** Read a Git address at one commit, for the same sheet. This connects; installing does not. */
export const extensionFetch = (address: string, revision: string) =>
  invoke<ExtensionSheet>("extension_fetch", { address, revision });

/** Install what the sheet listed, if that is still what is there, and replace what it said. */
export const extensionInstall = ({ folder, origin, digest, replaces }: ExtensionSheet) =>
  origin
    ? invoke<ExtensionRow[]>("extension_install_fetched", { origin, digest, replaces })
    : invoke<ExtensionRow[]>("extension_install", { folder, digest, replaces });

/** Read where an installed one came from again, once. This connects for a Git address. `at` is the
 * row's, so a press never reads a source the row does not show. */
export const extensionCheck = (id: string, at: string, revision: string | null) =>
  invoke<ExtensionSheet>("extension_check", { id, at, revision });

/** Put back the version an update replaced, if it is still the one with `digest`. */
export const extensionGoBack = (id: string, digest: string) =>
  invoke<ExtensionRow[]>("extension_go_back", { id, digest });

export const extensionRemove = (id: string) => invoke<ExtensionRow[]>("extension_remove", { id });

export const extensionPrograms = () => invoke<ExtensionProgramRow[]>("extension_programs");

export const extensionStart = (id: string, digest: string) =>
  invoke<SidecarStarted>("extension_start", { id, digest });

export const extensionStop = (id: string) => invoke<void>("extension_stop", { id });

export const extensionLog = (id: string) => invoke<string | null>("extension_log", { id });

/** Switch one ask on or off. It holds from the program's next call. */
export const extensionAsk = (id: string, ask: string, allowed: boolean) =>
  invoke<void>("extension_ask", { id, ask, allowed });

/** What extensions have on panes: groups with badges and nothing else. The event has the same. */
export const EXTENSION_CONTRIBUTIONS_EVENT = "extension://contributions";
export const extensionContributions = () => invoke<ContributionsSnapshot>("extension_contributions");

export const extensionFormAnswer = (id: string, formId: string, answer: FormReply) =>
  invoke<void>("extension_form_answer", { id, formId, answer });

/** Switch one off, which stops its program, or on, over the revocations its row showed. Starts nothing. */
export const extensionSwitch = (id: string, on: boolean, revoked: ExtensionRevocation[]) =>
  invoke<ExtensionRow[]>("extension_switch", { id, on, revoked });

/** One extension a catalogue lists. Mirrors `extension_catalogue::Entry`. */
export interface CatalogueEntry {
  id: string;
  name: string;
  description: string;
  version: string;
  repository: string;
  commit: string;
  sha256: string;
  licence: string;
}

/** A catalogue the person added, as it was last read. Mirrors `extension_catalogue::Catalogue`. */
export interface Catalogue {
  address: string;
  /** The fingerprint that was agreed to. */
  key: string;
  number: number;
  commit: string;
  at: string;
  entries: CatalogueEntry[];
  /** Why a later read was stopped, or null where the last one was not. */
  stopped: { at: string; why: string } | null;
}

/** What is shown before a catalogue is added. Mirrors `extension_catalogue::Sheet`. */
export interface CatalogueSheet {
  address: string;
  commit: string;
  key: string;
  number: number;
  entries: number;
}

/** What is kept. Connects to nothing. */
export const catalogueList = () => invoke<Catalogue[]>("catalogue_list");

/** Read an address, for its key to be shown. This connects, and adds nothing. */
export const catalogueLook = (address: string) => invoke<CatalogueSheet>("catalogue_look", { address });

export const catalogueAdd = (address: string, key: string, commit: string) =>
  invoke<void>("catalogue_add", { address, key, commit });

/** Read an added one again. This connects. A read that was stopped is on its row, not an error. */
export const catalogueRead = (address: string) => invoke<void>("catalogue_read", { address });

export const catalogueRemove = (address: string) => invoke<void>("catalogue_remove", { address });

/** Read an entry's files for the sheet. This connects, and refuses files with another digest. */
export const catalogueFetch = (address: string, id: string, sha256: string) =>
  invoke<ExtensionSheet>("catalogue_fetch", { address, id, sha256 });

export interface SavedCommandView {
  id: string;
  name: string;
  template: string;
  description: string | null;
  uses: number;
  parameters: SavedParameter[];
  /** The extension it came from, or null for one the person saved. */
  extension: string | null;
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
 * `own` is this window's panes with a palette of their own, by the backend's id.
 */
export const colorSchemeSet = (dark: boolean, own: Record<string, boolean>) =>
  invoke<number>("color_scheme_set", { dark, own });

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
 * The count is sent rather than asked for, and that is what makes the Dock's badge and
 * the bar's one number instead of two that agree: `threadsNeedingUser` is the single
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

/** The quick terminal's chord, which is a second slot with its own status. */
export const quickTerminalStatus = () => invoke<HotkeyStatus>("quick_terminal_status");

/**
 * {@link hotkeySet} for the quick terminal. Also rejects the summon chord's own chord,
 * since one chord cannot do two things. No window exists until the chord is first pressed.
 */
export const quickTerminalSetChord = (accelerator: string | null) =>
  invoke<HotkeyStatus>("quick_terminal_set_chord", { accelerator });

/** The quick page has a question on screen, or no longer has one, so the host keeps it there. */
export const quickTerminalHold = (open: boolean) => invoke<void>("quick_terminal_hold", { open });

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

/**
 * One command line for what the person described, from a model endpoint (#566).
 *
 * Sends the description and a fixed instruction to the endpoint named, and nothing else.
 * The host refuses any runtime that is not a model endpoint, because an agent could act on
 * the words. The line comes back to be read and filled at the prompt; it is never run.
 */
export const proposeCommandLine = (runtimeId: string, description: string) =>
  invoke<string>("propose_command_line", { runtimeId, description });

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
  | { kind: "thread"; threadId: string }
  | { kind: "tab"; path: string }
  | { kind: "layout"; layoutId: string }
  | { kind: "settings"; page: string };

export const LINK_OPENED_EVENT = "link://opened";

/** Every link but a project's is held in the host until this window asks for it (#1003). */
export const LINK_WAITING_EVENT = "link://waiting";
export const linkNext = () => invoke<LinkOpened | null>("link_next");

// --------------------------------------------------- the project's .tervin/

/** A kind of thing a committed `.tervin/` directory can hold. */
export type WorkspaceMember =
  | "workflow"
  | "notebook"
  | "saved_commands"
  | "layout"
  | "triggers"
  | "sidecars"
  | "routing";

/** Mirrors `block_engine::routing_file::Rule`: one rule a `.tervin/routing.toml` proposes. */
export interface RepositoryRoutingRule {
  id: string;
  categories: string[];
  keywords: string[];
  /** A runtime id. */
  agent: string;
  enabled: boolean;
}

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
  /** What a `routing.toml` holds (spec 002). Empty for every other member. */
  routing: RepositoryRoutingRule[];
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

/** Mirrors `commands::WorkspacePolicy`: a file with a `problem` counts no rules. */
export interface WorkspacePolicy {
  rules: number;
  allows: number;
  problem: string | null;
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
  /** `policy.yaml`, which {@link consent} does not cover, or null when there is none. */
  policy: WorkspacePolicy | null;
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
  /** Where the answer about this project is stored, handed back with an answer (#492). */
  consent_key: string;
  /**
   * The revision of the answer stored there as this listing read it, handed back with a
   * grant: one given or taken back since is the later answer, and the grant is refused (#493).
   */
  revision: number;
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
 * so an answer cannot land on files that arrived after it was given. `project` is the
 * listing's `consent_key`: a withdrawal goes there, and a grant is refused with code
 * `project_changed` if another project is open by then. `revision` is the
 * listing's, and a grant is refused with code `consent_withdrawn` where the answer has been
 * given or taken back since. A withdrawal is never refused for its revision.
 */
export const workspaceDirConsent = (
  granted: boolean,
  digest: string,
  project: string,
  revision: number,
) => invoke<WorkspaceDirectory>("workspace_dir_consent", { granted, digest, project, revision });

/** A committed layout's text, the root it was read under and the digest consent covered. */
export interface CommittedLayout {
  text: string;
  root: string;
  digest: string;
}

/**
 * The text of a layout in `.tervin/layouts/`, exactly as discovery read and hashed it
 * (spec 051, T039).
 *
 * Refused with `workspace_not_enabled` unless the directory's consent covers it as it is
 * now; `path` is matched against the listing (`layouts/api.json`), never joined, and a path
 * not listed answers `no_such_layout`. Opens nothing: the window reviews the text first.
 */
export const workspaceLayoutRead = (path: string) =>
  invoke<CommittedLayout>("workspace_layout_read", { path });

/** Where one directory a committed layout names leads, as the host found it on disk. */
export type DirectoryAnswer =
  | { written: string; resolved: string }
  | {
      written: string;
      refused: "not_relative" | "too_long" | "missing" | "not_a_directory" | "outside";
      sentence: string;
    };

/** The answers to one directory question, and the canonical root they were made against. */
export interface DirectoryAnswers {
  root: string;
  answers: DirectoryAnswer[];
}

/**
 * Where each relative directory a committed layout names leads in the open project.
 *
 * Resolved only for a directory inside the repository; anything else is refused with a
 * sentence naming why, and where a link led. A preflight answer: the shell is started later,
 * by path, so the promise is "resolved and contained at the last check before the shell
 * starts". At most 32 directories, one per pane.
 */
export const workspaceLayoutDirs = (dirs: string[]) =>
  invoke<DirectoryAnswers>("workspace_layout_dirs", { dirs });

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
  /** When the loop guard turned it off; read only while it is off. */
  tripped?: string | null;
}

/** A trigger that is stored and not running, with the host's sentence saying why. */
export interface TriggerProblem {
  id: string;
  name: string;
  sentence: string;
}

/**
 * What stands for the project's triggers in force: the answer about the directory, and
 * whether it covers the files these were read from. `other_files` means the files there now
 * are approved and these came from others; Tervin loads the approved ones by itself (#444).
 */
export type TriggerConsent = WorkspaceConsent | { state: "other_files"; at: string };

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
   * What stands for the triggers above, which is what decides whether their `run` and
   * `start_thread` actions are dispatched. Read fresh when one of them fires, so this is
   * what stood a moment ago rather than a promise.
   */
  project_consent: TriggerConsent;
  problems: TriggerProblem[];
  /** How many are compiled and would be matched against output — both sets, and not the
   * same number as `triggers.length`, which is what `problems` explains. */
  in_force: number;
  max_enabled: number;
  max_stored: number;
  /** Set when the stored set could not be read at all. An empty `triggers` means "none
   * written"; this is what keeps it from also meaning "none readable". */
  unreadable: string | null;
  /** Which stored value `triggers` was read from; a save hands it back, and is refused with
   * `triggers_changed` when another window has saved since (#494). */
  revision: string;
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
  /**
   * The number the host kept this match under, handed back with the write or the launch
   * that carries it out so the host can refuse one that may not run any more (#470).
   * Null when there is nothing to run.
   */
  match: number | null;
  /**
   * Where the answer about the project this trigger came from is stored, for a trigger
   * out of a `.tervin/`; null for one from Settings. Beside `triggerId` because a project
   * trigger's id is its place in a file, which every project's first trigger shares.
   */
  project: string | null;
}

/** Why a committed trigger's `run` and `start_thread` did not travel with a match. */
export interface TriggerWithheld {
  /**
   * `stale` means the directory was enabled and the files have changed since — a `git
   * pull`. Told apart from never having answered, because it reads differently to
   * somebody watching a trigger they enabled stop working. `other_files` means the files
   * there now are approved and this trigger was read from others (#444).
   */
  reason: "unasked" | "stale" | "other_files";
  /** How many `run` actions were held back. */
  run: number;
  /** How many `start_thread` actions were held back. */
  startThread: number;
  /** Whether the pane is kept for this match until its Block finishes. False for a file nobody
   * ever approved, which must not stop the user's own triggers. */
  keepsPane: boolean;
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
 * `unnamed_trigger`, `too_many_triggers`, and `not_a_global_trigger` or
 * `project_trigger_id` for one marked as having come from the project's `.tervin/`, or
 * wearing the id of one that did, which is a set read from the project and not stored here.
 * And `triggers_changed`, when `revision` is no longer the stored set's: another window saved.
 */
export const triggersSave = (triggers: Trigger[], revision: string) =>
  invoke<TriggerSet>("triggers_save", { triggers, revision });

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
  /** Values the author offers, beside a field that takes any. */
  choices?: string[];
  /** A command whose lines are the choices. It runs only by {@link argumentChoicesRun}. */
  choices_command?: string;
}

/** Where an argument is written: a workflow by its handle, or a saved prompt by its name. */
export type ArgumentSource = { kind: "workflow"; path: string } | { kind: "prompt"; name: string };

/** What a press would run to fill an argument's list, and what Tervin Rules says of it. */
export interface ChoicesOffer {
  command: string;
  cwd: string;
  allowed: boolean;
  reason: string;
}

export interface ArgumentChoices {
  choices: string[];
  /** Lines with a character nobody would see in them, or too long. */
  left_out: number;
  truncated: boolean;
}

/** Runs nothing. */
export const argumentChoicesOffer = (source: ArgumentSource, argument: string) =>
  invoke<ChoicesOffer>("argument_choices_offer", { source, argument });

/** The press: the host runs `command` in `cwd` only where they are still what it would offer. */
export const argumentChoicesRun = (source: ArgumentSource, argument: string, command: string, cwd: string) =>
  invoke<ArgumentChoices>("argument_choices_run", { source, argument, command, cwd });

// ---------------------------------------------- saved prompts and sets of variables (#984)

/** One `arguments:` entry as its file has it. */
export interface PromptArgument {
  name: string;
  description?: string;
  default_value?: string | number | boolean;
  choices?: (string | number | boolean)[];
  choices_command?: string;
}

export interface SavedPrompt {
  name: string;
  text: string;
  description?: string;
  arguments?: PromptArgument[];
}

export interface SavedPromptView extends SavedPrompt {
  parameters: WorkflowParameter[];
}

export const savedPrompts = () => invoke<SavedPromptView[]>("saved_prompts");

/** `replaces` is the name of the prompt being edited, or null for a new one. */
export const savedPromptSave = (prompt: SavedPrompt, replaces: string | null) =>
  invoke<void>("saved_prompt_save", { prompt, replaces });

export const savedPromptDelete = (name: string) => invoke<void>("saved_prompt_delete", { name });

/** The text with its holes filled. It is put in the composer and never sent from here. */
export const savedPromptRender = (name: string, values: [string, string][]) =>
  invoke<string>("saved_prompt_render", { name, values });

/** A named set of variables. A secret is its name here: its value is never sent to the window. */
export interface VariableSet {
  id: string;
  name: string;
  variables?: Record<string, string>;
  secrets?: string[];
}

export const variableSets = () => invoke<VariableSet[]>("variable_sets");

/**
 * `typed` holds the secrets typed now, by name, and no command gives one back. `was` is the set as
 * its edit found it, or null for a new one. This and a delete answer with what they could not take
 * out of the Keychain, or null.
 */
export const variableSetSave = (set: VariableSet, typed: Record<string, string>, was: VariableSet | null) =>
  invoke<string | null>("variable_set_save", { set, typed, was });

export const variableSetDelete = (id: string) => invoke<string | null>("variable_set_delete", { id });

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
  /** The extension it came from, whose installing was the consent; null for the project's. */
  extension: string | null;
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
  extension: string | null;
}

/**
 * Every workflow in the open project's `.tervin/`, and the answer that stands for it, then the
 * ones the person's extensions add, which that answer is not about.
 */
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
 * `unresolved` is the *file* speaking, and it is deliberately not called "aged out":
 * retention never prunes a Block, and an id resolves to nothing when the reference arrived
 * with a pull from another machine, when this database was replaced or when the Block's
 * write failed, which Tervin cannot tell apart.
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
  /**
   * The file exactly as it was read, which a save names so a later edit is not lost. Null
   * for a notebook that is a link, whose save compares nothing.
   */
  text: string | null;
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
export const notebookSave = (
  path: string,
  document: { segments: NotebookSegment[] },
  expected: string | null,
) => invoke<NotebookView>("notebook_save", { path, document, expected });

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
 * `includeOutput` is the one route by which command output is written into a document;
 * {@link blockExport} writes one command's output to a file of its own.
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

/** An editor Tervin knows. No `path` and no `unproven` means it was looked for and is not there. */
export interface EditorRow {
  id: string;
  name: string;
  path: string | null;
  /** Why it could not be looked for. */
  unproven: string | null;
}

/** Mirrors `editor.rs`: `choice` is `tervin`, an editor's id, or `own` for `command`. */
export interface Editors {
  choice: string;
  command: string;
  editors: EditorRow[];
}

export const editorsList = () => invoke<Editors>("editors_list");
export const editorChoose = (choice: string, command: string | null) =>
  invoke<void>("editor_choose", { choice, command });

/** Open a file in the chosen editor. Refused with `no_editor` while files open in Tervin. */
export const openInEditor = (path: string, line: number | null, column: number | null, confirmed = false) =>
  invoke<OpenOutcome>("open_in_editor", { path, line, column, confirmed });

/** One rule for web addresses: `site` opens in the application at `app`, if it is still `found`. */
export interface WebLinkRule {
  site: string;
  name: string;
  app: string;
  found: boolean;
}

export const webLinkRules = () => invoke<WebLinkRule[]>("web_link_rules");
/** The host asks for the application and stores it. Null: the person chose none. */
export const webLinkRuleChoose = (site: string) => invoke<WebLinkRule[] | null>("web_link_rule_choose", { site });
export const webLinkRuleRemove = (site: string) => invoke<WebLinkRule[]>("web_link_rule_remove", { site });
/**
 * Open an address by its rule. False is the default browser's. The host says itself what went wrong,
 * so nothing but a page with no host behind it is caught here.
 */
export const webLinkOpen = (url: string) => invoke<boolean>("web_link_open", { url }).catch(() => false);

/** macOS's answer about starting Tervin at login, changed first when `on` is given. */
export interface LoginItem {
  on: boolean;
  said: string | null;
  available: boolean;
}
export const loginItem = (on: boolean | null = null) => invoke<LoginItem>("login_item", { on });

/** Whether the Dock icon is hidden, and why it cannot be. */
export interface DockIcon {
  hidden: boolean;
  /** What is stored, which the next start tries again. */
  wanted: boolean;
  refused: string | null;
}
export const dockIcon = (hidden: boolean | null = null) => invoke<DockIcon>("dock_icon", { hidden });

/** `dock_icon.rs`'s `PICTURES`: the built icon, and the three `scripts/app-icons.mjs` draws. */
export type AppIconName = "standard" | "light" | "grey" | "mono";
/** Which picture the running app's Dock icon has, and each one as a `data:` address (#1020). */
export interface AppIcon {
  choice: AppIconName;
  pictures: [AppIconName, string][];
}
export const appIcon = (choice: AppIconName | null = null) => invoke<AppIcon>("app_icon", { choice });

/** A `.command` file opened from Finder. Mirrors `command_file::Shown`. */
export interface CommandFile {
  id: number;
  path: string;
  target: string | null;
  text: string | null;
  refused: string | null;
  /** The program that brought it, or an empty string where macOS's mark names none. */
  from_internet: string | null;
  rules: string | null;
  line: string;
  cwd: string;
  seal: string;
}
export const COMMAND_FILE_EVENT = "command-file://opened";
export const commandFileNext = () => invoke<CommandFile | null>("command_file_next");
/** Raise what Tervin Rules ask about in the file, for the shell in `pane`: the requests to wait for. */
export const commandFileAsk = (id: number, seal: string, pane: string) =>
  invoke<string[]>("command_file_ask", { id, seal, pane });
export const commandFileCheck = (id: number, seal: string, pane: string) =>
  invoke<void>("command_file_check", { id, seal, pane });
export const commandFileClose = (id: number) => invoke<void>("command_file_close", { id });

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

/** Ask the person for a picture to go behind the terminal (#995): its bytes, none if they chose none. */
export const terminalImageChoose = () => invoke<ArrayBuffer>("terminal_image_choose");

/** Store the picture last chosen, which this page has drawn, or let it go. */
export const terminalImageKeep = (keep: boolean) => invoke<void>("terminal_image_keep", { keep });

export const terminalImageRemove = () => invoke<void>("terminal_image_remove");

/** The copy's bytes. It takes no path: what the page can read is that one file. */
export const terminalImageRead = () => invoke<ArrayBuffer>("terminal_image_read");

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
  program: "tmux";
  name: string;
  detail: string | null;
  attached: boolean;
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

/** One copy between this Mac and a host. `name` is what it is called here, on the way from one. */
export interface CopyRequest {
  alias: string;
  way: "to_host" | "from_host";
  local: string;
  remote: string;
  name: string;
}

/** A copy as words, the folder to make first, and for a whole folder every name it brings and leaves. */
export interface CopyPlan {
  make: string | null;
  argv: string[];
  /** What gives a folder its own name once it is whole; empty for anything else. */
  then: string[];
  notes: string[];
  names: string[];
  left_out: string[];
}

/** The `scp` command that makes a copy. Runs nothing and reaches no host. */
export const hostCopyPlan = (request: CopyRequest) => invoke<CopyPlan>("host_copy_plan", { request });

/** The `sftp` command for a whole folder (#1026). Asks the host for its names, and copies nothing. */
export const hostCopyFolder = (request: CopyRequest, leaveOut: boolean) =>
  invoke<CopyPlan>("host_copy_folder", { request, leaveOut });

/** A machine on the person's tailnet: what `ssh` is given, and what Tailscale said of it. */
export interface TailscaleMachine {
  address: string;
  /** Its address, where `address` is a name that needs Tailscale's DNS. */
  ip: string | null;
  online: boolean | null;
}

/** Runs `tailscale status --json` once. Refused with the reason where there is no list. */
export const tailscaleMachines = () =>
  invoke<{ machines: TailscaleMachine[]; unreadable: number }>("tailscale_machines");

export interface Connections {
  shells: ShellProfile[];
  ssh_hosts: SshHostInfo[];
  ssh_warnings: string[];
  multiplexers: MultiplexerSession[];
  wsl: WslDistribution[];
  /**
   * What attaching a tmux session as native tabs can and cannot do, stated by the
   * backend from what its tests exercised. The note is shown verbatim beside the
   * button it gates — never summarised into a promise.
   */
  tmux_control_mode: CapabilityLevel;
  /** Whether a host can be opened with `mosh`, and what was not seen of it. */
  mosh?: CapabilityLevel;
}

/** What a pane can be attached to. Mirrors `session_manager::SessionKind`. */
export type SessionKind =
  | { kind: "shell"; profile_id: string }
  | { kind: "ssh"; alias: string }
  | { kind: "mosh"; alias: string }
  | { kind: "multiplexer"; program: "tmux"; session: string }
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
  /** How its panes stand, where the tab is kept in step with tmux (#967). */
  layout?: TmuxCcNode;
  /** The size in cells tmux keeps the window at where that is not this window's to choose (#1005). */
  held?: [cols: number, rows: number];
  /** Another client shows it too, and tmux keeps it no larger than it is drawn here. */
  shared?: boolean;
  /** The pane that fills the window, where tmux has it so. */
  zoomed?: string;
}

/** A tmux window's splits, with sizes in cells. */
export type TmuxCcNode =
  | { type: "leaf"; paneId: string }
  | { type: "split"; direction: "row" | "column"; children: TmuxCcNode[]; sizes: number[] };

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
  /** The whole session as it stands now, where that is not what the window last heard. */
  | ({ kind: "arranged" } & TmuxCcAttached)
  | { kind: "windowAdd"; connectionId: string; window: string }
  | { kind: "windowClose"; connectionId: string; window: string; paneIds: string[] }
  | { kind: "windowRenamed"; connectionId: string; window: string; name: string }
  /** What was typed at a prompt that shows nothing may not have reached it. `reason` holds none of it. */
  | { kind: "notTyped"; connectionId: string; paneId: string; reason: string }
  | {
      kind: "ended";
      connectionId: string;
      reason: string | null;
      paneIds: string[];
      /** This machine's clock when the stream last carried anything. */
      lastHeardAt?: string;
    };

/**
 * Attach a tmux session in control mode: a tab per window, a split per pane.
 *
 * `cols`/`rows` state this client's size to tmux until its panes are drawn. `host` is an
 * alias from the ssh config, and `createIn` a directory on this Mac to start the session in,
 * where `session` may be empty for a name tmux picks.
 */
export const tmuxCcAttach = (
  session: string,
  cols: number,
  rows: number,
  where: { host?: string; createIn?: string } = {},
) =>
  invoke<TmuxCcAttached>("tmux_cc_attach", {
    session,
    cols,
    rows,
    host: where.host ?? null,
    createIn: where.createIn ?? null,
  });

/** What a tab drawn from tmux can ask of it. The two that end something say so in their name. */
export type TmuxCcAct =
  | { do: "newWindow" | "splitRight" | "splitDown" | "killPane" | "zoom" | "unzoom" | "breakPane" }
  | { do: "killWindow"; window: string; panes: string[] }
  | { do: "swap" | "movePane"; withPane: string }
  | { do: "moveWindow"; window: string; beside: string; after: boolean };

/** Run what was pressed in a tmux tab in tmux. Answers tmux's name for a pane it made. */
export const tmuxCcRun = (paneId: string, act: TmuxCcAct) =>
  invoke<string | null>("tmux_cc_run", { paneId, act });

/** A tmux session on a host in the ssh config. */
export interface TmuxHostSession {
  name: string;
  windows: number;
  attached: boolean;
  /** Tervin gave it its name, for a Task's run or a kept shell. */
  ours: boolean;
}

/** Ask one host which tmux sessions it has: one connection, made when this is called. */
export const tmuxHostSessions = (alias: string) =>
  invoke<TmuxHostSession[]>("tmux_host_sessions", { alias });

/**
 * Bind where one control-mode pane's bytes go. The first thing the channel carries
 * is the pane's current screen, then the live stream: raw bytes both, exactly as
 * `ptySpawn`'s output channel is.
 *
 * Answers what is known of its shell (#991): null for one that has yet to speak, and for a pane
 * that is not recorded, as one on a host is not.
 */
export const tmuxCcOpenPane = (paneId: string, onOutput: OnOutput) =>
  invoke<PaneIntegrationEvent | null>("tmux_cc_open_pane", { paneId, onOutput: outputChannel(onOutput) });

/**
 * Detach one control-mode connection. The session keeps running under tmux; the
 * `ended` event follows on the stream itself, so the panes hear about it the same
 * way they would if the server had hung up.
 */
export const tmuxCcDetach = (connectionId: string) =>
  invoke<void>("tmux_cc_detach", { connectionId });

// ---------------------------------------------------------------- a shell kept on a host

/** Mirrors `remote::shell::Sheet`: every byte Open would send. Handed back unchanged at Open. */
export interface RemoteShellSheet {
  alias: string;
  folder: string;
  session: string;
  resolved: string;
  hostKeys: string[];
  commandLine: string;
  script: string;
  attachLine: string;
  options: string;
  crosses: string[];
}

/** Mirrors `remote::shell::Kept`: what this machine keeps of one shell, and no output of it. */
export interface RemoteShell {
  alias: string;
  folder: string;
  session: string;
  hostKey: string;
  openedAt: string;
  /** Null where Tervin could not confirm that the shell was made. */
  lastHeardAt: string | null;
  /** When tmux there last said it has no such session. */
  missingAt: string | null;
}

/** The shells kept on hosts. Contacts none of them. */
export const remoteShells = () => invoke<RemoteShell[]>("remote_shells");
/** What Open would send, read from this machine's ssh config alone. */
export const remoteShellPreview = (alias: string, folder: string) =>
  invoke<RemoteShellSheet>("remote_shell_preview", { alias, folder });
export const remoteShellOpen = (shown: RemoteShellSheet, cols: number, rows: number) =>
  invoke<RemoteReconnected>("remote_shell_open", { shown, cols, rows });
/** One press, one host. */
export const remoteShellReconnect = (session: string, cols: number, rows: number) =>
  invoke<RemoteReconnected>("remote_shell_reconnect", { session, cols, rows });
/** End the shell and what runs in it; the answer is what tmux there said. */
export const remoteShellEnd = (session: string) => invoke<string>("remote_shell_end", { session });
/** Take it off the list. Ends nothing on the host. */
export const remoteShellForget = (session: string) =>
  invoke<void>("remote_shell_forget", { session });

/** Mirrors `remote::read::ReadSheet`: everything a read of a kept shell's folder can send. */
export interface HostReadSheet {
  session: string;
  alias: string;
  folder: string;
  resolved: string;
  hostKeys: string[];
  commandLine: string;
  options: string;
  start: string;
  reads: { what: string; script: string }[];
  crosses: string[];
}

/** One read there. A path is relative to the shell's folder, and a diff's to the repository's top. */
export type HostAsk =
  | { kind: "folder"; path: string }
  | { kind: "file"; path: string }
  | { kind: "status" }
  | { kind: "diff"; path: string; from: string | null; staged: boolean }
  | { kind: "text"; words: string }
  | { kind: "names"; words: string };

export interface HostEntry {
  name: string;
  is_dir: boolean;
  symlink: boolean;
  opens: boolean;
}

export interface HostHit {
  path: string;
  opens: boolean;
  line: number | null;
  text: string | null;
}

export type HostFound =
  | { kind: "folder"; entries: HostEntry[] }
  | { kind: "file"; text: string }
  | { kind: "status"; status: RepoStatus; prefix: string }
  | { kind: "diff"; files: FileDiff[] }
  | { kind: "hits"; hits: HostHit[] };

/** That machine's report. `notes` says what is missing from it. */
export interface HostReadAnswer {
  found: HostFound;
  notes: string[];
  at: string;
}

/** The sheet, and the name of the yes it was given since Tervin started, if any. Reaches no host. */
export const remoteReadSheet = (session: string) =>
  invoke<[HostReadSheet, string | null]>("remote_read_sheet", { session });
/** The name of the yes, which each read sends back. */
export const remoteReadAgree = (shown: HostReadSheet) => invoke<string>("remote_read_agree", { shown });
/** One press, one connection. */
export const remoteRead = (session: string, agreement: string, ask: HostAsk) =>
  invoke<HostReadAnswer>("remote_read", { session, agreement, ask });

/** How a line for a kept shell ended. `typed` is not that it ran: nothing sees that there. */
export type HostLineEnd =
  | { kind: "typed" | "unknown"; host: string }
  | { kind: "denied" | "not_typed"; reason: string };

/**
 * One line the person ran, for a shell kept on a host: the host puts it to them and types it there
 * itself on approval (spec 057, slice 4). `held` hears the request's id once it waits.
 */
export function remoteShellLine(
  pane: string,
  command: string,
  held: (requestId: string) => void,
): Promise<HostLineEnd> {
  const channel = new Channel<string>();
  channel.onmessage = held;
  return invoke<HostLineEnd>("remote_shell_line", { pane, command, held: channel });
}

/** The Tasks of a kept shell's folder, and which folder on which machine (spec 057, slice 3). */
export interface HostBoard {
  alias: string;
  folder: string;
  cards: TaskCard[];
}
export type HostStep = "review" | "send_back" | "reject" | "done" | "delete";

/** Named by the shell and never by a machine or a path. Reaches no host. */
export const remoteBoard = (session: string) => invoke<HostBoard>("remote_board", { session });
export const remoteBoardFile = (session: string, title: string, criteria: string[]) =>
  invoke<TaskCard>("remote_board_file", { session, title, criteria });
/** `run` is the card's `thread_id`: refused where the Task was launched again since. Its answer is that a run was not stopped, or null. Reaches no host. */
export const remoteBoardStep = (session: string, taskId: string, step: HostStep, run: string | null, note?: string) =>
  invoke<string | null>("remote_board_step", { session, taskId, step, run, note });
/** Asks the host which commit the folder is on: one press, one connection. Its answer is the ticket of that press. */
export const remoteBoardLook = (session: string, agreement: string) =>
  invoke<string>("remote_board_look", { session, agreement });
/** Reaches no host: it is composed from what the look was told. */
export const remoteBoardPreview = (session: string, ticket: string, draft: LaunchDraft) =>
  invoke<LaunchPreview>("remote_board_preview", { session, ticket, draft });
export const remoteBoardLaunch = (session: string, ticket: string, draft: LaunchDraft) =>
  invoke<Task>("remote_board_launch", { session, ticket, draft });
export const remoteBoardReconnect = (session: string, taskId: string, cols: number, rows: number) =>
  invoke<RemoteReconnected>("remote_board_reconnect", { session, taskId, cols, rows });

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

/** One line of one file that matched. Mirrors `file_index::grep::Hit`. */
export interface TextHit {
  /** Below the `root` it came with. */
  path: string;
  line: number;
  text: string;
}

/** What was found since the last of these. Mirrors `text_search::Found`. */
export interface TextFound {
  root: string;
  files: number;
  hits: TextHit[];
}

/** What a search read, and what it did not. Mirrors `file_index::grep::Report`. */
export interface TextReport {
  files: number;
  matches: number;
  stopped: "asked" | "matches" | "time" | null;
  too_large: number;
  not_text: number;
  unreadable: number;
  long_lines: number;
  cut_files: number;
  too_deep: number;
}

/** Search the text of the open project's files, as they are now. `stop` ends it early. */
export function textSearch(
  query: string,
  options: { regex: boolean; caseSensitive: boolean; limit: number },
  onFound: (found: TextFound) => void,
): { done: Promise<TextReport>; stop: () => void } {
  const id = crypto.randomUUID();
  const channel = new Channel<TextFound>();
  channel.onmessage = onFound;
  const { regex, caseSensitive, limit } = options;
  let ended = false;
  return {
    done: invoke<TextReport>("text_search", {
      request: { id, query, regex, case_sensitive: caseSensitive, limit },
      onFound: channel,
    }).finally(() => {
      ended = true;
    }),
    // A stop that is not delivered costs the rest of a bounded search and nothing on screen.
    // One for a search that has ended is not sent: the host would keep it for a start.
    stop: () => {
      if (!ended) void invoke("text_search_stop", { id }).catch(() => {});
    },
  };
}

// ------------------------------------------------------------------ tasks

/**
 * What kind of background work a task is.
 *
 * A closed set on both sides: `tervin_core::task::TaskKind` gains a variant together
 * with the code that produces one, so a kind arriving here that this union does not
 * name means the host is newer than the interface rather than that a task was
 * mis-typed.
 */
export type TaskKind = "project_index" | "history_retention" | "knowledge_index";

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

/**
 * One unit of background work. `tervin_core::task::Task`.
 *
 * **Named `BackgroundTask` and not `Task`**, for the reason `tervin-core`'s
 * `BackgroundTaskId` carries the same prefix: phase 3 gives the board's own Task the plain
 * name, and Rust can hold two structs called `Task` in two crates where this module cannot
 * hold two interfaces. The two are unrelated: this one is an index walk or a retention
 * prune, and the board's is a card somebody filed.
 */
export interface BackgroundTask {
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
export const tasksList = () => invoke<BackgroundTask[]>("tasks_list");

/**
 * Where a task change arrives, carrying the whole task each time.
 *
 * One event for started, finished and everything between — `tasks.rs` explains why
 * that is one name rather than a pair — so a listener that re-renders from the
 * payload cannot end up showing half an update.
 */
export const TASK_EVENT = "task://changed";

// ----------------------------------------------------- the machine's own load

/**
 * The part of one figure that belongs to processes Tervin started.
 * `system_load::Share`.
 *
 * `percent` is on the same denominator as the figure it is a share of, so the two are
 * read against each other: 8 out of a machine's 34 rather than 8% of the 34.
 */
export interface LoadShare {
  percent: number;
  /** How many processes it was summed from. Never zero — a share of nothing is absent. */
  processes: number;
  /**
   * Why the figure is a lower bound rather than a total, when it is one.
   *
   * `null` is the claim that every process Tervin started was found and counted.
   * Anything else and the interface says "at least", because a walk that missed a
   * descendant and one that did not are different claims.
   */
  floor: string | null;
}

/**
 * One figure, or the reason there is not one. `system_load::Reading`.
 *
 * Two arms rather than a number beside a note, for the reason `CapabilityLevel` has
 * four: a shape that can carry a figure and a failure at once is a shape in which a
 * surface draws the figure and drops the failure.
 *
 * `share` is `null` when nothing Tervin started is running, which is an absence and not
 * a zero. The host refuses *both* figures rather than reporting one with no share, so a
 * `null` share here always means "looked, and there is nothing" and never "could not
 * look".
 */
export type LoadReading =
  | { state: "observed"; percent: number; share: LoadShare | null }
  | { state: "refused"; reason: string };

/** What the machine is doing, and how much of it Tervin started. `system_load::SystemLoad`. */
export interface SystemLoad {
  cpu: LoadReading;
  memory: LoadReading;
}

/**
 * Read the machine now.
 *
 * Two subprocesses on the host, so it is polled rather than subscribed to, and the
 * status bar owns the interval and the reason for it.
 */
export const systemLoad = () => invoke<SystemLoad>("system_load");

// ----------------------------------------------------- node and pnpm

/**
 * What Tervin can say about one program on this machine. `toolchain::Tool`.
 *
 * Three arms because there are three sentences, and the two that are not a version are
 * the ones worth keeping apart. `not_installed` is an *observation*: the login shell
 * answered and neither PATH has it. `unknown` is "Tervin could not check", which a shell
 * that would not answer produces, and which is never evidence of an absence. Collapsing
 * the second into the first is the bug `tervin_core::binaries` exists to prevent, and a
 * status bar is exactly where it would come back.
 *
 * Every arm carries a sentence, so the field that draws it always has a whole value to
 * put in its tooltip.
 */
export type ToolVersion =
  | { state: "version"; text: string; note: string }
  | { state: "not_installed"; reason: string }
  | { state: "unknown"; reason: string };

/** The two versions the strip under the terminal well draws. `toolchain::Toolchain`. */
export interface Toolchain {
  node: ToolVersion;
  pnpm: ToolVersion;
}

/**
 * Read both versions.
 *
 * Asked once, not polled. A version changes when somebody installs a different one, which
 * they do from a shell this process is not watching, so the host keeps the answer for the
 * life of the process — every answer that will not change, and none that might.
 */
export const toolchain = () => invoke<Toolchain>("toolchain");

// ----------------------------------------------------- the work model: Specs

/**
 * Where a Spec is in its own lifecycle. `tervin_core::work::SpecStatus`, five arms.
 *
 * Five and not SCF's eight, and the reason is that crate's: SCF's three extra arms
 * are review decisions a Tervin Spec does not route through. A word arriving here that
 * this union does not name means the host is newer than the interface.
 */
export type SpecStatus = "draft" | "clarifying" | "approved" | "executing" | "done";

/** How many agents a Task launched under a Spec runs with. */
export type ExecutionMode = "single_agent" | "supervised_multi_agent";

/** What a spec-kit feature's directory holds (spec 001). */
export interface SpeckitFacts {
  /** The `Status` in the file's own header, as written. Not a `SpecStatus`. */
  status: string | null;
  plan: boolean;
  tasks: boolean;
  checklists: boolean;
}

/**
 * One Spec, as a row in the list.
 *
 * Every count is of something read from the file rather than of something the board
 * decided. `criteria_met` over `criteria_total` is the only fraction in this group and
 * it is a real one: the criteria somebody wrote are the denominator, which is the rule
 * `docs/INDICATION.md` states and the reason no other count here has a total.
 */
export interface SpecSummary {
  /**
   * The board's own id, minted when the row was filed.
   *
   * Not the id in the file's frontmatter, which is `declared_id`. Ruling R16: the board
   * is one database for the whole machine and a Spec is identified by its project and
   * its file name, so a file a stranger wrote cannot name a row in it.
   */
  id: string;
  /** The project this Spec belongs to, as the key the board is scoped by. */
  project_root: string;
  /** The `<slug>` of `.tervin/specs/<slug>.md`, which is how the Spec is found. */
  slug: string;
  /** The id the file's frontmatter claims, where it claims one. Reported, never a key. */
  declared_id: string | null;
  title: string;
  status: SpecStatus;
  /** The file's absolute path, which is what a reader copies into an editor. */
  path: string;
  repos: string[];
  execution_mode: ExecutionMode;
  skill_profile: string | null;
  open_questions: number;
  criteria_total: number;
  criteria_met: number;
  /** How many lines of the file the host could not place in a section. */
  unparsed_lines: number;
  /**
   * Why the file could not be read, or its header could not be parsed.
   *
   * `null` is "nothing went wrong" and never "nothing was checked". A Spec too large to
   * read is still in the list, with this saying so, because a file left out of a list
   * looks exactly like a file that is not there.
   */
  problem: string | null;
  /** Whether the directory held more spec files than the host lists. */
  listing_truncated: boolean;
  /**
   * The digest of the text this summary was built from, or `null` where there was none.
   *
   * What `specApprove` is given back. An approval names the text that was shown, so the
   * surface has to be able to say which text that was.
   */
  hash: string | null;
  /**
   * The digest that was approved, where an approval is current.
   *
   * Beside `hash` rather than instead of it, because the interesting case is the two
   * differing: a Spec approved and then edited on disk is still `approved` and is no
   * longer the document anybody approved.
   */
  approved_hash: string | null;
  updated_at: string;
  approved_at: string | null;
  /**
   * What spec-kit's directory holds, for a row that is one of its features under `specs/`
   * rather than a file under `.tervin/specs/`. Absent or null is Tervin's own Spec. A
   * feature is read and never written: every command that writes a Spec refuses its id.
   */
  speckit?: SpeckitFacts | null;
}

/** One acceptance criterion, as the checklist item the file holds. */
export interface SpecCriterion {
  text: string;
  met: boolean;
  /** The test the item named, where it named one. */
  test_name: string | null;
  /** The `C1:` the line opens with, where it carries one (spec 023). */
  id?: string | null;
  /** The requirement ids its `(for: ...)` names (spec 023). */
  req_refs?: string[];
}

/**
 * Who asked a question a person answers here (spec 032). Bound to `DecisionSource` in
 * `crates/tervin-work/src/model.rs` by `the_question_sources_the_row_draws_are_the_ones_the_record_stores`.
 */
export const DECISION_SOURCES = ["tervin-spec", "speckit-marker", "orbit", "clarify", "agent"] as const;
export type DecisionSource = (typeof DECISION_SOURCES)[number];

/** A recorded answer, as a row draws it. */
export interface DecisionView {
  answer: string;
  chosen_option: string | null;
  decided_at: string;
  /** The producer's own id for it, as Orbit's `dec-answer-<q>`. */
  foreign_id: string | null;
  unblocks: string[];
  /** Whether Save has written it into the file (a spec-kit answer). */
  written_to_file: boolean;
}

/** One open question, joined to the resolution the board holds for it. */
export interface SpecQuestion {
  /** The question's key within its source. {@link questionResolve} names one question by this. */
  id: string;
  text: string;
  /** What settles it, or null while it is open. A spec-kit question's is its file's alone. */
  resolution: string | null;
  resolved_at: string | null;
  source: DecisionSource;
  /** The answer a person gave here, where one was. A spec-kit one is open until Save writes it. */
  decision: DecisionView | null;
  /** What the agent wrote beside the question, on a row a Grill (spec 018) or a Clarify raised. */
  asked?: GrillAsk | null;
}

/** A Grill's or a Clarify's question as its agent asked it. An agent's words: drawn as text, never acted on. */
export interface GrillAsk {
  /** Null where the Task was deleted since, and on a Clarify's, which has none. */
  task_key: string | null;
  question: {
    changes: string[];
    evidence: string[];
    options: { label: string; description: string; consequences: string }[];
    recommendation: string;
    recommendation_reason: string;
  } | null;
}

/** What a Task's newest Grill, or a feature's newest Clarify, left beside the questions it raised, read again from its Thread. */
export interface GrillView {
  /** Null on a Clarify's, which claims no Task and assumes nothing. */
  task_id: string | null;
  task_key: string;
  /** What it answered for itself, each with its reason. */
  assumed: { id: string; question: string; option: string; reason: string }[];
  /** What of its answer is not a question, as written. `key` is empty for the whole message. */
  raw: { key: string; text: string; note: string | null }[];
  /** Why there is neither, where nothing could be read. */
  problem: string | null;
  /** How many open questions this read filed that an earlier one had not. */
  filed: number;
}

/** What a Resolve recorded, and the Spec read again after it (null, and why, where that read failed). */
export interface QuestionResolved {
  /** Null only for an agent's question asked with others: held, unsent, until each has an answer. */
  decision: DecisionView | null;
  spec: SpecDetail | null;
  reread_problem: string | null;
}

/**
 * Something validation found, and whether it stands between this Spec and approval.
 *
 * `blocks_approval` is a field rather than a severity word with a rule attached, because
 * the two questions have different answers: no acceptance criteria is worth saying and
 * stops nobody, and an unresolved question stops everybody.
 */
export interface SpecFinding {
  /** `frontmatter`, `section`, `question`, `file`, `identity`, `template`, `traceability`. */
  kind: string;
  message: string;
  blocks_approval: boolean;
}

/** A Spec in full: the row, the file, and what the two say together. */
export interface SpecDetail {
  summary: SpecSummary;
  /** The file exactly as it is on disk. Empty where it could not be read. */
  text: string;
  requirements: string;
  criteria: SpecCriterion[];
  questions: SpecQuestion[];
  constraints: string;
  decisions: string;
  /**
   * Every line the host could not classify, verbatim and in the file's order.
   *
   * Section 6's clause for this surface: unparsed lines are shown raw. A surface that
   * dropped them would be quietly incomplete about somebody's own document.
   */
  raw: string[];
  read_problem: string | null;
  frontmatter_problem: string | null;
  findings: SpecFinding[];
  /** How many Tasks the board holds under this Spec. The rows are the Board's. */
  task_count: number;
  /** The `tasks.md` of a spec-kit feature that has one. Absent for Tervin's own Specs. */
  tasks_md?: TasksMd | null;
  /** The Requirements section a line at a time, with the ids `R1:` gives (spec 023). */
  requirement_rows: Requirement[];
  /** One row per requirement with an id, each hop drawn only where a link exists. */
  trace: TraceRow[];
  /** Every answer on record that this Spec's questions and its Tasks' runs were given, oldest first. */
  decided: DecidedRow[];
}

/** One answer on record, by the question as it was asked (spec 032). */
export interface DecidedRow {
  question: string;
  source: DecisionSource;
  decision: DecisionView;
  /** The Task whose run asked it. */
  task_key: string | null;
  /** Whether the file still asks it, or null for one never in a file, or where the file could not be read. */
  asked: boolean | null;
}

/** One requirement line, with the id an `R1:` prefix gave it. */
export interface Requirement {
  id: string | null;
  text: string;
}

/**
 * A requirement and the hops a link exists for (spec 023 US1). An empty list is a hop with no
 * link. `tag` is `Open`, `Met`, or Warden's word for the test's latest execution, which the
 * host gives only with the execution named in `sub`.
 */
export interface TraceRow {
  requirement_id: string;
  text: string;
  criterion_ids: string[];
  task_keys: string[];
  test_keys: string[];
  tag: string;
  sub: string;
  /** The execution behind a Warden word. */
  execution_id: string | null;
}

/** A Spec's rows with Warden's answers, and the Run that made each execution still known here. */
export interface WardenTrace {
  rows: TraceRow[];
  runs: Record<string, string>;
}
/** On a press only: runs the Warden CLI at `shown`, and nothing where that is not it any more. */
export const specTraceWarden = (specId: string, shown: string) =>
  invoke<WardenTrace>("spec_trace_warden", { specId, shown });

/** What `specApprove` did, or why it did nothing. */
export interface SpecApproval {
  approved: boolean;
  /** Why not, in the words the surface shows. `null` when it was approved. */
  refused_because: string | null;
  /** How many Tasks moved out of `backlog` into `ready_for_agent`. */
  promoted: number;
  spec: SpecDetail;
}

/**
 * Every Spec in the open project.
 *
 * A Spec is two halves and this reads both: the file under `.tervin/specs/`, which is
 * committed and arrives with `git clone`, and the review state the board holds for it.
 * A file the board has never seen is adopted as a draft, so the list is the files and
 * the database follows them rather than the other way round.
 */
export const specList = () => invoke<SpecSummary[]>("spec_list");

/** One check of a Task's last run. */
export interface TaskGate {
  position: number;
  name: string;
  command: string;
  /** `unverified` is every ending that is not an exit code: refused, stopped, not started. */
  result: "pass" | "fail" | "unverified";
  /** What Tervin observed, in words: "exit 1". */
  said: string;
  /** The end of what it printed. */
  output: string;
  at: string;
}

/** One of a project's checks, run on a Task's branch when its Thread finishes. */
export interface ProjectGate {
  name: string;
  command: string;
}

export interface ProjectGateRow extends ProjectGate {
  /** Why the program it starts with was not found, or null. */
  note: string | null;
}

/** A spec-kit feature's `tasks.md` beside the Tasks imported from it. */
export interface TasksMd {
  lines: number;
  /** Lines that look like a Task's and could not be read. */
  unreadable: number;
  /** How many of its lines the board holds a Task for. */
  imported: number;
  /** Where the file and the board say different things, a sentence each. */
  differences: string[];
  /** How many of its lines `speckitSaveTicks` would tick. */
  to_tick: number;
}

/** What importing a `tasks.md` did. */
export interface SpeckitImported {
  created: number;
  already: number;
  /** How many of those are no longer the line that was imported. */
  changed: number;
  done_in_file: number;
  not_imported: number;
  /** Whether the board already held everything, so nothing was filed. */
  replayed: boolean;
}

/** One Spec in full, including everything validation has to say about it. */
export const specRead = (specId: string) => invoke<SpecDetail>("spec_read", { specId });

/**
 * Write a Spec's file back, and send it for review again.
 *
 * The only route in the product that writes `.tervin/specs/<slug>.md`, which is spec
 * section 8.2's rule: the file is written on an explicit Save and at no other moment.
 * The write is atomic, so a half-written Spec never replaces a whole one. `expected` is the
 * file as it was read, and a file holding anything else now is refused as `changed_on_disk`
 * (#246); null where it could not be read.
 */
export const specSave = (specId: string, text: string, expected: string | null) =>
  invoke<SpecDetail>("spec_save", { specId, text, expected });

/**
 * Approve a Spec, naming the text that was reviewed.
 *
 * **`reviewed` is the digest the surface was given with the Spec**, and the host refuses
 * a mismatch: ruling R17. Without it an edit landing between the surface drawing the
 * Spec and the reader pressing Approve is approved unseen, and every Task under the Spec
 * is promoted on it. Approving a document you were not shown is the interface claiming a
 * certainty the user never gave it.
 *
 * Refused rather than failed when something is open: the answer carries
 * `refused_because` and the Spec as it stands, because the reader is looking at the
 * open question and can resolve it without leaving the screen.
 */
export const specApprove = (specId: string, reviewed: string) =>
  invoke<SpecApproval>("spec_approve", { specId, reviewed });

/**
 * Answer one question as a person's decision (spec 032).
 *
 * The answer is the board's and the file is not touched. A resolution written into
 * somebody's committed markdown would be an edit nobody asked for, and Save is the
 * control that edits the file. `shownSha256` is the digest of what was shown, the Spec
 * file's as {@link specApprove}'s is, so an answer cannot land on a bullet edited since.
 */
export const questionResolve = (answer: {
  source: DecisionSource;
  questionRef: string;
  /** The project the row was drawn for, which a spec-kit question is refused without. */
  expectedProject?: string;
  shownSha256: string;
  chosenOption?: string | null;
  answer: string;
  /** The labels picked, exactly as offered: an agent's question only, which can take several. */
  labels?: string[];
}) => invoke<QuestionResolved>("question_resolve", { answer });

/**
 * What the Grills of a Spec's Tasks assumed, and what of their answers is not a question. A
 * spec-kit feature's is its newest Clarify's.
 */
export const specGrills = (specId: string) => invoke<GrillView[]>("spec_grills", { specId });

/** File one assumed item as an open question. The host reads it from the Grill's own message. */
export const grillOverturn = (taskId: string, questionId: string) =>
  invoke<void>("grill_overturn", { taskId, questionId });

/** Mirrors `ClarifySheet` in `crates/tervin-app/src/clarify.rs`: `prompt` is every byte Tervin sends. */
export interface ClarifySheet {
  id: string;
  feature: string;
  profile_id: string;
  profile: string;
  model: string | null;
  profiles: { id: string; name: string; unmet: string | null }[];
  /** What the agent is held by, reads and leaves behind, a sentence each. */
  lines: string[];
  prompt: string;
}

/** What a Clarify of a spec-kit feature would be sent, and by which profile. Starts nothing. */
export const clarifySheet = (specId: string, profileId?: string) =>
  invoke<ClarifySheet>("clarify_sheet", { specId, profileId });
/** Start the Clarify a sheet showed: a paid agent run. */
export const clarifyRun = (id: string) => invoke<string>("clarify_run", { id });

/** What is missing from a Spec, and which of it stops an approval. */
export const specValidate = (specId: string) => invoke<SpecFinding[]>("spec_validate", { specId });

// ------------------------------------------------------------- the board

/**
 * How a Task is isolated when it is launched.
 *
 * `container` and `gvisor` are stored and are refused at the launch until phase 4, which
 * is ruling R10: a tier that cannot run yet is drawn as an absence naming the phase that
 * fills it, never as a control that appears to work.
 */
export type Isolation = "worktree" | "container" | "gvisor";

/**
 * A card on one project's board.
 *
 * `project_root` is what scopes it, and it is a column rather than something read off the
 * Spec: ruling R16 reaching the Task. The board's database is one file for the whole
 * machine, and the two kinds of Task that have no Spec are the one somebody filed directly
 * and the one a deleted Spec left behind.
 */
export interface Task {
  id: string;
  project_root: string;
  /** The Spec this Task was filed under, or `null` for one somebody filed directly. */
  spec_id: string | null;
  /** The short human key on the card, such as `TERV-14`. Not the id. */
  key: string;
  title: string;
  /** What the Task asks for, in full. The launch prompt is composed from it. */
  body: string;
  status: TaskStatus;
  role_id: string | null;
  execution_mode: ExecutionMode;
  isolation: Isolation;
  /** The branch a launch cut, or `null` before one has. */
  branch: string | null;
  worktree: string | null;
  /** The loopback port allocated to this Task's launch, where one has been. */
  port: number | null;
  thread_id: string | null;
  created_at: string;
  updated_at: string;
  /** When the Task was archived. An archived Task keeps its rows and leaves the board. */
  archived_at: string | null;
}

/** A Pr gate uses approve; approved belongs to Spec and Plan gates. */
export type Verdict = "approve" | "send_back" | "reject";

/** Identity comes from the host's Task relation, never from a worktree branch name. */
export interface GateReview {
  gate: {
    id: string;
    kind: "spec" | "plan" | "pr";
    task_id: string | null;
    spec_id: string | null;
    thread_id: string | null;
    summary: string;
    deadline_kind: "nothing_waiting" | "agent_waits" | "fails_open";
    requested_at: string;
    answered_at: string | null;
    answer: "approved" | "declined" | Verdict | null;
  } | null;
  task: Task;
  /** Only sessions running in this window are observed here. */
  thread_live: boolean;
  merge_target: string | null;
  /** The Role the Task holds now, resolved host-side; never guessed here. */
  role_name: string | null;
  role_colour: string | null;
  /** A Thread this window holds, or the runtime the ledger last recorded for the Task. */
  runtime_name: string | null;
  runtime_source: "thread" | "run" | null;
  /** Parsed from the output of `tests_command`, a Block of the Task's Thread. Null is no summary, never zero. */
  tests: TestSummary | null;
  tests_command: string | null;
  /** The Ledger holds an action of this Task or its Thread that Tervin saw and could not stop. */
  gate_observed?: boolean;
  /** Where its approval is in the merge queue, once it has one. */
  queued?: MergeState | null;
  /** The host the work is still on, until its branch is fetched. */
  on_host?: string | null;
  /** The Task's open arena as git and each lane's Blocks report it now (spec 031). */
  arena?: ArenaReview | null;
}

export interface ArenaReview {
  arena: Arena;
  /** Null is "could not be read", never zero. */
  lanes: {
    letter: string;
    /** The commit its branch is at. */
    tip: string | null;
    files: number | null;
    /** Of those, files outside the open project's directory, which no diff here draws. */
    outside: number | null;
    uncommitted: number | null;
    tests: TestSummary | null;
    tests_command: string | null;
    /** What was seen of the test each criterion names. Never whether the criterion is met. */
    criteria: CriterionSeen[];
  }[];
  /** Every lane that ran committed the same content, and it is not the base's. */
  converged: boolean;
  /** What judges answered, newest first. No pick and no verdict reads one. */
  opinions: ArenaOpinion[];
  /** Whether a judge of this Task is running. */
  judging: boolean;
}

/** Mirrors `CriterionSeen` in `crates/tervin-app/src/work/evidence.rs`. */
export interface CriterionSeen {
  text: string;
  test_name: string | null;
  seen: { kind: "passed" | "failed"; command: string; at: string } | { kind: "not_seen" } | { kind: "no_test" };
}

/** Mirrors `ArenaOpinion` in `crates/tervin-work/src/model.rs`: one judge's own words. */
export interface ArenaOpinion {
  thread_id: string;
  profile_name: string;
  runtime_id: string;
  model: string | null;
  /** The lanes it was sent, each at the commit it was sent. */
  shown: { letter: string; tip: string }[];
  prompt_sha256: string;
  answer: string | null;
  /** Why there is no answer. */
  problem: string | null;
  at: string;
}

/** Mirrors `JudgeSheet` in `crates/tervin-app/src/work/judge.rs`: `prompt` is every byte Tervin sends. */
export interface JudgeSheet {
  id: string;
  task_id: string;
  profile_id: string;
  profile: string;
  model: string | null;
  profiles: { id: string; name: string; unmet: string | null }[];
  lanes: { letter: string; tip: string | null; files: string[]; left_out: string | null; uncommitted: number | null }[];
  prompt: string;
}

export const gateList = () => invoke<GateReview[]>("gate_list");

/** Make one lane of an open arena the Task's own work, for the verdict to be about. */
export const arenaPick = (taskId: string, lane: string) => invoke<Task>("arena_pick", { taskId, lane });

/** What a judge would be sent, and the profile it would run under. Starts nothing. */
export const arenaJudgeSheet = (taskId: string, profileId?: string) =>
  invoke<JudgeSheet>("arena_judge_sheet", { taskId, profileId });
/** Start the judge a sheet showed: a paid agent run. */
export const arenaJudgeRun = (id: string) => invoke<string>("arena_judge_run", { id });
/** `problem` is why its answer could not be kept. */
export const onArenaJudged = (handler: (ended: { task_id: string; problem: string | null }) => void): Promise<UnlistenFn> =>
  listen<{ task_id: string; problem: string | null }>("arena://judged", (event) => handler(event.payload));

/** Mirrors `PrDestination` in `crates/tervin-app/src/work.rs`: where `origin` points. */
export type PrDestination =
  | { kind: "github"; repo: string }
  | { kind: "local"; path: string }
  | { kind: "other"; url: string }
  | { kind: "none" };

export interface PrDraft {
  title: string;
  body: string;
  destination: PrDestination;
}

/** A pull-request draft for a Task, composed on this machine and sent nowhere. */
export const prCompose = (taskId: string) => invoke<PrDraft>("pr_compose", { taskId });

export type PullRequestState = "open" | "closed" | "merged";

/** Mirrors `Check` in `crates/tervin-app/src/pull_request.rs`, in GitHub's words. */
export interface PullRequestCheck {
  name: string;
  workflow: string;
  state: string;
  bucket: string;
  link: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface PullRequestThread {
  id: string;
  path: string;
  line: number | null;
  resolved: boolean;
  outdated: boolean;
  hunk: string;
  comments: { author: string | null; body: string; url: string }[];
  comments_unread: number;
}

/** Mirrors `PullRequestView`: a Task's pull request as `gh` reported it at `read_at`. */
export interface PullRequestView {
  read_at: string;
  repo: string | null;
  branch: string | null;
  local_head: string | null;
  pushed_head: string | null;
  /** What the board holds, which decides which Approve this is. */
  recorded: { number: number; url: string; state: PullRequestState } | null;
  absent: string | null;
  problem: string | null;
  create: { base: string; command: string } | null;
  pull_request: {
    number: number;
    url: string;
    title: string;
    state: PullRequestState;
    draft: boolean;
    head: string;
    base: string;
    checks: PullRequestCheck[];
    checks_problem: string | null;
    threads: PullRequestThread[];
    threads_unread: number;
    threads_problem: string | null;
    merge: { kind: "offered"; command: string } | { kind: "absent"; reason: string };
  } | null;
  /** Whether this read found it merged at the approved commit and finished the Task. */
  finished: boolean;
}

/** Mirrors `TabPullRequest` in `crates/tervin-app/src/pull_request.rs`. */
export interface TabPullRequest {
  root: string | null;
  branch: string | null;
  pull_request: { number: number; state: PullRequestState; draft: boolean } | null;
}

/**
 * The pull request of the branch checked out in one folder of the project, through `gh` (#974).
 * The host refuses with `switched_off` unless the stored setting is on.
 */
export const tabPullRequest = (path: string) => invoke<TabPullRequest>("tab_pull_request", { path });

/** Read a Task's pull request through `gh`. */
export const prStatus = (taskId: string) => invoke<PullRequestView>("pr_status", { taskId });
/** Open the pull request the person read. One press, one `gh pr create`. */
export const prCreate = (taskId: string, draft: { title: string; body: string; repo: string; branch: string; base: string }) =>
  invoke<{ url: string; problem: string | null }>("pr_create", { taskId, draft });
/** The end of a failed check's log. */
export const prCheckLog = (taskId: string, link: string) => invoke<string>("pr_check_log", { taskId, link });
/** Merge the pull request shown, at the commit shown, and finish the Task. */
export const prMerge = (
  taskId: string,
  shown: { repo: string; number: number; head: string; base: string; orbit_override?: OrbitOverride },
) =>
  invoke<{ merged: boolean; problem: string | null }>("pr_merge", { taskId, shown });

export type OrbitMode = "supervised" | "autonomous";

export interface OrbitDoctorCheck {
  id: string;
  area: string;
  status: string;
  summary: string;
  missing: string | null;
  fix: string | null;
}

export interface OrbitDoctorView {
  version: string | null;
  ok: boolean | null;
  checks: OrbitDoctorCheck[];
  failing: OrbitDoctorCheck[];
  problem: string | null;
}

export interface OrbitInitView {
  config: string;
  exclude: string;
  added: string[];
  warnings: string[];
}

export interface OrbitSheet {
  goal: string;
  /** The whole `.orbit/config.yaml` the digest is of. */
  config: string;
  spec_path: string | null;
  argv: string[];
  line: string;
  checks: { name: string; command: string; tests_command: string | null }[];
  install_command: string | null;
  codex_eligible: boolean | null;
  codex: string;
  digest: string;
  detach_offered: boolean;
  leaves: string[];
  mode: OrbitMode;
}

export interface OrbitShown {
  mode: OrbitMode;
  digest: string;
  detach: boolean;
  line: string;
  /** The goal the sheet showed; a Task edited since is refused. */
  goal: string;
}

export type OrbitTimelineLine =
  | { kind: "raw"; value: string }
  | {
      kind: "entry";
      value: {
        key: string;
        at: number;
        time: string;
        event: string;
        category: string;
        kind: string;
        text: string;
        event_id: number | null;
        data: unknown;
      };
    };

export interface OrbitVerifyView {
  verdict: "pass" | "fail" | "incomplete" | "no_verdict";
  sentence: string;
  tree_hash: string | null;
  reasons: string[];
}

export interface OrbitRunView {
  task_id: string;
  run_id: string;
  mode: OrbitMode;
  state: string | null;
  pill: "running" | "waiting_on_you" | "paused" | "failed";
  /** `text_sha256` is what a Resolve sends back, so Orbit is answered only about the words read (spec 032). */
  open_questions: { id: string; question: string; asked_at: string | null; text_sha256?: string }[];
  cost_usd: number | null;
  problem: string | null;
  live: boolean;
  resume_offered: boolean;
  verify: OrbitVerifyView | null;
  /** The tree a reason was already given for at the Task's last Approve: a merge does not ask again. */
  overridden_tree: string | null;
}

/** A reason to go on over a failing verify, and the tree of the verify the person was shown. */
export interface OrbitOverride {
  reason: string;
  tree_hash: string | null;
}

/** Orbit's candidate, the branch cut at it and the branch it is merged into. */
export interface OrbitCut {
  candidate: string;
  base: string;
  branch: string;
  into: string;
  /** The branch Orbit left the same files on. It is Orbit's and is kept. */
  delivered: string | null;
}

export interface OrbitReportView {
  run_id: string;
  sub: string;
  note: string;
  matched: { criterion_id: string; text: string; status: string; artifacts: number }[];
  own: number;
  range: string | null;
  /** What Approve and merge does with a candidate Orbit gave no branch, or why it cannot. Both null
   * where the work under review is not this run's. */
  cut: OrbitCut | null;
  cut_problem: string | null;
  problem: string | null;
}

/** With `.orbit/config.yaml` present, doctor runs only with the digest of the file shown. */
export const orbitDoctor = (digest?: string) => invoke<OrbitDoctorView>("orbit_doctor", { digest });
export const orbitInit = () => invoke<OrbitInitView>("orbit_init");
export const orbitPreview = (taskId: string, mode: OrbitMode, detach: boolean) =>
  invoke<OrbitSheet>("orbit_preview", { taskId, mode, detach });
export const orbitLaunch = (taskId: string, shown: OrbitShown) =>
  invoke<{ run_id: string }>("orbit_launch", { taskId, shown });
export const orbitResume = (taskId: string) => invoke<void>("orbit_resume", { taskId });
export const orbitRefresh = (taskId: string) => invoke<OrbitRunView>("orbit_refresh", { taskId });
export const orbitRuns = () => invoke<OrbitRunView[]>("orbit_runs");
export const orbitReport = (taskId: string) => invoke<OrbitReportView>("orbit_report", { taskId });
export const orbitVerify = (taskId: string) => invoke<OrbitVerifyView>("orbit_verify", { taskId });

/** A Task a verdict was given on. `host_run` says its run on a host was not stopped, and how to. */
export type VerdictAnswer = Task & { host_run?: string | null };

/** What Review showed of a Task's own work. The host refuses an Approve without it, and one that
 * no longer matches (#853). Orbit's candidate is named by its cut instead. */
export type Shown =
  | { kind: "nothing" }
  | {
      kind: "checkout"; path: string; branch: string; base: string; head: string;
      /** The project's branch a squash lands on, or the one on origin an open pull request merges into. */
      into: string | null; pull_request: string | null; work: string;
    }
  | { kind: "merged"; number: number };

/** `files` is what the Task's branch committed since `shown.base`, which is what a merge takes. */
export interface TaskChange {
  shown: Shown;
  files: FileDiff[];
  /** Tervin did not cut the checkout: Review reads it, and the host refuses to accept or reject in it. */
  outside: boolean;
}
/** `pullRequest` is the branch an open pull request of the Task merges into. */
export const taskChange = (taskId: string, pullRequest?: string) =>
  invoke<TaskChange>("task_change", { taskId, pullRequest });

/** `head` is the commit an Approve is of, sent only where Review drew an open pull request or an arena. */
/** `orbitOverride` and `unknotOverride` are the person's reasons for approving over Orbit's last
 * verify and over a slice Unknot has not accepted. `orbitCut` is the merge of Orbit's candidate the
 * person was shown; the host merges that and nothing else. */
export const gateAnswer = (id: string, outcome: Verdict, note?: string, head?: string, orbitOverride?: OrbitOverride,
  unknotOverride?: string, orbitCut?: OrbitCut, shown?: Shown) =>
  invoke<VerdictAnswer>("gate_answer", { id, outcome, note, head, orbitOverride, unknotOverride, orbitCut, shown });
export const taskVerdict = (taskId: string, verdict: Verdict, note?: string, head?: string, orbitOverride?: OrbitOverride,
  unknotOverride?: string, orbitCut?: OrbitCut, shown?: Shown) =>
  invoke<VerdictAnswer>("task_verdict", { taskId, verdict, note, head, orbitOverride, unknotOverride, orbitCut, shown });

export type MergeState = "queued" | "merging" | "stopped";

/** An approved Task that waits for its merge (spec 013 US2). */
export interface MergeQueueRow {
  task_id: string;
  key: string;
  title: string;
  state: MergeState;
  /** Why it stopped. */
  reason: string | null;
  /** The branch it was approved into. */
  target: string;
  /** The project's checks this step ran, up to the first that did not pass. */
  checks: TaskGate[];
  /** What circuit-breaker's session said of the branch in this step, where it did not stop it. */
  breaker: string | null;
  /** What is on record of a review-voice review of the approved commit, where it did not stop this step. */
  voice: string | null;
  /** The letter of the arena lane the person picked. */
  lane: string | null;
  /** Orbit's candidate, which an approval given again checks again. */
  candidate: boolean;
  /** The set it merges with. */
  set: string | null;
  /** Another Task of that set is not approved yet. */
  waits: boolean;
}

/** Tasks a person chose to merge together (#829). */
export interface MergeSet {
  id: string;
  /** `status` is null where the Task was deleted since. */
  tasks: { task_id: string; key: string; approved: boolean; status: TaskStatus | null }[];
}

/** What was seen of Tasks a person might merge together. None of it says they are independent. */
export interface MergeSetLook {
  target: string;
  /** Direct dependencies the Board records between them. */
  dependencies: { key: string; waits_on: string }[];
  /** Files more than one of them changed, committed or not. */
  shared: { path: string; keys: string[] }[];
  /** The first that did not merge after the ones before it. */
  conflict: { key: string; after: string[]; files: string[] } | null;
  /** Those with changes no commit holds, which the trial did not see. */
  uncommitted: string[];
}

export const mergeSetLook = (tasks: string[]) => invoke<MergeSetLook>("merge_set_look", { tasks });
export const mergeSetMake = (tasks: string[]) => invoke<void>("merge_set_make", { tasks });
export const mergeSetBreak = (set: string) => invoke<void>("merge_set_break", { set });

export interface MergeQueue {
  rows: MergeQueueRow[];
  sets: MergeSet[];
  /** How many checks this project has. */
  checks: number;
}

export const mergeQueueList = () => invoke<MergeQueue>("merge_queue_list");

/** Merge the first of the queue. `board://merge` says how it goes. */
export const mergeQueueNext = () => invoke<void>("merge_queue_next");

/** A merge queue step began, moved on, or ended with `said`. */
export const MERGE_EVENT = "board://merge";

/** A comment kept on the Task holding a checkout, until it is sent (spec 043 US1). */
export interface LineComment {
  id: string;
  task_id: string;
  path: string;
  side: "new" | "old";
  line: number;
  /** The hunk it was written on, as unified diff text from its `@@` header. */
  patch: string;
  text: string;
  created_at: string;
}
export interface CommentDraft { path: string; side: "new" | "old"; line: number; patch: string; text: string }

/** `null` where no one unfinished Task of this project holds the checkout: nothing keeps its comments. */
export const commentList = (worktree: string) =>
  invoke<{ task_id: string; comments: LineComment[] } | null>("comment_list", { worktree });
export const commentSave = (worktree: string, draft: CommentDraft) =>
  invoke<LineComment>("comment_save", { worktree, draft });
export const commentDelete = (worktree: string, id: string) => invoke<boolean>("comment_delete", { worktree, id });

/** A reviewer `reviewers.toml` names (spec 043 US2): a name and an argv, never a shell line. */
export interface Reviewer { name: string; command: string[] }
/** A reviewer that is an MCP tool, `mcp__<server>__<tool>`: an agent calls it, and Tervin never does. */
export interface ToolReviewer { name: string; tool: string }
export interface ReviewerList { file: string; reviewers: Reviewer[]; tools: ToolReviewer[]; problem: string | null }
/** One finding in `tervin.findings/v1`, as the reviewer stated it; `cut` names the fields Tervin shortened. */
export interface ReviewFinding {
  id: string | null; path: string; line: number; end_line: number | null; side: "new" | "old";
  severity: string | null; text: string; failing_case: string | null; evidence: string | null; cut: string[];
}
export type FindingsRead =
  | { kind: "findings"; reviewer: { name: string | null; version: string | null; run_id: string | null };
      head: string | null; findings: ReviewFinding[]; not_drawn: number }
  | { kind: "raw"; reason: string; text: string };
export interface ReviewerRun {
  run_id: string; reviewer: string; command: string[];
  /** What reached the pipe, never a claim that the reviewer read it. */
  input_written: { complete: boolean; bytes: number };
  exit: { code: number | null; signal: number | null };
  outcome: "completed" | "overflow" | "failed" | "stopped";
  stderr_tail: string;
  /** Present only for a run that completed with exit 0 and was handed the whole input. */
  read: FindingsRead | null;
  /** Its findings as the Task holding the change set keeps them, or why findings it read were not kept. */
  kept: KeptFinding[];
  not_kept: string | null;
}
/** A reviewer's finding kept on a Task, a candidate until the person judges it. */
export interface KeptFinding {
  id: string; task_id: string; run_id: string; reviewer: string; head: string | null; finding: ReviewFinding;
  /** The hunk it is on in the diff that was sent; null where its line was in none, or the hunk was over 64 KiB. */
  patch: string | null;
  /** `markOf` the whole diff that was sent. */
  diff_mark: string;
  not_drawn: number;
  state: "candidate" | "verified" | "dropped";
  judged_by: string | null; judged_at: string | null; created_at: string;
}
export const reviewerList = () => invoke<ReviewerList>("reviewer_list");
export const reviewerRun = (runId: string, name: string, command: string[], root: string | undefined, input: string,
  /** The Task the change set was drawn under, which keeps the findings if it still holds it; null keeps none. */
  keepOn: { task_id: string; diff_mark: string } | null) =>
  invoke<ReviewerRun>("reviewer_run", { runId, name, command, root, input, keepOn });
export const reviewerStop = (runId: string) => invoke<boolean>("reviewer_stop", { runId });
/** The findings kept on the Task holding a checkout, less the dropped ones; null where no one Task holds it. */
export const findingList = (worktree: string) =>
  invoke<{ task_id: string; findings: KeptFinding[] } | null>("finding_list", { worktree });
export const findingJudge = (worktree: string, id: string, judgement: "verified" | "dropped") =>
  invoke<KeptFinding>("finding_judge", { worktree, id, judgement });

/** What Run Ponytail sends before the change set, and the profile it runs under (spec 026 US3). */
export interface CheckSheet { profile_id: string; profile: string; identity: string; lead: string }
/** `text` is its last message, where that was not the findings shape. */
export interface CheckEnded { task_id: string; said: string; text: string | null }
/** `reviewer` is the MCP tool that does the check; `null` is Ponytail. */
export const checkSheet = (reviewer: ToolReviewer | null) => invoke<CheckSheet>("check_sheet", { reviewer });
export const checkRun = (host: CheckSheet, worktree: string, input: string, keepOn: { task_id: string; diff_mark: string }, reviewer: ToolReviewer | null) =>
  invoke<string>("check_run", { profileId: host.profile_id, identity: host.identity, worktree, input, keepOn, reviewer });
export const onCheckEnded = (handler: (ended: CheckEnded) => void): Promise<UnlistenFn> =>
  listen<CheckEnded>("check://ended", (event) => handler(event.payload));

// ---------------------------------------------------------- review-voice (spec 020)

/** One review-voice process: what it printed, and what was observed of its ending. */
export interface VoiceOutput {
  exit: number | null; stdout: string; stderr: string;
  stoppedAfterSecs: number | null;
  /** Set when stdout is not to be read as an answer. */
  problem: string | null;
}
export interface VoiceBundle { node: string; path: string; version: string; nodeNote: string | null }
export interface VoiceStatus {
  bundle: VoiceBundle | null; absent: string | null;
  store: string | null; noStore: string | null;
  status: VoiceOutput | null; policies: VoiceOutput | null;
}
export type VoicePolicyRequest = { kind: "calibrate" } | { kind: "approve"; policyId: string };
/** `review_voice::BUNDLE_KEY`, written through `settingsSet`. */
export const REVIEW_VOICE_BUNDLE_KEY = "review_voice.bundle";
/** What one review sends, built by review-voice from local commits with nothing sent. */
export interface VoiceSheet {
  id: string; command: string; version: string;
  claude: string; claudeConfigDir: string | null;
  repository: string; base: string; mergeBase: string; head: string;
  diff: string; reviewed: string[]; leftOut: string[];
  conventions: { path: string; content: string; truncated: boolean }[];
  /** Convention documents review-voice found and left out, each with its reason. */
  unread: string[];
  store: string;
}
export interface VoiceReviewed {
  output: VoiceOutput;
  /** Whether the diff the run took is the sheet's; null when it left none to compare. */
  asShown: boolean | null;
  /** Set when the Ledger has no row for it. */
  ledger: string | null;
  /** What was kept of it on the Task that held the commits, or why nothing could be. */
  kept: string | null;
}
export const reviewVoicePrepare = (root: string | null, base: string) =>
  invoke<VoiceSheet>("review_voice_prepare", { root, base });
/** Run the sheet `id` names, once. Answers when the review ends, which is minutes. */
export const reviewVoiceRun = (id: string) => invoke<VoiceReviewed>("review_voice_run", { id });
/** False when the review `id` started had already ended. */
export const reviewVoiceStop = (id: string) => invoke<boolean>("review_voice_stop", { id });
export const reviewVoiceDiscard = (id: string) => invoke<void>("review_voice_discard", { id });
export type VoiceAction = "keep" | "dismiss" | "rewrite" | "raise_severity" | "lower_severity" | "repo_specific" | "never_flag";
export interface VoiceFeedback {
  runId: string; findingId: string; action: VoiceAction;
  reason: string | null; replacement: string | null;
}
export const reviewVoiceFeedback = (feedback: VoiceFeedback) =>
  invoke<VoiceOutput>("review_voice_feedback", { feedback });
/** review-voice's printed account of a run, for a person to read. */
export const reviewVoiceExplain = (runId: string) => invoke<VoiceOutput>("review_voice_explain", { runId });
/** One pull request review-voice lists, under its own word for what it needs. */
export interface VoiceQueueEntry { repository: string; pull: number; author: string; word: string; rule: string | null }
export interface VoiceQueue { entries: VoiceQueueEntry[]; not_reached: number; outside_allowlist: number; truncated: boolean }
/** Reads GitHub through review-voice, on a press. Starts no review. */
export const reviewVoiceQueue = (expected: string) => invoke<VoiceQueue>("review_voice_queue", { expected });
export const reviewVoiceStatus = () => invoke<VoiceStatus>("review_voice_status");
export const reviewVoicePolicy = (request: VoicePolicyRequest) =>
  invoke<VoiceOutput>("review_voice_policy", { request });

// -------------------------------------------------------------- insights (spec 011)

/** `tervin-work`'s `VerdictCounts`: stored decisions on the open project's board in the window. */
export interface VerdictCounts {
  approve: number;
  send_back: number;
  reject: number;
  /** This project's rows whose time or verdict word could not be read. */
  unreadable: number;
  /** Rows on a Task recording no project, at any time. */
  unscoped: number;
}

/** `tervin-work`'s `GateWaits`: gates requested in the window. `requests` is answered + open + negative. */
export interface GateWaits {
  requests: number;
  answered: number;
  open: number;
  negative: number;
  /** Over `answered` only; null with none answered. */
  median_ms: number | null;
  unreadable: number;
  unscoped: number;
}

/** One figure, or the host's fixed sentence for why it is missing. */
export type InsightsMember<T> = { ok: T } | { failed: string };

/** `tervin-work`'s `CycleTimes`: first start to first finish of the Tasks first done in the window. */
export interface CycleTimes {
  done: number;
  /** Over `done` only; null with none done. */
  median_ms: number | null;
  /** First done in the window with no start before it. */
  unstarted: number;
  unreadable: number;
  unscoped: number;
}

/** What one routine came to in the window. `held`, `failed` and `unread` are some of `launched`, read now. */
export interface RoutineOutcomes {
  routine_id: string;
  name: string;
  fired: number;
  missed: number;
  /** Fires with no recorded end. */
  unfinished: number;
  launched: number;
  held: number;
  failed: number;
  /** Launches whose Thread could not be read, so neither held nor failed is known of them. */
  unread: number;
  refused: number;
  /** Launches that failed at the agent's start, which are not among `launched`. */
  not_started: number;
}

export interface InsightsSeries {
  verdicts: InsightsMember<VerdictCounts>;
  gate_waits: InsightsMember<GateWaits>;
  cycle_times: InsightsMember<CycleTimes>;
  routine_outcomes: InsightsMember<RoutineOutcomes[]>;
}

/**
 * Verdict outcomes and board gate waits for the open project, from `since` (an RFC 3339
 * instant) to the host's now. The host refuses a span over 31 days in one fixed sentence.
 */
export const insightsSeries = (since: string) => invoke<InsightsSeries>("insights_series", { since });

/** One total. `total` is null where nothing was reported, which is not zero. */
export interface WorkFigure {
  total: number | null;
  /** How many of the row's conversations reported one. */
  reported: number;
  /** How many of those reported only part of theirs, as far as the host can tell. */
  partial: number;
}

/** What the conversations of one Task, branch or pull request reported (#914). */
export interface WorkUsage {
  /** Empty on `not_linked`. */
  name: string;
  detail: string | null;
  conversations: number;
  tokens: WorkFigure;
  cost_usd: WorkFigure;
  /** Of a few of its newest Threads, on `not_linked` alone. */
  titles: string[];
}

export interface WorkGrouping {
  linked: WorkUsage[];
  not_linked: WorkUsage | null;
}

export interface UsageByWork {
  tasks: WorkGrouping;
  branches: WorkGrouping;
  pull_requests: WorkGrouping;
  /** Threads whose project was not recorded. */
  unplaced: number;
  /** Conversations that also ran outside the project, so they are in no total. */
  shared: number;
  /** Conversations counted whose later totals may or may not include the earlier ones. */
  forked: number;
  unreadable: number;
  /** Tasks and pull request records that could not be read. */
  unreadable_links: number;
}

/** What the open project's agents reported, each conversation counted once, by recorded links only. */
export const usageByWork = () => invoke<UsageByWork>("usage_by_work");

/** One verdict as History lists it: the decision and the Task it was on (spec 011 T005). */
export interface VerdictEntry {
  id: string;
  task_id: string;
  task_key: string;
  task_title: string;
  verdict: Verdict;
  note: string | null;
  /** `MoveActor`, tagged on `kind`: `person` is somebody at this machine. */
  actor: { kind: string; [field: string]: unknown };
  created_at: string;
}

/** The open project's verdicts, newest first, at most the host's cap; `total` counts them all. */
export interface VerdictList {
  verdicts: VerdictEntry[];
  total: number;
  unreadable: number;
  unscoped: number;
}

/** The open project's verdicts for History's Decisions view, newest first. */
export const verdictRecent = () => invoke<VerdictList>("verdict_recent");

// -------------------------------------------------------------- roles

/**
 * Which of the design's five tiles a Role is drawn with.
 *
 * The same five `design/tervin/roles.tsx` draws and the same five the host stores, and it is
 * a *separate fact from the colour*: the tile's shape is the design's vocabulary and the
 * colour is the user's, which is why one is a closed union and the other a free string.
 *
 * `null` on a stored Role means it was written before Tervin recorded a shape, which is a
 * fact about this database's history rather than a role. It is never `custom` for that —
 * `custom` is the shape somebody picked when none of the other four fitted — and the host
 * refuses to write `null` onto a new Role for the same reason.
 */
export type RoleGlyph = "planner" | "coder" | "tester" | "reviewer" | "custom";

/**
 * The Role a Thread was launched under, as the launch saw it (`tervin_core::ThreadRole`).
 *
 * A record and not a link: written once by `task_launch` and never updated, so a Role renamed
 * or deleted afterwards leaves the Thread saying what it ran as. Every window reads it off the
 * Thread, which is what lets a window that did not launch it draw it.
 */
export interface ThreadRole {
  id: string;
  name: string;
  glyph: RoleGlyph | null;
  colour: string;
  /** Absent on a Thread stored before levels, which ran as the rules say. */
  permission?: PermissionLevel;
  /** The tools it was launched with, which a resume holds again; absent before spec 012 T019. */
  tools?: ToolKind[];
}

/**
 * What a Thread launched under a Role may do beyond what the rules decide, and only ever
 * stricter: `ask` puts everything that is not a read to a person, `plan` denies every change.
 */
export type PermissionLevel = "as_rules" | "ask" | "plan";

/** A kind of action a Role's tools name: `tervin_core::ToolKind`'s six words. */
export type ToolKind = "read" | "edit" | "shell" | "web" | "mcp" | "subagent";

/**
 * A Role: what a Task is launched as.
 *
 * `project_root` scopes it, which is ruling R16 reaching the third board noun: the board's
 * database is one file for the whole machine, so without it a `TESTER` defined for one
 * repository is offered at every launch in every other.
 *
 * **An empty `project_root` means "written before Roles were per project"** and is a
 * record rather than a guess. Such a Role is listed in *every* project, because that is
 * exactly the reach it had; saving it from one binds it to that one.
 */
export interface Role {
  id: string;
  project_root: string;
  name: string;
  /** The accent, as a hex colour. The host refuses anything the swatch cannot draw. */
  colour: string;
  glyph: RoleGlyph | null;
  default_mode: ExecutionMode;
  /**
   * What the Role is told at launch: the launch prompt ends with it verbatim, so the
   * preview the person consents to shows it and the Ledger seals it.
   */
  instructions: string;
  /** Read by the launch preview's pattern sentence; nothing proposes or launches a handoff from them. */
  handoff_rules: string[];
  /** What this Role's Thread may spawn beneath it. Text, and read by nobody: `tools` decides. */
  subagent_policy: string;
  /**
   * The kinds of action this Role's Thread may take, `read` always among them; all six for a
   * Role written before Tervin kept them.
   *
   * **Held where the agent asks Tervin** (spec 012 T019): a call outside the set is refused
   * before Tervin Rules; what an agent does without asking is not checked, and the launch
   * preview's tool line says how each agent holds them.
   */
  tools: ToolKind[];
  /** Enforced by the host: a launch fixes it on the Thread. */
  permission: PermissionLevel;
  /** Skill names in the order chosen, even if a folder has since moved. */
  skills: string[];
  created_at: string;
  updated_at: string;
}

/**
 * How many Tasks hold one Role, split by whether they are still on the board.
 *
 * **Two numbers and never one total.** Archiving a Task leaves its `role_id` intact and
 * the board's listing hides archived cards, so a single total would let this interface say
 * "this unassigns 51 Tasks" about a board showing one, and send somebody looking for fifty
 * cards that are not there.
 */
export interface RoleUsage {
  live: number;
  archived: number;
}

/**
 * One Role, with what deleting it would cost.
 *
 * **The count is a prediction and must be drawn as one.** It was read when the list was
 * read, and it is what a confirmation states *before* anything happens; what a delete
 * actually unassigned is what `roleDelete` answers with, counted inside the transaction
 * that did it. The host keeps those two apart deliberately, and reporting the first as the
 * second is a prediction dressed as an observation.
 */
export interface RoleView {
  role: Role;
  usage: RoleUsage;
  /** Each handoff rule line the coordinator cannot read, in the words it quotes back. */
  unreadable_rules: string[];
}

/** What the editor sends. The host owns the project, the creation time and the id. */
export interface RoleDraft {
  /** The Role being edited, or absent for one that does not exist yet. */
  id?: string;
  /**
   * That Role as it was when the form opened. The host compares it and writes none of it: a
   * field left as it was keeps another window's later save of it, and a field both changed
   * refuses the save as `role_changed` (#292).
   */
  opened?: Role;
  name: string;
  colour: string;
  /**
   * Which tile. Required on a new Role, and a Role that has one may not lose it.
   *
   * `null` is accepted on exactly one save: a Role that already has none, so that a row
   * written before the column can be renamed or bound without a shape being invented for
   * it. Anything else is refused with `glyph_required`.
   */
  glyph: RoleGlyph | null;
  defaultMode: ExecutionMode;
  instructions: string;
  handoffRules: string[];
  subagentPolicy: string;
  /** The Role's tool kinds, `read` among them, held as `Role.tools` says. */
  tools: ToolKind[];
  permission: PermissionLevel;
  /** Required because an empty list clears the Role's skill names. */
  skills: string[];
}

/**
 * Every Role in the open project, by name, each with what deleting it would cost.
 *
 * Scoped by the project in the host, never here, for `taskList`'s reason and one more: a
 * picker filled with another project's Roles is a launch consented to against a row the
 * reader misread.
 */
export const roleList = () => invoke<RoleView[]>("role_list");

/**
 * Create or edit a Role.
 *
 * One command rather than a create and an update, which is `specSave`'s precedent: the
 * host's write is a single upsert over every column, and a second command would be free to
 * omit one. Refusals worth drawing: `role_name_taken`, `glyph_required`, `bad_colour`,
 * `empty_role_name`, `role_name_too_long`, `role_name_unrecordable` (a NUL, which the Ledger
 * cannot seal), `unknown_tool_kind`, `read_required`, and
 * `no_such_role` for an id this project's board does not hold, and `role_changed` where another
 * save changed a field this edit changes too.
 */
export const roleSave = (draft: RoleDraft) => invoke<RoleView>("role_save", { draft });

/** Mirrors `tervin_work::NoteState`. Only an approved note is ever rendered for an agent. */
export type NoteState = "proposed" | "approved" | "refused";

/** Mirrors `tervin_work::MemoryNote` (spec 014): a note about a project, for its agents. */
export interface MemoryNote {
  id: string;
  project_root: string;
  state: NoteState;
  author_kind: "human" | "external";
  /** What an external author called itself. A claim, never an identity. */
  author_name: string;
  text: string;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  reason: string | null;
}

/** Mirrors `tervin_app::knowledge::Notes`, newest first. */
export interface ProjectNotes {
  project: string;
  path: string;
  notes: MemoryNote[];
  /** Folders under `.tervin/skills/` holding a `SKILL.md`, by name. */
  skills: string[];
}

/** Mirrors `tervin_app::knowledge::NoteChange`: the row is kept when the file is not written. */
export interface NoteChange {
  note: MemoryNote;
  written: string | null;
  problem: string | null;
}

export const memoryList = () => invoke<ProjectNotes>("memory_list");

/**
 * The Warden row in Settings (spec 019): where the CLI and the pipeline's store are. `shown`,
 * the CLI path the row showed, is sent by its press: the host then runs `node <cli> --version`
 * and nothing else, if that is still the path it resolves. With `null`, no process.
 */
export interface WardenProbe {
  cli: string;
  found: boolean;
  store: string;
  store_found: boolean;
  version: string | null;
  note: string | null;
}
export const wardenProbe = (shown: string | null) => invoke<WardenProbe>("warden_probe", { shown });

/** Warden's answer about its whole store (spec 019 US4). `status` is Warden's own word. */
export interface WardenOverview {
  store: string;
  requirements: {
    id: string;
    title: string;
    status: string;
    linked_keys: string[];
    unlinked_keys: string[];
    latest: { execution_id: string; started_at: string } | null;
  }[];
  flaky: { key: string; quarantined: boolean; quarantine_events: number }[];
}
/** On a press only, as `specTraceWarden`. */
export const wardenCoverage = (shown: string, store: string) =>
  invoke<WardenOverview>("warden_coverage", { shown, store });
/** A person's own note, approved by the press. Refused if `project` is no longer the open one. */
export const memoryAppend = (project: string, text: string) =>
  invoke<NoteChange>("memory_append", { project, text });
/** `reason` is read only when the note is refused. */
export const memoryDecide = (id: string, approve: boolean, reason: string) =>
  invoke<NoteChange>("memory_decide", { id, approve, reason });
/** An approved note as `.tervin/skills/<name>/SKILL.md`; answers the path written. */
export const memoryPromote = (id: string, name: string) => invoke<string>("memory_promote", { id, name });

/** Mirrors `file_index::store::Indexed`: what one project's last run read. */
export interface KnowledgeIndexed {
  files: number;
  chunks: number;
  /** Files found and not read: binary, or too large. */
  skipped: number;
  /** The walk stopped at a limit, so part of the project is not in the index. */
  truncated: boolean;
  at: string;
}

/** Mirrors `tervin_app::knowledge::Embedder`: the embedder a person chose for one project. */
export interface KnowledgeEmbedder {
  /** OpenAI-compatible, with `/v1`. */
  url: string;
  model: string;
  /** The variable its key is read from. */
  key_var: string | null;
  /** Chosen as one off this machine, which is asked consent whatever its address. */
  remote: boolean;
  /** For a remote one, the folders the person said yes to sending; `.` is the root's files. */
  folders: string[];
}

/** Mirrors `tervin_app::knowledge::Answered`: what the embedder last said. */
export interface KnowledgeAnswered {
  model: string;
  /** Scheme, host and port. */
  host: string;
  at: string;
  error: string | null;
}

/** Mirrors `tervin_app::knowledge::KnowledgeStatus` (spec 014): the open project's text search. */
export interface KnowledgeStatus {
  project: string;
  on: boolean;
  indexed: KnowledgeIndexed | null;
  problem: string | null;
  /** Whether the project's agent Threads are read into its search. */
  transcripts: boolean;
  embedder: KnowledgeEmbedder | null;
  embedder_origin: string | null;
  /** The folders an embedder would be sent now: what a consent lists. */
  folders: string[];
  embeddings: CapabilityLevel;
  vectors: CapabilityLevel;
  answered: KnowledgeAnswered | null;
}

/** Mirrors `file_index::store::Passage`: whole lines of one file, or of a Thread's transcript, as last read. */
export interface KnowledgePassage {
  path: string;
  start_line: number;
  end_line: number;
  text: string;
  /** Set for a Thread's transcript, which is no file to open. */
  thread_id?: string | null;
  fts_rank?: number | null;
  vec_rank?: number | null;
  score?: number | null;
}

/** Mirrors `tervin_app::knowledge::Found`: a search, and how it was ranked. */
export interface KnowledgeFound {
  mode: "fts" | "fused";
  /** Why by words alone, where it was. */
  reason: string | null;
  passages: KnowledgePassage[];
}

/**
 * Mirrors `tervin_app::knowledge::KnowledgeSettings`: one change to a project's search. A field
 * left out is left as it is, so a press made on a stale form changes only what it pressed;
 * `embedder: null` stops using one.
 */
export interface KnowledgeSettings {
  on?: boolean;
  transcripts?: boolean;
  embedder?: KnowledgeEmbedder | null;
}

/** One request Tervin made (#1019). Never a path, a query, a header, a body or an error's words. */
export interface RequestRow {
  id: number;
  /** RFC 3339. */
  at: string;
  feature: string;
  /** Scheme, host and port, or a name from the ssh config; null where Tervin does not know. */
  to: string | null;
  by: { kind: "tervin" | "tervin_maybe_proxied" | "page" } | { kind: "program"; name: string };
  ended: "open" | "answered" | "no_connection" | "timed_out" | "failed" | "cut_off" | "stopped" | "asked";
  /** Body bytes; null is not counted. */
  sent: number | null;
  received: number | null;
}

export interface Requests {
  /** Newest first. */
  requests: RequestRow[];
  /** Those that listed anything, with how many of their older rows are gone. */
  features: { feature: string; label: string; gone: number }[];
  /** How many of each feature are kept. */
  kept: number;
}

/** What Tervin sent since it was opened. Sends nothing. */
export const requestsRead = () => invoke<Requests>("requests_read");

export const knowledgeStatus = () => invoke<KnowledgeStatus>("knowledge_status");
/** Starts a run as a `knowledge_index` task; refused for a project not switched on. */
export const knowledgeReindex = () => invoke<void>("knowledge_reindex");
/** Reads the index, and asks the chosen embedder about the query; refused for a project not switched on. */
export const knowledgeSearch = (query: string) => invoke<KnowledgeFound>("knowledge_search", { query });
/** Off forgets what was read. Refused if `project` is no longer the open one. */
export const knowledgeSettingsSave = (project: string, settings: KnowledgeSettings) =>
  invoke<void>("knowledge_settings_save", { project, settings });

/** Mirrors `tervin_work::BoardRule` (spec 012, US6): when a Task moves into one status, move it to another. */
export interface BoardRule {
  id: string;
  project_root: string;
  when_status: TaskStatus;
  move_to: TaskStatus;
  enabled: boolean;
  /** When the rule turned itself off, until a person turns it on from a row that showed this. */
  tripped_at: string | null;
  /** What the rule's row says about it: the host's, and empty until a trip. */
  sub: string;
  created_at: string;
  updated_at: string;
}

/** What a person may say about a rule. The host owns the rest and refuses any other field. */
export interface BoardRuleDraft {
  id?: string;
  whenStatus: TaskStatus;
  moveTo: TaskStatus;
  enabled: boolean;
  /** The trip the row showed, which is what turning a tripped rule on again needs. */
  seenTrippedAt?: string;
}

/** This project's board rules, in the order they act. */
export const boardRuleList = () => invoke<BoardRule[]>("board_rule_list");

/**
 * Create a board rule, or change or turn one on or off. Refusals worth drawing:
 * `board_rule_refused` (a pair no rule may hold, a stale editor turning a tripped rule on)
 * and `no_such_rule`.
 */
export const boardRuleSave = (draft: BoardRuleDraft) =>
  invoke<BoardRule>("board_rule_save", { draft });

export type RoutineDay = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

/** One routine as the host lists it (spec 030): Tasks that are ready, launched at a time on some days. */
export interface RoutineRow {
  id: string;
  name: string;
  /** Null where the stored one does not read, which `unreadable` says; such a routine never fires. */
  schedule: { at: string; days: RoutineDay[]; profile_id: string } | null;
  unreadable: string | null;
  enabled: boolean;
  /** Whose it is and what its newest date came to: the host's sentence. */
  sub: string;
}

export interface RoutineList {
  /** The project these are of, which a save sends back. */
  project: string;
  routines: RoutineRow[];
  /** Every agent profile, with the sentence for why a routine may not launch it, or null. */
  agents: { id: string; name: string; unmet: string | null }[];
}

/** What a person may say about a routine. The host owns the rest and refuses any other field. */
export interface RoutineDraft {
  id?: string;
  name: string;
  at: string;
  days: RoutineDay[];
  profileId: string;
  enabled: boolean;
}

export const routineList = () => invoke<RoutineList>("routine_list");

/** Create, change or turn a routine on or off. `routine_refused` carries the sentence to draw. */
export const routineSave = (project: string, draft: RoutineDraft) =>
  invoke<void>("routine_save", { project, draft });

/**
 * Delete a Role, and be told what that actually cost.
 *
 * It does not refuse while Tasks hold the Role: `tasks.role_id` is `ON DELETE SET NULL`,
 * so they keep everything except the Role, and a refusal would often name archived cards
 * nobody can open to change. Consent moves in front of it instead — state the prediction
 * from `roleList`, then report *this* answer afterwards.
 */
export const roleDelete = (roleId: string) => invoke<RoleUsage>("role_delete", { roleId });

/**
 * One acceptance criterion of a Task, and when it was met.
 *
 * `met_at` is a moment rather than a flag, so "when was this met" is answerable. The
 * criteria somebody wrote are the only denominator this product accepts, which is why a
 * card with none of them draws no bar at all.
 */
export interface Criterion {
  id: string;
  task_id: string;
  text: string;
  /** The test that proves it, where the checklist item named one. */
  test_name: string | null;
  met_at: string | null;
  /** The Spec criterion's id it proves, where somebody linked it (spec 023). */
  spec_criterion?: string | null;
}

/**
 * A card: the Task and what it is judged by.
 *
 * The criteria come with the card rather than being fetched per card, because decision 8
 * draws the bar as criteria met over criteria written and a board of a hundred cards would
 * otherwise make a hundred calls on every open.
 *
 * Nothing here says which moves are legal. That is `lib/board.ts`, which mirrors the
 * transition table so a drag can decide without a round trip.
 */
export interface TaskCard {
  task: Task;
  criteria: Criterion[];
  /** Its token limit and what its agents have reported using; null where off, or unreported. */
  tokens?: { limit: number | null; used: number | null };
  /**
   * What it waits on, as the host's sentence, where it came from a `tasks.md` whose earlier
   * Tasks are not done. A launch of it is refused with the same words.
   */
  waits_on?: string | null;
  /** What its last run of the project's checks said, to the first that did not pass. */
  gates?: TaskGate[];
  /** Whether Tervin is running them now. */
  gates_running?: boolean;
  /** The GitHub issue it was filed as, as GitHub was last read. */
  issue?: TaskIssue | null;
  /** Where it runs when that is a host from the person's ssh config (spec 045). */
  remote?: RemoteCard | null;
  /** How many of its Spec's questions are open (spec 032); 0 with no Spec. */
  open_questions?: number;
  /** Whether an open one was raised by this Task's own Grill (spec 018). */
  grill_open?: boolean;
  /** Its Spec's file name, for "N open questions on <slug>". */
  spec_slug?: string | null;
  /** Its arena, open or closed (spec 031). A row says what the host did, not what runs now. */
  arena?: Arena | null;
  /** The handoff its Role's rule asks for, once what it waits for was recorded (spec 012 US4). */
  handoff?: HandoffReady | null;
  /** The run SCF was asked for from it (spec 042 US4). SCF's; no state here follows it. */
  scf?: ScfLink | null;
  /** The SCF run this Task is the work of, leased to this machine (#328). */
  lease?: ScfLease | null;
}

/** A handoff a person may launch, and what was recorded that makes it due. */
export interface HandoffReady {
  to_role: string;
  because:
    | { kind: "tests_passed"; block_id: string; passed: number; at: string }
    | { kind: "thread_completed"; at: string };
}

/** Mirrors `tervin_work::Arena`: the agents one Task was given to at once, and the one pick. */
export interface Arena {
  id: string;
  task_id: string;
  base_sha: string;
  reserved_at: string;
  /** A lane's letter, once a person picked it. */
  picked: string | null;
  picked_at: string | null;
  /** Null while no verdict has ended it. */
  closed_at: string | null;
  verdict: Verdict | null;
  lanes: ArenaLane[];
}

export interface ArenaLane {
  letter: string;
  thread_id: string;
  profile_id: string;
  profile_name: string;
  runtime_id: string;
  model: string | null;
  effort: string | null;
  branch: string;
  worktree: string;
  port: number | null;
  prompt_sha256: string;
  outcome: "claimed" | "running" | "failed" | "stopped";
  claimed_at: string;
  ended_at: string | null;
  /** Why it did not start, or what became of its worktree, in the host's words. */
  note: string | null;
}

/** Mirrors `remote::RemoteCard`: a Task on a host, in the host's words. */
export interface RemoteCard {
  alias: string;
  worktree: string;
  session: string;
  /** "not gated by Tervin", for as long as that is true. */
  gate: string;
  /** Reach or the supervisor's report from this connection; never a process state otherwise. */
  reach: string;
  /** What the host's tmux said on this window's last connection, or null where it said nothing. */
  heard?: RemoteHeard | null;
  /** "Resume on <alias>", once tmux listed the run as ended or gone; working only where the CLI can. */
  resume?: ResumeOffer | null;
  /** Where its agent was moved there from this Mac (spec 063); `unknown` until the machine says. */
  moved?: { unknown: boolean; words: string } | null;
}

/** Mirrors `remote::moving::pack::Row`. */
export interface MoveRow {
  name: string;
  bytes: number;
}

/** Mirrors `remote::moving::Sheet`: everything Move does. It is handed back whole. */
export interface MoveSheet {
  taskId: string;
  alias: string;
  repo: string;
  threadThere: string;
  resolved: string;
  hostKeys: string[];
  head: string;
  commits: number;
  changed: MoveRow[];
  new: MoveRow[];
  removed: string[];
  workSha256: string;
  conversation: { bytes: number; sha256: string; beside: number; besideBytes: number; besideSha256: string };
  ignored: string[];
  stays: string[];
  checks: string[];
  misses: string[];
  crosses: string[];
  command: string;
  firstMessage: string;
  left: string[];
}

/** Mirrors `remote::moving::Step`, said as a `move://step` event as each begins. */
export type MoveStep = "stopping" | "packing" | "sending" | "checking" | "starting";
export interface MoveStepSaid {
  taskId: string;
  step: MoveStep;
}

/** Mirrors `remote::moving::Went`: `known` false is that neither side starts it. */
export interface MoveWent {
  known: boolean;
  words: string;
}

/** Ask a machine what it has, told the folder alone, and show what a move there would send. */
export const agentMoveCheck = (taskId: string, alias: string, repo: string) =>
  invoke<MoveSheet>("agent_move_check", { taskId, alias, repo });

/** Stop the agent here and start it there, as `sheet` shows. A refusal is a move that did not happen. */
export const agentMove = (sheet: MoveSheet) => invoke<MoveWent>("agent_move", { sheet });

/** Carry on here without the machine's answer. If it is running there, it then runs twice. */
export const agentMoveGiveUp = (taskId: string) => invoke<void>("agent_move_give_up", { taskId });

/** Mirrors `remote::ResumeOffer`: `note` says why it is not offered as working. */
export interface ResumeOffer {
  label: string;
  cli: string;
  available: boolean;
  note: string | null;
}

/**
 * What the host's tmux reported: a live process, a dead one with its status, or no session;
 * or that a resume was started there and nothing has been heard since.
 */
export type RemoteHeard = "live" | "ended" | "missing" | "resumed";

/** Mirrors `remote::Reconnected`. */
export interface RemoteReconnected {
  heard: RemoteHeard;
  /** The card's sentence, in tmux's terms. */
  report: string;
  /** The session to draw as tabs, where tmux listed one. */
  attached: TmuxCcAttached | null;
}

/**
 * Fetch a run's branch from its host into a worktree here, once tmux listed it as ended or
 * its session as gone: review, diff and verdict then read it as a local launch's (spec 045).
 */
export const remoteFetch = (taskId: string) => invoke<RemoteFetched>("remote_fetch", { taskId });

/** Mirrors `remote::Fetched`: the Task, and the files left on the host that no commit holds. */
export type RemoteFetched = Task & { left: string | null };

/** What a host's run does while no one is attached (spec 045). Deny-only is never saved. */
export type RemoteDisconnect = "wait" | "pause" | "deny_only";

/** The hosts with a saved disconnect choice; every other host waits. */
export const remoteDisconnectSettings = () =>
  invoke<Record<string, RemoteDisconnect>>("remote_disconnect_settings");

/** Save one host's choice. The host refuses deny-only with its reason. */
export const remoteDisconnectSettingSave = (alias: string, setting: RemoteDisconnect) =>
  invoke<void>("remote_disconnect_setting_save", { alias, setting });

/** Start the host CLI's own resume in the run's worktree (spec 045 US5). */
export const remoteResume = (taskId: string) => invoke<Task>("remote_resume", { taskId });

/** Reconnect one card's run on its host: one press, one host (spec 045). */
export const remoteReconnect = (taskId: string, cols: number, rows: number) =>
  invoke<RemoteReconnected>("remote_reconnect", { taskId, cols, rows });

/** A Task's GitHub issue (spec 001 US3). `closed` is GitHub's word when it was last read. */
export interface TaskIssue {
  number: number;
  url: string;
  closed: boolean;
}

/**
 * Which cards a listing is asking for.
 *
 * There is no project field. The board is the open project's, and a caller that could name
 * another one could read another project's cards.
 */
export interface TaskQuery {
  specId?: string;
  statuses?: TaskStatus[];
  includeArchived?: boolean;
}

/**
 * What a new card is filed with.
 *
 * **No status and no key.** The status is decided by the host from the Spec, which is
 * ruling R5 with decision 25, and the key is minted per project. A caller that could choose
 * either could file a card into `in_progress` under a Spec nobody approved.
 */
export interface TaskDraft {
  specId?: string;
  title: string;
  body?: string;
  roleId?: string;
  executionMode?: ExecutionMode;
  isolation?: Isolation;
}

/**
 * What an edit may change about a card.
 *
 * An absent field is left alone. `status` is absent because `taskMove` is what writes a
 * transition row, and the launch's own fields are absent because they are a record of what
 * happened rather than a setting.
 */
export interface TaskPatch {
  title?: string;
  body?: string;
  roleId?: string;
  executionMode?: ExecutionMode;
  isolation?: Isolation;
}

/**
 * One acceptance criterion as the caller states it.
 *
 * `id` is carried so a re-parse of the Spec's checklist keeps what has already been met:
 * the list is replaced wholesale, and a criterion whose id comes back keeps the moment it
 * was met rather than being met again now. `met` is a boolean because the moment is the
 * host's.
 */
export interface CriterionDraft {
  id?: string;
  text: string;
  testName?: string;
  met?: boolean;
  /** The Spec criterion it proves (spec 023); refused unless the Task's Spec writes it. */
  specCriterion?: string;
}

/** One Task a plan proposed, with the Role chosen on its row and the criteria filed with it. */
export interface ProposedTask {
  title: string;
  body?: string;
  /**
   * The Role chosen on this row, filed on the card (spec 012, IPC B1). The host refuses a
   * Role this project cannot see, naming the row, and files nothing; a replay (`replayed`)
   * applies no Role, so the Specs view says the Roles chosen were not applied.
   */
  roleId?: string;
  /** Filed unmet with the card; a `specCriterion` the Spec does not write refuses the filing. */
  criteria?: CriterionDraft[];
}

/** What approving a plan filed. */
export interface PlanGateResult {
  created: TaskCard[];
  /**
   * Whether this plan had already been approved and these are the cards it filed.
   *
   * An answer rather than an error, which is the honest reading of a double click: the
   * plan is filed, these are its cards, and nothing was filed twice.
   */
  replayed: boolean;
  /**
   * The status every card was created in.
   *
   * An answer about the Spec rather than something read off the first card:
   * `ready_for_agent` under one somebody approved, `backlog` under one nobody has.
   */
  status: TaskStatus;
}

/**
 * Every card on the open project's board, oldest first.
 *
 * Scoped by the project in the host, never here. The board's database is one file for the
 * whole machine, so a listing that was not scoped would draw every project's cards.
 */
export const taskList = (filter?: TaskQuery) => invoke<TaskCard[]>("task_list", { filter });

/** The open project's checks, in the order they run. */
export const projectGatesList = (expectedProject: string) =>
  invoke<ProjectGateRow[]>("project_gates_list", { expectedProject });

/**
 * Replace them, where they are still `was`. `expectedProject` is checked as `taskCreate`
 * checks it.
 */
export const projectGatesSave = (
  expectedProject: string,
  was: ProjectGate[],
  gates: ProjectGate[],
) => invoke<ProjectGateRow[]>("project_gates_save", { expectedProject, was, gates });

/** Run a Task's checks now. `board://checks` says when the card has something new. */
export const taskGatesRun = (taskId: string) => invoke<void>("task_gates_run", { taskId });

/**
 * File a Task for every line of a spec-kit feature's `tasks.md` the board holds none for.
 *
 * Nothing is started. `expectedProject` is checked as `taskCreate` checks it.
 */
export const speckitImport = (expectedProject: string, specId: string) =>
  invoke<SpeckitImported>("speckit_import", { expectedProject, specId });

/** One issue the sheet shows and Create issues sends, exactly as shown. */
export interface IssueDraft {
  task_id: string;
  t_id: string;
  title: string;
  body: string;
  labels: string[];
}

/** What GitHub holds of a feature's Tasks, and the issues the rest would be filed as. */
export interface IssuesView {
  /** `owner/name` on github.com; null with `absent` saying why. */
  repo: string | null;
  absent: string | null;
  /** Why `gh` could not read GitHub. Nothing is offered to send. */
  problem: string | null;
  drafts: IssueDraft[];
  linked: { task_id: string; t_id: string; issue: TaskIssue }[];
  /** Tasks whose line changed since the import, a sentence each. They are not filed. */
  held_back: string[];
  /** Labels the repository does not have, which are left off. */
  labels_left_off: string[];
  issues_read: number;
}

export interface IssuesCreated {
  created: { task_id: string; t_id: string; issue: TaskIssue }[];
  /** What stopped it, after the issues in `created`. */
  problem: string | null;
}

/**
 * Read, through the person's `gh`, which of a feature's Tasks are GitHub issues and in what
 * state, and compose an issue for each of the rest. Sends nothing. `expectedProject` is
 * checked as `taskCreate` checks it, before GitHub is asked.
 */
export const speckitIssues = (expectedProject: string, specId: string) =>
  invoke<IssuesView>("speckit_issues", { expectedProject, specId });

/** An open issue or pull request on the project's own GitHub repository. */
export interface LaunchpadItem {
  number: number;
  title: string;
  url: string;
  /** The Task it is recorded on. */
  task_key: string | null;
}

export interface Launchpad {
  repo: string | null;
  absent: string | null;
  /** Why `gh` could not read it. */
  problem: string | null;
  issues: LaunchpadItem[];
  pull_requests: LaunchpadItem[];
  /** GitHub may hold more than was read. */
  more: boolean;
}

export const launchpadList = (expectedProject: string) => invoke<Launchpad>("launchpad_list", { expectedProject });

/** File one open issue of `repo`, the repository that was listed, as a Task, answering with its key. */
export const launchpadTake = (expectedProject: string, repo: string, number: number) =>
  invoke<string>("launchpad_take", { expectedProject, repo, number });

/**
 * File the issues the sheet showed, through `gh`, each put to Tervin Rules as the person's own
 * command. Refused, with nothing sent, where the host would now send anything else.
 */
export const speckitIssuesCreate = (
  expectedProject: string,
  specId: string,
  shown: { repo: string; drafts: IssueDraft[] },
) => invoke<IssuesCreated>("speckit_issues_create", { expectedProject, specId, shown });

/** Tick the lines of a feature's `tasks.md` whose Tasks are done, and answer how many. */
export const speckitSaveTicks = (expectedProject: string, specId: string) =>
  invoke<number>("speckit_save_ticks", { expectedProject, specId });

/**
 * Write the answers given here to a feature's questions into its `spec.md`, and say how many.
 *
 * Until this has written one, its question is open. `shownSha256` is the digest of the file on
 * screen, and a file that has changed since is refused and left alone.
 */
export const clarificationsWrite = (expectedProject: string, specId: string, shownSha256: string) =>
  invoke<number>("clarifications_write", { expectedProject, specId, shownSha256 });

/**
 * File a new card and its criteria, in one write: both, or neither.
 *
 * `expectedProject` is the `project_key` of the environment the form was drawn for. The
 * host files nothing once another project is open. The status it lands in is the host's answer and not the caller's: `ready_for_agent` under
 * an approved Spec or under no Spec at all, `backlog` under a Spec nobody has approved.
 */
export const taskCreate = (
  expectedProject: string,
  draft: TaskDraft,
  criteria: Pick<CriterionDraft, "text" | "testName" | "specCriterion">[] = [],
) => invoke<TaskCard>("task_create", { expectedProject, draft, criteria });

/** Edit a card, without moving it. */
export const taskUpdate = (taskId: string, patch: TaskPatch) =>
  invoke<TaskCard>("task_update", { taskId, patch });

/** Set a Task's token limit, or take it off with null. What the old one held is asked again. */
export const taskTokenLimit = (taskId: string, limit: number | null) =>
  invoke<TaskCard>("task_token_limit", { taskId, limit });

/**
 * Move a card, or be refused.
 *
 * **Ask `lib/board.ts` first.** The transition table is mirrored there so a drag knows
 * which columns will take the card without a round trip; this is the host re-validating
 * the write, and a move it refuses is one the interface should never have offered.
 *
 * No actor: every mover that reaches this is a person. The actors that are not, a Spec
 * approval and a verdict, are written inside the host.
 */
export const taskMove = (taskId: string, status: TaskStatus, note?: string) =>
  invoke<TaskCard>("task_move", { taskId, status, note });

/** Take a card off the board, keeping everything it recorded. `host_run` as in {@link VerdictAnswer}. */
export const taskArchive = (taskId: string) =>
  invoke<TaskCard & { host_run?: string | null }>("task_archive", { taskId });

/**
 * Remove a card and everything that hangs off it.
 *
 * Refused while this window is running a Thread on it, with "Stop the agent first". The
 * worktree a launch cut is on disk and is not removed here; the Ledger rows it caused are
 * sealed and cannot be removed at all. Answers with a sentence where a run on a host was not
 * stopped, and `null` where there is none to name.
 */
export const taskDelete = (taskId: string) => invoke<string | null>("task_delete", { taskId });

/** Replace a card's acceptance criteria with the list given. */
export const taskCriteriaSet = (taskId: string, criteria: CriterionDraft[]) =>
  invoke<TaskCard>("task_criteria_set", { taskId, criteria });

/**
 * Approve a proposed plan, filing every Task in it.
 *
 * The gate decides that the cards exist and the Spec decides where they land, which is
 * ruling R5 read with decision 25. A plan with nothing in it, or with a card nobody named,
 * is refused whole rather than filing the ones above it, and every card commits together.
 *
 * **`planId` names the plan being approved, and it is what makes a second approval file
 * nothing.** The host records it; approving the same plan again hands back the cards the
 * first approval filed with `replayed` set. Without it a double click files the plan twice
 * and a retry after a failure files whatever had already committed a second time. Two
 * Threads proposing the same list are two plans, so the identity is the proposal and never
 * a digest of its text.
 */
export const planGateApprove = (
  planId: string,
  specId: string | null,
  tasks: ProposedTask[],
) => invoke<PlanGateResult>("plan_gate_approve", { planId, specId, tasks });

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
  /**
   * Who the surface answers, read back from the stored `ctl.mode` row (spec 040 Part A):
   * only programs started in a Tervin pane, or any program running as you.
   */
  mode: CtlMode;
  /** Whether Claude Code may open its agent teams' members as splits (#1027), and how sure that is. */
  agent_teams: { enabled: boolean; level: CapabilityLevel };
}

/** The two access modes; anything the host cannot read is `spawned`, the narrow one. */
export type CtlMode = "spawned" | "same-user";

/** The settings row the access mode is written to, through `settingsSet`. */
export const CTL_MODE_KEY = "ctl.mode";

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

/** Let Claude Code open its agent teams' members as splits, or stop. Read by panes opened after. */
export const agentTeamsSet = (enabled: boolean) =>
  invoke<CtlStatus>("agent_teams_set", { enabled });

/**
 * The person's permission covers one `tervin ctl read-screen` of this pane, of the screen they
 * attached, or one `wait-text`, within five minutes.
 */
export const ctlAttachScreen = (paneId: string, screen: Screen) =>
  invoke<void>("ctl_attach_screen", { paneId, screen });

/** Take an attach back, and end the wait looking at the pane. False when neither was left. */
export const ctlTakeScreenBack = (paneId: string) => invoke<boolean>("ctl_take_screen_back", { paneId });

/** The pane's screen as it is now, for the wait `wait`. False once that one is not looking. */
export const ctlWatchedScreen = (paneId: string, wait: number, screen: Screen) =>
  invoke<boolean>("ctl_watched_screen", { paneId, wait, screen });

/** Where the host says a `wait-text` began or ended on a pane, by the host's id for it. */
export const CTL_SCREEN_WATCH_EVENT = "ctl://screen-watch";
export interface CtlScreenWatch {
  paneId: string;
  /** Which wait, since the end of one can arrive after the next on the pane has begun. */
  wait: number;
  watching: boolean;
}

/**
 * Where a `tervin ctl open-tab` arrives, carrying `{ cwd: string | null }`.
 *
 * The host has already held the directory to the same containment rule a
 * `tervin://project` link passes, so the listener has nothing left to decide about
 * the path; null is "the window chooses".
 */
export const CTL_OPEN_TAB_EVENT = "ctl://open-tab";

/**
 * Where `tervin ctl focus-pane`, `focus-tab`, `close-pane`, `close-tab`, `rename-pane` and
 * `rename-tab` arrive (#557), and `group-tab`, `collapse-group` and `expand-group` (#572), once the host has put each to Tervin Rules, written its audit
 * rows, and checked a close against what it saw running. `paneId` is the host's id; a tab
 * verb acts on the tab holding that pane. `name` is set for a rename or a group, already cleaned.
 */
export const CTL_WINDOW_EVENT = "ctl://window";

export interface CtlWindowAct {
  verb:
    | "focus-pane"
    | "focus-tab"
    | "close-pane"
    | "close-tab"
    | "rename-pane"
    | "rename-tab"
    | "group-tab"
    | "collapse-group"
    | "expand-group"
    | "set-status"
    | "split-pane";
  paneId: string;
  name: string | null;
  /** Who asked, in the host's frame: `external tool “<name>”`. */
  actor: string;
  /** A close only: a rule the person wrote allowed ending what runs. Without one the window
   * refuses a close that would end a command it sees running. */
  ending?: boolean;
  /** `close-tab` only: the tab's panes, by backend id, as the host checked them. */
  panes?: string[] | null;
  /** `split-pane` only: a folder the host checked, and the place it holds for the new pane. */
  split?: { direction: "right" | "down"; cwd: string; token: string } | null;
}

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

/** Sleepy Mode needs a native window and power assertion, but no new Tauri command. */
export const startSleepyMode = () => emit("sleepy-mode://start");

/** A refusal from the host, shown in the same rail as the other workspace notices. */
export const SLEEPY_MODE_NOTICE_EVENT = "sleepy-mode://notice";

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

let interfaceZoom = 1;
let zooming: Promise<void> = Promise.resolve();

/**
 * Draw this window's page at `zoom` times its size: WebKit's page zoom, so a pointer's position,
 * a box and `devicePixelRatio` all move together, which CSS `zoom` does not do. Nothing is
 * asked of the host while the size is the one already in force. One at a time, so what is in
 * force is always known when the next is compared with it.
 */
export function setInterfaceZoom(zoom: number): Promise<void> {
  const turn = zooming.then(async () => {
    if (zoom === interfaceZoom) return;
    const { getCurrentWebview } = await import("@tauri-apps/api/webview");
    await getCurrentWebview().setZoom(zoom);
    interfaceZoom = zoom;
  });
  zooming = turn.catch(() => {});
  return turn;
}

/** `onFailed` is how a caller whose window depends on the feed says so on screen (#396). */
export function on<T>(
  event: string,
  handler: (payload: T) => void,
  onFailed?: () => void,
): Promise<UnlistenFn> {
  // Targeted at this window, so an event the host sends to one window is not heard in
  // another (#330); one sent to every window still arrives. `WebviewWindow` rather than a
  // bare label, which Tauri's own per-window events (the theme) filter out.
  return listen<T>(event, (e) => handler(e.payload), {
    target: { kind: "WebviewWindow", label: windowLabel() },
  }).then(
    (unlisten) => releasable(unlisten, event),
    (error: unknown) => {
      uiLog(
        "error",
        `Could not subscribe to "${event}"`,
        `${String(error)}\n\nIf this mentions an ACL, the window capability file is missing a permission.`,
      );
      onFailed?.();
      // A no-op unsubscribe, so callers' cleanup paths stay uniform.
      return () => {};
    },
  );
}

/**
 * This webview's window label: `main`, a later workspace window's `main-2`, or `quick`
 * (#330). Read from what Tauri put in the page, which costs no call; `main` where there
 * is none, as in a test.
 */
export function windowLabel(): string {
  const internals = (window as unknown as {
    __TAURI_INTERNALS__?: { metadata?: { currentWebview?: { label?: string } } };
  }).__TAURI_INTERNALS__;
  return internals?.metadata?.currentWebview?.label ?? "main";
}

/** Open another workspace window, with its own tabs and panes (#330), or with `opening` (#982). */
export const windowNew = (opening: string | null = null) => invoke<void>("window_new", { opening });

/** What this window was built to open. Answered once, and null for every other window. */
export const windowOpeningTake = () => invoke<string | null>("window_opening_take");

/** The labels of the workspace windows on screen. */
export const workspaceWindows = () => invoke<string[]>("workspace_windows");

/** One window asks the others what they hold, to save a layout of them all (#982). */
export const ARRANGEMENT_ASK_EVENT = "layout://ask";
export const ARRANGEMENT_ANSWER_EVENT = "layout://answer";
export interface ArrangementAnswer {
  id: string;
  window: string;
  arrangement: unknown;
}
export const arrangementAsk = (id: string) => emit(ARRANGEMENT_ASK_EVENT, { id });
export const arrangementAnswer = (answer: ArrangementAnswer) => emit(ARRANGEMENT_ANSWER_EVENT, answer);

/** A person's answer to one of a template's questions (`tab_templates::Answer`). */
export interface TemplateAnswer {
  name: string;
  kind: "text" | "folder" | "branch" | "host";
  value: string;
}

/** Where a template opens, by the names of the questions that say so. */
export type TemplateOpensIn =
  | { kind: "folder"; question: string }
  | { kind: "worktree"; branch: string; base: string | null };

/** A worktree a press would cut, as the host would cut it. */
export interface WorktreePlace {
  repo: string;
  path: string;
  branch: string;
  base: string | null;
  /** The commit it starts from, in full. */
  commit: string;
}

export interface TemplateFilled {
  commands: string[];
  folder: DirectoryAnswers | null;
  worktree: WorktreePlace | null;
}

/** The names of the places for an answer in these commands, by the scanner that fills them. */
export const templateQuestions = (commands: string[]) => invoke<string[]>("template_questions", { commands });

/** Put answers into a template's commands. Rejects with the first answer that cannot be used. */
export const templateFill = (
  commands: string[],
  answers: TemplateAnswer[],
  opensIn: TemplateOpensIn | null,
  dirs: string[],
) => invoke<TemplateFilled>("template_fill", { commands, answers, opensIn, dirs });

/** Cut the worktree that was shown, and say where `dirs` lead in it. */
export const templateWorktreeCut = (place: WorktreePlace, dirs: string[]) =>
  invoke<DirectoryAnswers>("template_worktree_cut", { place, dirs });

/** Another workspace window on screen. Mirrors `pane_move::OtherWindow`. */
export interface OtherWindow {
  label: string;
  number: number;
  /** The folders its panes are in, at most three. */
  folders: string[];
  under_pointer: boolean;
}

/** The windows a tab or a pane can be moved to (#980). */
export const paneMoveWindows = () => invoke<OtherWindow[]>("pane_move_windows");

/** Hold these sessions on their way to the window `to`, or to a new one. Answers which. */
export const paneMoveBegin = (panes: string[], to: string | null) =>
  invoke<{ id: number; window: string }>("pane_move_begin", { panes, to });

/** Send what the panes had drawn. Resolves once they are the other window's, or rejects. */
export const paneMoveSend = (move: number, parcel: Uint8Array<ArrayBuffer>) =>
  invoke<void>("pane_move_send", parcel, { headers: { "Tervin-Move": String(move) } });

/** The panes go on in the window they came from. */
export const paneMoveGiveUp = (id: number, why: string) => invoke<void>("pane_move_give_up", { id, why });

/** This window takes parcels. Answers whether it was opened for one. */
export const paneMoveListening = () => invoke<boolean>("pane_move_listening");

export const paneMoveParcel = (id: number) => invoke<ArrayBuffer>("pane_move_parcel", { id });

/** The panes are this window's from here on. Answers the ones reading a password. */
export const paneMoveTake = (id: number, panes: [string, OutputChannel][]) =>
  invoke<string[]>("pane_move_take", { id, panes });

/** A pane that shows a file or a Thread's conversation, as `tervin ctl` lists it (#1029). */
export type ContentPane = { id: string; cwd: string } & ({ path: string } | { thread: string } | { page: string });

/** Every pane of this window that is no terminal, and every file it holds unsaved text for. */
export const windowFiles = (panes: ContentPane[], unsaved: string[]) =>
  invoke<void>("window_files", { panes, unsaved });

/** Where a pane is in its window, each a part of the window's width or height. */
export interface PaneRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the bar above a page in a pane shows (#1029). None of it is the page's own words. */
export interface PageBar {
  at: string;
  note: string | null;
  loading: boolean;
  back: boolean;
  forward: boolean;
  /** The keyboard is in the page. */
  keys: boolean;
}

export type PageAct = "back" | "forward" | "reload" | "stop" | "keys" | "close";

/** What a page in a pane of this window said, or that it has gone. */
export type PageSaid = { pane: string } & ({ bar: PageBar } | { gone: true } | { left: "back" | "close" });

export const PAGE_STATE_EVENT = "page://state";

/** Open the page of a pane, or find the one it has. Null while another drawing of the pane opens it. */
export const pageOpen = (pane: string, address: string, internet: boolean) =>
  invoke<PageBar | null>("page_open", { pane, address, internet });

/**
 * Where the page's pane is, or null to take the page off the screen. Answers whether it is there.
 * `turn` counts what this window asks: a place with a lower one than the last `pagesAway` is refused.
 */
export const pagePlace = (pane: string, rect: PaneRect | null, turn: number) =>
  invoke<boolean>("page_place", { pane, rect, turn });

export const pageAct = (pane: string, act: PageAct) => invoke<void>("page_act", { pane, act });

/** Every page off the screen, for a question. It answers once the host has seen them go, and fails where it has not. */
export const pagesAway = (turn: number) => invoke<void>("pages_away", { turn });

/** This window's last tab went to another one. */
export const paneMoveEmptied = () => invoke<void>("pane_move_emptied");

/** User choices only. The opaque preview id binds launch to the snapshot just drawn. */
export interface LaunchDraft {
  taskId: string;
  profileId?: string;
  model?: string;
  effort?: string;
  roleId?: string;
  isolation?: Isolation;
  branch?: string;
  baseBranch?: string;
  previewId?: string;
  /** The person turned on Proofmesh's row (#339). Off unless they did. */
  proofmesh?: boolean;
  /**
   * What the launch is for (spec 018): absent is `"work"`; a Grill is a read-only Thread; a
   * handoff moves the Task from the Thread that holds it to a new one (spec 012 US4).
   */
  purpose?: "work" | "grill" | "handoff";
  /** A host from the person's ssh config to run on, and the repository's path there (spec 045). */
  host?: { alias: string; repo: string };
}

/** Mirrors `remote::HostPreview`: every byte a launch on a host sends, before the press. */
export interface HostPreview {
  alias: string;
  repo: string;
  worktree: string;
  /** The host's tmux session the agent runs in. */
  session: string;
  /** The line ssh hands the host's login shell. */
  command_line: string;
  /** The script the host's sh reads on standard input, the prompt inside it. */
  stdin: string;
  /** What crosses, a host-composed sentence each. */
  crosses: string[];
  /** How far a launch on a host has been seen to work: partial, with its note, until seen off loopback. */
  capability: CapabilityLevel;
}

/** Unlike Discovery.available, this preserves an unanswered PATH probe as unknown. */
export type Located =
  | { kind: "on_path" | "on_login_path"; value: string }
  | { kind: "not_installed" }
  | { kind: "unproven"; value: { reason: string } };

export interface LaunchProfile {
  id: string;
  name: string;
  runtime_id: string;
  models: LaunchChoice[];
  /** The runtime-wide list, for a model row that carries none of its own. */
  efforts: LaunchChoice[];
  /** The adapter's own sentence for an empty `models`, drawn where the picker would be. */
  models_absent: string | null;
  default_model: string | null;
  located: Located | null;
  note: string | null;
  conversational: boolean;
  lifecycle_unmet: string | null;
  /** The profile's configured permission mode, which sets the runtime's own sandbox. */
  permission_mode: string | null;
}

export interface LaunchRole {
  id: string;
  name: string;
  colour: string;
  /** Null for a Role written before glyphs were kept: the picker draws its name alone. */
  glyph: RoleGlyph | null;
  default_mode: ExecutionMode;
  permission: PermissionLevel;
}

/** All observations and all unavailable-option wording come from the host. */
/** Mirrors `IsolationDetail` in `crates/tervin-app/src/work.rs`. */
export interface IsolationDetail {
  image: string;
  digest: string;
  /** The pinned socket and the daemon's ID; never a place. */
  destination: string;
  network: string;
  agent: string;
  agent_in_image: string | null;
  git: string;
  gate_note: string | null;
  widened: string[];
  /** Observed or configured, never "approved". */
  level: CapabilityLevel;
  evidence: { check: string; observed_at: string; destination: string } | null;
}

export interface LaunchPreview {
  preview_id: string;
  task_id: string;
  task_title: string;
  task_key: string;
  profiles: LaunchProfile[];
  roles: LaunchRole[];
  profile_id: string | null;
  model: string | null;
  effort: string | null;
  role_id: string | null;
  isolation: Isolation;
  branch: string;
  base_branch: string;
  base_sha: string;
  base_choices: string[];
  fetch_note: string;
  worktree: string;
  mounts: string[];
  /** Files the launch writes into the worktree before the agent starts. */
  writes: string[];
  /** `null` for the worktree tier; derived from the retained Plan, as the argv is. */
  isolation_detail: IsolationDetail | null;
  /** What set the tier when anything but the Task did, said in the host's words. */
  isolation_note: string | null;
  cost_basis: string;
  isolation_options: { value: Isolation; label: string; unmet: string | null }[];
  prompt: string;
  launch_unmet: string | null;
  /** What a strict Role's level does not cover on this runtime, in the adapter's words. */
  permission_note: string | null;
  /** How far the Task's token limit holds this launch, where it has one and it is not all. */
  limit_note: string | null;
  approval_note: string;
  /** The pattern the coordinator reads from the launched Role's rules: a sentence to draw, never a choice. */
  pattern: { kind: "single" | "plan" | "maker_checker" | "handoff"; sentence: string; warnings: string[] };
  /** The Role's tools and how this runtime holds them (spec 012 T021): one host-composed sentence. */
  tools: { kinds: ToolKind[]; lacks: ToolKind[]; line: string };
  /** Proofmesh offered to this launch (#339): `adds` is what it adds word for word, null while off. */
  proofmesh: { available: boolean; note: string; adds: string | null };
  /** Each skill the launched Role names (spec 038): resolved ones are named in the prompt. */
  skills: { name: string; resolved: boolean; reason: string | null }[];
  /** What a launch on a host sends, byte for byte; null for this machine (spec 045). */
  host?: HostPreview | null;
  /** Which agent and why (spec 002), in the host's words: drawn, never chosen from. */
  route: RouteDecision | null;
  /** A Grill's hold on this host, in the host's sentence; null for a work launch. */
  purpose_note: string | null;
}

/** Mirrors `tervin_work::RouteRecord`: one launch a route decided, with no word of the Task. */
export interface RouteRecord {
  id: string;
  project_root: string;
  source: "window" | "shell";
  thread_id: string | null;
  task_id: string | null;
  runtime_id: string;
  profile_id: string;
  /** `default`, `explicit`, `rule:<id>` or `repository rule:<id>`. */
  rule: string;
  overridden_rule: string | null;
  cwd: string;
  dirty_at_start: number | null;
  started_at: string;
  /** Never set for a window launch: a Thread's ending is not a process exit. */
  ended_at: string | null;
  exit_code: number | null;
  signal: number | null;
  rating: RouteRating | null;
  rated_at: string | null;
}

export type RouteRating = "good" | "wrong-agent" | "failed";

/** The route a launched Thread was given, or null where none was recorded (spec 002). */
export const routeShow = (threadId: string) => invoke<RouteRecord | null>("route_show", { threadId });
/** Rate it. A rating changes its own row and no rule. */
export const routeRate = (threadId: string, rating: RouteRating) =>
  invoke<RouteRecord>("route_rate", { threadId, rating });

/** Mirrors `agent_runtime::routing::RouteDecision`. */
export interface RouteDecision {
  runtime_id: string;
  profile_id: string;
  /** `default`, `explicit`, `rule:<id>` or `repository rule:<id>`. */
  rule: string;
  overridden_rule: string | null;
  matched: string | null;
  sentence: string;
  warnings: string[];
  unavailable: string | null;
}

/** Opening the modal fetches before resolving the commit; its trigger says so. */
export const launchPreview = (draft: LaunchDraft) => invoke<LaunchPreview>("launch_preview", { draft });
export const taskLaunch = (draft: LaunchDraft) => invoke<Task>("task_launch", { draft });

/** Who runs one lane of an arena: the only thing its lanes differ in (spec 031). */
export type LaneDraft = Pick<LaunchDraft, "profileId" | "model" | "effort">;

export interface ArenaDraft {
  taskId: string;
  lanes: LaneDraft[];
  roleId?: string;
  baseBranch?: string;
  previewId?: string;
  /** One tier, for every lane. */
  isolation?: Isolation;
  /** Take the Task from the Thread that holds it, whose packet every lane is sent. */
  handoff?: boolean;
}

/** Mirrors `ArenaPreview` in `crates/tervin-app/src/work/arena.rs`. */
export interface ArenaPreview {
  preview_id: string;
  max_lanes: number;
  lanes: { letter: string; preview: LaunchPreview }[];
  /** The bytes every lane is sent. */
  prompt: string;
  launch_unmet: string | null;
}

/** One lane's answer: `said` is why it did not start, or what went wrong after it did. */
export interface LaneLaunched {
  letter: string;
  started: boolean;
  said: string | null;
}

export const arenaPreview = (draft: ArenaDraft) => invoke<ArenaPreview>("arena_preview", { draft });
export const arenaLaunch = (draft: ArenaDraft) =>
  invoke<{ task: Task; lanes: LaneLaunched[] }>("arena_launch", { draft });

/** Mirrors `agent_runtime::isolation::Probe`: what docker answered, and when. */
interface IsolationProbe {
  docker: Located;
  /** The socket every later call is pinned to; where its daemon runs is not checked. */
  socket: string | null;
  destination_unmet: string | null;
  daemon: { server_version: string; id: string } | null;
  runtimes: string[];
  requested_image: string | null;
  image: { tag: string; digest: string } | null;
  /** What the image printed for the agent's version: the image's text, never a claim. */
  agent_in_image: string | null;
  agent: string | null;
  /** The Dockerfile digest the image is labelled with: what its builder wrote, never proof. */
  dockerfile_label: string | null;
  /** Never `supported` from a probe alone: a probe reads configuration. */
  container: CapabilityLevel;
  gvisor: CapabilityLevel;
  checked_at: string;
}

/** Mirrors `agent_runtime::isolation::Observation`: evidence about the moment it names. */
interface IsolationObservation {
  level: CapabilityLevel;
  observed_at: string;
  check: string;
  tier: Isolation;
  image_id: string;
  agent: string;
  destination: { socket: string; daemon_id: string };
}

interface IsolationMount {
  host: string;
  guest: string;
  mode: "ro" | "rw";
}

/** Mirrors `ProjectIsolation` in `crates/tervin-app/src/isolation_defaults.rs`. */
export interface ProjectIsolation {
  default_tier: Isolation;
  image: string | null;
  /** The id docker printed when the image was chosen; a launch runs this id. */
  image_id: string | null;
  image_source: "settings" | "dockerfile" | null;
  consented_digest: string | null;
  extra_mounts: IsolationMount[];
}

/** Mirrors `Saved`: unusable is never read as no defaults. */
type SavedIsolation =
  | { state: "absent" }
  | { state: "read"; defaults: ProjectIsolation }
  | { state: "unusable"; path: string; reason: string };

/** Mirrors `IsolationStatus` in `crates/tervin-app/src/work.rs`. */
export interface IsolationStatus {
  probe: IsolationProbe;
  observed: IsolationObservation[];
  defaults: SavedIsolation;
  /** Containers whose cleanup the reaper has not confirmed, as it last found each. */
  unconfirmed: { record: string; said: string }[];
  /** `.tervin/Dockerfile` as read for this answer; null when there is none. */
  dockerfile:
    | { state: "read"; text: string; digest: string }
    | { state: "unusable"; reason: string }
    | null;
}

/** `read` starts no container; `check_image` starts the short ones, and is sent by a press. */
export const isolationProbe = (
  action: { kind: "read" } | { kind: "check_image"; profile_id: string },
) => invoke<IsolationStatus>("isolation_probe", { action });

/**
 * Mirrors `IsolationDefaultsDraft`. The image is pinned by the host, never by the window.
 * `expectedProject` is the root the draft's fields were read for: the host saves only while
 * it is still the open project, and always into its own root, never into this value.
 */
export const isolationDefaultsSave = (
  expectedProject: string,
  draft: {
    defaultTier: Isolation;
    image: string | null;
    imageSource: ProjectIsolation["image_source"];
    extraMounts: IsolationMount[];
    consentedDigest: string | null;
  },
) => invoke<ProjectIsolation>("isolation_defaults_save", { expectedProject, draft });
