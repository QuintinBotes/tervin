/**
 * Settings, drawn as the design draws it: a sub-nav of the eight sections, a ninth for
 * what does not fit under any of them, and one content column.
 *
 * ## What this file is allowed to be
 *
 * JSX. The arrangement is `useSettings.ts`'s, the controls are `design/glow`'s, and each
 * section's own reads are that section's. There is no `api` call here, no store action,
 * and no derivation: a sentence composed in this file would be a sentence no test about
 * Settings' behaviour could find.
 *
 * ## The nav
 *
 * Nine rows, drawn from `SETTINGS_SECTIONS` in the design's order, and reachable from the
 * keyboard: the arrows move the focus without selecting, Return and Space select, Home
 * and End go to the ends. **Moving and selecting are separate on purpose.** A rail that
 * selected on focus would mount a section on the way past it, and half of these sections
 * ask the host a question when they mount, so walking the rail would ask eight of them.
 *
 * Both `aria-selected` and `aria-current` are written, and neither is redundant.
 * `aria-selected` is what the selection edge is drawn from and what this surface's tests
 * read; it is not supported on a button's role and assistive technology drops it.
 * `aria-current="page"` is the half that is announced.
 *
 * ## Groups inside a section
 *
 * Two sections file more under them than one screen holds, and Advanced is nothing but
 * that. A group is a `SettingRow` naming the section with its own line on it, and the
 * content appears under the row that opened it. One at a time: two open groups put two
 * headers and two scroll depths on one page, and the second one you press is then below
 * the first one's table. A group's content is not rendered until it is opened, which is a
 * claim about cost rather than about tidiness: each of these reads from the host on
 * mount.
 */

import { useRef, useState } from "react";
import { ConnectionsPanel } from "../../components/ConnectionsPanel";
import { Triggers } from "../../components/Triggers";
import { Empty } from "../../design/glow/Empty";
import { t } from "../../lib/strings";
import { AboutSection } from "./about";
import { AgentsSection, BridgeSection } from "./agents";
import { AppearanceSection } from "./appearance";
import { SettingRow } from "./controls";
import { KeysSection } from "./keyboard";
import { LedgerSection } from "./ledger";
import { MacosSection } from "./macos";
import { DisclosureField, RulesSection } from "./rules";
import { ShellSection, TerminalProfilesSection } from "./terminal";
import {
  SETTINGS_SECTIONS,
  useSettings,
  type SettingsSectionId,
} from "./useSettings";

/**
 * The sections that open inside a section rather than being one.
 *
 * Ids and lines, given here rather than in `useSettings.ts`, because these are not the
 * design's sections: they are what today's Settings holds that the design's eight do not
 * name, kept because nothing Settings can do is allowed to be lost. When a phase builds
 * the section that supersedes one of them, the group goes and the section arrives.
 */
interface Group {
  id: string;
  name: string;
  line: string;
}

const APPEARANCE_GROUPS: Group[] = [
  {
    id: "terminals",
    // Never "Profiles". The agents have profiles of their own that mean something else
    // entirely, and one word for both is how a user ends up editing the wrong file.
    name: "Terminal profiles",
    line: t("settings.section.terminals"),
  },
];

const POLICY_GROUPS: Group[] = [
  { id: "triggers", name: "Triggers", line: t("settings.section.triggers") },
];

const ADVANCED_GROUPS: Group[] = [
  { id: "keys", name: "Keyboard", line: t("settings.section.keys") },
  { id: "shell", name: "Shell integration", line: t("settings.section.shell") },
  { id: "agents", name: "Agents", line: t("settings.section.agents") },
  { id: "bridge", name: "Bridge", line: t("settings.section.bridge") },
  { id: "hosts", name: "Hosts", line: t("settings.section.hosts") },
  { id: "ledger", name: "Ledger", line: t("settings.section.ledger") },
  { id: "macos", name: "macOS", line: t("settings.section.macos") },
  { id: "about", name: "About", line: t("settings.section.about") },
];

/** Which groups a section files under it. Empty for the six that file none. */
function groupsOf(id: SettingsSectionId): Group[] {
  if (id === "appearance") return APPEARANCE_GROUPS;
  if (id === "policy") return POLICY_GROUPS;
  if (id === "advanced") return ADVANCED_GROUPS;
  return [];
}

