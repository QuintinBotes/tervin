import { useMemo, useState } from "react";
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
  const [voice, setVoice] = useState<{ project: string; queue: api.VoiceQueue } | null>(null);
  // Its own presses: asking GitHub about every pull request can take a minute, and a refusal
  // means nothing about the lists above.
  const asked = usePresses(() => {});
  const queue = voice?.project === project ? voice?.queue ?? null : null;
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
    voice: !project ? null : {
      sentence: t("launchpad.voice.sentence"),
      problem: asked.problem,
      ask: { label: asked.busy ? t("launchpad.voice.asking") : t("launchpad.voice"), disabled: asked.busy,
        onPress: () => { void asked.act(async () => {
          setVoice(null);
          setVoice({ project, queue: await api.reviewVoiceQueue(project) });
          return "";
        }); } },
      answer: queue && {
        title: t("launchpad.voice.title"),
        none: queue.entries.length === 0 ? t("launchpad.voice.none") : null,
        rows: queue.entries.map((entry) => ({
          key: `${entry.repository}#${entry.pull}`,
          title: `${entry.repository}#${entry.pull} @${entry.author}`,
          word: entry.rule ? `${entry.word} (${entry.rule})` : entry.word,
        })),
        more: [t("launchpad.voice.more", { reached: queue.not_reached, outside: queue.outside_allowlist }),
          ...(queue.truncated ? [t("launchpad.voice.cut")] : [])].join(" "),
      },
    },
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
