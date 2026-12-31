/**
 * Settings, Agent tools: the plugins each host reports, and Install on a host that lacks one
 * (spec 004, US3 and US4).
 *
 * A row exists because a host listed the plugin, and each line under it says which host
 * answered. A host that did not answer says why in one sentence and draws no row; "not
 * found" is said only when the login shell answered (FR-007). Once the hosts were read Orbit has a row,
 * which says of each host whether it lists it, does not, or gave no answer (spec 018 T030).
 *
 * Install is offered on a host only when another host reported the plugin from a marketplace
 * with a git URL (decision T026). Pressing it lists every line first; Run hands them to
 * `startStepRun`, which is what submits, so the lines are put to Tervin Rules one at a time.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Literal } from "@/design/tervin/Literal";
import { SettingsNote, SettingsRow } from "@/design/tervin/Settings";
import * as api from "../../lib/api";
import { activateSequence, installSequence, type InstallSequence } from "../../lib/hostinstall";
import { describeStepRun, livePorts, startStepRun } from "../../lib/steprunner";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { stepPaneAccess } from "../../components/TerminalPane";
import { StackSection } from "./stack";

const HOST_NAME: Record<api.PluginHost, string> = { claude: "Claude", codex: "Codex", muse: "Muse" };
const HOSTS: api.PluginHost[] = ["claude", "codex", "muse"];

function absence(host: api.PluginHost, answer: api.HostAnswer): string | null {
  const binary = host;
  const command = host === "muse" ? "muse plugins list" : `${host} plugin list`;
  switch (answer.kind) {
    case "listed":
      return null;
    case "no_plugins":
      return t("settings.hostPlugins.noPlugins", { binary });
    case "not_installed":
      return t("settings.hostPlugins.notInstalled", { binary });
    case "unproven":
      return t("settings.hostPlugins.unproven", { binary, reason: answer.reason });
    case "failed":
      return t("settings.hostPlugins.failed", { command, reason: answer.reason });
    case "timed_out":
      return t("settings.hostPlugins.timedOut", { command });
  }
}

/** The project's skills as one host gave them. "None" only where the host said nothing else. */
function skillsLine(host: "codex" | "muse", { names, said }: { names: string[]; said: string[] }): string {
  const list = names.join(", ");
  const found =
    names.length > 0
      ? host === "codex"
        ? t("settings.hostPlugins.codexSkills", { names: list })
        : t("settings.hostPlugins.museSkills", { names: list })
      : said.length > 0
        ? null
        : host === "codex"
          ? t("settings.hostPlugins.codexSkillsNone")
          : t("settings.hostPlugins.museSkillsNone");
  const words = said.map((one) =>
    host === "codex" ? t("settings.hostPlugins.codexSkillsNote", { said: one }) : t("settings.hostPlugins.museSaid", { said: one }),
  );
  return [found, ...words].filter(Boolean).join(" ");
}

