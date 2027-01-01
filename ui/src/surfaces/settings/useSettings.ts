/**
 * Settings' arrangement: one scrolling page of six sections, in the design's order, and
 * the groups each files under it.
 *
 * ## One list
 *
 * `SETTINGS_SECTIONS` is the whole of the arrangement. The page draws it in order and
 * nothing else names a section, for the reason `SURFACES` is one list one level up: two
 * lists cannot disagree if there is one.
 *
 * ## The six
 *
 * `design/screens/Settings.png` draws Appearance, Approvals, Notifications, Readouts,
 * Agent tools, Account and Advanced. Account is not drawn (the owner, 2026-11-15): Tervin
 * has no account, and a section that drew a git identity under that heading would be a
 * name for something else. Every control the old nine sections held is on this page,
 * either in the row the design draws for it or in a group under the section whose
 * question it answers; `seen.md` lists where each went.
 *
 * ## What is deliberately not here
 *
 * **The sections' own reads and writes.** Each section is a component that reads what it
 * reports when it mounts. What this module owns is the arrangement; what a section owns is
 * the question it asks.
 */

import * as api from "../../lib/api";
import { shellQuote } from "../../lib/filedrop";
import {
  DEFAULT_BINDINGS,
  Keymap,
  customBindingLabel,
  mergeBindings,
  parseChord,
  parseSequence,
  sameChord,
  type BindingOverrides,
  type CustomBinding,
} from "../../lib/keymap";
import type { RendererMode } from "../../lib/renderer";
import { listed, t, type StringKey } from "../../lib/strings";

/** One of the six. A section id that is not here does not compile. */
export type SettingsSectionId =
  | "appearance"
  | "approvals"
  | "notifications"
  | "readouts"
  | "agentTools"
  | "advanced";

export interface SettingsSection {
  id: SettingsSectionId;
  /** The section's heading. */
  name: string;
  /** The one line under the heading. One sentence, or two short ones at most. */
  line: string;
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: "appearance", get name() { return t("settings.nav.appearance"); }, get line() { return t("settings.nav.appearance.line"); } },
  { id: "approvals", get name() { return t("settings.nav.approvals"); }, get line() { return t("settings.nav.approvals.line"); } },
  {
    id: "notifications",
    get name() { return t("settings.nav.notifications"); },
    get line() { return t("settings.nav.notifications.line"); },
  },
  { id: "readouts", get name() { return t("settings.nav.readouts"); }, get line() { return t("settings.nav.readouts.line"); } },
  { id: "agentTools", get name() { return t("settings.nav.agentTools"); }, get line() { return t("settings.nav.agentTools.line"); } },
  { id: "advanced", get name() { return t("settings.nav.advanced"); }, get line() { return t("settings.nav.advanced.line"); } },
];

/**
 * A part of a section that opens in place rather than standing open.
 *
 * Each reads from the host when it mounts, so a page that opened all of them would ask a
 * dozen questions to draw one scroll. One stands open at a time.
 */
export interface SettingsGroup {
  id: string;
  name: string;
  /** The clause on the row that opens it, read before the press rather than after. */
  line: string;
}

