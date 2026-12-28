import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../../lib/api";
import { isChangeSetCopy } from "./changesets";
import { lastTests, testsLine } from "./testsline";
import { describeError, errorCode, useWorkspace, type ThreadView } from "../../lib/store";
import { t } from "../../lib/strings";
import { useComments, type Carried, type CommentTarget } from "./useComments";
import { short } from "./usePullRequest";
import { useVerdict, type Drawn } from "./useVerdict";
import { useCheck } from "./useCheck";
import { useFindings } from "./useFindings";
import { named, openedTo, unsavedIn, type Run } from "./lineedit";
import type { EmptyProps } from "../../design/tervin/Empty";

// Six paths cover an ordinary visit; git worktree list remains the route to the rest.
const LISTED_LEFTOVERS = 6;
// The design's own number: the open file and three more, the rest one press away.
const LISTED_FILES = 3;
// shortcut: a test run older than an agent's last 50 commands is not found and the line is
// absent; a host filter for "Blocks with a test summary" would remove the bound.
/** The project tree's key among the change sets; a kept worktree's is its path. */
const PROJECT = "";
const ALL = "\u0000all";

/**
 * One tree's uncommitted work, read twice.
 *
 * `whole` is everything uncommitted against HEAD, which is what a change set lists and
 * counts. `pending` is what the index does not hold yet, which is what Accept stages and
 * Reject discards. A file in `whole` and absent from `pending` is wholly staged, and that,
 * not anything Review remembers, is what "Accepted" means.
 */
interface Tree {
  whole: api.FileDiff[];
  pending: api.FileDiff[];
}

/** A Task, the checkout it holds and the branch its pull request is for: any of them can be another
 * by the time a read answers. */
const heldBy = (task: api.Task, base: string | null) =>
  [task.id, task.worktree ?? "", task.branch ?? "", base ?? ""].join("\u0000");

/** Whether what was read is of the checkout the Task was listed with. */
const ofListed = (shown: api.Shown, task: api.Task) => shown.kind === "checkout"
  ? shown.path === task.worktree && shown.branch === task.branch : task.worktree === null;

export interface ApplyReport {
  /** "N of M files applied.", for an action on a whole change set. */
  text: string | null;
  /** Each file that did not apply, by name, with git's or Tervin's reason. */
  failures: string[];
}

export function lineCounts(files: api.FileDiff[]): string {
  const added = files.reduce((n, file) => n + file.added_lines, 0);
  const removed = files.reduce((n, file) => n + file.removed_lines, 0);
  return `+${added} −${removed}`;
}

/**
 * Why Accept and Reject are not offered on a file, or null where they are.
 *
 * `git_apply_hunks` re-reads the file's tracked diff, so a file git does not track has
 * nothing for it to apply, and a binary or conflicted one has no patch it can build.
 */
function cannotApply(file: api.FileDiff): string | null {
  if (file.kind === "untracked") return t("review.cannot.untracked");
  if (file.binary) return t("review.cannot.binary");
  if (file.kind === "unmerged") return t("review.cannot.unmerged");
  return null;
}

function changedBy(attribution: api.PathAttribution[] | null, path: string): string | null {
  if (attribution === null) return null;
  const claim = attribution.find((a) => a.path === path);
  return claim
    ? t("review.changedBy", { who: claim.author.runtime_name })
    : t("review.changedBy.none");
}

function attributionLines(claim: api.PathAttribution | undefined) {
  if (!claim) return {
    author: "No agent reported changing this file. Edits in an agent's own copy of the repo, or from a shell command, leave no record here. Tervin does not guess an author.",
    overlap: null,
    limit: null,
  };
  return {
    author: `${t("review.scopeWord.uncommitted")}. Authored by ${claim.author.runtime_name} in thread ${claim.author.thread_id.slice(-4)}.`,
    overlap: claim.also.length > 0
      ? claim.also.map((other) => `Also changed by ${other.runtime_name} in thread ${other.thread_id.slice(-4)}.`).join(" ") + " " + t("review.attribution.noMerge")
      : null,
    limit: claim.also.length > 0
      ? t("review.attribution.fileLevel.overlap")
      : t("review.attribution.fileLevel"),
  };
}


