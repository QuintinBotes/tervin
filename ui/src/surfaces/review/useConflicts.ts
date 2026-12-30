import { useState } from "react";
import * as api from "../../lib/api";
import { placeOf } from "../../lib/overlap";
import { useHostRead } from "./useHostRead";
import { usePresses, type Press } from "./usePresses";
import { t } from "../../lib/strings";

// Enough of them to know what is at stake; the rest are counted.
const NAMED = 12;

function named(paths: string[]): string {
  const shown = paths.slice(0, NAMED).join(", ");
  return paths.length > NAMED ? t("conflicts.andMore", { list: shown, n: paths.length - NAMED }) : shown;
}

/**
 * What was typed, as whole lines ending as the block's own do: a text box holds no carriage
 * return, and a last line without its end would join the line after the block.
 */
function asLines(typed: string, block: string): string {
  const lines = typed === "" || typed.endsWith("\n") ? typed : `${typed}\n`;
  return block.includes("\r\n") ? lines.replace(/\r?\n/g, "\r\n") : lines;
}

/** What is being typed for one block. The snapshot says whether the file moved since. */
interface Draft {
  root: string | null;
  path: string;
  index: number;
  snapshot: string;
  text: string;
}

/**
 * The Conflicts section: what is unmerged in each checkout, settled one block at a time
 * (spec 013 US1). Every press names the snapshot it was drawn from, so the host refuses one
 * made after the file moved.
 */
