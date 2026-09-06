/**
 * Settings' section model: the design's eight, the ninth that keeps what does not fit,
 * and which phase brings the five that are not built.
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
 * Team, Notifications and Board rules, in that order. Five of those have nothing behind
 * them in this tree, and each says so on its own face with the phase that brings it: an
 * absence a reader can act on rather than a nav row that opens onto a blank.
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
   * Present on exactly the five the v3 build has not written. `absent` is the noun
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

/** The specification the five absences point at. */
const SPEC = "docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md";

export const SETTINGS_SECTIONS: SettingsSection[] = [
  {
    id: "appearance",
    name: "Appearance",
    line: "The chrome, the terminal palette, the fonts, the renderer, and the profiles a pane opens with.",
  },
  {
    id: "providers",
    name: "Model providers",
    // Section 9 is where the launcher, `models.rs` and Test connection are specified, and
    // phase 4 is the one that builds them. What exists today is the discovered-runtime
    // list under Advanced, which is an observation rather than a provider setting.
    line: "Anthropic, OpenAI, Google and the local endpoints, each with a key and what it answered.",
    absence: unbuilt(
      "Model providers",
      `${SPEC} section 9`,
      "phase 4 of the v3 build adds them",
    ),
  },
  {
    id: "isolation",
    name: "Isolation defaults",
    line: "The default tier, the image, what is mounted, and whether docker and runsc were found.",
    absence: unbuilt(
      "Isolation defaults",
      `${SPEC} section 9`,
      "phase 4 of the v3 build adds them",
    ),
  },
  {
    id: "integrations",
    name: "Integrations",
    line: "GitHub, Slack, the trackers a board syncs with, and the MCP connectors.",
    absence: unbuilt(
      "Integrations",
      `${SPEC} section 9`,
      "phase 8 of the v3 build adds them",
    ),
  },
  {
    id: "policy",
    name: "Policy",
    line: "What an agent may run, what it may reach, how much Tervin explains, and what starts without being typed.",
  },
  {
    id: "team",
    name: "Team",
    line: "Single sign-on, provisioning, and what each role may do in Tervin Rules terms.",
    absence: unbuilt("Team", `${SPEC} section 9`, "phase 8 of the v3 build adds them"),
  },
  {
    id: "notifications",
    name: "Notifications",
    line: "What Tervin posts to Notification Center, and what this unsigned build cannot post at all.",
  },
  {
    id: "board",
    name: "Board rules",
    // Section 8 is the work model: the transition table a board rule is written against.
    line: "What moves a card, what a column admits, and what a transition starts.",
    absence: unbuilt("Board rules", `${SPEC} section 8`, "phase 6 of the v3 build adds them"),
  },
  {
    id: "advanced",
    name: "Advanced",
    line: "The keyboard, the shell hook, the terminal profiles' machinery, the agents, the bridge, the hosts, the Ledger, macOS, and what this build is.",
  },
];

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
