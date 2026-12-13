/**
 * Comments on diff lines, and Send to the Thread that wrote the change (spec 043 US1).
 *
 * A comment is addressed to a line on one side of one hunk, and keeps a copy of that hunk:
 * Send delivers the comments as one prompt through `thread_send`, with each commented hunk
 * attached once as a diff and nothing else of the change set. The person wrote each comment
 * and pressed Send, so each attachment is one they made.
 *
 * **Held for the visit, and said so.** Nothing stores a comment on the Task: the board step
 * that would is not built. Leaving Review or switching projects drops the tray, and with no
 * Thread to send to, Send says that rather than promising to deliver later.
 *
 * **A comment whose hunk has moved is not sent as if it still applied.** The hunk it was
 * written on is compared with what Review would draw for that file now, matched by its path or
 * by the path a rename left behind; a comment with no matching hunk is drawn as written
 * against an earlier diff, and goes with Send only when the person includes it.
 */

import { useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { hunkHeader, type DiffSide } from "../../design/tervin/DiffView";

export interface LineComment {
  id: number;
  /** The change set the comment was written in: "" for the project tree, else a worktree path. */
  tree: string;
  path: string;
  side: DiffSide;
  line: number;
  /** The hunk as it was drawn when the comment was written. */
  hunk: api.Hunk;
  text: string;
  /** Whether a comment written against an earlier diff goes with Send. */
  include: boolean;
}

/** Where Send goes, or why it cannot go anywhere. */
export type CommentTarget =
  | { threadId: string; name: string }
  | { unavailable: string };

const PREFIX: Record<api.DiffLineKind, string> = { added: "+", removed: "-", context: " ", no_newline: "\\ " };

/** One hunk as unified diff text, the way git wrote it. */
export function hunkPatch(hunk: api.Hunk): string {
  return [hunkHeader(hunk), ...hunk.lines.map((line) => `${PREFIX[line.kind]}${line.content}`)].join("\n");
}

// Without the digest, which moves with every change anywhere in the file (#156): a comment
// is about the lines it was written on.
const shown = ({ digest: _, ...hunk }: api.Hunk) => JSON.stringify(hunk);
const sameHunk = (a: api.Hunk, b: api.Hunk) => shown(a) === shown(b);

const address = (c: Pick<LineComment, "path" | "line" | "side">) => `${c.path}:${c.line} (${c.side})`;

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
  const [draft, setDraft] = useState<Omit<LineComment, "id" | "include"> | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const nextId = useRef(1);
  const generation = useRef(0);
  const [drawnAt, setDrawnAt] = useState(here);
  if (drawnAt !== here) {
    setDrawnAt(here);
    setComments([]);
    setDraft(null);
    setSending(false);
    setSent(null);
    setProblem(null);
    generation.current += 1;
  }

  const stale = (c: LineComment) => !(hunksOf(c.tree, c.path) ?? []).some((h) => sameHunk(h, c.hunk));
  const mine = tree === null ? [] : comments.filter((c) => c.tree === tree);
  const chosen = mine.filter((c) => !stale(c) || c.include);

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
    const hunks: { path: string; hunk: api.Hunk }[] = [];
    for (const c of chosen) {
      if (!hunks.some((h) => h.path === c.path && sameHunk(h.hunk, c.hunk))) hunks.push({ path: c.path, hunk: c.hunk });
    }
    try {
      const notices = await api.threadSend(target.threadId, content,
        hunks.map(({ path, hunk }) => ({ kind: "diff", path, patch: hunkPatch(hunk) })));
      if (at !== generation.current) return;
      for (const notice of notices) pushNotice(notice);
      const gone = new Set(chosen.map((c) => c.id));
      setComments((all) => all.filter((c) => !gone.has(c.id)));
      setSent(`Sent ${chosen.length} ${chosen.length === 1 ? "comment" : "comments"} to ${target.name} at ${clock(new Date())}.`);
    } catch (e) {
      if (at !== generation.current) return;
      // Not "nothing was sent": a failure after the write began can follow a delivery.
      setProblem(`The send failed: ${describeError(e)} The comments are kept here.`);
    } finally {
      if (at === generation.current) setSending(false);
    }
  }

  const sendReason = !("threadId" in target) ? target.unavailable
    : sending ? "Sending"
    : chosen.length === 0 ? "Every comment here was written against an earlier diff. Include one to send it."
    : null;

  return {
    /** The line handler `DiffView` takes, for `path` open in the change set `open`. */
    onLine: (open: string, path: string) => (hunk: api.Hunk, side: DiffSide, line: number) => {
      setSent(null);
      setDraft({ tree: open, path, side, line, hunk, text: "" });
    },
    draft: draft && draft.tree === tree ? {
      label: `Comment on ${address(draft)}`,
      text: draft.text,
      onText: (text: string) => setDraft((d) => d && { ...d, text }),
      add: draft.text.trim() ? () => {
        setComments((all) => [...all, { ...draft, text: draft.text.trim(), id: nextId.current++, include: false }]);
        setDraft(null);
      } : null,
      cancel: () => setDraft(null),
    } : null,
    rows: mine.map((c) => {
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
        remove: () => setComments((all) => all.filter((x) => x.id !== c.id)),
      };
    }),
    send: mine.length > 0 ? {
      label: "threadId" in target
        ? `Send ${chosen.length} ${chosen.length === 1 ? "comment" : "comments"} to ${target.name}`
        : "Send comments",
      disabled: sendReason ? { disabled: true as const, disabledReason: sendReason } : { disabled: false as const },
      onPress: () => void send(),
    } : null,
    held: mine.length > 0 || draft !== null
      ? "Comments are held in this window until you leave Review or switch projects. They are not saved on the Task."
      : null,
    sent,
    problem,
  };
}
