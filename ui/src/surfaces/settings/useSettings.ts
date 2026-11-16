/**
 * Settings' section model: the design's eight, the ninth that keeps what does not fit,
 * and which phase brings the four that are not built.
 *
 * ## One list
 *
 * `SETTINGS_SECTIONS` is the whole of the arrangement. The sub-nav draws it, the content
 * column switches on it, and the keyboard walks it, so the three cannot disagree about
 * which sections exist or what order they are in. It is the rule `SURFACES` is under one
 * level up, for the reason `App.tsx` gives: two lists cannot disagree if there is one.
 *
 * ## The eight, and the ninth
 *
 * The design draws Appearance, Model providers, Isolation defaults, Integrations, Policy,
 * Team, Notifications and Board rules, in that order. Four of those have nothing behind
 * them in this tree, and each says so on its own face with the phase that brings it: an
 * absence a reader can act on rather than a nav row that opens onto a blank. Model
 * providers was the fifth until spec 009 built it.
 *
 * **Advanced is the ninth and it is not a category, it is an honest remainder.** Settings
 * today holds a keybinding editor, the shell-integration hook, the agents' profiles and
 * what was discovered on this machine, the bridge, the hosts, the Ledger's two controls,
 * what this build does natively on macOS, and About. None of those is one of the design's
 * eight and not one of them may go missing, because nothing Settings can do today is
 * allowed to be lost in a re-composition. Filing them under a heading that says
 * "Advanced" is the honest arrangement: a reader who came for one of them finds it in one
 * place, and the design's eight stay the eight.
 *
 * ## What is deliberately not here
 *
 * **The sections' own reads and writes.** Each section is a component that reads what it
 * reports when it mounts, and there are a dozen of them: the shells this machine has, the
 * profiles, the keymap, the discovered runtimes, the audit log, the macOS capability
 * table, the ledger's seal. Pulling all of that into one hook would make it a second
 * store with a dozen unrelated loading states in it, and every section would re-read on
 * every other section's answer. What the hook owns is the arrangement; what a section
 * owns is the question it asks.
 */

import { useState } from "react";
import * as api from "../../lib/api";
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
import { t } from "../../lib/strings";
import type { EmptyRoute } from "../../design/glow/Empty";

/** One of the nine. A section id that is not here does not compile. */
export type SettingsSectionId =
  | "appearance"
  | "providers"
  | "isolation"
  | "integrations"
  | "policy"
  | "team"
  | "notifications"
  | "board"
  | "advanced";

export interface SettingsSection {
  id: SettingsSectionId;
  /** What the nav row and the section header both say. One name, given once. */
  name: string;
  /**
   * The one line under the title.
   *
   * One sentence, and that is a rule rather than a style: a section needing two
   * paragraphs of explanation is a section that is not clear, and everything longer
   * belongs on the row it is about.
   */
  line: string;
  /**
   * What this section says instead of controls, where the tree has none.
   *
   * Present on exactly the four the v3 build has not written. `absent` is the noun
   * phrase, `route` is the way out, and both are handed to Glow's `Empty`, whose type
   * makes an absence with no way out unwritable.
   */
  absence?: { absent: string; route: EmptyRoute };
}

/**
 * Where a reader is sent for a section this tree has not built.
 *
 * A `path` route and not a control, and the reason is the one Glow's `Empty` states about
 * the third route: nothing a reader can press writes a settings section. The specification
 * is what says what will be here, and the phase is what says when.
 */
function unbuilt(section: string, spec: string, phase: string): SettingsSection["absence"] {
  return {
    absent: `The ${section} settings are not built in this tree yet`,
    route: { kind: "path", path: spec, because: phase },
  };
}

/** The specification the four absences point at. */
const SPEC = "docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md";

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: "appearance", name: t("settings.nav.appearance"), line: t("settings.nav.appearance.line") },
  // Spec 009: one row per provider the host returns, and a test only on a press.
  { id: "providers", name: t("settings.nav.providers"), line: t("settings.nav.providers.line") },
  {
    id: "isolation",
    name: t("settings.nav.isolation"),
    // Spec 008: what docker answered, the saved default tier and image, and a check that
    // starts containers only on a press.
    line: t("settings.nav.isolation.line"),
  },
  {
    id: "integrations",
    name: t("settings.nav.integrations"),
    line: t("settings.nav.integrations.line"),
    absence: unbuilt("Integrations", `${SPEC} section 9`, "phase 8 of the v3 build adds them"),
  },
  { id: "policy", name: t("settings.nav.policy"), line: t("settings.nav.policy.line") },
  {
    id: "team",
    name: t("settings.nav.team"),
    line: t("settings.nav.team.line"),
    absence: unbuilt("Team", `${SPEC} section 9`, "phase 8 of the v3 build adds them"),
  },
  {
    id: "notifications",
    name: t("settings.nav.notifications"),
    line: t("settings.nav.notifications.line"),
  },
  {
    id: "board",
    name: t("settings.nav.board"),
    // Section 8 is the work model: the transition table a board rule is written against.
    line: t("settings.nav.board.line"),
    absence: unbuilt("Board rules", `${SPEC} section 8`, "phase 6 of the v3 build adds them"),
  },
  { id: "advanced", name: t("settings.nav.advanced"), line: t("settings.nav.advanced.line") },
];

