/** Settings, This project: its screens, the services Tervin asks for it, and what its agents load (#1070). */
import { useEffect, useRef, useState } from "react";
import { SURFACES } from "@/App";
import * as api from "../../lib/api";
import { switchExtra, useExtras } from "../../lib/extras";
import { folderName } from "../../lib/foldercolours";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { NOTE } from "./bodyparts";
import { Group, SwitchRow } from "./controls";

export function ExtrasSection() {
  const now = useExtras((s) => s.now);
  if (!now) return <span className={NOTE}>{t("extras.unanswered")}</span>;
  const { project, readable, screens, services } = now;
  if (project === null) return <span className={NOTE}>{t("extras.noProject")}</span>;
  const rows = [
    ...SURFACES.filter((surface) => surface.optional).map(({ id, label }) => ({ id: `screen:${id}`, label, hint: undefined })),
    { id: "screen:messageBox", label: t("extras.messageBox"), hint: t("extras.messageBox.line") },
  ];
  return (
    <>
      <Group label={t("extras.screens", { project: folderName(project) })} hint={t("extras.screens.line")}>
        <span className={NOTE}>{project}</span>
        {!readable && <span className={NOTE}>{t("extras.unreadable")}</span>}
        {rows.map(({ id, label, hint }) => (
          <SwitchRow
            key={id}
            testId={`extra-${id}`}
            label={label}
            hint={hint}
            on={screens.some((one) => one.id === id && one.on)}
            onChange={(on) => void switchExtra(project, id, on)}
          />
        ))}
      </Group>
      <Group label={t("extras.services", { project: folderName(project) })} hint={t("extras.services.line")}>
        {!readable && <span className={NOTE}>{t("extras.services.unreadable")}</span>}
        {(["slack", "github", "scf"] as const).map((name) => (
          <SwitchRow
            key={name}
            testId={`extra-service:${name}`}
            label={t(`extras.${name}`)}
            hint={t(`extras.${name}.line`)}
            on={services.some((one) => one.id === `service:${name}` && one.on)}
            onChange={(on) => void switchExtra(project, `service:${name}`, on)}
          />
        ))}
        <span className={`${NOTE} max-w-[68ch]`}>{t("extras.services.limits")}</span>
      </Group>
      <AgentExtras key={project} project={project} />
    </>
  );
}

function AgentExtras({ project }: { project: string }) {
  const [groups, setGroups] = useState<api.AgentSwitches[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // Only the newest answer is drawn: one asked for before a switch would draw it back.
  const asked = useRef(0);
  useEffect(() => {
    const read = () => {
      const mine = ++asked.current;
      api.projectExtrasAgents().then(
        (all) => {
          if (mine !== asked.current) return;
          setGroups(all);
          setFailed(null);
        },
        (e) => void (mine === asked.current && setFailed(describeError(e))),
      );
    };
    read();
    // Another window can have switched one.
    const heard = api.on(api.PROJECT_EXTRAS_EVENT, read);
    return () => void heard.then((stop) => stop());
  }, []);

  const change = async (id: string, on: boolean) => {
    asked.current++;
    if (!(await switchExtra(project, id, on))) return;
    // Drawn at once: the list that follows waits for each agent's program.
    const changed = (row: api.AgentSwitch) => (row.id === id ? { ...row, on } : row);
    setGroups((all) => all && all.map((group) => ({ ...group, rows: group.rows.map(changed) })));
  };

  return (
    <Group label={t("extras.agents", { project: folderName(project) })} hint={t("extras.agents.line")}>
      {failed !== null && <span className={NOTE}>{t("extras.agents.problem", { why: failed })}</span>}
      {failed === null && groups === null && <span className={NOTE}>{t("extras.agents.reading")}</span>}
      {groups?.length === 0 && <span className={NOTE}>{t("extras.agents.none")}</span>}
      {groups?.map((group) => <AgentGroup key={`${group.host}.${group.kind}`} group={group} change={change} />)}
      <span className={`${NOTE} max-w-[68ch]`}>{t("extras.agents.limits")}</span>
    </Group>
  );
}

/** Closed until it is opened, because a person can have dozens. */
function AgentGroup({ group, change }: { group: api.AgentSwitches; change: (id: string, on: boolean) => Promise<void> }) {
  const { host, kind, rows, problem } = group;
  const switched = rows.filter((row) => row.fixed === null);
  const named = (fixed: "kept" | "name", on: boolean) =>
    rows.filter((row) => row.fixed === fixed && row.on === on).map((row) => row.name).join(", ");
  const known = rows.some((row) => row.seen !== null);
  const notes = [
    problem && t("extras.agents.problem", { why: problem }),
    host === "claude" && kind === "mcp" && t("extras.agents.claude.mcp.line"),
    host === "codex" && kind === "plugin" && t("extras.agents.codex.plugin.line"),
    host === "tervin" && t("extras.agents.tervin.line"),
    // Said once for the list, and not on each row of it.
    !known && host === "claude" && t("extras.agents.noStart"),
    host === "codex" && t("extras.agents.untold"),
    named("kept", true) && t("extras.agents.kept", { names: named("kept", true) }),
    named("name", true) && t("extras.agents.nameOn", { names: named("name", true) }),
    named("name", false) && t("extras.agents.nameOff", { names: named("name", false) }),
  ].filter((note): note is string => !!note);
  const seen = (row: api.AgentSwitch) => {
    if (!known) return null;
    if (row.seen === null) return t("extras.agents.twin");
    return row.seen ? t("extras.agents.seen") : t("extras.agents.notSeen");
  };
  return (
    <details className="min-w-0" data-testid={`extras-${host}-${kind}`}>
      <summary className="cursor-pointer text-sm">
        {t(`extras.agents.${host}.${kind}` as "extras.agents.claude.plugin")}{" "}
        <span className={NOTE}>
          {t("extras.agents.count", { n: rows.filter((row) => row.on).length, all: rows.length })}
        </span>
      </summary>
      <div className="flex flex-col gap-2 py-2">
        {notes.map((note) => (
          <span key={note} className={`${NOTE} max-w-[68ch]`}>
            {note}
          </span>
        ))}
        {switched.map((row) => (
          <SwitchRow
            key={row.id}
            testId={`extra-${row.id}`}
            label={row.name}
            hint={[row.from, seen(row)].filter(Boolean).join(", ") || undefined}
            on={row.on}
            onChange={(on) => void change(row.id, on)}
          />
        ))}
      </div>
    </details>
  );
}
