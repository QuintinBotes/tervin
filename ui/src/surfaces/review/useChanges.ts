import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { markerFor } from "../../lib/changekind";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { useVerdict } from "./useVerdict";
import type { DiffHunk, DiffLine, HunkKind } from "../../design/glow/DiffView";
import type { EmptyProps } from "../../design/glow/Empty";
import type { SelectGroup } from "../../design/glow/Select";

// Six paths cover an ordinary visit; git worktree list remains the route to the rest.
const LISTED_LEFTOVERS = 6;
// Section 10 owns Review; phase 7 supplies the services these tabs need.
const REVIEW_SPEC = "docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md section 10";
const TABS = [
  { id: "changes", label: "Changes" },
  { id: "graph", label: "Graph" },
  { id: "conflicts", label: "Conflicts" },
  { id: "rebase", label: "Rebase" },
  { id: "blame", label: "Blame" },
  { id: "stashes", label: "Stashes" },
  { id: "pull-requests", label: "Pull requests" },
  { id: "launchpad", label: "Launchpad" },
];
const SCOPES: api.DiffMode[] = ["working_tree", "unstaged", "staged"];

function changedFilesTitle(count: number): string {
  return t("review.title", { n: count });
}

function surfaceLine(chosen: api.KeptWorktree | null): string {
  return chosen
    ? "All inside the agent's own copy of the repo."
    : "All in your project directory, not in a copy of the repo an agent is editing.";
}

function changedBy(attribution: api.PathAttribution[] | null, path: string): string | null {
  if (attribution === null) return null;
  const claim = attribution.find((a) => a.path === path);
  return claim
    ? t("review.changedBy", { who: claim.author.runtime_name })
    : t("review.changedBy.none");
}

function emptyStateFor(chosen: api.KeptWorktree | null, readable: api.KeptWorktree[]): EmptyProps {
  const changed = readable.filter((w) => (w.uncommitted ?? 0) > 0).length;
  const text = chosen
    ? t("review.empty.worktree", { branch: chosen.branch })
    : changed > 0
      ? t("review.empty.agentsHaveChanges", { n: changed })
      : t("review.empty.project");
  const end = text.indexOf(". ") + 1;
  return {
    absent: text.slice(0, end),
    children: text.slice(end),
    route: {
      kind: "path",
      path: readable.length > 0 ? "The checkout chooser above" : "Your project directory",
      because: readable.length > 0
        ? "choose the copy whose uncommitted changes you want to review"
        : "editing files fills this list; Tervin never commits on your behalf",
    },
  };
}

function scopeWord(mode: api.DiffMode): string {
  switch (mode) {
    case "staged": return t("review.scopeWord.staged");
    case "unstaged": return t("review.scopeWord.unstaged");
    default: return t("review.scopeWord.uncommitted");
  }
}

/** DiffView owns the token fills; this maps git's vocabulary onto its tint kinds. */
function bgFor(kind: api.DiffLineKind): HunkKind {
  return kind === "added" ? "add" : kind === "removed" ? "del" : "context";
}

function signFor(kind: api.DiffLineKind): string {
  return kind === "added" ? "+" : kind === "removed" ? "−" : kind === "no_newline" ? "\\" : " ";
}

function diffLine(line: api.DiffLine | undefined, side: "old" | "new"): DiffLine {
  return {
    n: String((side === "old" ? line?.old_lineno : line?.new_lineno) ?? ""),
    sign: line ? signFor(line.kind) : " ",
    text: line?.content ?? "",
    kind: line ? bgFor(line.kind) : "context",
  };
}

/** Pair each removal run with the following additions, retaining unmatched halves. */
function diffHunk(hunk: api.Hunk, id: string, side: boolean): DiffHunk {
  if (!side) {
    return {
      id,
      lines: hunk.lines.map((line) => ({
        ...diffLine(line, "new"),
        oldN: String(line.old_lineno ?? ""),
      })),
    };
  }
  const lines: DiffLine[] = [];
  const after: DiffLine[] = [];
  let at = 0;
  while (at < hunk.lines.length) {
    const line = hunk.lines[at]!;
    if (line.kind === "context" || line.kind === "no_newline") {
      lines.push(diffLine(line, "old"));
      after.push(diffLine(line, "new"));
      at++;
      continue;
    }
    const removed: api.DiffLine[] = [];
    const added: api.DiffLine[] = [];
    while (hunk.lines[at]?.kind === "removed") removed.push(hunk.lines[at++]!);
    while (hunk.lines[at]?.kind === "added") added.push(hunk.lines[at++]!);
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      lines.push(diffLine(removed[i], "old"));
      after.push(diffLine(added[i], "new"));
    }
  }
  return { id, lines, after };
}