/**
 * A section that opens *inside* one of the nine rather than being one.
 *
 * These are not the design's sections: they are what today's Settings holds that the
 * design's eight do not name, kept because nothing Settings can do is allowed to be lost
 * in a re-composition. When a phase builds the section that supersedes one of them, the
 * group goes and the section arrives.
 */
export interface SettingsGroup {
  id: string;
  name: string;
  /** The clause on the row that opens it, read before the press rather than after. */
  line: string;
}

const APPEARANCE_GROUPS: SettingsGroup[] = [
  {
    id: "terminals",
    // Never "Profiles". The agents have profiles of their own that mean something else
    // entirely, and one word for both is how a user ends up editing the wrong file.
    name: "Terminal profiles",
    line: t("settings.section.terminals"),
  },
];

const POLICY_GROUPS: SettingsGroup[] = [
  { id: "triggers", name: "Triggers", line: t("settings.section.triggers") },
];

const ADVANCED_GROUPS: SettingsGroup[] = [
  // Not one of the design's eight and not a category of its own either, which is exactly
  // what Advanced is for. A Role is board vocabulary, and Board rules — the section it
  // would otherwise sit under — is one of the five this tree has not built, so filing it
  // there would put a live control under a sentence saying the section is absent.
  { id: "roles", name: "Roles", line: t("settings.section.roles") },
  { id: "keys", name: "Keyboard", line: t("settings.section.keys") },
  { id: "shell", name: "Shell integration", line: t("settings.section.shell") },
  { id: "agents", name: "Agents", line: t("settings.section.agents") },
  { id: "bridge", name: "Bridge", line: t("settings.section.bridge") },
  { id: "hosts", name: "Hosts", line: t("settings.section.hosts") },
  { id: "ledger", name: "Ledger", line: t("settings.section.ledger") },
  { id: "macos", name: "macOS", line: t("settings.section.macos") },
  { id: "about", name: "About", line: t("settings.section.about") },
];

/**
 * Which groups a section files under it. Empty for the six that file none.
 *
 * Here rather than in the surface for the reason this module's header gives: the
 * arrangement is one list, and a second copy of which section holds what is the defect
 * `SETTINGS_SECTIONS` exists to prevent one level up.
 */
export function groupsOf(id: SettingsSectionId): SettingsGroup[] {
  if (id === "appearance") return APPEARANCE_GROUPS;
  if (id === "policy") return POLICY_GROUPS;
  if (id === "advanced") return ADVANCED_GROUPS;
  return [];
}

/**
 * The section the keyboard moves to, or null where the key is not one this nav claims.
 *
 * Clamped at the ends rather than wrapping. A rail that wraps makes the last row and the
 * first row neighbours, which is true of a menu you are cycling and false of a list you
 * are reading down: pressing Down at the bottom should do nothing visible, not jump the
 * focus back past everything you just walked.
 *
 * Pure, and here rather than in the surface, because "which section is next" is the
 * arrangement's fact and the arrangement is this module's.
 */