const GROUPS: Record<SettingsSectionId, SettingsGroup[]> = {
  appearance: [
    {
      id: "terminals",
      // Never "Profiles". The agents have profiles of their own that mean something else
      // entirely, and one word for both is how a user ends up editing the wrong file.
      get name() { return t("settings.terminalProfiles"); },
      get line() { return t("settings.section.terminals"); },
    },
    // #1015: what another terminal is set to, read on a press, and sets of settings to switch between.
    { id: "otherTerminals", get name() { return t("settings.other"); }, get line() { return t("settings.other.line"); } },
    { id: "settingsSets", get name() { return t("settings.sets"); }, get line() { return t("settings.sets.line"); } },
  ],
  approvals: [
    { id: "triggers", get name() { return t("settings.triggers"); }, get line() { return t("settings.section.triggers"); } },
    // Spec 060: a phone may refuse a request and never allow one.
    { id: "phone", get name() { return t("settings.phone"); }, get line() { return t("settings.phone.line"); } },
  ],
  notifications: [],
  readouts: [],
  agentTools: [
    { id: "agents", get name() { return t("settings.agents"); }, get line() { return t("settings.section.agents"); } },
    // Spec 038: the skill folders each host is documented to read, listed and never run.
    { id: "agentSkills", get name() { return t("settings.nav.agentSkills"); }, get line() { return t("settings.section.agentSkills"); } },
    // Spec 009: one row per provider the host returns, and a test only on a press. The
    // Local row carries Look again and Add a model endpoint.
    { id: "providers", get name() { return t("settings.nav.providers"); }, get line() { return t("settings.nav.providers.line"); } },
    // Spec 008: what docker answered, the saved default tier and image, and a check that
    // starts containers only on a press.
    { id: "isolation", get name() { return t("settings.nav.isolation"); }, get line() { return t("settings.nav.isolation.line"); } },
    { id: "bridge", get name() { return t("settings.bridge"); }, get line() { return t("settings.section.bridge"); } },
  ],
  advanced: [
    { id: "extras", get name() { return t("extras.name"); }, get line() { return t("extras.line"); } },
    { id: "integrations", get name() { return t("settings.nav.integrations"); }, get line() { return t("settings.nav.integrations.line"); } },
    // A Role is board vocabulary, and no section on this page is about the board.
    { id: "roles", get name() { return t("settings.roles"); }, get line() { return t("settings.section.roles"); } },
    // Spec 012, US6: board vocabulary too, beside the Roles for the same reason.
    { id: "boardRules", get name() { return t("settings.boardRules"); }, get line() { return t("settings.section.boardRules"); } },
    { id: "routines", get name() { return t("settings.routines"); }, get line() { return t("settings.section.routines"); } },
    { id: "checks", get name() { return t("settings.checks"); }, get line() { return t("settings.section.checks"); } },
    // Spec 043 US2: the programs Review can hand a change set to, as `reviewers.toml` names them.
    { id: "reviewers", get name() { return t("settings.reviewers"); }, get line() { return t("settings.section.reviewers"); } },
    // Spec 020 US6: the policies review-voice keeps in its own store.
    { id: "reviewVoice", get name() { return t("settings.reviewVoice"); }, get line() { return t("settings.section.reviewVoice"); } },
    { id: "keys", get name() { return t("settings.keyboard"); }, get line() { return t("settings.section.keys"); } },
    { id: "shell", get name() { return t("settings.shellIntegration"); }, get line() { return t("settings.section.shell"); } },
    { id: "variables", get name() { return t("settings.label.variables"); }, get line() { return t("settings.section.variables"); } },
    { id: "hosts", get name() { return t("settings.hosts"); }, get line() { return t("settings.section.hosts"); } },
    // Spec 041: programs a project's `.tervin/sidecars.toml` asks Tervin to keep running.
    { id: "sidecars", get name() { return t("settings.sidecars"); }, get line() { return t("settings.section.sidecars"); } },
    // Spec 058: folders of data the person installed, never a project's.
    { id: "extensions", get name() { return t("settings.extensions"); }, get line() { return t("settings.section.extensions"); } },
    { id: "browser", get name() { return t("settings.nav.browser"); }, get line() { return t("settings.section.browser"); } },
    { id: "ledger", get name() { return t("settings.ledger"); }, get line() { return t("settings.section.ledger"); } },
    { id: "macos", name: "macOS", get line() { return t("settings.section.macos"); } },
    // #926: here because it covers Appearance, Readouts, Keyboard and how much is explained.
    { id: "changes", get name() { return t("settings.changes"); }, get line() { return t("settings.changes.line"); } },
    { id: "about", get name() { return t("settings.about"); }, get line() { return t("settings.section.about"); } },
  ],
};

/** Which groups a section files under it. */
export function groupsOf(id: SettingsSectionId): SettingsGroup[] {
  return GROUPS[id];
}

/**
 * A rule's pattern as somebody would type it.
 *
 * The engine's `Pattern` (`crates/rules-engine/src/policy.rs`): the whole command, a prefix
 * (drawn with the `*` the design writes), a program by name, a regular expression between
 * slashes, and a request over the control socket, which no command line matches. A built-in rule over the classifier's own checks has no
 * pattern to draw. One this build does not know is drawn as the engine sent it.
 */
export function rulePattern(pattern: Record<string, unknown>): string {
  const text = (key: string) => (typeof pattern[key] === "string" ? (pattern[key] as string) : null);
  switch (pattern.match) {
    case "exact":
      return text("command") ?? JSON.stringify(pattern);
    case "prefix":
      return text("prefix") !== null ? `${text("prefix")}*` : JSON.stringify(pattern);
    case "program":
      return text("program") !== null ? t("settings.anyUse", { text: text("program") ?? "" }) : JSON.stringify(pattern);
    case "regex":
      return text("pattern") !== null ? `/${text("pattern")}/` : JSON.stringify(pattern);
    case "control":
      return text("request") !== null
        ? t("settings.overTheControlSocket", { text: text("request") ?? "" })
        : JSON.stringify(pattern);
    case "classified":
      return "";
    default:
      return JSON.stringify(pattern);
  }
}

/**
 * The built-in rules the host also asks git's own reader about (`does_what_a_rule_asks_about`,
 * `crates/rules-engine/src/git.rs`): their pattern alone would understate what they hold back.
 */
const READ_AS_GIT = ["built_in.force_push", "built_in.hard_reset", "built_in.git_clean"];

/** What a rule matches beyond the pattern its row draws, or null for nothing. */
export const ruleAlso = (rule: api.PolicyRule) =>
  rule.source === "built_in" && READ_AS_GIT.includes(rule.id) ? t("settings.rules.readAsGit") : null;