/** The blob a drawn diff ends at, or null where it ends at no file: what an edit is held to (#988). */
function endsAt(file: api.FileDiff): string | null {
  const id = file.raw_header.map((line) => /^index [0-9a-f]+\.\.([0-9a-f]{40,64})\b/.exec(line)?.[1]).find(Boolean);
  return id && !/^0+$/.test(id) ? id : null;
}

/** Review's visit state, store selectors, reads, mutations and all derived words. */
export function useChanges() {
  const selected = useWorkspace((s) => s.reviewFile);
  const setReviewFile = useWorkspace((s) => s.setReviewFile);
  const showReview = useWorkspace((s) => s.showReview);
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  const switches = useWorkspace((s) => s.projectSwitches);
  const threads = useWorkspace((s) => s.threads);
  const profiles = useWorkspace((s) => s.agents?.profiles);
  const paneCwd = useWorkspace((s) => {
    const paneId = s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId;
    return paneId ? s.panes[paneId]?.cwd ?? null : null;
  });
  const [chosen, setChosen] = useState(PROJECT);
  const [worktrees, setWorktrees] = useState<api.KeptWorktree[] | null>(null);
  const [trees, setTrees] = useState<Record<string, Tree>>({});
  /** Why a copy's change could not be read, by its path, as of the last read. */
  const [unread, setUnread] = useState<Record<string, string>>({});
  /** What Approve would merge of the chosen Task's work, or why that could not be read. */
  const [change, setChange] = useState<{ of: string; change: api.TaskChange | null; why: string } | null>(null);
  const [attribution, setAttribution] = useState<api.PathAttribution[] | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  /** The Task whose partner sheet is open (spec 026 US5). */
  const [partnerFor, setPartnerFor] = useState<string | null>(null);
  const [report, setReport] = useState<ApplyReport | null>(null);
  const [allFiles, setAllFiles] = useState(false);
  /** The line being edited, of the file as it was drawn: any other drawing closes it. */
  const [editing, setEditing] = useState<(Run & { of: string }) | null>(null);
  const [testBlock, setTestBlock] = useState<api.BlockSummary | null>(null);
  // A later read owns the surface. Late responses cannot restore a previous checkout.
  const request = useRef(0);
  const applyingNow = useRef(false);

  const here = `${switches}\u0000${project ?? ""}`;
  const [drawnAt, setDrawnAt] = useState(here);
  if (drawnAt !== here) {
    setDrawnAt(here);
    setChosen(PROJECT);
    setWorktrees(null);
    setTrees({});
    setUnread({});
    setChange(null);
    setAttribution(null);
    setConfirming(null);
    setReport(null);
    setError(null);
    setLoading(true);
  }
  const sameProject = useCallback(() => {
    const now = useWorkspace.getState();
    return now.projectSwitches === switches && (now.environment?.project_root ?? null) === project;
  }, [project, switches]);

  function select(key: string) {
    if (!sameProject()) return;
    setChosen(key);
    setReviewFile(null);
    setConfirming(null);
    setReport(null);
    setAllFiles(false);
  }

  const carry = useRef<((worktree: string | null, taskId: string) => Carried | null) | null>(null);
  // Nobody approves a checkout Review has not read (#851), and a read under way replaces the last.
  const drawn = (task: api.Task, base: string | null): Drawn => {
    if (loading || change?.of !== heldBy(task, base)) return { why: t("verdict.approve.reading") };
    const why = change.change ? task.worktree && !trees[task.worktree] ? unread[task.worktree] ?? "" : null : change.why;
    if (change.change && !ofListed(change.change.shown, task)) return { why: t("verdict.approve.elsewhere") };
    return why === null ? { shown: change.change!.shown } : { why: t("verdict.approve.unread", { why }) };
  };
  const verdict = useVerdict(select, () => carry.current, drawn);
  // A pending Task's checkout stays reviewable after its Thread has stopped. The
  // relation was supplied by gate_list, so a branch name never grants ownership.
  const taskTree = verdict.chosen?.task.worktree ?? null;
  const taskId = verdict.chosen?.task.id ?? null;
  const taskBase = verdict.base;
  const taskHeld = verdict.chosen ? heldBy(verdict.chosen.task, taskBase) : null;
  const listed = (worktrees ?? []).filter((w) => w.in_use || w.path === taskTree);
  const readable = taskTree && !listed.some((tree) => tree.path === taskTree)
    ? [...listed, { path: taskTree, branch: verdict.chosen!.task.branch ?? verdict.chosen!.task.key,
      in_use: false, uncommitted: null }]
    : listed;
  const leftovers = (worktrees ?? []).filter((w) => !w.in_use && w.path !== taskTree);

  const load = useCallback(async () => {
    const generation = ++request.current;
    const current = () => generation === request.current && sameProject();
    setLoading(true);
    setError(null);
    let kept: api.KeptWorktree[] | null = null;
    try {
      kept = await api.threadWorktrees();
    } catch (e) {
      if (!current()) return;
      pushNotice(describeError(e));
    }
    if (!current()) return;
    // Before the uncommitted diffs: what changes between the two is then newer than what an
    // Approve names, and the host refuses it. The other way round it would be merged unseen.
    const asked = taskId === null || taskHeld === null ? null : await api.taskChange(taskId, taskBase ?? undefined).then(
      (found) => ({ of: taskHeld, change: found, why: "" }),
      (e: unknown) => ({ of: taskHeld, change: null, why: describeError(e) }),
    );
    if (!current()) return;
    // A copy git has just reported clean is not read again; one it could not ask about is.
    const roots = [PROJECT, ...(kept ?? []).filter(isChangeSetCopy).map((w) => w.path)];
    if (taskTree && !roots.includes(taskTree)) roots.push(taskTree);
    const read = await Promise.all(roots.map(async (key) => {
      const root = key || undefined;
      try {
        const [whole, pending] = await Promise.all([
          api.gitDiff("working_tree", undefined, root),
          api.gitDiff("unstaged", undefined, root),
        ]);
        return { key, tree: { whole, pending } as Tree, failure: null };
      } catch (e) {
        return { key, tree: null, failure: describeError(e) };
      }
    }));
    if (!current()) return;
    const next: Record<string, Tree> = {};
    const failed: Record<string, string> = {};
    for (const { key, tree, failure } of read) {
      if (tree) next[key] = tree;
      else if (failure) {
        failed[key] = failure;
        if (key === PROJECT) setError(failure);
        pushNotice(failure);
      }
    }
    // A file asked for by name (the inspector's changed-file footer) can be past the
    // untracked-file bound of a whole-tree read; it is fetched by name before Review
    // settles for showing another.
    const wanted = useWorkspace.getState().reviewFile;
    const home = next[PROJECT];
    if (wanted && home && !Object.values(next).some((tree) => tree.whole.some((d) => d.path === wanted))) {
      try {
        const [whole, pending] = await Promise.all([
          api.gitDiff("working_tree", wanted), api.gitDiff("unstaged", wanted),
        ]);
        if (!current()) return;
        if (whole.length > 0) next[PROJECT] = { whole: [...home.whole, ...whole], pending: [...home.pending, ...pending] };
        else if (useWorkspace.getState().reviewFile === wanted) {
          pushNotice(t("review.notice.noChangeInScope", { path: wanted }));
        }
      } catch (e) {
        if (!current()) return;
        pushNotice(describeError(e));
      }
    }
    setWorktrees(kept);
    setTrees(next);
    setUnread(failed);
    setChange(asked);
    setLoading(false);
    setLoadedAt((n) => n + 1);
    // A switch starts before the environment read answers; both identities matter.
  }, [taskTree, taskId, taskBase, taskHeld, pushNotice, sameProject]);

  useEffect(() => {
    void load();
    // Bumped as an assignment rather than `request.current++`: the two are the same
    // number, but this is also the read `load` uses to notice a call is stale, and
    // spelling it as a plain increment inside a cleanup reads, to the exhaustive-deps
    // rule, like a ref about to be read after React has already cleared it.
    return () => { request.current = request.current + 1; };
  }, [load]);

  const gone = chosen !== PROJECT && worktrees !== null && !readable.some((w) => w.path === chosen);
  useEffect(() => {
    if (!gone) return;
    setChosen(PROJECT);
    setReviewFile(null);
    pushNotice(t("review.notice.worktreeGone"));
  }, [gone, pushNotice, setReviewFile]);

  /** Trees with something uncommitted, and the one a Task's verdict chose even if empty. */
  const keys = [PROJECT, ...readable.map((w) => w.path)].filter((key) =>
    trees[key] !== undefined && (trees[key].whole.length > 0 || (key !== PROJECT && key === chosen)));
  const selectedKey = keys.includes(chosen) ? chosen : keys[0] ?? null;
  const root = selectedKey || undefined;

  function nameOf(key: string) {
    if (key === PROJECT) {
      return { title: t("review.checkout.project"), agent: null, where: project, threadId: null };
    }
    const tree = readable.find((w) => w.path === key);
    const task = verdict.rows.find((row) => row.task.worktree === key)?.task;
    const thread: ThreadView | undefined = Object.values(threads).find((view) =>
      view.placement?.kind === "isolated" && view.placement.worktree.path === key)
      ?? (task?.thread_id ? threads[task.thread_id] : undefined);
    return {
      title: task?.title ?? (thread?.title || tree?.branch || key),
      agent: thread ? profiles?.find((p) => p.id === thread.profileId)?.name ?? thread.runtimeId : null,
      where: tree?.branch ?? null,
      threadId: thread?.id ?? task?.thread_id ?? null,
    };
  }

  const name = selectedKey === null ? null : nameOf(selectedKey);
  // A review is about a Task: the one whose copy is open, or the one the verdict chose.
  const partnerTask = (selectedKey ? verdict.rows.find((row) => row.task.worktree === selectedKey)?.task : null)
    ?? verdict.chosen?.task ?? null;
  const threadId = name?.threadId ?? null;

  useEffect(() => {
    setAttribution(null);
    if (loadedAt === 0 || selectedKey === null) return;
    let live = true;
    api.reviewAttribution(selectedKey || undefined).then(
      (claims) => { if (live && sameProject()) setAttribution(claims); },
      // A failed read must not read as "no agent changed this": it claims nothing.
      (e: unknown) => { if (live && sameProject()) pushNotice(describeError(e)); },
    );
    return () => { live = false; };
  }, [selectedKey, loadedAt, sameProject, pushNotice]);

  useEffect(() => {
    setTestBlock(null);
    if (loadedAt === 0 || threadId === null) return;
    let live = true;
    lastTests(threadId).then(
      (block) => { if (live) setTestBlock(block); },
      (e: unknown) => { if (live && sameProject()) pushNotice(describeError(e)); },
    );
    return () => { live = false; };
  }, [threadId, loadedAt, sameProject, pushNotice]);

  /** What Review would draw for `path` in the change set `key` now: the shape a comment is held to. */
  const hunksOf = (key: string, path: string) => {
    const held = trees[key];
    const match = (d: api.FileDiff) => d.path === path || d.old_path === path;
    const whole = held?.whole.find(match);
    const pending = held?.pending.find(match);
    return whole ? (pending && pending.kind !== "unmerged" ? pending : whole).hunks : null;
  };
  const thread = threadId ? threads[threadId] : undefined;
  const target: CommentTarget = selectedKey === PROJECT
    ? { unavailable: "This is your project directory, not a copy of the repo an agent was handed, so no Thread wrote it to send to." }
    : !threadId ? { unavailable: "No Thread is recorded for this change set, so there is nothing to send to." }
    : !thread ? { unavailable: "The Thread that wrote this change set is not running in this window." }
    : thread.paneId ? { unavailable: "Tervin observes this Thread in a pane and cannot send to it." }
    : { threadId, name: name?.agent ?? thread.title };
  const comments = useComments({ here, tree: selectedKey, hunksOf, target });
  const findings = useFindings({ here, tree: selectedKey, filesOf: (key) => trees[key]?.whole ?? null,
    propose: comments.propose });

  const tree = selectedKey === null ? undefined : trees[selectedKey];
  const files = tree?.whole ?? [];
  const check = useCheck({ tree: selectedKey, files, checked: findings.checked, tools: findings.tools,
    task: selectedKey ? verdict.rows.find((row) => row.task.worktree === selectedKey)?.task.id ?? null : null });
  const paths = useMemo(() => tree?.whole.map((file) => file.path) ?? [], [tree]);
  const pendingOf = (path: string) => tree?.pending.find((d) => d.path === path) ?? null;
  // A file drawn as binary has no hunk on screen, whatever its unstaged part is (#589).
  const outside = selectedKey !== null && selectedKey === taskTree && change?.of === taskHeld && change?.change?.outside;
  const cannot = (whole: api.FileDiff, pending: api.FileDiff) =>
    outside ? t("review.cannot.outside") : cannotApply(pending) ?? (whole.binary ? t("review.cannot.binary") : null);
  const actionable = files.flatMap((d) => {
    const pending = pendingOf(d.path);
    return pending && cannot(d, pending) === null ? [pending] : [];
  });
  const open = files.find((d) => d.path === selected) ?? files[0];
  const openPending = open ? pendingOf(open.path) : null;
  const openCannot = open && openPending ? cannot(open, openPending) : null;

  // What Proofmesh says of what the open file's change deletes (#344), asked once per read of
  // the tree and kept by what it was asked about, so one file's answer is never drawn on another.
  const [deletions, setDeletions] = useState<{ key: string; checked: api.DeletionCheck } | null>(null);
  const openPath = open && open.removed_lines > 0 ? open.path : null;
  // The diff drawn is the unstaged one while the file has hunks to accept, so lines match it.
  const deletionMode: api.DiffMode = openPending && openPending.kind !== "unmerged" ? "unstaged" : "working_tree";
  const deletionKey = openPath === null ? null : `${selectedKey ?? ""}\u0000${openPath}\u0000${deletionMode}\u0000${loadedAt}`;
  useEffect(() => {
    if (deletionKey === null || openPath === null) return;
    let current = true;
    api.reviewDeletions(openPath, deletionMode, root).then(
      (checked) => current && setDeletions({ key: deletionKey, checked }),
      // No answer is drawn as none was asked for: the diff is whole without it.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [deletionKey, openPath, deletionMode, root]);

  /**
   * Accept or reject hunks, one `git_apply_hunks` call per file, naming every file that failed.
   *
   * Each hunk goes by its digest, which the host compares with a fresh read of the file: a
   * file an agent changed since Review drew it is refused there and nothing of it applied
   * (#156). `hunks` defaults to every hunk drawn for the file.
   */
  async function apply(targets: { file: api.FileDiff; hunks?: api.Hunk[] }[], accept: boolean, wholeSet: boolean) {
    if (applyingNow.current || loading || !sameProject() || selectedKey === null) return;
    applyingNow.current = true;
    setApplying(true);
    setConfirming(null);
    setReport(null);
    const generation = request.current;
    const failures: string[] = [];
    for (const { file, hunks = file.hunks } of targets) {
      try {
        // Accept stages: forward, into the index. Reject reverses the working tree only.
        await api.gitApplyHunks(file.path, "unstaged", hunks.map((h) => h.digest), !accept, accept, root);
      } catch (e) {
        const changed = errorCode(e) === "diff_changed" || errorCode(e) === "no_diff";
        failures.push(t("review.failed", { path: file.path, reason: changed ? t("review.changedSince") : describeError(e) }));
      }
    }
    applyingNow.current = false;
    setApplying(false);
    if (generation !== request.current || !sameProject()) return;
    setReport(wholeSet
      ? { text: t("review.applied", { done: targets.length - failures.length, n: targets.length }), failures }
      : failures.length > 0 ? { text: null, failures } : null);
    await load();
  }

  const drawnFile = openPending && openPending.kind !== "unmerged" ? openPending : open;
  const blob = drawnFile && !outside && !drawnFile.binary && !open?.binary && open?.kind !== "unmerged" ? endsAt(drawnFile) : null;
  const drawnAs = `${selectedKey ?? ""}\u0000${drawnFile?.path ?? ""}\u0000${blob ?? ""}`;

  // Only while one hunk still draws all of it: an Accept can draw the same file with others.
  const openRun = editing?.of === drawnAs && drawnFile?.hunks.some((hunk) => [editing.first, editing.last]
    .every((n) => hunk.lines.some((line) => line.new_lineno === n))) ? editing : null;

  /** What was typed for lines of this file that are not drawn as they were any more. */
  const keptRun = !openRun && editing?.of.startsWith(`${selectedKey ?? ""}\u0000${drawnFile?.path ?? ""}\u0000`) ? editing : null;

  async function saveLines(run: Run, lines: string[]) {
    if (applyingNow.current || loading || !sameProject() || !drawnFile || blob === null || project === null) return;
    applyingNow.current = true;
    setApplying(true);
    setReport(null);
    const generation = request.current;
    let failed: string | null = null;
    try {
      if (unsavedIn(root ?? project, drawnFile.path)) {
        throw new Error("The file panel holds an edit of this file that is not saved. Save it or discard it there first.");
      }
      await api.gitEditLines(drawnFile.path, blob, run.first, run.last - run.first + 1, lines, project, root);
    } catch (e) {
      failed = describeError(e);
    }
    applyingNow.current = false;
    setApplying(false);
    if (generation !== request.current || !sameProject()) return;
    if (failed !== null) {
      // The box stays with what was typed in it: reading again would close it.
      setReport({ text: null, failures: [`${named(run)} of ${drawnFile.path} ${run.first === run.last ? "was" : "were"} not saved. ${failed}`] });
      return;
    }
    setEditing(null);
    await load();
  }

  const busy = applying || loading;
  const tests = testsLine(testBlock);
  const others = files.filter((d) => d !== open);
  const shown = allFiles ? others : others.slice(0, LISTED_FILES);
  // The project's failure is not drawn over a Task's change that was read: it is a notice then.
  const empty: EmptyProps | null = error && (chosen === PROJECT || !trees[chosen]) ? {
    absent: "The diff could not be read.", children: error,
    route: { kind: "control", label: "Try again", onPress: () => void load() },
  } : loading && keys.length === 0 ? {
    absent: "Reading changes.",
    route: { kind: "path", path: project ?? "Your project directory", because: "the diff has not answered yet" },
  } : keys.length === 0 ? {
    absent: "No uncommitted changes in your project directory.",
    children: t("review.empty.project"),
    route: { kind: "path", path: "Your project directory", because: "editing files fills this list; Tervin never commits on your behalf" },
  } : null;

  // Send back carries only the comments of the tray on screen, and says how many beside it.
  const trayShown = !verdict.candidate && !empty && name !== null && tree !== undefined;
  const sendBack = (worktree: string | null, taskId: string) =>
    trayShown && worktree === selectedKey ? comments.sendBack(worktree, taskId) : null;
  useEffect(() => { carry.current = sendBack; });
  const chosenTask = verdict.chosen?.task ?? null;
  const carried = chosenTask ? sendBack(chosenTask.worktree, chosenTask.id) : null;
  const facts = carried ? [...verdict.facts, `Send back carries ${carried.count} ${carried.count === 1 ? "comment" : "comments"} from the tray below with the note, each with its hunk.`]
    : verdict.facts;

  const read = chosenTask && change?.of === heldBy(chosenTask, taskBase) ? change.change : null;
  const committed = read?.shown.kind === "checkout" && !verdict.candidate ? {
    key: `${chosenTask!.id}\u0000${read.shown.head}`, files: read.files, problem: null,
    range: `${short(read.shown.base)}..${short(read.shown.head)}`, again: () => void load(),
  } : null;

  return {
    verdict: { ...verdict, facts }, empty, busy, committed,
    check,
    onPartner: partnerTask ? () => setPartnerFor(partnerTask.id) : null,
    partner: partnerFor ? { taskId: partnerFor, close: () => setPartnerFor(null) } : null,
    paths,
    /** The checkout on screen, "" for the project: a clean one still has commits to check. */
    root: selectedKey ?? PROJECT,
    loadedAt,
    count: t("review.count", { n: keys.length }),
    refreshLabel: loading ? t("review.refresh.busy") : t("review.refresh"),
    // One Refresh for the diff and the verdicts: the verdict bar's own is drawn only while
    // a Task waits, so this is the route back to it when none does.
    onRefresh: () => { void load(); verdict.reread(); void verdict.pullRequest?.read(); },
    leftovers: leftovers.length > 0 ? {
      text: `${leftovers.length} ${leftovers.length === 1 ? "copy" : "copies"} of the repo from an earlier session ${leftovers.length === 1 ? "is" : "are"} still on disk, and Tervin does not read ${leftovers.length === 1 ? "it" : "them"} here. Remove one with git worktree remove.`,
      rows: leftovers.slice(0, LISTED_LEFTOVERS).map((w) => ({ path: w.path, text: `${w.branch}${w.uncommitted === null ? "" : ` · ${w.uncommitted} changed`} · ${w.path}` })),
      rest: leftovers.length > LISTED_LEFTOVERS ? `${leftovers.length - LISTED_LEFTOVERS} more; git worktree list prints all of them.` : null,
    } : null,
    paneElsewhere: paneCwd && project && paneCwd !== project && !paneCwd.startsWith(`${project}/`)
      ? `Showing ${project}, the open project. The focused pane is at ${paneCwd}, outside it. Open that as a project to review it.` : null,
    sets: keys.map((key) => {
      const set = nameOf(key);
      const whole = trees[key]!.whole;
      return {
        key, title: set.title, selected: key === selectedKey && !verdict.candidate,
        meta: [set.agent, t("review.files", { n: whole.length }), lineCounts(whole)].filter(Boolean).join(" · "),
        // A verdict is about one Task's tree; choosing another tree lets go of that Task. Its own
        // does too while Orbit's candidate is drawn in its place, or no press would show it.
        onSelect: () => { if (key !== taskTree || verdict.candidate) verdict.clearSelection(); select(key); },
      };
    }),
    detail: name && tree ? {
      title: name.title,
      meta: [name.agent, name.where, t("review.filesChanged", { n: files.length }), lineCounts(files)].filter(Boolean).join(" · "),
      line: selectedKey === PROJECT
        ? "All in your project directory, not in a copy of the repo an agent is editing."
        : "All inside the agent's own copy of the repo.",
      // The git views, on this tree where the view is about one.
      views: [
        { label: "Commit graph", onPress: () => showReview("graph") },
        { label: "Stashes", onPress: () => showReview("stashes") },
        { label: "Launchpad", onPress: () => showReview("launchpad") },
        // Tervin rebases an agent's copy of the repo, and not the project directory.
        ...(selectedKey ? [
          { label: "Rebase", onPress: () => showReview("rebase", { root: selectedKey, path: null }) },
          { label: "Checkpoints", onPress: () => showReview("checkpoints", { root: selectedKey, path: null }) },
        ] : []),
        ...(partnerTask ? [{ label: t("partner.review"), onPress: () => setPartnerFor(partnerTask.id) }] : []),
      ],
      none: files.length === 0 ? t(committed && selectedKey === taskTree ? "review.empty.committed" : "review.empty.worktree", { branch: name.where ?? name.title }) : null,
      tests,
      acceptAll: actionable.length > 0 ? {
        label: t("review.acceptAll", { n: actionable.length }),
        onPress: () => void apply(actionable.map((file) => ({ file })), true, true),
      } : null,
      rejectAll: actionable.length > 0 ? {
        onPress: () => { setReport(null); setConfirming(ALL); },
        confirm: confirming === ALL ? {
          text: t("review.reject.all.confirm", { n: actionable.length }),
          onConfirm: () => void apply(actionable.map((file) => ({ file })), false, true),
          onCancel: () => setConfirming(null),
        } : null,
      } : null,
      nothingToAccept: files.length > 0 && actionable.length === 0 ? t("review.nothingToAccept") : null,
      file: open ? {
        path: open.path,
        counts: open.binary ? "binary" : lineCounts([open]),
        position: t("review.position", { i: files.indexOf(open) + 1, n: files.length }),
        accepted: openPending === null,
        cannot: openCannot,
        changedBy: changedBy(attribution, open.path),
        attribution: attribution !== null ? attributionLines(attribution.find((a) => a.path === open.path)) : null,
        binary: open.binary ? t("review.binary", { path: open.path }) : null,
        // A conflicted file has no unstaged hunks of its own; what it holds now is drawn.
        hunks: (openPending && openPending.kind !== "unmerged" ? openPending : open).hunks,
        deletions: deletions !== null && deletions.key === deletionKey ? deletions.checked : null,
        // Blame reads the last commit, which has nothing of a file this change adds.
        onBlame: open.kind === "untracked" || open.kind === "added" ? null
          : () => showReview("blame", { root: selectedKey || null, path: open.old_path ?? open.path }),
        findings: findings.onHunk(open),
        onLine: comments.onLine(selectedKey ?? PROJECT, open.path),
        edit: blob === null ? null : {
          open: openRun && { ...openRun, name: named(openRun) },
          kept: keptRun && { name: named(keptRun), text: keptRun.text },
          busy,
          onOpen: (line: number) => {
            const run = openedTo(drawnFile!.hunks, openRun, line);
            if (run) setEditing({ of: drawnAs, ...run });
          },
          onText: (text: string) => setEditing((now) => now && { ...now, text }),
          onSave: () => { if (openRun) void saveLines(openRun, openRun.text.split("\n")); },
          onRemove: () => { if (openRun) void saveLines(openRun, []); },
          onCancel: () => setEditing(null),
        },
        onAccept: openPending && !openCannot ? () => void apply([{ file: openPending }], true, false) : null,
        onReject: openPending && !openCannot ? () => { setReport(null); setConfirming(openPending.path); } : null,
        confirm: openPending && confirming === openPending.path ? {
          text: t("review.reject.file.confirm", { path: openPending.path }),
          onConfirm: () => void apply([{ file: openPending }], false, false),
          onCancel: () => setConfirming(null),
        } : null,
        // One hunk of the changes not yet accepted: drawn only where the file's can be applied,
        // and not on a rename or copy, whose header moves the whole file with any one hunk.
        hunk: openPending && !openCannot
          && (openPending.kind === "modified" || openPending.kind === "type_changed") ? (hunk: api.Hunk) => {
          const key = `hunk\u0000${hunk.digest}`;
          return {
            onAccept: () => void apply([{ file: openPending, hunks: [hunk] }], true, false),
            onReject: () => { setReport(null); setConfirming(key); },
            confirm: confirming === key ? {
              text: t("review.reject.hunk.confirm", { path: openPending.path }),
              onConfirm: () => void apply([{ file: openPending, hunks: [hunk] }], false, false),
              onCancel: () => setConfirming(null),
            } : null,
          };
        } : null,
      } : null,
      others: shown.map((d) => ({
        path: d.path,
        counts: d.binary ? "binary" : lineCounts([d]),
        accepted: pendingOf(d.path) === null,
        onOpen: () => { setReviewFile(d.path); setConfirming(null); },
      })),
      comments,
      findings,
      more: !allFiles && others.length > LISTED_FILES ? {
        label: t("review.more", { n: others.length - LISTED_FILES }),
        onPress: () => setAllFiles(true),
      } : null,
    } : null,
    applying: applying ? t("review.applying") : null,
    report,
  };
}
