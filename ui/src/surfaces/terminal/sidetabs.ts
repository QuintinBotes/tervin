/**
 * What a side tab says about the folder its focused pane is in (#974): the branch, the lines
 * changed and, only behind its own switch, the pull request.
 *
 * Read when the project's own status is read again (a command ended, the window got focus, the
 * project changed) and never on a timer. The host reads git only in the open project and in the
 * worktrees Tervin cut, so a tab elsewhere keeps the last answer it had and says it is old, or says
 * it was not read. A count nobody has is never drawn as 0.
 */

import { useEffect } from "react";
import { create } from "zustand";
import * as api from "../../lib/api";
import {
  describeError,
  tabDisplayTitle,
  tabFullTitle,
  useWorkspace,
  type Tab,
} from "../../lib/store";
import { listPanes } from "../../lib/panes";
import { t } from "../../lib/strings";
import { deckGroup } from "../../lib/threadstate";
import type { SideTabRow } from "../../design/tervin/SideTabFacts";
import { agentGlyph } from "./panefacts";
import { loadTabPulls, useTabPulls } from "./tabpulls";

type WorkspaceState = ReturnType<typeof useWorkspace.getState>;

/**
 * Past this many changed files the files are counted and not their lines. The host starts one
 * `git diff` for each file git does not track, and this is read again after every command.
 */
const LINES_COUNTED_TO = 100;

/** `UNTRACKED_DIFF_LIMIT` in commands.rs: at that many files the host may have left some out. */
const UNTRACKED_READ_TO = 200;

/** How old a pull request may be before the next event reads it again: a push is minutes apart. */
const PULL_AFTER_MS = 2 * 60_000;

interface Folder {
  repo: api.RepoStatus | null;
  /** Null where the lines were not counted, which is not the same as none. */
  lines: { added: number; removed: number } | null;
  readAt: number;
  /** Why the newest read failed, on an answer that is therefore old. */
  old: string | null;
}

interface Pull {
  answer: api.TabPullRequest | null;
  readAt: number;
  problem: string | null;
}

interface Facts {
  folders: Record<string, Folder | { unread: string }>;
  /** By repository and branch, since two folders on one branch have one pull request. */
  pulls: Record<string, Pull>;
}

export const useSideTabFacts = create<Facts>()(() => ({ folders: {}, pulls: {} }));

const pullKey = (at: { root: string | null; branch: string | null }) => `${at.root}\n${at.branch}`;

async function linesOf(repo: api.RepoStatus): Promise<Folder["lines"]> {
  if (repo.files.length === 0) return { added: 0, removed: 0 };
  if (repo.files.length > LINES_COUNTED_TO) return null;
  // A project opened below its repository's top may be asked about and the top may not.
  const project = useWorkspace.getState().environment?.project_root;
  const root = project?.startsWith(`${repo.root}/`) ? project : repo.root;
  const files = await api.gitDiff("working_tree", undefined, root).catch(() => null);
  if (!files || files.length >= UNTRACKED_READ_TO) return null;
  const added = files.reduce((n, f) => n + f.added_lines, 0);
  const removed = files.reduce((n, f) => n + f.removed_lines, 0);
  // Something changed and no line did: a picture, a mode or a name, which "+0" would deny.
  return added + removed > 0 ? { added, removed } : null;
}

/** What the strip draws now, which a read under way asks again before each folder and each request. */
let wanted: { folders: string[]; lines: boolean } = { folders: [], lines: false };

