/**
 * Settings, as one scrolling page (`design/screens/Settings.png`).
 *
 * ## What this file is allowed to be
 *
 * The composition. The arrangement is `useSettings.ts`'s (`SETTINGS_SECTIONS`, `groupsOf`),
 * the page's pieces are `design/tervin/Settings.tsx`'s, and each older section's own reads
 * are that section's. The rows the design draws that no older section held (the theme, the
 * terminal colours, the readouts, the rules table and the agent tools) read the store or
 * one command each, here.
 *
 * ## Groups
 *
 * What the old sections held that the design draws no row for is filed under the section
 * whose question it answers, as a group that opens in place. One stands open at a time,
 * and a group's body is not mounted until it is opened: each reads from the host on mount.
 * The search (#985) mounts them all, out of sight, while there is something in its field,
 * because it reads the rows as they are drawn rather than a second list of them.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { HostDisconnectSection } from "./hostdisconnect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConnectionsPanel } from "../../components/ConnectionsPanel";
import { Triggers } from "../../components/Triggers";
import {
  FOUND_LABEL,
  FOUND_LINE,
  FOUND_ROW,
  GoRow,
  GroupRow,
  Fold,
  ObservedNote,
  OnOff,
  RuleForm,
  RulesTable,
  Segmented,
  SettingsNote,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  StopAskingDialog,
  ToolRow,
} from "../../design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError, useWorkspace, type ReadoutSwitches, type Theme } from "../../lib/store";
import { runnerOf } from "../../lib/profiles";
import { t, type StringKey } from "../../lib/strings";
import { SettingsSearchField, SettingsSearchResults } from "../../design/tervin/SettingsSearch";
import { useSettingsSearch } from "./useSettingsSearch";
import { AboutSection } from "./about";
import { AgentsSection, BridgeSection } from "./agents";
import { AppRows } from "./app";
import { SidecarsSection } from "./sidecars";
import { ExtensionsSection } from "./extensions";
import { AppearanceSection } from "./appearance";
import { GhosttySection } from "./ghostty";
import { BoardRulesSection } from "./boardrules";
import { BrowserSection } from "./browser";
import { ChangesSection } from "./changes";
import { OtherTerminalsSection } from "./otherterminals";
import { SettingsSetsSection } from "./settingssets";
import { ChecksSection } from "./checks";
import { ReviewersSection } from "./reviewers";
import { ReviewVoiceSection } from "./reviewvoice";
import { RoutinesSection } from "./routines";
import { IntegrationsPanel } from "./integrations";
import { IsolationSection } from "./isolation";
import { KeysSection } from "./keyboard";
import { LanguageRow } from "./language";
import { LedgerSection } from "./ledger";
import { MacosSection } from "./macos";
import { NoticeOptions } from "./notices";
import { ExtrasSection } from "./extras";
import { NoticeSoundRows } from "./noticesound";
import { MutedProjects, PastNotices } from "./pastnotices";
import { NotificationContext, NotificationMatrix, useNotificationSettings } from "./notifications";
import { PhoneSection } from "./phone";
import { ProvidersSection } from "./providers";
import { RolesSection } from "./roles";
import { SkillsSection } from "./skills";
import { HostPluginRows } from "./hostplugins";
import { OrbitDoctorRows } from "./orbit";
import { DisclosureField, RulesSection } from "./rules";
import { ShellSection, TerminalProfilesSection } from "./terminal";
import { VariablesSection } from "./variables";
import {
  RULE_CATEGORIES,
  RULE_KINDS,
  SETTINGS_SECTIONS,
  groupsOf,
  ruleEffect,
  ruleAlso,
  rulePattern,
  rulePatternOf,
  ruleSwitches,
  type RuleKind,
  systemAppearanceNote,
  type SettingsSectionId,
} from "./useSettings";

/** The macOS table's "Open Appearance", which on one page is a scroll to its heading. */
function showAppearance(): void {
  document
    .querySelector('[data-testid="settings-section-appearance"]')
    ?.scrollIntoView?.({ block: "start" });
}