/** What a group draws once it is open. */
function GroupBody({ id, onShowAppearance }: { id: string; onShowAppearance: () => void }) {
  switch (id) {
    case "terminals":
      return <TerminalProfilesSection />;
    case "triggers":
      return <Triggers />;
    case "keys":
      return <KeysSection />;
    case "shell":
      return <ShellSection />;
    case "agents":
      return <AgentsSection />;
    case "bridge":
      return <BridgeSection />;
    case "hosts":
      // **The overlay is the switcher and the tab is the editor**, the same sentence
      // `ConnectionsPanel.tsx` opens with, because that is the whole of the division and
      // two wordings of it would be two designs.
      return <ConnectionsPanel editing />;
    case "ledger":
      return <LedgerSection />;
    case "macos":
      // The capability rows. The Notification Center group is drawn under the design's
      // own Notifications section instead, so no row is listed in two places.
      return <MacosSection only="capabilities" onOpenAppearance={onShowAppearance} />;
    case "about":
      return <AboutSection />;
    default:
      return null;
  }
}

/**
 * A section filed under another: the row that names it, and its content once opened.
 *
 * **The control is named for the section and not for the state.** "Show" on eight rows is
 * eight controls with one accessible name between them, which is what a rotor reads out.
 * The visible word stays "Show" because that is what the button does, and the accessible
 * name carries the row's own name after it. Visible text first, so what somebody says to
 * a voice-control system is the word they can see.
 */
function SectionGroup({
  group,
  open,
  onToggle,
  onShowAppearance,
}: {
  group: Group;
  open: boolean;
  onToggle: () => void;
  onShowAppearance: () => void;
}) {
  // A group id is unique in the document, so no generated suffix is needed. `useId` would
  // give one, and would give a *different* one to the same group drawn twice, which
  // `components.dom.test.tsx` reads as a component branching on the chrome.
  const bodyId = `settings-group-body-${group.id}`;
  return (
    <>
      <SettingRow label={group.name} why={group.line} testId={`settings-group-${group.id}`}>
        <button
          className="btn"
          data-testid={`settings-nav-${group.id}`}
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={t(open ? "settings.group.hide" : "settings.group.show", {
            name: group.name,
          })}
          onClick={onToggle}
        >
          {open ? t("settings.group.hideLabel") : t("settings.group.showLabel")}
        </button>
      </SettingRow>
      {open && (
        <div
          id={bodyId}
          className="col"
          // Inset from the row that opened it, so the page reads as a section inside a
          // section rather than as two stacked. `--sp-5` is the gap every section already
          // puts between its fields, and the leading `--sp-4` is the one indent: enough to
          // sit under the row's label, small enough that a table inside it is not squeezed
          // against the scrollbar.
          style={{ gap: "var(--sp-5)", padding: "var(--sp-5) 0 var(--sp-6) var(--sp-4)" }}
        >
          <GroupBody id={group.id} onShowAppearance={onShowAppearance} />
        </div>
      )}
    </>
  );
}

/** The body of a section: what it draws above whatever groups it files. */
function SectionBody({
  id,
  onShowAppearance,
}: {
  id: SettingsSectionId;
  onShowAppearance: () => void;
}) {
  const section = SETTINGS_SECTIONS.find((s) => s.id === id)!;
  if (section.absence) {
    return <Empty absent={section.absence.absent} route={section.absence.route} />;
  }
  if (id === "appearance") return <AppearanceSection />;
  if (id === "policy") {
    return (
      <div className="col" style={{ gap: "var(--sp-5)" }}>
        <DisclosureField />
        <RulesSection />
      </div>
    );
  }
  if (id === "notifications") {
    return (
      <div className="col" style={{ gap: "var(--sp-5)" }}>
        <MacosSection only="notifications" onOpenAppearance={onShowAppearance} />
        {/* Beside the real controls rather than instead of them. The design draws a
            matrix of events by channel, desktop, email and Slack, and two of those three
            channels need the connectors phase 8 builds; what is above this is what Tervin
            can actually post today, on the one channel it has. */}
        <Empty
          absent="The events-by-channel matrix is not built in this tree yet"
          route={{
            kind: "path",
            path: "docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md section 9",
            because: "email and Slack need the connectors phase 8 of the v3 build adds",
          }}
        />
      </div>
    );
  }
  // Advanced has no body of its own. It is the remainder, and every one of its members is
  // a group: a page that stacked eight sections' worth of controls would have moved the
  // reading problem rather than fixed it.
  return null;
}