async function read(): Promise<void> {
  const counted = new Map<string, Promise<Folder["lines"]>>();
  for (const folder of [...wanted.folders]) {
    if (!wanted.folders.includes(folder)) continue;
    let next: Facts["folders"][string];
    try {
      const repo = (await api.gitStatus(folder)) ?? null;
      if (repo && wanted.lines && !counted.has(repo.root)) counted.set(repo.root, linesOf(repo));
      const lines = repo && (await counted.get(repo.root));
      next = { repo, lines: lines ?? null, readAt: Date.now(), old: null };
    } catch (e) {
      const last = useSideTabFacts.getState().folders[folder];
      next = last && !("unread" in last) ? { ...last, old: describeError(e) } : { unread: describeError(e) };
    }
    const allowed = () => useTabPulls.getState().on && wanted.folders.includes(folder);
    if (!wanted.folders.includes(folder)) continue;
    useSideTabFacts.setState((s) => ({ folders: { ...s.folders, [folder]: next } }));
    if (!allowed() || "unread" in next || next.old || !next.repo?.branch) continue;
    const key = pullKey(next.repo);
    const last = useSideTabFacts.getState().pulls[key];
    if (last && Date.now() - last.readAt < PULL_AFTER_MS) continue;
    const pull = await api
      .tabPullRequest(folder)
      .then((answer): Pull => ({ answer, readAt: Date.now(), problem: null }))
      .catch((e): Pull => {
        // Another window switched it off, so this one's copy is the old one.
        if (e?.code === "switched_off") useTabPulls.setState({ on: false });
        return { answer: last?.answer ?? null, readAt: Date.now(), problem: describeError(e) };
      });
    // The folder may be another checkout or on another branch by now, and the answer says which.
    if (!allowed() || (pull.answer && pullKey(pull.answer) !== key)) continue;
    useSideTabFacts.setState((s) => ({ pulls: { ...s.pulls, [key]: pull } }));
  }
}

/** Asked again while it reads, it reads once more: a burst of commands is one read more, not ten. */
let again = false;
let busy = false;

async function ask(): Promise<void> {
  again = true;
  if (busy) return;
  busy = true;
  try {
    while (again) {
      again = false;
      await read();
    }
  } finally {
    busy = false;
  }
}

/** Let go of what no tab is in any more; a pull request stays until it would be asked for again. */
function prune(folders: string[]): void {
  useSideTabFacts.setState((s) => {
    const kept = Object.fromEntries(Object.entries(s.folders).filter(([folder]) => folders.includes(folder)));
    const keys = Object.values(kept).flatMap((f) => ("unread" in f || !f.repo ? [] : [pullKey(f.repo)]));
    return {
      folders: kept,
      pulls: Object.fromEntries(
        Object.entries(s.pulls).filter(([key, p]) => keys.includes(key) || Date.now() - p.readAt < PULL_AFTER_MS),
      ),
    };
  });
}

/** The folder a tab's facts are of, or null for a tab whose folder is another machine's. */
function folderOfTab(tab: Tab, s: Pick<WorkspaceState, "panes">): string | null {
  const pane = s.panes[tab.activePaneId ?? ""];
  return pane && !pane.remote && pane.cwd.startsWith("/") ? pane.cwd : null;
}

/** Keep the folders of the open tabs read, while the tabs stand at the side. */
export function useSideTabReads(on: boolean): void {
  const folders = useWorkspace((s) =>
    on ? [...new Set(s.tabs.flatMap((tab) => folderOfTab(tab, s) ?? []))].sort().join("\n") : "",
  );
  const lines = useWorkspace((s) => s.appearance.sideTabChanges);
  const branch = useWorkspace((s) => s.appearance.sideTabBranch);
  const pulls = useTabPulls((s) => s.on);
  // Counted by `refreshGit`, which is the event this follows.
  const reads = useWorkspace((s) => s.gitReads);
  useEffect(() => {
    if (on) void loadTabPulls();
  }, [on]);
  useEffect(() => {
    // Switched off, nothing is kept to be drawn later as if it had been asked for.
    if (!pulls) useSideTabFacts.setState({ pulls: {} });
  }, [pulls]);
  useEffect(() => {
    wanted = { folders: folders && (lines || branch || pulls) ? folders.split("\n") : [], lines };
    prune(wanted.folders);
    if (wanted.folders.length > 0) void ask();
  }, [folders, lines, branch, pulls, reads]);
}

const URGENCY = ["waiting", "working", "failed", "done", "idle"] as const;

