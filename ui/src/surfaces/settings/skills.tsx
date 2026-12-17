/**
 * Skills: every skill folder found where a host is documented to look (spec 038, US1).
 *
 * The point is the second line of each row, as it is for instruction files: the same folder
 * is read by one host and not another, and `~/.agents/skills` is read by three. A row says
 * which directory it came from and which hosts the table cites for that directory, and
 * nothing stronger: found there is not loaded. Tervin runs, copies and sends none of it.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { Group } from "./controls";

const NOTE = "text-xs text-muted-foreground";

function origin(skill: api.Skill): string {
  return skill.scope === "user"
    ? t("settings.agentSkills.user", { dir: skill.dir })
    : t("settings.agentSkills.project", { dir: skill.dir });
}

function readers(skill: api.Skill, hosts: api.SkillHostDir[]): string {
  const names = [...new Set(skill.read_by.map((id) => hosts.find((h) => h.runtime_id === id)?.host ?? id))];
  return names.length === 0
    ? t("settings.agentSkills.readByNone")
    : t("settings.agentSkills.readBy", { hosts: names.join(", ") });
}

function searchedState(row: api.SkillSearched): string {
  switch (row.state) {
    case "absent":
      return t("settings.agentSkills.state.absent");
    case "read":
      return t("settings.agentSkills.state.read");
    case "partial":
      return t("settings.agentSkills.state.partial");
    case "unreadable":
      return t("settings.agentSkills.state.unreadable", { detail: row.detail });
    case "inside_project":
      return t("settings.agentSkills.state.inside_project");
  }
}

export function SkillsSection() {
  const project = useWorkspace((s) => s.environment?.project_key ?? null);
  const [view, setView] = useState<api.SkillsView | null>(null);
  const [unread, setUnread] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setView(null);
    setUnread(null);
    api.skillsList().then(
      (v) => live && setView(v),
      (e) => live && setUnread(describeError(e)),
    );
    return () => {
      live = false;
    };
    // Skills belong to a directory, so a project switch reads again.
  }, [project]);

  if (unread !== null) {
    return <div className={NOTE}>{t("settings.agentSkills.unread", { reason: unread })}</div>;
  }
  // A list read for a project the window has since left is not this project's (round 3).
  if (view === null || view.project_key !== project) {
    return <div className={NOTE}>{t("settings.agentSkills.reading")}</div>;
  }

  const { skills, problems, searched } = view.discovered;
  const partial = searched.some((row) => row.state === "partial" || row.state === "unreadable");
  return (
    <div className="tv flex min-w-0 flex-col">
      <Group label={t("settings.nav.agentSkills")} hint={t("settings.agentSkills.hint")}>
        {partial && (
          <div className="text-xs text-foreground" data-testid="skills-partial" role="status">
            {t("settings.agentSkills.partial")}
          </div>
        )}
        {skills.length === 0 ? (
          <div data-slot="empty-row" className="text-xs text-muted-foreground" data-testid="skills-empty">
            No skill found. Tervin looked in the directories below, which are the ones each host is documented to read.
          </div>
        ) : (
          <ul className="flex min-w-0 flex-col gap-2">
            {skills.map((skill) => {
              const others = skills.filter((o) => o !== skill && o.name === skill.name);
              return (
                <li key={skill.folder} data-testid={`skill-${skill.name}`} className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className="font-mono">{skill.name}</span>
                    <span className="min-w-0 truncate">{skill.description}</span>
                  </div>
                  <div className={NOTE}>
                    {origin(skill)} · {readers(skill, view.hosts)}
                  </div>
                  <details className={NOTE}>
                    <summary className="cursor-pointer">{t("settings.agentSkills.asWritten")}</summary>
                    <div className="font-mono break-all">{skill.folder}</div>
                    <pre className="font-mono whitespace-pre-wrap break-all">{skill.frontmatter}</pre>
                  </details>
                  {skill.script_count > 0 && (
                    <div className={NOTE}>{t("settings.agentSkills.scripts", { n: skill.script_count })}</div>
                  )}
                  {others.map((other) => (
                    <div key={other.folder} className={NOTE}>
                      {t("settings.agentSkills.other", { name: skill.name, folder: other.folder })}
                    </div>
                  ))}
                  {skill.scope === "project" && (
                    <div className={NOTE}>{t("settings.agentSkills.projectNotOffered")}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {problems.length > 0 && (
          <div className="flex min-w-0 flex-col gap-1">
            <div className="text-xs font-medium">{t("settings.agentSkills.problems")}</div>
            {problems.map((problem, at) => (
              <div key={problem.path} data-testid={`skill-problem-${at}`} className={NOTE}>
                <span className="font-mono">{problem.path}</span>: {problem.reason}
              </div>
            ))}
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-1">
          <div className="text-xs font-medium">{t("settings.agentSkills.searched")}</div>
          <ul data-testid="skills-searched" className="flex min-w-0 flex-col">
            {searched.map((row) => (
              <li key={row.dir} className={NOTE}>
                <span className="font-mono">{row.dir}</span> · {searchedState(row)}
              </li>
            ))}
          </ul>
        </div>
      </Group>
    </div>
  );
}