export function nextSection(from: SettingsSectionId, key: string): SettingsSectionId | null {
  const at = SETTINGS_SECTIONS.findIndex((s) => s.id === from);
  const last = SETTINGS_SECTIONS.length - 1;
  const to =
    key === "ArrowDown" || key === "ArrowRight"
      ? Math.min(last, at + 1)
      : key === "ArrowUp" || key === "ArrowLeft"
        ? Math.max(0, at - 1)
        : key === "Home"
          ? 0
          : key === "End"
            ? last
            : null;
  if (to === null || to === at) return null;
  return SETTINGS_SECTIONS[to]!.id;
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
  if (system === null) return "The system setting has not been read yet.";
  return `The system is currently ${system}.`;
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
  if (inUse.length === 1) return `Drawing with ${RENDERER_NAMES[inUse[0]!]}.`;
  return `Panes are drawing with ${inUse
    .map((m) => RENDERER_NAMES[m])
    .join(" and ")}. A pane falls to the DOM renderer on its own when its WebGL context is lost.`;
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
    ? `A previous run stopped responding while using ${RENDERER_NAMES[from]}, so Tervin stepped down to ${RENDERER_NAMES[to]} and has stayed there since.`
    : // No origin recorded: an install carried across an update, before the step's
      // starting rung was written down. Naming a guess would be worse.
      `A previous run stopped responding, so Tervin stepped down to ${RENDERER_NAMES[to]} and has stayed there since. Which renderer it stepped down from was not recorded.`;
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
export function notifyKey(rowId: string): keyof api.NotificationPrefs | null {
  switch (rowId) {
    case "notify_long_command":
      return "longCommand";
    case "notify_approval":
      return "approval";
    case "notify_thread_end":
      return "threadEnd";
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
  /** The Role being edited, or null while adding a new one. */
  editing: string | null;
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
}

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
};

/** A stored Role as the form shows it. */
export function roleFormOf(role: api.Role): RoleForm {
  return {
    editing: role.id,
    name: role.name,
    colour: role.colour,
    glyph: role.glyph,
    defaultMode: role.default_mode,
    instructions: role.instructions,
    handoffRules: role.handoff_rules.join("\n"),
    subagentPolicy: role.subagent_policy,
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
  if (!name) return { problem: "A Role needs a name. It is what a launch picker offers." };
  if (form.glyph === null && form.editing === null) {
    return {
      problem:
        "Pick a tile. A Role with none is how this build records one written before it " +
        "kept a shape, and Custom is the choice for a Role the other four do not describe.",
    };
  }
  return {
    draft: {
      ...(form.editing ? { id: form.editing } : {}),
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
        problem: `\`${text}\` is not an environment variable. Each line is NAME=value.`,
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
  if (profile.cwd) parts.push(`in ${profile.cwd}`);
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
  worktree: "Worktree",
  container: "Container",
  gvisor: "gVisor",
};

/** HH:MM of an RFC 3339 time, as the observation's own words name it. */
function clock(at: string): string {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/**
 * What docker answered, one sentence per tier, each the probe's own. A tier's sentence is the
 * one the launch modal's segment reads, so the two cannot disagree.
 */
export function dockerLines(probe: api.IsolationStatus["probe"]): string[] {
  const found =
    probe.docker.kind === "on_path" || probe.docker.kind === "on_login_path"
      ? [`docker found: ${probe.docker.value}${probe.socket ? `, through ${probe.socket}` : ""}.`]
      : [];
  return [
    ...found,
    `Container: ${capabilityNote(probe.container)}`,
    `gVisor: ${capabilityNote(probe.gvisor)}`,
  ];
}

/** What is saved for this project, and what an unreadable file means for a launch. */
export function savedLine(saved: api.IsolationStatus["defaults"]): string {
  if (saved.state === "absent") {
    return "Nothing saved for this project: a launch takes its Task's own tier.";
  }
  if (saved.state === "unusable") {
    return `${saved.path} could not be read: ${saved.reason}. Until it is fixed or removed, a launch needs a tier chosen in its modal.`;
  }
  const d = saved.defaults;
  const image = d.image ? `, image ${d.image} (${d.image_id ?? "no id"})` : "";
  return `Saved: ${TIER_WORDS[d.default_tier]}${image}.`;
}

/** The image row's sub: the honest absence until an image was chosen and pinned. */
export function imageLine(saved: api.IsolationStatus["defaults"]): string {
  const d = saved.state === "read" ? saved.defaults : null;
  if (!d?.image) return "No image set. Tervin ships none.";
  return `${d.image}, pinned to ${d.image_id ?? "no id"} when it was chosen. Tervin never pulls an image.`;
}

/** One observation: what it was of, when it returned, and what it saw. Never "supported". */
export function observationLine(o: api.IsolationStatus["observed"][number]): string {
  const saw =
    o.level.level === "supported"
      ? "every check held (a write inside the mount, none outside, no capabilities)"
      : capabilityNote(o.level);
  return `${TIER_WORDS[o.tier]}, ${o.agent} in ${o.image_id}, observed at ${clock(o.observed_at)}: ${saw}`;
}

export interface Settings {
  sections: SettingsSection[];
  /** The section on screen. */
  section: SettingsSection;
  show: (id: SettingsSectionId) => void;
  /**
   * Where a key would move the focus, from the row it is on.
   *
   * `from` is the row the keyboard is *on* and not the section that is selected, and the
   * two genuinely differ: the arrows move without selecting, so after two presses the
   * focus is two rows past the current section. Taking the selected one instead makes
   * every arrow jump the focus back to it, which reads as the rail fighting the keyboard.
   *
   * The surface calls this and then moves the focus, because moving focus is a DOM act
   * and a ref is the surface's to hold. What is decided here is which section that is.
   */
  moveTo: (key: string, from: SettingsSectionId) => SettingsSectionId | null;
}

export function useSettings(): Settings {
  const [id, setId] = useState<SettingsSectionId>("appearance");
  const section = SETTINGS_SECTIONS.find((s) => s.id === id)!;
  return {
    sections: SETTINGS_SECTIONS,
    section,
    show: setId,
    moveTo: (key, from) => nextSection(from, key),
  };
}