/** How a rule the form writes matches, in the order the form offers them. */
export type RuleKind = api.DraftPattern["match"];
export const RULE_KINDS: ReadonlyArray<{ id: RuleKind; label: StringKey }> = [
  { id: "prefix", label: "settings.rules.kind.prefix" },
  { id: "exact", label: "settings.rules.kind.exact" },
  { id: "program", label: "settings.rules.kind.program" },
  { id: "regex", label: "settings.rules.kind.regex" },
];

/** The pattern the form's kind and text are, tagged as the host reads it. */
export function rulePatternOf(kind: RuleKind, text: string): api.DraftPattern {
  switch (kind) {
    case "exact":
      return { match: "exact", command: text };
    case "prefix":
      return { match: "prefix", prefix: text };
    case "program":
      return { match: "program", program: text };
    case "regex":
      return { match: "regex", pattern: text };
  }
}

/** The switches over the built-in rules, in the order the design draws them. */
export const RULE_CATEGORIES: ReadonlyArray<{ id: api.RuleCategory; label: StringKey; line: StringKey }> = [
  { id: "deleting_files", label: "settings.rules.category.deleting", line: "settings.rules.category.deleting.line" },
  { id: "git_history", label: "settings.rules.category.git", line: "settings.rules.category.git.line" },
  { id: "installing_packages", label: "settings.rules.category.installing", line: "settings.rules.category.installing.line" },
  { id: "publishing_packages", label: "settings.rules.category.publishing", line: "settings.rules.category.publishing.line" },
  { id: "sudo", label: "settings.rules.category.sudo", line: "settings.rules.category.sudo.line" },
  { id: "ssh_keys", label: "settings.rules.category.ssh", line: "settings.rules.category.ssh.line" },
  { id: "network", label: "settings.rules.category.network", line: "settings.rules.category.network.line" },
];

/** Whether a rule has a switch: a built-in one that asks. One that blocks stays on. */
export const ruleSwitches = (rule: api.PolicyRule) =>
  rule.source === "built_in" && rule.effect === "require_approval";

/** A rule's effect as the word the design uses. */
export function ruleEffect(effect: api.PolicyRule["effect"]): string {
  const key: Record<api.PolicyRule["effect"], StringKey> = {
    allow: "settings.rules.effect.allow",
    require_approval: "settings.rules.effect.ask",
    deny: "settings.rules.effect.deny",
  };
  return t(key[effect]);
}

/* ------------------------------------------------------------------ derivations
 *
 * Every sentence, key and shape a section draws but does not decide.
 *
 * The template's rule is that a surface holds no derivation, and the sections under it
 * are the same claim one level down: a section is what asks the host a question and what
 * draws the answer, and the arithmetic between the two belongs where a unit test can put
 * a value into it. `usesettings.test.ts` is that test, against real values rather than
 * against a shape written to match.
 */

/**
 * The React key for one discovered-runtime row, in the two lists that draw them.
 *
 * `runtime_id` looks like the identifier here and is the one thing this may not be. The
 * list arrives from `agents_discovery` as an array, and an array cannot promise that a
 * value inside it appears once: the walk probes every adapter and then every generic
 * agent, and for a release both passes answered to `codex`. React reported it before
 * anyone else did, and the visible half of that is worse than the console line. **React
 * reconciles by key, so of two rows sharing one it draws one and drops the other with
 * nothing said**, which is the silent drop this codebase refuses everywhere else.
 *
 * So: the id with its position appended, unique whatever the array holds. Nothing else may
 * use this as an identifier. `data-runtime-id` stays the bare id, because that one *is*
 * the runtime's name and tests and the ledger read it as such.
 */
export function discoveryKey(d: api.Discovery, index: number): string {
  return `${d.runtime_id}#${index}`;
}

/**
 * What was observed of the system's own light or dark setting, as a sentence.
 *
 * "Follow the system" is a promise about something the reader cannot watch Tervin
 * keeping, and naming what was observed is what makes it checkable rather than trusted.
 * `null` is startup and nothing else: the system is read once before the first paint, so
 * this settles immediately, and the sentence for it says the reading has not happened
 * rather than guessing at an answer.
 */
export function systemAppearanceNote(system: "light" | "dark" | "unreadable" | null): string {
  if (system === null) return t("settings.theSystemSettingHasNot");
  return t(system === "dark" ? "settings.systemIsDark" : system === "light" ? "settings.systemIsLight" : "settings.systemIsUnreadable");
}

/**
 * What the renderer row says about the renderers panes are actually drawing with.
 *
 * A list of observations rather than a setting: `attachedRenderers()` reports what each
 * open pane attached, and none, one and several are three different facts. The third is
 * not a defensive branch, because a pane whose WebGL context is lost drops to the DOM
 * renderer on its own while its siblings carry on.
 */
export function rendererInUse(inUse: RendererMode[]): string {
  if (inUse.length === 0) return t("settings.renderer.none");
  if (inUse.length === 1) return t("settings.drawingWith", { renderer: RENDERER_NAMES[inUse[0]!] });
  return t("settings.panesAreDrawingWithA", { inUse: listed(inUse.map((m) => RENDERER_NAMES[m])) });
}

