/**
 * Comments on diff lines, and Send to the Thread that wrote the change (spec 043 US1).
 *
 * A comment is addressed to a line on one side of one hunk, and keeps a copy of that hunk:
 * Send delivers the comments as one prompt through `thread_send`, with each commented hunk
 * attached once as a diff and nothing else of the change set. The person wrote each comment
 * and pressed Send, so each attachment is one they made.
 *
 * **Kept on the Task, where there is one.** A change set a Task holds keeps its comments on the
 * board until they are sent, and Send back carries them with its note. A change set no Task
 * holds, or whose comments could not be read, holds them in this window for the visit, and the
 * tray says which.
 *
 * **A comment whose hunk has moved is not sent as if it still applied.** The hunk it was
 * written on is compared with what Review would draw for that file now, matched by its path or
 * by the path a rename left behind; a comment with no matching hunk is drawn as written
 * against an earlier diff, and goes with Send only when the person includes it.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { hunkHeader, type DiffSide } from "../../design/tervin/DiffView";

export interface LineComment {
  id: string;
  /** The change set the comment was written in: "" for the project tree, else a worktree path. */
  tree: string;
  path: string;
  side: DiffSide;
  line: number;
  /** The hunk as it was drawn when the comment was written, as unified diff text. */
  patch: string;
  text: string;
  /** Whether a comment written against an earlier diff goes with Send. */
  include: boolean;
  /** Kept on the Task, rather than in this window. */
  kept: boolean;
}

/** Where Send goes, or why it cannot go anywhere. */
export type CommentTarget =
  | { threadId: string; name: string }
  | { unavailable: string };

/** What Send back carries of a change set's comments, and what to do once it has. */
export interface Carried { text: string; count: number; done: () => void }

const PREFIX: Record<api.DiffLineKind, string> = { added: "+", removed: "-", context: " ", no_newline: "\\" };

/** One hunk as unified diff text, the way git wrote it. The host leaves the space after `\` in the content. */
export function hunkPatch(hunk: api.Hunk): string {
  return [hunkHeader(hunk), ...hunk.lines.map((line) => `${PREFIX[line.kind]}${line.content}`)].join("\n");
}

const address = (c: Pick<LineComment, "path" | "line" | "side">) => `${c.path}:${c.line} (${c.side})`;

