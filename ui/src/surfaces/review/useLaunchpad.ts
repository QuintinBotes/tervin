import { useMemo } from "react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { useHostRead } from "./useHostRead";
import { usePresses } from "./usePresses";

/** Launchpad (spec 013 US5): what is open on the project's repository, and an issue made a Task. */
export function useLaunchpad() {
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  const list = useHostRead(useMemo(() => (project ? () => api.launchpadList(project) : null), [project]));
  const { busy, done, problem, act } = usePresses(list.again);
  const pad = list.value;
  const rows = (items: api.LaunchpadItem[], takes: boolean) => items.map((item) => ({
    key: item.url,
    title: `#${item.number} ${item.title}`,
    url: item.url,
    held: item.task_key && t("launchpad.held", { key: item.task_key }),
    take: takes && !item.task_key && project && pad?.repo ? {
      label: t("launchpad.takeOne", { n: item.number }),
      onPress: () => { void act(async () =>
        t("launchpad.took", { n: item.number, key: await api.launchpadTake(project, pad.repo!, item.number) })); },
    } : null,
  }));
  return {
    again: list.again,
    busy,
    done,
    problem: problem ?? list.problem ?? pad?.problem ?? null,
    sentence: !pad ? (list.problem ? null : t("launchpad.reading"))
      : pad.absent ?? (pad.problem ? null : t("launchpad.sentence", { repo: pad.repo ?? "" })),
    more: pad?.more ? t("launchpad.more", { n: Math.max(pad.issues.length, pad.pull_requests.length) }) : null,
    groups: pad?.repo && !pad.problem ? [
      { title: t("launchpad.issues"), rows: rows(pad.issues, true) },
      { title: t("launchpad.pulls"), rows: rows(pad.pull_requests, false) },
    ] : [],
  };
}
