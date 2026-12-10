import { useRef, useState } from "react";
import * as api from "../../lib/api";
import { placeOf } from "../../lib/overlap";
import { describeError } from "../../lib/store";
import { useHostRead } from "./useHostRead";

/** A button, and what it says before it acts where it asks first. */
export interface Press {
  label: string;
  onPress: () => void;
  confirm: { text: string; onConfirm: () => void; onCancel: () => void } | null;
}

// Enough of them to know what is at stake; the rest are counted.
const NAMED = 12;

function named(paths: string[]): string {
  const shown = paths.slice(0, NAMED).join(", ");
  return paths.length > NAMED ? `${shown} and ${paths.length - NAMED} more` : shown;
}

/**
 * What was typed, as whole lines ending as the block's own do: a text box holds no carriage
 * return, and a last line without its end would join the line after the block.
 */
function asLines(typed: string, block: string): string {
  const lines = typed === "" || typed.endsWith("\n") ? typed : `${typed}\n`;
  return block.includes("\r\n") ? lines.replace(/\r?\n/g, "\r\n") : lines;
}

/**
 * The Conflicts section: what is unmerged in each checkout, settled one block at a time
 * (spec 013 US1). Every press names the snapshot it was drawn from, so the host refuses one
 * made after the file moved.
 */
export function useConflicts(onWritten: () => void) {
  const report = useHostRead(api.gitConflicts);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ key: string; text: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const acting = useRef(false);

  async function act(run: () => Promise<string>) {
    if (acting.current) return;
    acting.current = true;
    setBusy(true);
    setConfirming(null);
    setDone(null);
    setProblem(null);
    try {
      setDone(await run());
      setEditing(null);
    } catch (e) {
      setProblem(describeError(e));
    }
    acting.current = false;
    setBusy(false);
    report.again();
    onWritten();
  }

  function asks(key: string, label: string, text: string, run: () => Promise<string>): Press {
    return {
      label,
      onPress: () => setConfirming(key),
      confirm: confirming !== key ? null
        : { text, onConfirm: () => { void act(run); }, onCancel: () => setConfirming(null) },
    };
  }

  function fileRow(checkout: api.Checkout, file: api.ConflictedFile) {
    const key = `${checkout.root ?? ""}\u0000${file.path}\u0000${file.snapshot}`;
    const settle = (resolution: api.Resolution) => async () =>
      await api.gitResolveConflict(checkout.root, file.path, file.snapshot, resolution)
        ? `${file.path} is marked resolved.`
        : `Written. ${file.path} still has something to settle.`;
    const side = (kind: "ours" | "theirs") => {
      const exists = kind === "ours" ? file.ours_exists : file.theirs_exists;
      return asks(`${key}\u0000${kind}`,
        exists ? `Take all of ${kind}` : `Delete it, as ${kind} did`,
        `This ${exists ? `takes all of ${file.path} from ${kind}` : `deletes ${file.path}`}. The other side's changes to it, and anything resolved in it so far, are lost.`,
        settle({ kind }));
    };
    const whole: Press[] = file.whole ? [side("ours"), side("theirs")] : [];
    if (file.problem === null && (file.settled || file.binary)) {
      whole.push(asks(`${key}\u0000stands`, "Mark resolved as it is",
        `This takes ${file.path} as it is on disk now.`, settle({ kind: "as_it_stands" })));
    }
    return {
      key,
      path: file.path,
      problem: file.problem ?? (file.binary ? "This file is not text, so it is settled whole." : null),
      whole,
      blocks: file.blocks.map((block) => {
        const at = `${key}\u0000${block.index}`;
        const take = (choice: api.Choice) => () => { void act(settle({ kind: "block", index: block.index, choice })); };
        return {
          key: at,
          title: `Block ${block.index + 1} of ${file.blocks.length}`,
          sides: [
            { name: "Ours", text: block.ours },
            ...(block.base === null ? [] : [{ name: "Both started from", text: block.base }]),
            { name: "Theirs", text: block.theirs },
          ],
          actions: file.problem !== null ? [] : [
            { label: "Take ours", onPress: take({ kind: "ours" }) },
            { label: "Take theirs", onPress: take({ kind: "theirs" }) },
            { label: "Take both", onPress: take({ kind: "both" }) },
            { label: "Edit", onPress: () => setEditing({ key: at, text: block.ours + block.theirs }) },
          ],
          edit: editing?.key !== at ? null : {
            label: `What ${file.path} holds in place of block ${block.index + 1}`,
            text: editing.text,
            onText: (text: string) => setEditing({ key: at, text }),
            onSave: take({ kind: "edited", text: asLines(editing.text, block.ours + block.theirs) }),
            onCancel: () => setEditing(null),
          },
        };
      }),
    };
  }

  function row({ checkout, conflicts }: api.ConflictReport["checkouts"][number]) {
    const { operation, files, changed } = conflicts;
    const word = operation?.label.startsWith("Rebase") ? "rebase" : "merge";
    const token = operation?.token ?? null;
    const key = checkout.root ?? "";
    const lost = [...files.map((f) => f.path), ...changed];
    return {
      key,
      title: `${operation?.label ?? "Conflict"} in ${placeOf(checkout)}`,
      lines: [
        ...(!operation ? ["No merge or rebase is in progress here, so there is nothing to continue: once each file is resolved, commit as usual."]
          : token === null ? ["Tervin does not finish this one: continue or abort it with git in a pane."] : []),
        ...(files.length === 0 ? ["Nothing is left to resolve."]
          : word === "rebase" ? ["In a rebase, ours is what the commits are replayed onto and theirs is the commit being replayed."]
          : ["Ours is what was here, and theirs is what came in."]),
      ],
      files: files.map((file) => fileRow(checkout, file)),
      presses: token === null ? [] : [
        asks(`${key}\u0000continue`, `Continue the ${word}`,
          `Git goes on with the ${word} and commits what is resolved here, with the message it prepared.`,
          async () => { await api.gitOperationContinue(checkout.root, token); return `The ${word} went on.`; }),
        asks(`${key}\u0000abort`, `Abort the ${word}`,
          `This puts ${placeOf(checkout)} back to before the ${word}. Every resolution is lost`
            + (lost.length > 0 ? `, and so is anything uncommitted in ${named(lost)}.` : "."),
          async () => { await api.gitOperationAbort(checkout.root, token); return `The ${word} was aborted.`; }),
      ],
    };
  }

  const found = report.value;
  return {
    again: report.again,
    busy,
    done,
    problem: problem ?? (report.problem ? `Conflicts could not be read: ${report.problem}` : null),
    sentence: !found ? (report.problem ? null : "Reading conflicts.")
      : found.checkouts.length > 0 ? null
      : found.unread.length > 0 ? "No conflict in any checkout git could read."
      : "No conflict in any checkout, and no merge or rebase in progress.",
    unread: (found?.unread ?? []).map(({ checkout, why }) => `Not read: ${placeOf(checkout)}. ${why}`),
    rows: (found?.checkouts ?? []).map(row),
  };
}
