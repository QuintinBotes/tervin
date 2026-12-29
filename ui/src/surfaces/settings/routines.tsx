/**
 * Routines: at a time on the days chosen, launch the Tasks that are ready (spec 030, US2).
 *
 * The rows are the host's `routine_list`, read once on open; which agent may be launched, why
 * another may not, and what the newest date came to are all its sentences. A new routine is
 * saved switched off, and so is a change to one, so writing one down and letting it launch
 * agents are two presses. The host refuses a save that does both.
 *
 * Every save carries the project the list was read from, and the host refuses it in another.
 *
 * No delete: a routine is turned off, and what it launched keeps naming it.
 */

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Empty } from "@/design/tervin/Empty";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { ChoiceRow, Group, SettingsButton, SwitchRow, TextField } from "./controls";
import { ROUTINE_DAYS, routineLine } from "./useSettings";

const NEW: api.RoutineDraft = {
  name: "",
  at: "02:00",
  days: ["mon", "tue", "wed", "thu", "fri"],
  profileId: "",
  enabled: false,
};

export function RoutinesSection() {
  const [list, setList] = useState<api.RoutineList | null>(null);
  /** Why nothing is listed when it was never read: no evidence that there are none. */
  const [unread, setUnread] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [draft, setDraft] = useState(NEW);

  function read() {
    return api
      .routineList()
      .then((read) => {
        setList(read);
        setUnread(null);
      })
      .catch((e) => setUnread(describeError(e)));
  }

  useEffect(() => {
    void read();
  }, []);

  async function save(saved: api.RoutineDraft) {
    if (!list) return false;
    setProblem(null);
    let ok = true;
    try {
      await api.routineSave(list.project, saved);
    } catch (e) {
      setProblem(describeError(e));
      ok = false;
    }
    await read();
    return ok;
  }

  const agents = list?.agents ?? [];
  const launchable = agents.filter((agent) => agent.unmet === null);
  const profileId = draft.profileId || (launchable[0]?.id ?? "");
  const submit = () =>
    void save({ ...draft, profileId }).then((ok) => {
      if (ok) setDraft(NEW);
    });

  return (
    <div className="tv flex min-w-0 flex-col">
      <Group label={t("settings.label.routines")} hint={t("settings.routines.hint")}>
        {unread && (
          <div className="text-xs text-foreground" data-testid="routines-unread">
            {t("routines.unread", { problem: unread })}
          </div>
        )}
        {list?.routines.length === 0 && !unread && (
          <div data-testid="routines-empty">
            <Empty absent={t("routines.noRoutinesInThisProject")} route={{ kind: "control", label: t("routines.addRoutine"), onPress: submit }}>{t("routines.fillInTheFormBelow")}</Empty>
          </div>
        )}
        {list !== null && list.routines.length > 0 && (
          <div className="overflow-hidden rounded-lg border divide-y">
            {list.routines.map(({ id, name, schedule, enabled, unreadable, sub }) => (
              <div key={id} data-testid={`routine-${id}`} className="flex items-start gap-2 p-2">
                <Badge variant="outline">{t("routines.schedule")}</Badge>
                {schedule ? (
                  <>
                    <SwitchRow
                      on={enabled}
                      label={routineLine(name, schedule, agents)}
                      hint={sub}
                      onChange={(on) =>
                        void save({ id, name, at: schedule.at, days: schedule.days, profileId: schedule.profile_id, enabled: on })
                      }
                    />
                    <span className="ml-auto">
                      <SettingsButton
                        variant="ghost"
                        size="inline"
                        label={t("routines.change.named", { name })}
                        onClick={() =>
                          setDraft({ id, name, at: schedule.at, days: schedule.days, profileId: schedule.profile_id, enabled: false })
                        }
                      >
                        {t("routines.change")}
                      </SettingsButton>
                    </span>
                  </>
                ) : (
                  // No switch: turning it on would need a schedule this build can read.
                  <span className="text-xs">
                    {t("routines.unreadable", { name, why: unreadable ?? "" })} {sub}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
        {list !== null && (
          <div className="flex flex-col items-start gap-2 text-xs" data-testid="routine-form">
            <TextField label={t("routines.name")} value={draft.name} onChange={(name) => setDraft({ ...draft, name })} />
            <TextField label={t("routines.at")} value={draft.at} onChange={(at) => setDraft({ ...draft, at })} />
            <ToggleGroup
              multiple
              aria-label={t("routines.days")}
              value={draft.days}
              onValueChange={(days) =>
                setDraft({ ...draft, days: ROUTINE_DAYS.map((d) => d.id).filter((day) => days.includes(day)) })
              }
            >
              {ROUTINE_DAYS.map((day) => (
                <ToggleGroupItem key={day.id} value={day.id} size="sm">
                  {day.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {launchable.length > 0 && (
              <ChoiceRow
                label={t("routines.agent")}
                options={launchable.map((agent) => ({ id: agent.id, label: agent.name }))}
                value={profileId}
                onChange={(id) => setDraft({ ...draft, profileId: id })}
              />
            )}
            {agents.map((agent) =>
              agent.unmet === null ? null : (
                <div key={agent.id} className="text-muted-foreground" data-testid={`routine-unmet-${agent.id}`}>
                  {t("routines.unmet", { agent: agent.name, why: agent.unmet })}
                </div>
              ),
            )}
            {draft.id && <div className="text-muted-foreground">{t("routines.change.off")}</div>}
            <SettingsButton variant="ghost" size="band" testId="routine-save" onClick={submit}>
              {draft.id ? t("routines.saveChange") : t("routines.addRoutine")}
            </SettingsButton>
          </div>
        )}
        {problem && (
          <div className="text-xs text-foreground" data-testid="routines-problem">
            {problem}
          </div>
        )}
      </Group>
    </div>
  );
}
