/** Settings, Notifications: the notices already given, and the projects that are muted (#1011). */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import * as api from "../../lib/api";
import { useMasked } from "../../lib/cover";
import { folderName } from "../../lib/foldercolours";
import { muteProject, useNoticeMutes } from "../../lib/noticemutes";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { NOTE } from "./bodyparts";
import { Group, SettingRow } from "./controls";
import { clock } from "./useSettings";

const KINDS = {
  approval: "notices.kind.approval",
  password: "notices.kind.password",
  threadEnd: "notices.kind.threadEnd",
  longCommand: "notices.kind.longCommand",
  program: "notices.kind.program",
} as const;

async function open(id: number): Promise<void> {
  const s = useWorkspace.getState();
  try {
    const at = await api.noticeOpen(id);
    if (at.to === "pane") return;
    if (at.to === "thread" && (await s.revealThread(at.id, t("notices.past.back")))) {
      // As the palette's own row: a Role filter that leaves this Thread out would hide it.
      const { agentsRoleFilter, threads } = useWorkspace.getState();
      if (agentsRoleFilter && agentsRoleFilter.id !== threads[at.id]?.role?.id) s.setAgentsRoleFilter(null);
      return;
    }
    s.pushNotice(t(at.to === "nowhere" ? "notices.past.nowhere" : "notices.past.gone"));
  } catch (e) {
    s.pushNotice(describeError(e));
  }
}

export function PastNotices() {
  const masked = useMasked();
  const [past, setPast] = useState<api.PastNotice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wanted = useNoticeMutes((s) => s.past);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const read = () =>
      void api.noticesPast().then(
        (rows) => {
          setPast(rows);
          setError(null);
        },
        (e) => setError(describeError(e)),
      );
    read();
    const heard = api.on(api.NOTICE_LISTED_EVENT, read);
    return () => void heard.then((stop) => stop()).catch(() => {});
  }, [wanted]);
  const drawn = past !== null;
  useEffect(() => {
    if (!wanted || !drawn) return;
    useNoticeMutes.setState({ past: 0 });
    list.current?.focus({ preventScroll: true });
    list.current?.scrollIntoView?.({ block: "center" });
  }, [wanted, drawn]);

  return (
    <Group label={t("notices.past")} hint={t("notices.past.line")}>
      {error && <span className={NOTE}>{error}</span>}
      {past && (
        <div
          ref={list}
          tabIndex={-1}
          role="group"
          aria-label={t("notices.past")}
          data-testid="past-notices"
          className="flex max-h-80 flex-col divide-y overflow-y-auto"
        >
          {past.length === 0 && <span className={NOTE}>{t("notices.past.none")}</span>}
          {past.map((notice) => (
            <Button
              key={notice.id}
              variant="ghost"
              data-testid="past-notice"
              className="h-auto w-full flex-none flex-col items-start gap-0.5 px-2 py-2 text-left whitespace-normal"
              onClick={() => void open(notice.id)}
            >
              <span className="flex w-full flex-wrap justify-between gap-2">
                <span className="font-medium">{masked(notice.title)}</span>
                <span className={NOTE}>
                  {t(KINDS[notice.kind])}
                  {notice.muted && ` · ${t("notices.past.muted")}`} ·{" "}
                  <time dateTime={notice.at} title={notice.at}>
                    {clock(notice.at)}
                  </time>
                </span>
              </span>
              <span className={`${NOTE} break-words whitespace-pre-line`}>{masked(notice.body)}</span>
            </Button>
          ))}
        </div>
      )}
    </Group>
  );
}

export function MutedProjects() {
  const mutes = useNoticeMutes((s) => s.projects);
  if (!mutes) return null;
  return (
    <Group label={t("notices.mutes")} hint={t("notices.mutes.line")}>
      <div data-testid="muted-projects">
        {mutes.muted.length === 0 && <span className={NOTE}>{t("notices.mutes.none")}</span>}
        {mutes.muted.map((project) => (
          <SettingRow key={project} label={folderName(project)} why={project}>
            <Button
              variant="outline"
              size="sm"
              aria-label={t("notices.mutes.removeNamed", { project: folderName(project) })}
              onClick={() => void muteProject(project, false)}
            >
              {t("notices.mutes.remove")}
            </Button>
          </SettingRow>
        ))}
        {!mutes.openMuted && (
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void muteProject(mutes.open, true)}>
            {t("notices.mutes.add", { project: folderName(mutes.open) })}
          </Button>
        )}
      </div>
    </Group>
  );
}
