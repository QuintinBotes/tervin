/**
 * Checks: the commands this project runs on a Task's branch when its agent finishes
 * (spec 001, US4).
 *
 * The list is Tervin's own and never the repository's: a clone that could name its checks
 * would be a clone that runs commands here. One Save writes the whole list, because its
 * order is part of it.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { Group, SettingsButton, TextField } from "./controls";

const plain = (rows: api.ProjectGateRow[]): api.ProjectGate[] =>
  rows.map(({ name, command }) => ({ name, command }));

export function ChecksSection() {
  // The project the list was read for, sent with the Save so the host can refuse another.
  const [project] = useState(() => useWorkspace.getState().environment?.project_key ?? null);
  const [rows, setRows] = useState<api.ProjectGateRow[] | null>(null);
  // As they were read, sent with the Save so it cannot write over somebody else's.
  const [was, setWas] = useState<api.ProjectGate[]>([]);
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const read = (found: api.ProjectGateRow[]) => {
    setRows(found);
    setWas(plain(found));
  };
  useEffect(() => {
    if (project === null) {
      setProblem(t("settings.checks.noproject"));
      return;
    }
    api.projectGatesList(project).then(read, (e) => setProblem(describeError(e)));
  }, [project]);

  const edit = (next: api.ProjectGateRow[]) => {
    setRows(next);
    setChanged(true);
  };
  const save = async () => {
    if (rows === null || project === null) return;
    setProblem(null);
    setSaving(true);
    try {
      read(await api.projectGatesSave(project, was, plain(rows)));
      setChanged(false);
    } catch (e) {
      setProblem(describeError(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="tv flex min-w-0 flex-col">
      <Group label={t("settings.label.checks")} hint={t("settings.checks.hint")}>
        {/* What is drawn is what is being saved. */}
        <fieldset disabled={saving} className="contents">
          {rows?.map((row, at) => {
            const put = (over: Partial<api.ProjectGateRow>) =>
              edit(rows.map((other, i) => (i === at ? { ...other, ...over } : other)));
            const n = at + 1;
            return (
              <div
                key={at}
                data-testid={`check-${at}`}
                className="flex min-w-0 flex-col gap-2 rounded-lg border p-2"
              >
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2">
                  <TextField
                    label={`Check ${n}, name`}
                    value={row.name}
                    onChange={(name) => put({ name })}
                  />
                  <TextField
                    label={`Check ${n}, command`}
                    value={row.command}
                    spellCheck={false}
                    // About the command as it was saved, so not once it is being changed.
                    note={row.note ?? undefined}
                    onChange={(command) => put({ command, note: null })}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {at > 0 && (
                    <SettingsButton
                      variant="ghost"
                      size="inline"
                      label={`Run check ${n} earlier`}
                      onClick={() => edit([...rows.slice(0, at - 1), row, rows[at - 1]!, ...rows.slice(n)])}
                    >
                      Run earlier
                    </SettingsButton>
                  )}
                  <SettingsButton
                    variant="ghost"
                    size="inline"
                    label={`Remove check ${n}`}
                    onClick={() => edit(rows.filter((other) => other !== row))}
                  >
                    Remove
                  </SettingsButton>
                </div>
              </div>
            );
          })}
          {rows !== null && (
            <div className="flex flex-wrap items-center gap-2">
              <SettingsButton
                variant="ghost"
                size="band"
                testId="check-add"
                onClick={() => edit([...rows, { name: "", command: "", note: null }])}
              >
                Add check
              </SettingsButton>
              {changed && (
                <SettingsButton
                  variant="primary"
                  size="band"
                  testId="checks-save"
                  onClick={() => void save()}
                >
                  Save checks
                </SettingsButton>
              )}
            </div>
          )}
        </fieldset>
        {problem && (
          <div className="text-xs text-foreground" data-testid="checks-problem" role="alert">
            {problem}
          </div>
        )}
      </Group>
    </div>
  );
}