/** What a group draws once it is open. */
function GroupBody({ id }: { id: string }) {
  // Each reads the project's rows once and save to whichever project the window is in when
  // Save is pressed, so a form opened in one project would land in the next (#402).
  const projectRoot = useWorkspace((s) => s.environment?.project_root ?? null);
  switch (id) {
    case "extras":
      return <ExtrasSection />;
    case "integrations":
      return <IntegrationsPanel />;
    case "roles":
      return <RolesSection key={projectRoot} />;
    case "boardRules":
      return <BoardRulesSection key={projectRoot} />;
    case "routines":
      return <RoutinesSection key={projectRoot} />;
    case "checks":
      return <ChecksSection key={projectRoot} />;
    case "reviewers":
      return <ReviewersSection />;
    case "reviewVoice":
      return <ReviewVoiceSection />;
    case "terminals":
      return <TerminalProfilesSection />;
    case "otherTerminals":
      return <OtherTerminalsSection />;
    case "settingsSets":
      return <SettingsSetsSection />;
    case "variables":
      return <VariablesSection />;
    case "triggers":
      return <Triggers />;
    case "phone":
      return <PhoneSection />;
    case "keys":
      return <KeysSection />;
    case "shell":
      return <ShellSection />;
    case "agents":
      return <AgentsSection />;
    case "agentSkills":
      return <SkillsSection key={projectRoot} />;
    case "bridge":
      return <BridgeSection />;
    case "providers":
      return <ProvidersSection />;
    case "isolation":
      return <IsolationSection />;
    case "hosts":
      // **The overlay is the switcher and the tab is the editor**, the same sentence
      // `ConnectionsPanel.tsx` opens with.
      return (
        <>
          <ConnectionsPanel editing />
          <HostDisconnectSection />
        </>
      );
    case "browser":
      return <BrowserSection />;
    case "ledger":
      return <LedgerSection />;
    case "sidecars":
      return <SidecarsSection key={projectRoot} />;
    case "extensions":
      return <ExtensionsSection />;
    case "macos":
      // The capability rows. The Notification Center rows are under Notifications, so no
      // row is listed in two places.
      return <MacosSection only="capabilities" onOpenAppearance={showAppearance} />;
    case "changes":
      return <ChangesSection />;
    case "about":
      return <AboutSection />;
    default:
      return null;
  }
}

function ThemeRows() {
  const s = useWorkspace();
  const a = s.appearance;
  const themes: Array<{ id: Theme; label: string }> = [
    { id: "system", label: t("settings.theme.system") },
    { id: "dark", label: t("settings.theme.dark") },
    { id: "light", label: t("settings.theme.light") },
  ];
  // What was observed, named, so "System" is checkable rather than trusted.
  const system =
    a.theme !== "system"
      ? t("settings.theme.line")
      : s.systemAppearance === "unreadable"
        ? t("settings.theme.unreadable")
        : `${t("settings.theme.line")} ${systemAppearanceNote(s.systemAppearance)}`;
  return (
    <>
      <SettingsRow label={t("settings.theme")} description={system} testId="settings-theme-row">
        <Segmented
          label={t("settings.theme")}
          testId="settings-theme"
          value={a.theme}
          options={themes}
          onChange={(theme) => s.setAppearance({ theme })}
        />
      </SettingsRow>
      <SettingsRow label={t("settings.terminalColours")} description={t("settings.terminalColours.line")}>
        <Segmented
          label={t("settings.terminalColours")}
          testId="settings-terminal-colours"
          value={a.terminalColours}
          options={[
            { id: "follow", label: t("settings.terminalColours.follow") },
            { id: "dark", label: t("settings.terminalColours.dark") },
          ]}
          onChange={(terminalColours) => s.setAppearance({ terminalColours })}
        />
      </SettingsRow>
      <LanguageRow />
    </>
  );
}

/**
 * "Try a command" (spec 006 US2): what the rules in force would answer for a line, from
 * `rules_preview`, which runs, holds and records nothing. An answer is drawn only under the line
 * it was asked for, and only the latest asked is kept, so an old answer never reads as the
 * current line's. The parent remounts it when the rules change.
 */