/** Orbit has a row whether or not a host lists it, so its absence is said and not left to be noticed. */
function withOrbit(rows: api.HostPluginRow[]): api.HostPluginRow[] {
  if (rows.some((row) => row.name === "orbit")) return rows;
  return [...rows, { name: "orbit", cells: [] }].sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** Why a host has no line in a row. A host that gave no list is never read as one without the plugin. */
function missing({ host, answer }: api.HostReport): string {
  const vars = { host: HOST_NAME[host] };
  switch (answer.kind) {
    case "listed":
    case "no_plugins":
      return t("settings.hostPlugins.notListed", vars);
    case "not_installed":
    case "unproven":
      return t("settings.hostPlugins.notAsked", vars);
    case "failed":
    case "timed_out":
      return t("settings.hostPlugins.notRead", vars);
  }
}

function cellLine(cell: api.PluginCell): string {
  const vars = { host: HOST_NAME[cell.host], version: cell.version };
  const head = cell.enabled ? t("settings.hostPlugins.cell", vars) : t("settings.hostPlugins.cellDisabled", vars);
  const from = cell.marketplace ? t("settings.hostPlugins.from", { marketplace: cell.marketplace }) : "";
  return head + from + (cell.family ? t("settings.hostPlugins.family", { family: cell.family }) : "");
}

type OfferKind = "install" | "activate";
interface Offer {
  host: api.PluginHost;
  kind: OfferKind;
  sequence: InstallSequence;
  /** What the lines rest on that they do not show themselves. */
  note: string | null;
}

/**
 * The sequences a row offers: an install per host that answered and does not list the plugin,
 * and on Muse the approval of what it holds for review.
 */
function offers(row: api.HostPluginRow, read: api.HostPlugins): Offer[] {
  return HOSTS.flatMap((host): Offer[] => {
    const held = host === "muse" ? row.cells.flatMap((c) => c.review) : [];
    const activate = activateSequence(row.name, held);
    if (activate) {
      return [{ host, kind: "activate", sequence: activate, note: t("settings.hostPlugins.museActivate") }];
    }
    const report = read.hosts.find((h) => h.host === host);
    const answered = report?.answer.kind === "listed" || report?.answer.kind === "no_plugins";
    if (!report || !answered || row.cells.some((c) => c.host === host)) return [];
    const from = row.cells.find((c) => c.host !== host && c.source_url && c.marketplace);
    if (!from?.source_url || !from.marketplace) return [];
    const source = { marketplace: from.marketplace, url: from.source_url };
    const sequence = installSequence(row.name, host, source, read.muse_marketplaces);
    if (!sequence) return [];
    const note =
      host === "codex"
        ? t("settings.hostPlugins.codexTrust")
        : host === "muse"
          ? t("settings.hostPlugins.museTrust")
          : null;
    return [{ host, kind: "install", sequence, note }];
  });
}

export function HostPluginRows() {
  const [read, setRead] = useState<api.HostPlugins | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  /** The offer whose lines are listed. Drawn from the current answer, never kept from an old one. */
  const [asking, setAsking] = useState<{ row: string; host: api.PluginHost; kind: OfferKind } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const s = useWorkspace();
  // The store holds one run at a time; a second would overwrite the first one's progress.
  const busy = running || refreshing || (s.stepRun !== null && s.stepRun.outcome === null);
  const paneId = s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId ?? null;

  const asked = useRef(0);
  const load = useCallback(() => {
    // An answer for the project before this one must not be drawn over this one's.
    const mine = ++asked.current;
    const current = () => mine === asked.current;
    setRefreshing(true);
    void api
      .hostPlugins()
      .then(
        (r) => {
          if (!current()) return;
          setRead(r);
          setUnread(null);
        },
        (e) => current() && setUnread(describeError(e)),
      )
      .finally(() => current() && setRefreshing(false));
  }, []);
  // Muse's and Codex's skills are the open project's.
  const project = s.environment?.project_root;
  useEffect(() => {
    setRead(null);
    load();
  }, [load, project]);

  function run(sequence: InstallSequence) {
    if (!paneId) {
      setOutcome(t("settings.hostPlugins.noPane"));
      return;
    }
    const started = startStepRun(
      {
        name: sequence.name,
        paneId,
        cwd: useWorkspace.getState().panes[paneId]?.cwd ?? null,
        steps: sequence.steps,
        // A person pressed Run under the listed lines; there is no file to record it against.
        origin: null,
      },
      livePorts(stepPaneAccess),
    );
    setRunning(true);
    void started.outcome.then(() => {
      const finished = useWorkspace.getState().stepRun;
      if (finished && finished.id === started.id) setOutcome(describeStepRun(finished));
      setRunning(false);
      setAsking(null);
      // What the host says now, not what the sequence was meant to do.
      load();
    });
  }

  if (unread !== null) {
    return <SettingsNote testId="host-plugins-unread">{t("settings.hostPlugins.unread", { reason: unread })}</SettingsNote>;
  }
  if (read === null) return <SettingsNote>{t("settings.hostPlugins.reading")}</SettingsNote>;

  const time = new Date(read.read_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  return (
    <div data-testid="host-plugins" className="flex min-w-0 flex-col">
      <SettingsNote>{t("settings.hostPlugins.readAt", { time })}</SettingsNote>
      {read.hosts.map((report) => {
        const said = absence(report.host, report.answer);
        return said === null ? null : (
          <SettingsNote key={report.host} testId={`host-plugins-${report.host}`}>
            {said}
          </SettingsNote>
        );
      })}
      {read.hosts.some((h) => h.host === "codex" && (h.answer.kind === "listed" || h.answer.kind === "no_plugins")) && (
        <SettingsNote testId="host-plugins-codex-remote">{t("settings.hostPlugins.codexRemote")}</SettingsNote>
      )}
      {read.muse_marketplaces === null &&
        read.hosts.some((h) => h.host === "muse" && (h.answer.kind === "listed" || h.answer.kind === "no_plugins")) && (
          <SettingsNote testId="host-plugins-muse-marketplaces">{t("settings.hostPlugins.museMarketplaces")}</SettingsNote>
        )}
      {read.codex_skills && (
        <SettingsNote testId="host-plugins-codex-skills">{skillsLine("codex", read.codex_skills)}</SettingsNote>
      )}
      {read.muse_skills && (
        <SettingsNote testId="host-plugins-muse-skills">{skillsLine("muse", read.muse_skills)}</SettingsNote>
      )}
      {withOrbit(read.rows).map((row) => (
        <div key={row.name} data-testid={`host-plugin-${row.name}`}>
          <SettingsRow
            label={<span className="font-mono">{row.name}</span>}
            description={
              <>
                {row.cells.map((cell, at) => (
                  <span key={at} data-testid="host-plugin-cell" className="block">
                    {cellLine(cell)}
                  </span>
                ))}
                {row.name === "orbit" &&
                  read.hosts
                    .filter(({ host }) => !row.cells.some((cell) => cell.host === host))
                    .map((report) => (
                      <span key={report.host} data-testid={`host-plugin-absent-${report.host}`} className="block">
                        {missing(report)}
                      </span>
                    ))}
                {row.cells
                  .filter((cell) => cell.skills.length > 0)
                  .map((cell, at) => (
                    <span key={`skills-${at}`} className="block">
                      {t("settings.hostPlugins.skills", { host: HOST_NAME[cell.host], names: cell.skills.join(", ") })}
                    </span>
                  ))}
                {row.cells
                  .flatMap((cell) => cell.review)
                  .map((held) => (
                    // This text is what the person approves, and a plugin's author wrote it.
                    <span key={held.id} data-testid="host-plugin-held" className="block break-all">
                      {t("settings.hostPlugins.held")} <Literal text={held.runs} preserveNewlines />
                    </span>
                  ))}
              </>
            }
          >
            {row.cells.some((cell) => !cell.enabled) && (
              <Badge variant="secondary" data-testid="host-plugin-disabled">
                {t("settings.hostPlugins.disabled")}
              </Badge>
            )}
            {offers(row, read).map(({ host, kind }) => (
              <Button
                key={host}
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setOutcome(null);
                  setAsking({ row: row.name, host, kind });
                }}
              >
                {kind === "activate"
                  ? t("settings.hostPlugins.activate")
                  : t("settings.hostPlugins.install", { host: HOST_NAME[host] })}
              </Button>
            ))}
          </SettingsRow>
          {row.name === "stack" && <StackSection />}
          {/* Tervin sets the variable on a Thread it launches and on nothing typed into a pane. */}
          {row.name === "unknot" && (
            <SettingsNote testId="host-plugin-unknot-pane">{t("settings.hostPlugins.unknotPane")}</SettingsNote>
          )}
          {(() => {
            const offer =
              asking?.row === row.name
                ? offers(row, read).find((o) => o.host === asking.host && o.kind === asking.kind)
                : undefined;
            if (!offer) return null;
            return (
              <div data-testid="host-install-consent" className="flex min-w-0 flex-col gap-2 pb-3 text-xs">
                <span className="text-muted-foreground">{t("settings.hostPlugins.consent")}</span>
                <ol className="flex min-w-0 flex-col gap-1">
                  {offer.sequence.steps.map((step, at) => (
                    <li key={at} data-testid="host-install-line" className="font-mono break-all">
                      {step.command}
                    </li>
                  ))}
                </ol>
                {offer.note && <span className="text-muted-foreground">{offer.note}</span>}
                <div className="flex gap-2">
                  <Button size="sm" disabled={busy} onClick={() => run(offer.sequence)}>
                    {t("settings.hostPlugins.run")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
                    {t("settings.hostPlugins.cancel")}
                  </Button>
                </div>
              </div>
            );
          })()}
        </div>
      ))}
      {outcome && (
        <SettingsNote testId="host-install-outcome">{outcome}</SettingsNote>
      )}
    </div>
  );
}