/**
 * What the fallback notice says about a step down that already happened.
 *
 * `from` is absent on an install that carried the record across an update, before the
 * origin was written down, and the sentence for it says a step down happened without
 * naming a rung it cannot name. Guessing the rung would be the honesty rule failing in
 * the one place this row exists to keep it.
 */
export function rendererFellBackNote(from: RendererMode | null, to: RendererMode): string {
  return from
    ? t("settings.aPreviousRunStoppedResponding", { renderer: RENDERER_NAMES[from], renderer2: RENDERER_NAMES[to] })
    : // No origin recorded: an install carried across an update, before the step's
      // starting rung was written down. Naming a guess would be worse.
      t("settings.aPreviousRunStoppedResponding2", { renderer: RENDERER_NAMES[to] });
}

/**
 * The sentence an adapter attached to a capability, or nothing.
 *
 * `partial` carries a note and `unsupported` a reason (`CONTRIBUTING.md` requires both
 * and the type enforces it) while `supported` and `unknown` carry neither. Returning
 * an empty string for those two is deliberate: a column filled with "no note" would be
 * this file writing a sentence the adapter did not.
 */
export function capabilityNote(level: api.CapabilityLevel): string {
  if (level.level === "partial") return level.note;
  if (level.level === "unsupported") return level.reason;
  return "";
}

/**
 * Which half of the macOS table this drawing is.
 *
 * The host groups its rows already, and Notification Center is one of those groups. The
 * design gives notifications a section of their own and leaves the rest under Advanced,
 * so the split is a filter over the host's own grouping rather than a second table: a row
 * appears in exactly one of the two, and neither can gain a row the host stopped sending.
 *
 * Filtered on the row id and not on the group's title, for the reason `notifyKey` below
 * gives about the same choice: `macos.rs` calls the id stable across releases and the
 * title not, so a reworded heading must not move five rows into the wrong section.
 */
export type MacosRows = "notifications" | "capabilities";

/** Whether a row belongs to the notifications half. */
export function isNotification(row: api.MacosRow): boolean {
  return row.id.startsWith("notify_");
}

/**
 * Which notification each row's switch belongs to.
 *
 * Keyed on the row id rather than on its label, for the reason the id exists at all:
 * `macos.rs` calls the id stable across releases and the label not, so a reworded row
 * must not silently lose its control.
 */
export function notifyKey(
  rowId: string,
): "longCommand" | "approval" | "threadEnd" | "program" | "password" | null {
  switch (rowId) {
    case "notify_long_command":
      return "longCommand";
    case "notify_approval":
      return "approval";
    case "notify_thread_end":
      return "threadEnd";
    case "notify_password":
      return "password";
    case "notify_program":
      return "program";
    // Every other row, including the two notification rows that are stated absences.
    default:
      return null;
  }
}

/* ---------------------------------------------------------------------- roles */

/**
 * What a Role's usage says while nothing has happened yet.
 *
 * **The prediction, and it says so.** The numbers were read when the list was read, so the
 * sentence carries "counted when this list was read" rather than being a claim about now.
 * The pair is never collapsed: archiving a Task leaves its `role_id` on it and the board's
 * own listing hides archived cards, so one total would send somebody looking for cards
 * that are not on any screen they can open.
 */
export function roleHeldLine(usage: api.RoleUsage): string {
  return t("settings.roles.held", { live: usage.live, archived: usage.archived });
}

/** What the confirmation says before a delete, which is the same prediction as a cost. */
export function roleDeleteQuestion(usage: api.RoleUsage): string {
  return t("settings.roles.unassign", { live: usage.live, archived: usage.archived });
}

/**
 * What is said after a delete: what it did, and whether that was what was foretold.
 *
 * `predicted` is what the confirmation showed and `actual` is what the host counted inside
 * the transaction that deleted the Role. The second is the authority and is what the
 * sentence reports; the first appears only when they differ, because a board another
 * window wrote to between the list and the press makes the prediction a wrong number and
 * saying nothing about that would leave the reader holding it.
 */
export function roleDeletedLine(
  name: string,
  predicted: api.RoleUsage,
  actual: api.RoleUsage,
): string {
  const said = t("settings.roles.unassigned", {
    name,
    live: actual.live,
    archived: actual.archived,
  });
  if (predicted.live === actual.live && predicted.archived === actual.archived) return said;
  return `${said} ${t("settings.roles.recount", {
    live: predicted.live,
    archived: predicted.archived,
  })}`;
}

/** One Role as the form holds it: every field a string but the two closed sets. */
export interface RoleForm {
  /** The Role being edited, as it was when the form opened, or null while adding a new one. */
  editing: api.Role | null;
  name: string;
  colour: string;
  /**
   * The tile, or null for the one Role that may keep having none.
   *
   * Null is offered by the form **only** for a Role that already has none — one written
   * before Tervin recorded a shape. The host refuses it on anything else, and the two
   * rules are the same rule: `null` is the record of when a row was written, so nothing
   * new is allowed to look like that and nothing that has a shape may go back to it.
   */
  glyph: api.RoleGlyph | null;
  defaultMode: api.ExecutionMode;
  instructions: string;
  /** One per line, so nothing here has to guess at a separator inside a rule. */
  handoffRules: string;
  subagentPolicy: string;
  /** The Role's tool kinds, in {@link ROLE_TOOL_KINDS}' order, `read` always among them. */
  tools: api.ToolKind[];
  permission: api.PermissionLevel;
  skills: string[];
}