export function SettingsSurface() {
  const settings = useSettings();
  /** The group standing open, or none. Reset when the section changes. */
  const [open, setOpen] = useState<string | null>(null);
  const nav = useRef<HTMLElement>(null);

  const show = (id: SettingsSectionId) => {
    settings.show(id);
    setOpen(null);
  };

  const groups = groupsOf(settings.section.id);

  return (
    <section
      className="grow row"
      aria-label={t("settings.field.settings")}
      data-testid="settings-surface"
      // Full width and full height of the surface area: a surface is whatever the window
      // gives it, and the two columns inside keep the widths they had. `--sp-7` is the
      // 16px the design puts between the rail and the section, in place of `.row`'s own 8.
      style={{ alignItems: "stretch", gap: "var(--sp-7)", minWidth: 0, minHeight: 0 }}
    >
      <nav
        ref={nav}
        className="col nav-col"
        // `--sp-2` on all four sides, and `design/columns.test.ts` reads that number out
        // of here when it works out how much of the rail a section name has to fit in.
        style={{
          width: 186,
          padding: "var(--sp-2)",
          flex: "none",
          // Nine rows do not overflow the column at any window height the product
          // supports, and the scroll stays anyway: a column that clips loses the last row
          // in it. Costing nothing while it is not needed is the whole argument.
          overflow: "auto",
          minHeight: 0,
        }}
        onKeyDown={(event) => {
          // From the row the keyboard is on, which after two arrows is not the section
          // that is selected. The focused button's own id is where that fact lives.
          const focused = document.activeElement?.getAttribute("data-testid") ?? "";
          const from = focused.startsWith("settings-nav-")
            ? (focused.slice("settings-nav-".length) as SettingsSectionId)
            : settings.section.id;
          const to = settings.moveTo(event.key, from);
          if (!to) return;
          // The focus moves and the selection does not. See the header: a rail that
          // selected on focus would mount a section on the way past it.
          event.preventDefault();
          nav.current
            ?.querySelector<HTMLButtonElement>(`[data-testid="settings-nav-${to}"]`)
            ?.focus();
        }}
      >
        {settings.sections.map((s) => (
          <button
            key={s.id}
            className="nav-item"
            aria-selected={settings.section.id === s.id}
            aria-current={settings.section.id === s.id ? "page" : undefined}
            data-testid={`settings-nav-${s.id}`}
            onClick={() => show(s.id)}
          >
            {s.name}
          </button>
        ))}
        <div className="grow" />
      </nav>

      {/* No leading inset: the 16px gap is the whole of the space between the rail and
          the section, and a padding here as well would put the section title 26px off a
          rail whose own items start at 6. The trailing `--sp-4` is the scrollbar's lane.

          Keyed on the section so switching rails unmounts what was open. Every section
          here reads on mount, and one that kept a closed group's state would answer a
          second visit with the first visit's data, which is the thing Settings is least
          allowed to do, since half of what it reports is what a machine said. */}
      <div
        className="grow"
        key={settings.section.id}
        style={{ overflow: "auto", padding: "var(--sp-2) var(--sp-4) var(--sp-4) 0", minHeight: 0 }}
      >
        <div className="col" style={{ gap: "var(--sp-5)" }}>
          <header className="surface-head">
            {/* The kicker is the *surface's* name in the machine vocabulary, and Settings
                is one surface however many sections it holds, so the section is the title
                underneath rather than a second kicker. */}
            <span className="label">settings</span>
            <h2 className="surface-title">{settings.section.name}</h2>
            <p className="surface-line">{settings.section.line}</p>
          </header>
          <SectionBody
            id={settings.section.id}
            onShowAppearance={() => show("appearance")}
          />
          {groups.length > 0 && (
            <div className="col">
              {groups.map((group) => (
                <SectionGroup
                  key={group.id}
                  group={group}
                  open={open === group.id}
                  onToggle={() => setOpen((was) => (was === group.id ? null : group.id))}
                  onShowAppearance={() => show("appearance")}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
