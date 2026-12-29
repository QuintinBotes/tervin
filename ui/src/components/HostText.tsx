/**
 * One file or one diff a host answered with (spec 057, slice 2), over the window as a local file
 * is. It is text that machine sent: there is no path of this Mac behind it, nothing to save, and it
 * is gone when this closes.
 */

import { Button } from "@/components/ui/button";
import { CommandDialog } from "@/components/ui/command";
import { DiffView } from "@/design/tervin/DiffView";
import { Literal } from "@/design/tervin/Literal";
import type { HostFound } from "../lib/api";
import { heardAt } from "../lib/hostpane";
import { useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { FileView } from "./FileView";
import { HostNotes } from "./HostProject";

const QUIET = "px-4 py-3 text-xs text-pretty text-muted-foreground [overflow-wrap:anywhere]";

export function HostText({ shown }: { shown: NonNullable<ReturnType<typeof useWorkspace.getState>["hostText"]> }) {
  const close = () => useWorkspace.setState({ hostText: null });
  const { host, title, answer, line } = shown;
  return (
    <CommandDialog label={`${host}: ${title}`} onClose={close} className="w-[min(860px,94vw)]">
      <div className="flex min-w-0 flex-none items-center gap-2 border-b px-4 py-2 text-xs">
        <span className="min-w-0 flex-1 font-mono [overflow-wrap:anywhere]"><Literal text={title} /></span>
        <Button variant="outline" size="xs" onClick={close}>{t("hostRead.close")}</Button>
      </div>
      <p className="m-0 flex-none px-4 py-2 text-xs text-muted-foreground">
        {t("hostRead.says", { host, at: heardAt(answer.at) })}
      </p>
      <HostNotes answer={answer} />
      <div className="min-h-0 flex-1 overflow-auto" data-testid="host-text" tabIndex={0} role="region" aria-label={title}>
        <Body found={answer.found} whole={answer.notes.length === 0} line={line} />
      </div>
    </CommandDialog>
  );
}

/** Git counts a line at each `\n`, and the view draws one at a carriage return alone too. */
const rowOf = (text: string, line: number) =>
  text.split("\n").slice(0, line - 1).map((one) => `${one}\n`).join("").split(/\r\n?|\n/).length;

function Body({ found, whole, line }: { found: HostFound; whole: boolean; line: number | null }) {
  if (found.kind === "file") {
    return found.text === "" ? (
      <p className={QUIET}>{t("hostRead.emptyFile")}</p>
    ) : (
      <div className="px-4 py-2"><FileView text={found.text} at={line === null ? null : { line: rowOf(found.text, line) }} /></div>
    );
  }
  if (found.kind !== "diff") return null;
  if (found.files.every((file) => file.hunks.length === 0 && !file.binary && file.kind !== "unmerged")) {
    return whole && <p className={QUIET}>{t("hostRead.noDiff")}</p>;
  }
  return found.files.map((file, i) =>
    file.binary || (file.kind === "unmerged" && file.hunks.length === 0) ? (
      <p key={i} className={QUIET}>{t(file.binary ? "hostRead.binary" : "hostRead.unmerged", { path: file.path })}</p>
    ) : (
      <DiffView key={i} hunks={file.hunks} outsider />
    ),
  );
}