/** The three levels, each with what it does to a Thread launched under the Role (#100). */
export const ROLE_LEVELS: { id: api.PermissionLevel; label: string; why: string }[] = [
  {
    id: "as_rules",
    get label() { return t("settings.asTheRulesSay"); },
    get why() { return t("settings.yourRulesDecideAsThey"); },
  },
  {
    id: "ask",
    get label() { return t("settings.ask"); },
    get why() { return t("settings.youAreAskedEachTime"); },
  },
  {
    id: "plan",
    get label() { return t("settings.planOnly"); },
    get why() { return t("settings.everyChangeIsDeniedSo"); },
  },
];

/** The six kinds a Role's tools name, in the order the editor draws a switch for each. */
export const ROLE_TOOL_KINDS: api.ToolKind[] = ["read", "edit", "shell", "web", "mcp", "subagent"];

/**
 * Under the switches. Spec 012 T019 checks a call against these only where the agent asks
 * Tervin, so the group says where rather than reading as a gate everywhere: CLAUDE.md, never
 * present an observation as a gate. TodoWrite and ExitPlanMode stay refused (#721):
 * ExitPlanMode would take a Claude Code launched in plan mode out of it.
 */
export const ROLE_TOOLS_NOTE =
  () => t("settings.checkedWhereTheAgentAsks");

/** A status as a board rule's sentence names it. */
const RULE_STATUS: Record<api.TaskStatus, string> = {
  get backlog() { return t("settings.backlog"); },
  get ready() { return t("settings.ready"); },
  get ready_for_agent() { return t("settings.readyForAgent"); },
  get in_progress() { return t("settings.inProgress"); },
  get in_review() { return t("settings.inReview"); },
  get blocked() { return t("settings.blocked"); },
  get done() { return t("settings.done"); },
  get cancelled() { return t("settings.cancelled"); },
};

/** The statuses a rule may wait on, and the ones it may move a Task to (`board_rules.rs`). */
export const RULE_WHEN: api.TaskStatus[] = ["backlog", "ready", "ready_for_agent", "blocked", "cancelled"];
export const RULE_MOVE_TO: api.TaskStatus[] = ["backlog", "ready", "ready_for_agent", "blocked"];

export const ruleStatusChoices = (statuses: api.TaskStatus[]) =>
  statuses.map((id) => ({ id, label: RULE_STATUS[id] }));

/** What one board rule does, in a sentence. */
export function boardRuleLine(rule: Pick<api.BoardRule, "when_status" | "move_to">): string {
  return t("settings.whenATaskMovesInto", { rule: RULE_STATUS[rule.when_status], rule2: RULE_STATUS[rule.move_to] });
}

/** The days a routine can list, in the week's order. */
export const ROUTINE_DAYS: { id: api.RoutineDay; label: string }[] = [
  { id: "mon", get label() { return t("settings.mon"); } },
  { id: "tue", get label() { return t("settings.tue"); } },
  { id: "wed", get label() { return t("settings.wed"); } },
  { id: "thu", get label() { return t("settings.thu"); } },
  { id: "fri", get label() { return t("settings.fri"); } },
  { id: "sat", get label() { return t("settings.sat"); } },
  { id: "sun", get label() { return t("settings.sun"); } },
];

/** What one routine does, in a sentence. A profile no longer in Settings is named by its id. */
export function routineLine(
  name: string,
  schedule: NonNullable<api.RoutineRow["schedule"]>,
  agents: api.RoutineList["agents"],
): string {
  return t("routines.line", {
    name,
    at: schedule.at,
    days: ROUTINE_DAYS.filter((day) => schedule.days.includes(day.id)).map((day) => day.label).join(", "),
    agent: agents.find((agent) => agent.id === schedule.profile_id)?.name ?? schedule.profile_id,
  });
}

/** Beside the `read` switch, which is held on: the host refuses a Role without it. */
export const ROLE_READ_HELD =
  () => t("settings.alwaysOnAcpAgentsAnd");

/** Under Subagent policy: the text is kept, and the `subagent` switch is the one answer. */
export const ROLE_SUBAGENT_NOTE =
  () => t("settings.keptAsYouWroteIt");

export const EMPTY_ROLE_FORM: RoleForm = {
  editing: null,
  name: "",
  // No colour and no tile chosen. Both are refused by the host until somebody answers,
  // which is the point: a default accent would be this form picking the user's colour, and
  // a default tile would be it picking the design's shape.
  colour: "",
  glyph: null,
  defaultMode: "single_agent",
  instructions: "",
  handoffRules: "",
  subagentPolicy: "",
  // Every kind, which is what a Role written before Tervin kept tools holds, so a new Role
  // starts as wide as an existing one and narrowing is somebody's choice.
  tools: [...ROLE_TOOL_KINDS],
  permission: "as_rules",
  skills: [],
};