/** The agent in a tab, the one that most wants looking at where there are several. */
function agentOf(tab: Tab, s: WorkspaceState): SideTabRow["agent"] {
  const panes = tab.root ? listPanes(tab.root) : [];
  const [first, ...rest] = Object.values(s.threads)
    .filter(
      (thread) =>
        panes.some((id) => s.panes[id]?.threadId === thread.id) ||
        (thread.windowPaneId != null && panes.includes(thread.windowPaneId)),
    )
    .sort((a, b) => URGENCY.indexOf(deckGroup(a.state)) - URGENCY.indexOf(deckGroup(b.state)));
  return first
    ? { name: first.runtimeId, state: agentGlyph(first, s.pendingApprovals), more: rest.length }
    : null;
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Everything drawn under one side tab's name, each field null where it is hidden or has nothing. */
export function sideTabRow(tab: Tab, s: WorkspaceState, facts: Facts): SideTabRow {
  const show = s.appearance;
  const pane = s.panes[tab.activePaneId ?? ""];
  const folder = folderOfTab(tab, s);
  const read = folder ? facts.folders[folder] : undefined;
  const known = read && !("unread" in read) ? read : null;
  const repo = known?.repo ?? null;
  const when = known
    ? known.old
      ? t("sideTab.old.why", { time: clock(known.readAt), reason: known.old })
      : t("sideTab.readAt", { time: clock(known.readAt) })
    : null;
  const pull = useTabPulls.getState().on && repo?.branch ? facts.pulls[pullKey(repo)] : undefined;

  return {
    folder:
      show.sideTabFolder && pane?.cwd
        ? { name: pane.cwd.split("/").filter(Boolean).pop() ?? pane.cwd, title: pane.cwd }
        : null,
    // Said for either field, or a tab with the branch hidden would look like one with no changes.
    branch:
      read && "unread" in read && (show.sideTabBranch || show.sideTabChanges)
        ? { name: t("sideTab.unread"), old: false, title: read.unread }
        : show.sideTabBranch && repo
          ? {
              name: repo.detached ? t("sideTab.detached") : (repo.branch ?? t("sideTab.noBranch")),
              old: known!.old !== null,
              title: when!,
            }
          : null,
    changes:
      show.sideTabChanges && repo
        ? {
            added: known!.lines?.added ?? null,
            removed: known!.lines?.removed ?? null,
            files: repo.files.length,
            old: known!.old !== null,
            title: known!.lines ? when! : `${t("sideTab.linesNotCounted")} ${when}`,
          }
        : null,
    pull: pull
      ? pull.answer?.pull_request
        ? {
            number: pull.answer.pull_request.number,
            state: pull.answer.pull_request.draft && pull.answer.pull_request.state === "open"
              ? "draft"
              : pull.answer.pull_request.state,
            // Old too where the branch is: it may no longer be the one this tab is on.
            old: pull.problem !== null || known!.old !== null,
            title: pull.problem
              ? t("sideTab.pull.old", { reason: pull.problem })
              : known!.old !== null
                ? when!
                : t("sideTab.readAt", { time: clock(pull.readAt) }),
          }
        : pull.problem
          ? { number: null, state: "unread", old: false, title: pull.problem }
          : null
      : null,
    agent: show.sideTabAgent ? agentOf(tab, s) : null,
  };
}

/** Whether every word typed is somewhere in what the tab is called or says. */
export function tabMatches(tab: Tab, row: SideTabRow, s: WorkspaceState, query: string): boolean {
  const said = [
    tabDisplayTitle(tab, s.panes),
    tabFullTitle(tab, s.panes),
    tab.group,
    row.folder?.title,
    row.branch?.name,
    row.pull?.number != null ? `#${row.pull.number} ${t(`sideTab.pull.${row.pull.state}`)}` : null,
    row.agent?.name,
    typeof row.agent?.state === "string" ? t(`glyph.${row.agent.state}`) : null,
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => said.includes(word));
}