const TRY_DECISION = {
  allow: "settings.rules.try.allow",
  ask: "settings.rules.try.ask",
  deny: "settings.rules.try.deny",
} as const satisfies Record<api.RulePreview["decision"], StringKey>;

function TryCommand() {
  const [line, setLine] = useState("");
  const [answer, setAnswer] = useState<{ line: string; preview: api.RulePreview } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const asked = useRef(0);
  const go = async () => {
    const n = ++asked.current;
    const sent = line;
    setRefusal(null);
    try {
      const preview = await api.rulesPreview(sent, null);
      if (n === asked.current) setAnswer({ line: sent, preview });
    } catch (e) {
      if (n === asked.current) setRefusal(describeError(e));
    }
  };
  const shown = answer !== null && answer.line === line ? answer.preview : null;
  return (
    <div {...FOUND_ROW} data-testid="settings-rules-try" className="flex flex-col gap-2 border-t py-3">
      <span {...FOUND_LABEL} className="font-medium">{t("settings.rules.try.title")}</span>
      <span {...FOUND_LINE} className="text-xs text-muted-foreground">{t("settings.rules.try.line")}</span>
      <form
        className="flex flex-wrap items-center gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (line.trim()) void go();
        }}
      >
        <Input
          aria-label={t("settings.rules.try.field")}
          data-testid="settings-rules-try-line"
          className="min-w-0 flex-[1_1_16rem] font-mono"
          value={line}
          onChange={(event) => setLine(event.target.value)}
        />
        <Button type="submit" variant="outline" size="sm" data-testid="settings-rules-try-go" disabled={!line.trim()}
          title={line.trim() ? undefined : t("settings.typeACommandLineTo")}>
          {t("settings.rules.try.go")}
        </Button>
      </form>
      {refusal && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {refusal}
        </p>
      )}
      {shown && (
        <div data-testid="settings-rules-try-answer" className="flex flex-col gap-1 text-xs">
          <span className="font-medium" data-testid="settings-rules-try-decision">
            {t(TRY_DECISION[shown.decision])}
          </span>
          <span>{shown.reason}</span>
          {shown.rule && <span>{t("settings.rules.try.rule", { name: shown.rule })}</span>}
          {shown.check && <span>{t("settings.rules.try.check", { check: shown.check })}</span>}
          <span className="text-muted-foreground">{t("settings.rules.try.risk", { level: shown.risk.level })}</span>
          {shown.sentence && <span className="text-muted-foreground">{shown.sentence}</span>}
          {shown.expansion && (
            <span className="font-mono text-muted-foreground">
              {t("settings.rules.try.expansion", { line: shown.expansion })}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The project's `.tervin/policy.yaml` (spec 006 US3), read by `rules_project`, which also puts
 * in force what the file may. Its rules that allow wait on the person approving the bytes shown
 * here; the digest sent is the one read with this text, and the host refuses another.
 */
function ProjectPolicyRow({ onChanged }: { onChanged: () => void }) {
  const projectRoot = useWorkspace((s) => s.environment?.project_root ?? null);
  const [file, setFile] = useState<api.ProjectPolicy | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** Counts the reads, so an older answer arriving late never replaces a newer one. */
  const reads = useRef(0);
  const take = async (read: Promise<api.ProjectPolicy>) => {
    const mine = ++reads.current;
    setRefusal(null);
    try {
      const got = await read;
      if (mine === reads.current) setFile(got);
    } catch (e) {
      if (mine !== reads.current) return;
      setRefusal(describeError(e));
      // A refused answer (the file changed, say) leaves the row showing what is on disk now.
      const now = ++reads.current;
      const reread = await api.rulesProject().catch(() => null);
      if (reread && now === reads.current) setFile(reread);
    }
    onChanged();
  };
  useEffect(() => {
    void take(api.rulesProject());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectRoot]);
  if (file === null && refusal === null) return null;
  const allows = file?.state === "read" ? file.rules.filter((r) => r.effect === "allow").length : 0;
  const description =
    file === null
      ? null
      : file.state === "absent"
        ? t("settings.rules.project.absent")
        : file.state === "unusable"
          ? t("settings.rules.project.unusable", { reason: file.reason })
          : file.approved
            ? t("settings.rules.project.approved")
            : allows > 0
              ? t("settings.rules.project.needsApproval", { count: String(allows) })
              : t("settings.rules.project.inForce");
  return (
    <div data-testid="settings-rules-project" className="flex flex-col gap-2 border-t py-3">
      <SettingsRow label={<code className="font-mono">{t("settings.rules.project.title")}</code>} description={description}>
        {file?.state === "read" && file.approved && (
          <Button variant="outline" size="sm" data-testid="settings-rules-project-withdraw" onClick={() => void take(api.rulesProjectAnswer(file.root, null))}>
            {t("settings.rules.project.withdraw")}
          </Button>
        )}
        {file?.state === "read" && !file.approved && allows > 0 && (
          <Button variant="outline" size="sm" data-testid="settings-rules-project-approve" onClick={() => void take(api.rulesProjectAnswer(file.root, file.digest))}>
            {t("settings.rules.project.approve")}
          </Button>
        )}
      </SettingsRow>
      {file?.state === "read" && !file.approved && allows > 0 && (
        <pre data-testid="settings-rules-project-text" className="m-0 max-h-[260px] overflow-auto rounded-lg border p-3 font-mono text-xs whitespace-pre-wrap select-text">
          {file.text}
        </pre>
      )}
      {file?.problem && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {file.problem}
        </p>
      )}
      {refusal && (
        <p role="alert" data-testid="settings-rules-project-refusal" className="m-0 text-xs text-destructive">
          {refusal}
        </p>
      )}
    </div>
  );
}

/**
 * The switches over the built-in rules, the rules `rules_list` returns, and the form that adds
 * a deny rule (spec 006). What is drawn changes only when the host has answered and the list is
 * read again, so it is always the engine's. `onChanged` is for what else on the page drew it.
 */
function YourRules({ onChanged }: { onChanged: () => void }) {
  const [rules, setRules] = useState<api.PolicyRule[] | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<RuleKind>("prefix");
  const [text, setText] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** The rules a press would switch off, waiting on the warning. */
  const [stopping, setStopping] = useState<api.PolicyRule[] | null>(null);
  /** Counts the lists read, so a tried command's answer is never drawn over another set. */
  const [drawn, setDrawn] = useState(0);

  const reload = () =>
    api
      .rulesList()
      .then((read) => {
        setRules(read);
        setUnread(null);
        setDrawn((n) => n + 1);
      })
      .catch((e) => setUnread(describeError(e)));
  const rulesAdded = useWorkspace((s) => s.rulesAdded);
  useEffect(() => {
    void reload();
  }, [rulesAdded]);

  const add = async () => {
    setBusy(true);
    setRefusal(null);
    try {
      await api.rulesAdd({ name, pattern: rulePatternOf(kind, text), effect: "deny", reason: reason.trim() || null });
      setName("");
      setText("");
      setReason("");
      await reload();
      onChanged();
    } catch (e) {
      setRefusal(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  const change = async (made: Promise<unknown>) => {
    setRefusal(null);
    try {
      await made;
    } catch (e) {
      setRefusal(describeError(e));
    }
    await reload();
    onChanged();
  };
  const switchRules = (of: api.PolicyRule[], on: boolean) =>
    on ? void change(api.rulesSwitch(of.map((r) => r.id), true)) : setStopping(of);

  return (
    <>
      {RULE_CATEGORIES.map(({ id, label, line }) => {
        const of = (unread === null ? (rules ?? []) : []).filter((r) => r.category === id && ruleSwitches(r));
        if (of.length === 0) return null;
        const on = of.filter((r) => r.enabled).length;
        return (
          <SettingsRow
            key={id}
            label={t(label)}
            description={on > 0 && on < of.length ? `${t(line)} ${t("settings.rules.category.some")}` : t(line)}
          >
            <OnOff
              label={t(label)}
              testId={`settings-rules-category-${id}`}
              checked={on === of.length}
              onChange={(next) => switchRules(of, next)}
            />
          </SettingsRow>
        );
      })}
      <StopAskingDialog
        names={stopping && stopping.map((r) => r.name).join(", ")}
        onKeep={() => setStopping(null)}
        onStop={() => {
          const of = stopping ?? [];
          setStopping(null);
          void change(api.rulesSwitch(of.map((r) => r.id), false));
        }}
      />
      <SettingsRow label={t("settings.rules.title")} description={t("settings.rules.readOnly")} />
      {unread !== null ? (
        <SettingsNote testId="settings-rules-unread">{t("settings.rules.unread", { reason: unread })}</SettingsNote>
      ) : rules === null ? null : rules.length === 0 ? (
        <SettingsNote testId="settings-rules-none">{t("settings.rules.none")}</SettingsNote>
      ) : (
        <RulesTable
          rules={rules.map((r) => ({
            id: r.id,
            pattern: rulePattern(r.pattern),
            also: ruleAlso(r),
            // The name only where it says more than the pattern does.
            name: r.name === rulePattern(r.pattern) ? "" : r.name,
            // A standing approval answers before the classifier's own checks ask.
            effect: r.pattern.match === "classified" ? t("settings.rules.effect.classified") : ruleEffect(r.effect),
            enabled: r.enabled,
            whose:
              r.source === "user"
                ? t("settings.rules.whose.yours")
                : r.source === "project"
                  ? t("settings.rules.whose.project", { name: r.within?.split("/").pop() ?? "" })
                  : t("settings.rules.whose.builtIn"),
            onRemove: r.source === "user" ? () => void change(api.rulesRemove(r.id)) : undefined,
            onSwitch: ruleSwitches(r) ? (on) => switchRules([r], on) : undefined,
          }))}
        />
      )}
      <RuleForm
        kinds={RULE_KINDS.map((k) => ({ id: k.id, label: t(k.label) }))}
        kind={kind}
        onKind={setKind}
        name={name}
        onName={setName}
        text={text}
        onText={setText}
        reason={reason}
        onReason={setReason}
        onAdd={() => void add()}
        busy={busy}
        refusal={refusal}
      />
      <SettingsNote testId="settings-rules-contract">{t("settings.rules.contract")}</SettingsNote>
      <ProjectPolicyRow
        onChanged={() => {
          void reload();
          onChanged();
        }}
      />
      <TryCommand key={drawn} />
    </>
  );
}

const READOUTS: Array<{ key: keyof ReadoutSwitches; label: StringKey; line?: StringKey }> = [
  { key: "tokens", label: "settings.readout.tokens", line: "settings.readout.tokens.line" },
  { key: "cost", label: "settings.readout.cost", line: "settings.readout.cost.line" },
  { key: "load", label: "settings.readout.load" },
  { key: "versions", label: "settings.readout.versions" },
  { key: "python", label: "settings.readout.python", line: "settings.readout.python.line" },
  { key: "node", label: "settings.readout.node", line: "settings.readout.node.line" },
  { key: "kube", label: "settings.readout.kube", line: "settings.readout.kube.line" },
];

function ReadoutRows() {
  const s = useWorkspace();
  const readouts = s.appearance.readouts;
  return (
    <>
      {READOUTS.map(({ key, label, line }) => (
        <SettingsRow key={key} label={t(label)} description={line ? t(line) : undefined}>
          <OnOff
            label={t(label)}
            testId={`settings-readout-${key}`}
            checked={readouts[key]}
            onChange={(on) => s.setAppearance({ readouts: { ...readouts, [key]: on } })}
          />
        </SettingsRow>
      ))}
    </>
  );
}

/**
 * The agents found on this machine. A failed probe says so and draws no row: "Not found"
 * is an observation, and a probe that did not answer observed nothing.
 */
function AgentTools() {
  const profiles = useWorkspace((s) => s.agents?.profiles) ?? [];
  const [found, setFound] = useState<api.Discovery[] | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  useEffect(() => {
    void api
      .agentsDiscovery()
      .then((d) => setFound(d.discovered))
      .catch((e) => setUnread(describeError(e)));
  }, []);
  if (unread !== null) {
    return <SettingsNote testId="settings-tools-unread">{t("settings.tools.unread", { reason: unread })}</SettingsNote>;
  }
  if (found === null) return <SettingsNote>{t("settings.tools.checking")}</SettingsNote>;
  if (found.length === 0) return <SettingsNote>{t("settings.tools.none")}</SettingsNote>;
  return (
    <>
      {found.map((d, i) => {
        const runner = runnerOf(d, profiles);
        return (
        <ToolRow
          key={`${d.runtime_id}#${i}`}
          runtimeId={d.runtime_id}
          // What was looked for is npx, so the row's answer is about npx.
          name={runner ? t("settings.tools.runner", { runner, name: d.display_name }) : d.display_name}
          path={d.available ? d.path : null}
          state={d.available ? "found" : "notFound"}
        />
        );
      })}
    </>
  );
}

function SectionBody({ id, onOpenIntegrations }: { id: SettingsSectionId; onOpenIntegrations: () => void }) {
  const s = useWorkspace();
  const [rulesChanged, setRulesChanged] = useState(0);
  switch (id) {
    case "appearance":
      return (
        <>
          <ThemeRows />
          <GhosttySection />
          <Fold
            id="terminal-look"
            name={t("settings.fold.terminal")}
            line={t("settings.fold.terminal.line")}
          >
            <AppearanceSection />
          </Fold>
        </>
      );
    case "approvals":
      return (
        <>
          <YourRules onChanged={() => setRulesChanged((n) => n + 1)} />
          <ObservedNote />
          <Fold
            id="approvals-more"
            name={t("settings.fold.approvals")}
            line={t("settings.fold.approvals.line")}
          >
            <DisclosureField />
            <RulesSection key={`${rulesChanged}.${s.rulesAdded}`} />
          </Fold>
        </>
      );
    case "notifications":
      return (
        <>
          <PastNotices />
          <MacosSection only="notifications" onOpenAppearance={showAppearance} />
          <NoticeOptions />
          <NoticeSoundRows />
          <MutedProjects />
          <NotificationMatrix onOpenIntegrations={onOpenIntegrations} />
        </>
      );
    case "readouts":
      return <ReadoutRows />;
    case "agentTools":
      return (
        <>
          <AgentTools />
          <HostPluginRows />
          <OrbitDoctorRows key={s.environment?.project_root} />
        </>
      );
    case "advanced":
      return (
        <>
          <AppRows />
          <GoRow
            label={t("settings.diagnostics")}
            description={t("settings.diagnostics.line")}
            action={t("settings.diagnostics.open")}
            testId="settings-open-diagnostics"
            onGo={() => s.setSurface("diagnostics")}
          />
          <SkillsRow onGo={() => s.setSurface("diagnostics")} />
          <WardenRow />
          <GoRow
            label={t("settings.decisions")}
            description={t("settings.decisions.line")}
            action={t("settings.decisions.open")}
            testId="settings-open-decisions"
            onGo={() => s.showHistory("decisions")}
          />
        </>
      );
  }
}

/** What `.tervin/skills/` holds: only what a person promoted from an approved note. */
function SkillsRow({ onGo }: { onGo: () => void }) {
  const [skills, setSkills] = useState<string[] | null>(null);
  const project = useWorkspace((st) => st.environment?.project_root ?? null);
  useEffect(() => {
    let live = true;
    api.memoryList().then((notes) => { if (live) setSkills(notes.skills); }, () => { if (live) setSkills([]); });
    return () => { live = false; };
  }, [project]);
  const description = skills === null ? t("settings.skills.reading")
    : skills.length === 0 ? t("settings.skills.none")
      : t("settings.skills.some", { n: skills.length, names: skills.join(", ") });
  return (
    <GoRow label={t("settings.skills")} description={description} action={t("settings.skills.open")}
      testId="settings-skills" onGo={onGo} />
  );
}

/**
 * Warden's CLI and the pipeline's store (spec 019). Its version only on a press: the CLI is a
 * file outside the project, and running it runs it as you. Never "connected": Tervin saw a file.
 */
function WardenRow() {
  const [probe, setProbe] = useState<api.WardenProbe | null>(null);
  const project = useWorkspace((st) => st.environment?.project_root ?? null);
  // An answer for a project the row no longer shows is dropped, the press's as well.
  const shownFor = useRef(project);
  shownFor.current = project;
  useEffect(() => {
    let live = true;
    setProbe(null);
    api.wardenProbe(null).then((row) => { if (live) setProbe(row); }, () => {});
    return () => { live = false; };
  }, [project]);
  const check = (cli: string) => {
    const asked = project;
    api.wardenProbe(cli).then((row) => { if (shownFor.current === asked) setProbe(row); }, () => {});
  };
  const description = probe === null ? t("settings.warden.reading")
    : t("settings.warden.line", { cli: probe.cli, store: probe.store });
  return (
    <SettingsRow label={t("settings.warden")} description={description} mono testId="settings-warden">
      {probe !== null && (
        <span className="flex flex-col items-end gap-1 text-xs">
          {probe.version !== null ? <Badge variant="secondary">{probe.version}</Badge>
            : !probe.found ? <Badge variant="outline">{t("settings.warden.notFound")}</Badge>
              : (
                <Button variant="outline" size="sm" onClick={() => check(probe.cli)}>
                  {t("settings.warden.check")}
                </Button>
              )}
          {probe.note !== null && <span className="max-w-80 break-words text-right text-muted-foreground">{probe.note}</span>}
        </span>
      )}
    </SettingsRow>
  );
}

/** The groups a section files, with one open at a time across the page. */
function Groups({
  id,
  open,
  searching,
  setOpen,
}: {
  id: SettingsSectionId;
  open: string | null;
  searching: boolean;
  setOpen: (id: string | null) => void;
}): ReactNode {
  const rows = groupsOf(id).map((group) => (
    <GroupRow
      key={group.id}
      id={group.id}
      name={group.name}
      line={group.line}
      open={open === group.id}
      searching={searching}
      onToggle={() => setOpen(open === group.id ? null : group.id)}
    >
      <GroupBody id={group.id} />
    </GroupRow>
  ));
  // Advanced's groups sit behind one row: the design draws two rows there.
  if (id !== "advanced") return rows;
  return (
    <Fold
      id="advanced-more"
      name={t("settings.advanced.more")}
      line={groupsOf(id).map((group) => group.name).join(", ")}
    >
      {rows}
    </Fold>
  );
}

export function SettingsSurface() {
  const [open, setOpen] = useState<string | null>(null);
  const search = useSettingsSearch(setOpen);
  const notifications = useNotificationSettings();
  /** Bring a section, or a group of one with the group open, to the top of the page. */
  function show(id: string) {
    const section = SETTINGS_SECTIONS.some((each) => each.id === id);
    const target = document.querySelector<HTMLElement>(
      `[data-testid="settings-${section ? "section" : "nav"}-${CSS.escape(id)}"]`,
    );
    const fold = target?.closest("details");
    if (fold) fold.open = true;
    if (!section) setOpen(id);
    // After the group opens: opening it can move the row before the next paint.
    requestAnimationFrame(() => {
      target?.focus({ preventScroll: true });
      target?.scrollIntoView?.({ block: "start" });
    });
  }
  const asked = useWorkspace((s) => s.settingsPage);
  useEffect(() => {
    if (asked === null) return;
    useWorkspace.setState({ settingsPage: null });
    // What is searched for hides the page.
    search.setQuery("");
    show(asked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  return (
    <NotificationContext value={notifications}>
      <SettingsPage
        search={<SettingsSearchField search={search} />}
        results={search.searching && <SettingsSearchResults search={search} />}
      >
        {SETTINGS_SECTIONS.map((section) => (
          <SettingsSection key={section.id} id={section.id} title={section.name} line={section.line}>
            <SectionBody id={section.id} onOpenIntegrations={() => show("integrations")} />
            <Groups id={section.id} open={open} searching={search.searching} setOpen={setOpen} />
          </SettingsSection>
        ))}
      </SettingsPage>
    </NotificationContext>
  );
}