/** A stored Role as the form shows it. */
export function roleFormOf(role: api.Role): RoleForm {
  return {
    editing: role,
    name: role.name,
    colour: role.colour,
    glyph: role.glyph,
    defaultMode: role.default_mode,
    instructions: role.instructions,
    handoffRules: role.handoff_rules.join("\n"),
    subagentPolicy: role.subagent_policy,
    tools: ROLE_TOOL_KINDS.filter((kind) => role.tools.includes(kind)),
    permission: role.permission,
    skills: [...role.skills],
  };
}

/**
 * The form's fields as the host's draft, or the reason it is not one yet.
 *
 * **Only what the form itself can see is checked here**, which is `profileFromDraft`'s
 * rule one section along: an empty name and an unanswered tile are facts about this form,
 * and everything else is the host's, because the host is what writes the row and what a
 * second window's write is checked against. The colour is deliberately *not* checked here
 * — one answer to "is this a colour Tervin can draw" and it is the one that runs on every
 * writer, so a copy here would be a second answer free to disagree with it.
 */
export function roleFromForm(form: RoleForm): { draft: api.RoleDraft } | { problem: string } {
  const name = form.name.trim();
  if (!name) return { problem: t("settings.aRoleNeedsAName") };
  if (form.glyph === null && form.editing === null) {
    return {
      problem:
        t("settings.pickATileARole"),
    };
  }
  return {
    draft: {
      ...(form.editing ? { id: form.editing.id, opened: form.editing } : {}),
      name,
      colour: form.colour.trim(),
      glyph: form.glyph,
      defaultMode: form.defaultMode,
      instructions: form.instructions,
      handoffRules: form.handoffRules
        .split("\n")
        .map((rule: string) => rule.trim())
        .filter(Boolean),
      subagentPolicy: form.subagentPolicy.trim(),
      permission: form.permission,
      tools: form.tools,
      skills: form.skills,
    },
  };
}

/** A draft of one terminal profile, as the form holds it: every field a string. */
export interface ProfileDraft {
  /** The id being edited, or null while adding a new one. */
  editing: string | null;
  name: string;
  program: string;
  /** One per line, so nothing here has to guess at shell quoting. */
  args: string;
  cwd: string;
  /** `KEY=value` per line. */
  env: string;
  themeId: string;
  fontFamily: string;
  /** Empty means "the workspace size"; a number is the override. */
  fontSize: string;
}

export const EMPTY_DRAFT: ProfileDraft = {
  editing: null,
  name: "",
  program: "",
  args: "",
  cwd: "",
  env: "",
  themeId: "",
  fontFamily: "",
  fontSize: "",
};

/** A stored profile as the form shows it. */
export function draftOf(profile: api.TerminalProfile): ProfileDraft {
  return {
    editing: profile.id,
    name: profile.name,
    program: profile.program ?? "",
    args: (profile.args ?? []).join("\n"),
    cwd: profile.cwd ?? "",
    env: Object.entries(profile.env ?? {})
      .map(([k, v]) => `${k}=${v}`)
      .join("\n"),
    themeId: profile.theme_id ?? "",
    fontFamily: profile.font_family ?? "",
    fontSize: profile.font_size ? String(profile.font_size) : "",
  };
}

/**
 * An id from a name: `Work · zsh` becomes `work-zsh`.
 *
 * Generated once, when a profile is first saved, and never again: the id is what a
 * saved session and the config file refer to a profile by, so a rename that changed it
 * would orphan every pane opened from it. A name with nothing id-shaped in it (all
 * punctuation, or another script) falls back to a timestamp rather than to an empty
 * string, which the host would refuse.
 */
export function idFromName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `profile-${Date.now()}`;
}

/**
 * The form's fields as a profile, or the reason it is not one yet.
 *
 * Only what the form itself can see is checked here: an empty name, an environment
 * line with no `=`. Everything else is the host's call, because the host is what
 * writes the file and what a hand-edited file is checked against; duplicating those
 * rules here would leave two answers to disagree.
 */
export function profileFromDraft(draft: ProfileDraft): { profile: api.TerminalProfile } | { problem: string } {
  const name = draft.name.trim();
  if (!name) return { problem: t("settings.profile.needsName") };

  const env: Record<string, string> = {};
  for (const line of draft.env.split("\n")) {
    const text = line.trim();
    if (!text || text.startsWith("#")) continue;
    const at = text.indexOf("=");
    if (at <= 0) {
      return {
        problem: t("settings.isNotAnEnvironmentVariable", { text }),
      };
    }
    env[text.slice(0, at).trim()] = text.slice(at + 1);
  }

  const size = draft.fontSize.trim() ? Number(draft.fontSize) : null;
  return {
    profile: {
      id: draft.editing ?? idFromName(name),
      name,
      program: draft.program.trim() || null,
      args: draft.args
        .split("\n")
        .map((a) => a.trim())
        .filter(Boolean),
      cwd: draft.cwd.trim() || null,
      env,
      theme_id: draft.themeId || null,
      font_family: draft.fontFamily.trim() || null,
      font_size: size,
    },
  };
}