/** A fence no run of backticks inside the hunk can close. */
function fenced(patch: string): string[] {
  const longest = Math.max(0, ...(patch.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return [`${fence}diff`, patch, fence];
}

/** "09:41", in the reader's own clock. */
export function clock(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function useComments({ here, tree, hunksOf, target }: {
  /** The project's identity; a new one drops every comment. */
  here: string;
  /** The change set on screen, or null when none is. */
  tree: string | null;
  /** The hunks Review would draw for `path` in `tree` now, or null when it has no change there. */
  hunksOf: (tree: string, path: string) => api.Hunk[] | null;
  target: CommentTarget;
}) {
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const [comments, setComments] = useState<LineComment[]>([]);
  const [draft, setDraft] = useState<Omit<LineComment, "id" | "include" | "kept"> | null>(null);
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Per change set: the Task keeping its comments, or why the window holds them. Absent while read. */
  const [keeper, setKeeper] = useState<Record<string, { task: string } | { unread: string } | "no task">>({});
  /** Removals sent and not yet answered: never sent, and put back if the removal fails. */
  const [removing, setRemoving] = useState<string[]>([]);
  const nextId = useRef(1);
  const generation = useRef(0);
  const [drawnAt, setDrawnAt] = useState(here);
  if (drawnAt !== here) {
    setDrawnAt(here);
    setComments([]);
    setDraft(null);
    setSending(false);
    setSaving(false);
    setSent(null);
    setProblem(null);
    setKeeper({});
    generation.current += 1;
  }

  useEffect(() => {
    if (tree === null) return;
    const at = generation.current;
    let live = true;
    api.commentList(tree).then(
      (found) => {
        if (!live || at !== generation.current) return;
        setKeeper((k) => ({ ...k, [tree]: found ? { task: found.task_id } : "no task" }));
        if (!found) return;
        setComments((all) => [
          ...all.filter((c) => !(c.tree === tree && c.kept)),
          ...found.comments.map((c) => ({ id: c.id, tree, path: c.path, side: c.side, line: c.line, patch: c.patch,
            text: c.text, include: all.find((x) => x.id === c.id)?.include ?? false, kept: true })),
        ]);
      },
      (e: unknown) => {
        if (live && at === generation.current) setKeeper((k) => ({ ...k, [tree]: { unread: describeError(e) } }));
      },
    );
    return () => { live = false; };
  }, [tree, here]);

  const stale = (c: LineComment) => !(hunksOf(c.tree, c.path) ?? []).some((h) => hunkPatch(h) === c.patch);
  const mine = tree === null ? [] : comments.filter((c) => c.tree === tree);
  const chosenIn = (of: string | null) =>
    comments.filter((c) => c.tree === of && !removing.includes(c.id) && (!stale(c) || c.include));
  const chosen = chosenIn(tree);
  const kept = tree === null ? undefined : keeper[tree];

  /** Forget comments once an agent has them: from the tray, and from the Task that kept them. */
  async function forget(gone: LineComment[], at: number) {
    const ids = new Set(gone.map((c) => c.id));
    setComments((all) => all.filter((c) => !ids.has(c.id)));
    const failed: string[] = [];
    for (const c of gone.filter((x) => x.kept)) {
      try {
        await api.commentDelete(c.tree, c.id);
      } catch (e) {
        failed.push(`${address(c)}: ${describeError(e)}`);
      }
    }
    if (failed.length > 0 && at === generation.current) {
      setProblem(`Sent, but ${failed.length === 1 ? "one comment" : `${failed.length} comments`} could not be `
        + `removed from the Task and will be listed again: ${failed.join("; ")}`);
    }
  }

  async function send() {
    if (sending || !("threadId" in target) || chosen.length === 0) return;
    const at = generation.current;
    setSending(true);
    setSent(null);
    setProblem(null);
    const content = [
      "Review comments on your change, each on the line it names. The hunk each was written on is attached.",
      "",
      ...chosen.map((c) => `${address(c)}${stale(c) ? ", written against an earlier diff" : ""}: ${c.text}`),
    ].join("\n");
    const hunks: { path: string; patch: string }[] = [];
    for (const c of chosen) {
      if (!hunks.some((h) => h.path === c.path && h.patch === c.patch)) hunks.push({ path: c.path, patch: c.patch });
    }
    try {
      const notices = await api.threadSend(target.threadId, content,
        hunks.map(({ path, patch }) => ({ kind: "diff", path, patch })));
      if (at !== generation.current) return;
      for (const notice of notices) pushNotice(notice);
      setSent(`Sent ${chosen.length} ${chosen.length === 1 ? "comment" : "comments"} to ${target.name} at ${clock(new Date())}.`);
      await forget(chosen, at);
    } catch (e) {
      if (at !== generation.current) return;
      // Not "nothing was sent": a failure after the write began can follow a delivery.
      setProblem(`The send failed: ${describeError(e)} The comments are kept here.`);
    } finally {
      if (at === generation.current) setSending(false);
    }
  }

  function add() {
    if (!draft || !draft.text.trim() || saving) return;
    const written = { ...draft, text: draft.text.trim() };
    const keeps = keeper[written.tree];
    if (keeps === undefined) return;
    if (!(typeof keeps === "object" && "task" in keeps)) {
      setComments((all) => [...all, { ...written, id: `window-${nextId.current++}`, include: false, kept: false }]);
      setDraft(null);
      return;
    }
    const at = generation.current;
    setSaving(true);
    setProblem(null);
    const { tree: where, path, side, line, patch, text } = written;
    api.commentSave(where, { path, side, line, patch, text }).then(
      (saved) => {
        if (at !== generation.current) return;
        setComments((all) => [...all, { ...written, text: saved.text, id: saved.id, include: false, kept: true }]);
        // Only the draft this was: the person may have started another while it was saved.
        setDraft((d) => (d && d.tree === where && d.path === path && d.side === side && d.line === line ? null : d));
      },
      (e: unknown) => {
        if (at === generation.current) setProblem(`The comment was not kept: ${describeError(e)}`);
      },
    ).finally(() => { if (at === generation.current) setSaving(false); });
  }

  function remove(c: LineComment) {
    if (!c.kept) {
      setComments((all) => all.filter((x) => x.id !== c.id));
      return;
    }
    const at = generation.current;
    setRemoving((ids) => [...ids, c.id]);
    api.commentDelete(c.tree, c.id).then(
      () => { if (at === generation.current) setComments((all) => all.filter((x) => x.id !== c.id)); },
      (e: unknown) => { if (at === generation.current) setProblem(`The comment was not removed: ${describeError(e)}`); },
    ).finally(() => { if (at === generation.current) setRemoving((ids) => ids.filter((id) => id !== c.id)); });
  }

  const sendReason = !("threadId" in target) ? target.unavailable
    : sending ? "Sending"
    : chosen.length === 0 ? "Every comment here was written against an earlier diff. Include one to send it."
    : null;

  const held = mine.length === 0 && draft === null ? null
    : kept === undefined ? "Reading the comments kept on this Task."
    : typeof kept === "object" && "task" in kept
      ? `Comments are kept on the Task until they are sent.${"threadId" in target ? "" : " Send back carries them with its note."}`
      : `${typeof kept === "object" && "unread" in kept ? `The comments kept on this Task could not be read: ${kept.unread} ` : ""}`
        + "Comments are held in this window until you leave Review or switch projects. They are not saved on the Task.";

  return {
    /** The line handler `DiffView` takes, for `path` open in the change set `open`. */
    onLine: (open: string, path: string) => (hunk: api.Hunk, side: DiffSide, line: number) => {
      setSent(null);
      setDraft({ tree: open, path, side, line, patch: hunkPatch(hunk), text: "" });
    },
    /** Open a comment on a line with its text already written, for the person to edit or drop. */
    propose: (open: string, path: string, hunk: api.Hunk, side: DiffSide, line: number, text: string) => {
      setSent(null);
      setDraft({ tree: open, path, side, line, patch: hunkPatch(hunk), text });
    },
    draft: draft && draft.tree === tree ? {
      label: `Comment on ${address(draft)}`,
      text: draft.text,
      onText: (text: string) => setDraft((d) => d && { ...d, text }),
      add: draft.text.trim() && !saving && keeper[draft.tree] !== undefined ? add : null,
      cancel: () => setDraft(null),
    } : null,
    rows: mine.filter((c) => !removing.includes(c.id)).map((c) => {
      const old = stale(c);
      return {
        key: c.id,
        address: address(c),
        text: c.text,
        stale: old ? "Written against an earlier diff: the hunk it was on has changed or gone. Not sent unless included." : null,
        include: old ? {
          checked: c.include,
          onChange: (include: boolean) => setComments((all) => all.map((x) => (x.id === c.id ? { ...x, include } : x))),
        } : null,
        remove: () => remove(c),
      };
    }),
    send: mine.length > 0 ? {
      label: "threadId" in target
        ? `Send ${chosen.length} ${chosen.length === 1 ? "comment" : "comments"} to ${target.name}`
        : "Send comments",
      disabled: sendReason ? { disabled: true as const, disabledReason: sendReason } : { disabled: false as const },
      onPress: () => void send(),
    } : null,
    held,
    sent,
    problem,
    /** What Send back on Task `taskId` carries: the comments kept on it that Send would send. */
    sendBack: (worktree: string | null, taskId: string): Carried | null => {
      const keeps = worktree === null ? undefined : keeper[worktree];
      if (!(typeof keeps === "object" && "task" in keeps && keeps.task === taskId)) return null;
      const these = chosenIn(worktree).filter((c) => c.kept);
      if (these.length === 0) return null;
      const lines = ["Review comments on your change, each on the line it names, with the hunk it was written on:"];
      for (const patch of [...new Set(these.map((c) => c.patch))]) {
        lines.push("", ...these.filter((c) => c.patch === patch)
          .map((c) => `${address(c)}${stale(c) ? ", written against an earlier diff" : ""}: ${c.text}`), ...fenced(patch));
      }
      const at = generation.current;
      return { text: lines.join("\n"), count: these.length, done: () => void forget(these, at) };
    },
  };
}