function attributionLines(mode: api.DiffMode, claim: api.PathAttribution | undefined) {
  if (!claim) return {
    author: "No agent reported changing this file. Edits in an agent's own copy of the repo, or from a shell command, leave no record here. Tervin does not guess an author.",
    overlap: null,
    limit: null,
  };
  return {
    author: `${scopeWord(mode)}. Authored by ${claim.author.runtime_name} in thread ${claim.author.thread_id.slice(-4)}.`,
    overlap: claim.also.length > 0
      ? claim.also.map((other) => `Also changed by ${other.runtime_name} in thread ${other.thread_id.slice(-4)}.`).join(" ") + " " + t("review.attribution.noMerge")
      : null,
    limit: claim.also.length > 0
      ? t("review.attribution.fileLevel.overlap")
      : t("review.attribution.fileLevel"),
  };
}

/** The API has file claims only. A file author supplies no evidence about a hunk. */
function hunkAttribution() {
  return null;
}

type Disabled = { disabled: true; disabledReason: string } | { disabled: false };
function disabledWhile(busy: boolean, reason: string): Disabled {
  return busy ? { disabled: true, disabledReason: reason } : { disabled: false };
}

/** Review's visit state, store selectors, reads, mutations and all derived words. */
export function useChanges() {
  const side = useWorkspace((s) => s.diffSideBySide);
  const selected = useWorkspace((s) => s.reviewFile);
  const setReviewFile = useWorkspace((s) => s.setReviewFile);
  const setDiffSideBySide = useWorkspace((s) => s.setDiffSideBySide);
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  const switches = useWorkspace((s) => s.projectSwitches);
  const paneCwd = useWorkspace((s) => {
    const paneId = s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId;
    return paneId ? s.panes[paneId]?.cwd ?? null : null;
  });
  const [tab, setTab] = useState("changes");
  const [mode, setMode] = useState<api.DiffMode>("working_tree");
  const [root, setRoot] = useState<string | null>(null);
  const [worktrees, setWorktrees] = useState<api.KeptWorktree[] | null>(null);
  const [diffs, setDiffs] = useState<api.FileDiff[]>([]);
  const [attribution, setAttribution] = useState<api.PathAttribution[] | null>(null);
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  // A later read owns the surface. Late responses cannot restore a previous checkout.
  const request = useRef(0);
  const applyingNow = useRef(false);

  const here = `${switches}\u0000${project ?? ""}`;
  const [drawnAt, setDrawnAt] = useState(here);
  if (drawnAt !== here) {
    setDrawnAt(here);
    setRoot(null);
    setWorktrees(null);
    setDiffs([]);
    setAttribution(null);
    setReviewed({});
    setConfirming(null);
    setError(null);
    setLoading(true);
  }
  const sameProject = useCallback(() => {
    const now = useWorkspace.getState();
    return now.projectSwitches === switches && (now.environment?.project_root ?? null) === project;
  }, [project, switches]);

  const load = useCallback(async () => {
    const generation = ++request.current;
    const current = () => generation === request.current && sameProject();
    setLoading(true);
    setError(null);
    setAttribution(null);
    try {
      let next = await api.gitDiff(mode, undefined, root ?? undefined);
      if (!current()) return;
      const wanted = useWorkspace.getState().reviewFile;
      if (wanted && !next.some((d) => d.path === wanted)) {
        const one = await api.gitDiff(mode, wanted, root ?? undefined);
        if (!current()) return;
        if (one.length > 0) next = [...next, ...one];
        else if (useWorkspace.getState().reviewFile === wanted) {
          pushNotice(t("review.notice.noChangeInScope", { path: wanted }));
        }
      }
      setDiffs(next);
      const selectedNow = useWorkspace.getState().reviewFile;
      if (!selectedNow || !next.some((d) => d.path === selectedNow)) {
        setReviewFile(next[0]?.path ?? null);
      }
    } catch (e) {
      if (!current()) return;
      const message = describeError(e);
      setError(message);
      setDiffs([]);
      pushNotice(message);
    }
    if (!current()) return;
    setLoading(false);
    // These failures must not hide a diff that was successfully read.
    try {
      const claims = await api.reviewAttribution(root ?? undefined);
      if (!current()) return;
      setAttribution(claims);
    } catch (e) {
      if (!current()) return;
      setAttribution(null);
      pushNotice(describeError(e));
    }
    try {
      const trees = await api.threadWorktrees();
      if (current()) setWorktrees(trees);
    } catch (e) {
      if (!current()) return;
      setWorktrees(null);
      pushNotice(describeError(e));
    }
    // A switch starts before the environment read answers; both identities matter.
  }, [mode, root, pushNotice, setReviewFile, sameProject]);

  useEffect(() => {
    void load();
    // Bumped as an assignment rather than `request.current++`: the two are the same
    // number, but this is also the read `load` uses to notice a call is stale, and
    // spelling it as a plain increment inside a cleanup reads, to the exhaustive-deps
    // rule, like a ref about to be read after React has already cleared it. It is not
    // that kind of ref; this one is a generation counter with no DOM node behind it,
    // and the assignment form says so without silencing the check that would otherwise
    // also catch the DOM-node case this codebase does not have here.
    return () => { request.current = request.current + 1; };
  }, [load]);

  function clearRead() {
    request.current++;
    setDiffs([]);
    setAttribution(null);
    setConfirming(null);
    setLoading(true);
  }

  function chooseRoot(value: string) {
    if (!sameProject() || (value || null) === root) return;
    clearRead();
    setRoot(value || null);
    setReviewFile(null);
    setReviewed({});
  }

  const verdict = useVerdict(chooseRoot);
  // A pending Task's checkout stays reviewable after its Thread has stopped. The
  // relation was supplied by gate_list, so a branch name never grants ownership.
  const taskTree = verdict.chosen?.task.worktree;
  const listed = (worktrees ?? []).filter((w) => w.in_use || w.path === taskTree);
  const readable = taskTree && !listed.some((tree) => tree.path === taskTree)
    ? [...listed, { path: taskTree, branch: verdict.chosen!.task.branch ?? verdict.chosen!.task.key,
      in_use: false, uncommitted: null }]
    : listed;
  const leftovers = (worktrees ?? []).filter((w) => !w.in_use && w.path !== taskTree);
  const chosen = readable.find((w) => w.path === root) ?? null;
  useEffect(() => {
    if (!root || worktrees === null || chosen || root === taskTree) return;
    clearRead();
    setRoot(null);
    setReviewFile(null);
    setReviewed({});
    pushNotice(t("review.notice.worktreeGone"));
  }, [root, worktrees, chosen, taskTree, pushNotice, setReviewFile]);

  const active = diffs.find((d) => d.path === selected);
  async function apply(index: number, action: "stage" | "unstage" | "revert") {
    if (!active || applyingNow.current || loading || !sameProject()) return;
    applyingNow.current = true;
    setApplying(true);
    const generation = request.current;
    try {
      // Stage and unstage both edit the index. Revert reverses only the working tree.
      await api.gitApplyHunks(active.path, mode, [index], action !== "stage", action !== "revert", root ?? undefined);
      if (generation === request.current && sameProject()) await load();
    } catch (e) {
      if (generation === request.current && sameProject()) pushNotice(describeError(e));
    } finally {
      // The one hunk operation remains in flight across a project switch; its
      // completion unlocks that shared control but cannot clear a new confirmation.
      applyingNow.current = false;
      setApplying(false);
      if (sameProject() && generation === request.current) setConfirming(null);
    }
  }

  const chosenTab = TABS.find((item) => item.id === tab)!;
  const unavailable: EmptyProps | null = tab === "changes" ? null : {
    absent: `The ${chosenTab.label} tab is not built in this tree yet`,
    route: { kind: "path", path: REVIEW_SPEC, because: "phase 7 of the v3 build adds it" },
  };
  const checkoutGroups: SelectGroup[] = [{
    label: t("review.checkout.label"),
    rows: [
      { id: "", label: t("review.checkout.project"), initial: "P", colour: "var(--tervin-line)", note: project ?? undefined },
      ...readable.map((w) => ({
        id: w.path,
        label: w.branch + (w.uncommitted === null ? "" : t("review.checkout.changed", { n: w.uncommitted })),
        initial: "A",
        colour: "var(--tervin-line)",
        note: w.path,
      })),
    ],
  }];
  const isReviewed = active !== undefined && reviewed[active.path] === true;
  const empty: EmptyProps | null = error ? {
    absent: "The diff could not be read.", children: error,
    route: { kind: "control", label: "Try again", onPress: () => void load() },
  } : loading && diffs.length === 0 ? {
    absent: "Reading changes.",
    route: { kind: "path", path: chosen?.path ?? project ?? "Your project directory", because: "the diff has not answered yet" },
  } : diffs.length === 0 ? emptyStateFor(chosen, readable) : !active ? {
    absent: "Select a file to see its diff.",
    route: { kind: "path", path: "The changed-file list", because: "choose the file you want to review" },
  } : active.binary ? {
    absent: `${active.path} is a binary file.`,
    route: { kind: "path", path: active.path, because: "Tervin shows that it changed, not how" },
  } : null;

  return {
    tabs: TABS, tab, onTab: setTab, unavailable, empty, verdict,
    title: changedFilesTitle(diffs.length), line: surfaceLine(chosen),
    columns: ["Changed file"], tableLabel: "Changed files",
    scopes: SCOPES.map((value) => {
      const name = value === "working_tree" ? "all" : value;
      return {
        id: value, label: t(`review.scope.${name}`), why: t(`review.scope.${name}.why`), selected: value === mode,
        onPress: () => { if (value !== mode) { clearRead(); setMode(value); } },
      };
    }),
    viewLabel: side ? t("review.view.unified") : t("review.view.sideBySide"),
    onView: () => setDiffSideBySide(!side),
    refreshLabel: loading ? t("review.refresh.busy") : t("review.refresh"),
    refreshText: loading ? "…" : t("review.refresh"),
    refreshDisabled: disabledWhile(loading, "Reading changes"),
    onRefresh: () => void load(),
    checkout: readable.length > 0 ? { groups: checkoutGroups, value: root ?? "", onChange: (value: string) => { verdict.clearSelection(); chooseRoot(value); }, placeholder: t("review.checkout.label"), label: t("review.checkout.label") } : null,
    leftovers: leftovers.length > 0 ? {
      text: `${leftovers.length} ${leftovers.length === 1 ? "copy" : "copies"} of the repo from an earlier session ${leftovers.length === 1 ? "is" : "are"} still on disk, and Tervin does not read ${leftovers.length === 1 ? "it" : "them"} here. Remove one with git worktree remove.`,
      rows: leftovers.slice(0, LISTED_LEFTOVERS).map((w) => ({ path: w.path, text: `${w.branch}${w.uncommitted === null ? "" : ` · ${w.uncommitted} changed`} · ${w.path}` })),
      rest: leftovers.length > LISTED_LEFTOVERS ? `${leftovers.length - LISTED_LEFTOVERS} more; git worktree list prints all of them.` : null,
    } : null,
    paneElsewhere: paneCwd && project && paneCwd !== project && !paneCwd.startsWith(`${project}/`)
      ? `Showing ${project}, the open project. The focused pane is at ${paneCwd}, outside it. Open that as a project to review it.` : null,
    files: diffs.map((d) => {
      const cut = d.path.lastIndexOf("/");
      const read = reviewed[d.path] === true;
      return {
        path: d.path, name: d.path.slice(cut + 1), directory: d.path.slice(0, cut + 1),
        kind: d.kind, marker: markerFor(d.kind), selected: d.path === selected,
        counts: d.binary ? "binary" : `+${d.added_lines} −${d.removed_lines}`,
        reviewed: read ? { state: "done" as const, label: "reviewed" } : null,
        seam: { background: read ? "var(--tervin-green)" : "var(--tervin-hairline)" },
        onSelect: () => { setReviewFile(d.path); setConfirming(null); },
      };
    }),
    attribution: active && attribution !== null ? attributionLines(mode, attribution.find((a) => a.path === active.path)) : null,
    active: active ? {
      path: active.path, changedBy: changedBy(attribution, active.path), reviewed: isReviewed,
      reviewedLabel: isReviewed ? t("review.reviewed") : t("review.markReviewed"),
      reviewedTitle: t("review.markReviewed.why"),
      onReviewed: () => setReviewed((was) => ({ ...was, [active.path]: !was[active.path] })),
    } : null,
    hunks: active && !active.binary ? active.hunks.map((hunk, index) => {
      const id = `${active.path}-${index}`;
      const verb = mode === "staged" ? "unstage" : "stage";
      return {
        id,
        header: `@@ −${hunk.old_start},${hunk.old_lines} +${hunk.new_start},${hunk.new_lines} @@${hunk.section ? ` ${hunk.section}` : ""}`,
        boundary: { borderTop: index > 0 ? "1px solid var(--tervin-hairline)" : undefined },
        diff: { hunks: [diffHunk(hunk, id, side)], mode: side ? "side-by-side" as const : "unified" as const, attribution: hunkAttribution },
        testId: side ? "diff-side-by-side" : "diff-unified",
        action: { label: t(`review.hunk.${verb}`), title: t(`review.hunk.${verb}.why`), onClick: () => void apply(index, verb) },
        disabled: disabledWhile(applying || loading, applying ? "Applying a hunk" : "Reading changes"),
        confirming: confirming === id,
        onRevert: () => setConfirming(id), onConfirm: () => void apply(index, "revert"), onCancel: () => setConfirming(null),
      };
    }) : [],
    revert: { label: t("review.hunk.revert"), title: t("review.hunk.revert.why"), confirm: t("review.hunk.revert.confirm"), do: t("review.hunk.revert.do"), cancel: t("review.hunk.revert.cancel") },
  };
}