/** What a profile opens, in one line, for a row that has no room for a form. */
export function describeProfile(profile: api.TerminalProfile): string {
  const command = profile.program
    ? [profile.program, ...(profile.args ?? [])].join(" ")
    : t("settings.profile.loginShell");
  const parts = [command];
  if (profile.cwd) parts.push(t("settings.in", { cwd: profile.cwd }));
  const vars = Object.keys(profile.env ?? {});
  if (vars.length > 0) parts.push(vars.join(" "));
  return parts.join(" · ");
}

/** The action that would collide with `keys`, or nothing. */
export function collidingWith(
  id: string,
  keys: string,
  overrides: BindingOverrides,
  custom: CustomBinding[],
): string[] {
  const next: BindingOverrides = { ...overrides, [id]: keys };
  // The whole map audited, rather than a lookup written here. `Keymap.conflicts()`
  // already knows that a collision is per context and per *parsed* chord, that
  // `mod+k` and `cmd+K` are one chord, and that a lone chord equal to a sequence's
  // first chord starves the sequence, and a second answer to that question would be
  // free to disagree with the one `resolve` actually uses.
  //
  // Built directly rather than through `keymapFor`, whose one-entry cache holds the
  // keymap the application is running on; a prospective set is not that.
  const groups = new Keymap(mergeBindings(next, custom).bindings)
    .conflicts()
    .filter((conflict) => conflict.ids.includes(id));
  return [...new Set(groups.flatMap((group) => group.ids.filter((other) => other !== id)))];
}

/**
 * An action's label, for a sentence about a binding the user did not go looking for.
 *
 * The user's own bindings arrive as an argument rather than being read out of the store
 * here, which is what makes this a derivation rather than a component: the caller has the
 * list already, and a function that reaches for global state is one no test can put a
 * value into.
 */
export function labelFor(id: string, custom: CustomBinding[]): string {
  const stock = DEFAULT_BINDINGS.find((b) => b.id === id)?.label;
  if (stock) return stock;
  // A rival can be user-authored now, and its generated id says nothing to anyone.
  const authored = custom.find((b) => b.id === id);
  return authored ? customBindingLabel(authored) : id;
}

/**
 * The bindings a system-wide chord would take the chord away from.
 *
 * Not `collidingWith` above: that answers a question about two *bindings*, through
 * `mergeBindings`, which only knows action ids, and the global hotkey is not an action.
 * The comparison is still `keymap.ts`'s own, through `sameChord`, so this cannot decide
 * two chords are different when `resolve` would treat them as one.
 */
export function shadowedByGlobalHotkey(
  chord: string,
  overrides: BindingOverrides,
  custom: CustomBinding[],
): string[] {
  const parsed = parseChord(chord);
  if (!parsed) return [];
  return mergeBindings(overrides, custom)
    .bindings.filter((binding) => {
      // The first chord is the one the operating system would swallow. For a sequence
      // that is its prefix, and a sequence whose prefix never arrives is dead whole,
      // so it belongs in this list as much as a plain chord does.
      const bound = parseSequence(binding.keys);
      return bound !== null && sameChord(bound[0]!, parsed);
    })
    .map((binding) => binding.id);
}

/** What a row is currently saying about the last chord that was pressed at it. */
/** How a renderer mode is written in prose, since "webgl" is a key and not a name. */
export const RENDERER_NAMES: Record<RendererMode, string> = {
  webgl: "WebGL",
  dom: "DOM",
};


/* ------------------------------------------------------------------ isolation (spec 008) */

const TIER_WORDS: Record<api.Isolation, string> = {
  get worktree() { return t("settings.worktree"); },
  get container() { return t("settings.container"); },
  gvisor: "gVisor",
};