export function useConflicts(onWritten: () => void) {
  const report = useHostRead(api.gitConflicts);
  const [editing, setEditing] = useState<Draft | null>(null);
  const { busy, done, problem, act, asks } = usePresses(() => { report.again(); onWritten(); });

  function fileRow(checkout: api.Checkout, file: api.ConflictedFile) {
    const key = `${checkout.root ?? ""}\u0000${file.path}\u0000${file.snapshot}`;
    const draft = editing?.root === checkout.root && editing.path === file.path ? editing : null;
    const settle = (resolution: api.Resolution, typed = false) => async () => {
      const settled = await api.gitResolveConflict(checkout.root, file.path, file.snapshot, resolution);
      // What was typed outlives a refusal, and a press on anything else.
      if (typed) setEditing(null);
      return settled ? t("conflicts.isMarkedResolved", { path: file.path }) : t("conflicts.writtenStillHasSomethingTo", { path: file.path });
    };
    const side = (kind: "ours" | "theirs") => {
      const exists = kind === "ours" ? file.ours_exists : file.theirs_exists;
      return asks(`${key}\u0000${kind}`,
        exists ? t(kind === "ours" ? "conflicts.ours.takeAll" : "conflicts.theirs.takeAll")
          : t(kind === "ours" ? "conflicts.ours.deleteIt" : "conflicts.theirs.deleteIt"),
        exists ? t(kind === "ours" ? "conflicts.ours.takesAll" : "conflicts.theirs.takesAll", { path: file.path })
          : t("conflicts.deletesFile", { path: file.path }),
        settle({ kind }));
    };
    const whole: Press[] = file.whole ? [side("ours"), side("theirs")] : [];
    if (file.problem === null && file.settled) {
      whole.push(asks(`${key}\u0000stands`, t("conflicts.markResolvedAsItIs"),
        t("conflicts.thisTakesAsItIs", { path: file.path }), settle({ kind: "as_it_stands" })));
    }
    return {
      key,
      path: file.path,
      problem: file.problem ?? (file.binary ? t("conflicts.thisFileIsNotText") : null),
      whole,
      blocks: file.blocks.map((block) => {
        const at = `${key}\u0000${block.index}`;
        const take = (choice: api.Choice, typed = false) => () => {
          void act(settle({ kind: "block", index: block.index, choice }, typed));
        };
        const type = (text: string) =>
          setEditing({ root: checkout.root, path: file.path, index: block.index, snapshot: file.snapshot, text });
        return {
          key: at,
          title: t("conflicts.blockOf", { block: block.index + 1, n: file.blocks.length }),
          sides: [
            { name: t("conflicts.ours"), text: block.ours },
            ...(block.base === null ? [] : [{ name: t("conflicts.bothStartedFrom"), text: block.base }]),
            { name: t("conflicts.theirs"), text: block.theirs },
          ],
          actions: file.problem !== null ? [] : [
            { label: t("conflicts.takeOurs"), onPress: take({ kind: "ours" }) },
            { label: t("conflicts.takeTheirs"), onPress: take({ kind: "theirs" }) },
            { label: t("conflicts.takeBoth"), onPress: take({ kind: "both" }) },
            { label: t("conflicts.edit"), onPress: () => type(block.ours + block.theirs) },
          ],
          edit: draft === null || draft.index !== block.index || draft.snapshot !== file.snapshot ? null : {
            label: t("conflicts.whatHoldsInPlaceOf", { path: file.path, block: block.index + 1 }),
            text: draft.text,
            onText: type,
            onSave: take({ kind: "edited", text: asLines(draft.text, block.ours + block.theirs) }, true),
            onCancel: () => setEditing(null),
          },
        };
      }),
    };
  }

  function row({ checkout, conflicts }: api.ConflictReport["checkouts"][number]) {
    const { operation, files, changed } = conflicts;
    const rebase = operation?.label.startsWith("Rebase") ?? false;
    const token = operation?.token ?? null;
    const runs = operation?.runs ?? [];
    const key = checkout.root ?? "";
    const lost = [...files.map((f) => f.path), ...changed];
    return {
      key,
      title: t("conflicts.in", { label: operation?.label ?? t("conflicts.conflict"), checkout: placeOf(checkout) }),
      lines: [
        ...(!operation ? [t("conflicts.noMergeOrRebaseIs")]
          : token === null ? [t("conflicts.tervinDoesNotFinishThis")] : []),
        ...(files.length === 0 ? [t("conflicts.nothingIsLeftToResolve")]
          : rebase ? [t("conflicts.inARebaseOursIs")]
          : [t("conflicts.oursIsWhatWasHere")]),
      ],
      files: files.map((file) => fileRow(checkout, file)),
      presses: token === null ? [] : [
        asks(`${key}\u0000${token}\u0000continue`, t(rebase ? "conflicts.rebase.continue" : "conflicts.merge.continue"),
          t(rebase ? "conflicts.rebase.goesOn" : "conflicts.merge.goesOn")
            + (runs.length > 0 ? ` ${t("conflicts.itThenRuns", { runs: runs.join("; ") })}` : ""),
          async () => { await api.gitOperationContinue(checkout.root, token); return t(rebase ? "conflicts.rebase.wentOn" : "conflicts.merge.wentOn"); }),
        asks(`${key}\u0000${token}\u0000abort`, t(rebase ? "conflicts.rebase.abort" : "conflicts.merge.abort"),
          t(rebase ? "conflicts.rebase.putsBack" : "conflicts.merge.putsBack", { checkout: placeOf(checkout) })
            + (lost.length > 0 ? t("conflicts.andSoIsAnythingUncommitted", { lost: named(lost) }) : "."),
          async () => { await api.gitOperationAbort(checkout.root, token); return t(rebase ? "conflicts.rebase.aborted" : "conflicts.merge.aborted"); }),
      ],
    };
  }

  const found = report.value;
  const drawn = editing && found?.checkouts.some(({ checkout, conflicts }) => checkout.root === editing.root
    && conflicts.files.some((f) => f.path === editing.path && f.snapshot === editing.snapshot
      && f.blocks.some((block) => block.index === editing.index)));
  return {
    // Its block moved or went: the words are the person's, so they stay until put away.
    kept: !editing || !found || drawn ? null : {
      label: t("conflicts.whatYouTypedForWhich", { path: editing.path }),
      text: editing.text,
      onText: (text: string) => setEditing({ ...editing, text }),
      onClose: () => setEditing(null),
    },
    again: report.again,
    busy,
    done,
    problem: problem ?? (report.problem ? t("conflicts.conflictsCouldNotBeRead", { problem: report.problem }) : null),
    sentence: !found ? (report.problem ? null : t("conflicts.readingConflicts"))
      : found.checkouts.length > 0 ? null
      : found.unread.length > 0 ? t("conflicts.noConflictInAnyCheckout")
      : t("conflicts.noConflictInAnyCheckout2"),
    unread: (found?.unread ?? []).map(({ checkout, why }) => t("conflicts.notRead", { checkout: placeOf(checkout), why })),
    rows: (found?.checkouts ?? []).map(row),
  };
}