/** HH:MM of an RFC 3339 time, as the observation's own words name it. */
export function clock(at: string): string {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/**
 * What docker answered, one sentence per tier, each the probe's own. A tier's sentence is the
 * one the launch modal's segment reads, so the two cannot disagree.
 */
export function dockerLines(probe: api.IsolationStatus["probe"]): string[] {
  const found =
    probe.docker.kind === "on_path" || probe.docker.kind === "on_login_path"
      ? [t("settings.dockerFound", { value: probe.docker.value, probe: probe.socket ? t("settings.through", { socket: probe.socket }) : "" })]
      : [];
  return [
    ...found,
    t("settings.containerProbe", { note: capabilityNote(probe.container) }),
    `gVisor: ${capabilityNote(probe.gvisor)}`,
  ];
}

/** What is saved for this project, and what an unreadable file means for a launch. */
export function savedLine(saved: api.IsolationStatus["defaults"]): string {
  if (saved.state === "absent") {
    return t("settings.nothingSavedForThisProject");
  }
  if (saved.state === "unusable") {
    return t("settings.couldNotBeReadUntil", { path: saved.path, reason: saved.reason });
  }
  const d = saved.defaults;
  const image = d.image ? t("settings.image", { image: d.image, imageId: d.image_id ?? t("settings.noId") }) : "";
  return t("settings.savedTier", { tier: `${TIER_WORDS[d.default_tier]}${image}` });
}

/** The tier row's sub: what a launch can use now, then what is saved. */
export function tierLine(status: api.IsolationStatus): string {
  const saved = savedLine(status.defaults);
  return status.probe.daemon === null
    ? t("settings.worktreeTheOnlyTierA", { saved })
    : saved;
}

/**
 * The image row's sub: the honest absence until an image was chosen and pinned.
 *
 * For an image taken from `.tervin/Dockerfile`, whether it carries the consented file's digest
 * as its label. "Labelled" and never "built from": whoever ran the build wrote the label.
 */
export function imageLine(status: api.IsolationStatus): string {
  const d = status.defaults.state === "read" ? status.defaults.defaults : null;
  if (!d?.image) return t("settings.noImageSetTervinShips");
  const pinned = t("settings.pinnedToWhenItWas", { image: d.image, imageId: d.image_id ?? t("settings.noId") });
  if (d.image_source !== "dockerfile") return pinned;
  const label = status.probe.image?.digest === d.image_id ? status.probe.dockerfile_label : null;
  // No label read is also what a timed-out inspection returns, so it claims nothing either way.
  const word =
    label === null
      ? t("settings.couldNotReadWhetherIt")
      : d.consented_digest !== null && label === d.consented_digest
        ? t("settings.labelled")
        : t("settings.notLabelled");
  return t("settings.withTheDigestOfThe", { pinned, word });
}

/** What a container launch mounts, before any has: the host's own rule, in the next tense. */
export function mountsLine(saved: api.IsolationStatus["defaults"]): string {
  if (saved.state === "unusable") {
    return t("settings.willMountTheWorktreeRead");
  }
  const extra = saved.state === "read" ? saved.defaults.extra_mounts : [];
  return [
    t("settings.willMount", { worktree: [t("settings.theWorktreeReadWrite"), ...extra.map(mountWords)].join("; ") }),
    // Only without extra mounts: one of them may hold the repository's git directory.
    extra.length === 0
      ? t("settings.nothingElseIsMountedThe")
      : t("settings.nothingElseIsMounted"),
    t("settings.networkBridgeEgressOpen"),
  ].join(" ");
}

function mountWords(m: api.ProjectIsolation["extra_mounts"][number]): string {
  const at = m.host === m.guest ? m.host : t("settings.at", { host: m.host, guest: m.guest });
  return `${at}, ${m.mode === "rw" ? "read-write" : "read-only"}`;
}

/**
 * What the newest container launch of this project mounted, from its sealed Ledger row, or
 * null where `runs` holds none. A launch that failed is no evidence of a mount.
 */
export function mountedLine(runs: readonly api.SealedRun[], project: string): string | null {
  for (const run of runs) {
    const root = run.repo_root;
    if (run.outcome === "failed" || !root || !(project === root || project.startsWith(`${root}/`))) {
      continue;
    }
    let row: { kind?: unknown; mounts?: unknown; isolation_detail?: unknown };
    try {
      row = JSON.parse(run.intent) as typeof row;
    } catch {
      // Every other run's intent is a command line or a prompt.
      continue;
    }
    if (row?.kind !== "task_launch" || !row.isolation_detail || !Array.isArray(row.mounts)) continue;
    return t("settings.theContainerLaunchAtMounted", { at: clock(run.started_at), mounts: row.mounts.join("; ") });
  }
  return null;
}

export { plainText } from "../../lib/plaintext";

/** The tag an image built from this project's `.tervin/Dockerfile` is given. */
export function imageTag(project: string): string {
  const slug = (project.split("/").pop() ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `tervin/${slug || "project"}`;
}

/**
 * The line Build image types.
 *
 * The whole path rather than `.tervin`: the pane may stand anywhere, and a relative one would
 * build another project's file under this one's digest. Null for a path holding a quote or a
 * backslash, which the pane's shell may read differently from the quoting here.
 *
 * shortcut: no line for such a path. Quote for the pane's own shell once that is known here.
 */
export function buildLine(project: string, digest: string): string | null {
  if (/['\\\u2018-\u201b]/.test(project)) return null;
  return `docker build --label org.tervin.dockerfile-sha256=${digest} -t ${imageTag(project)} ${shellQuote(`${project}/.tervin`)}`;
}

/** One observation: what it was of, when it returned, and what it saw. Never "supported". */
export function observationLine(o: api.IsolationStatus["observed"][number]): string {
  const saw =
    o.level.level === "supported"
      ? t("settings.everyCheckHeldAWrite")
      : capabilityNote(o.level);
  return t("settings.inObservedAt", { tier: TIER_WORDS[o.tier], agent: o.agent, imageId: o.image_id, at: clock(o.observed_at), saw });
}

