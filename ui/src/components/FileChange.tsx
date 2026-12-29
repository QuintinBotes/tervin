/**
 * The bar the explorer opens to make, rename or trash one entry (#989).
 *
 * A bar in the column and not a dialog: what it is about is a row two inches below it, and a
 * field in the column already keeps its own keys, as the search field does. Nothing reaches the
 * host before its button or Return in its field. A name came from the disk, so it is drawn through
 * `Literal`, which names a character that would hide or reorder the rest.
 */

import { useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { visibleRuns } from "../lib/layouts";
import { t } from "../lib/strings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Literal } from "@/design/tervin/Literal";
import { setPaneFile } from "../lib/filepane";
import { DRAFTS, isUnder, moveDrafts, unsavedUnder } from "./drafts";

/** What was asked for. `at` is the folder something is made in, or the entry it is about. */
export interface FileChange {
  kind: "file" | "folder" | "rename" | "trash";
  at: string;
  name: string;
  isDir: boolean;
}

export function FileChangeBar({
  change,
  onDone,
  onCancel,
}: {
  change: FileChange;
  /** `to` is where the entry is now, or null when it went to the Trash. */
  onDone: (to: string | null) => void;
  onCancel: () => void;
}) {
  const { kind, at, name } = change;
  const [typed, setTyped] = useState(kind === "rename" ? name : "");
  const [busy, setBusy] = useState(false);
  const unsaved = kind === "rename" || kind === "trash" ? unsavedUnder(at) : [];
  const ready = !busy && (kind === "trash" || (typed.trim() !== "" && !(kind === "rename" && typed === name)));

  async function go() {
    if (!ready) return;
    // What the sentence above was about. An edit made after this press was not in it.
    const agreed = unsaved.map((path) => [path, DRAFTS.get(path)] as const);
    const s = useWorkspace.getState();
    // The window's own spelling of the path, which is what its rows, tabs and edits are keyed by.
    const to = kind === "rename" ? `${at.slice(0, at.lastIndexOf("/"))}/${typed}` : `${at}/${typed}`;
    // An edit to a file that has since gone is still kept under its name, and nothing may
    // replace it unasked.
    if (kind === "rename" && unsaved.length > 0 && unsavedUnder(to).some((path) => !unsaved.includes(path))) {
      s.pushNotice(t("explorer.change.editThere"));
      return;
    }
    setBusy(true);
    try {
      if (kind === "trash") await api.fsTrash(at);
      else if (kind === "rename") await api.fsRename(at, typed);
      else await api.fsCreate(at, typed, kind === "folder");
    } catch (e) {
      s.pushNotice(describeError(e));
      setBusy(false);
      return;
    }
    if (kind === "rename" || kind === "trash") {
      const now = useWorkspace.getState();
      for (const open of now.openFiles) if (isUnder(open, at)) now.closeFile(open);
      if (kind === "trash") for (const [path, text] of agreed) if (DRAFTS.get(path) === text) DRAFTS.delete(path);
      for (const path of kind === "rename" ? moveDrafts(at, to) : unsavedUnder(at)) {
        now.pushNotice(t("explorer.change.editLeft", { path }));
      }
      // After the edits, so the pane opens the new name with its text.
      if (kind === "rename") {
        for (const { id, content } of Object.values(now.panes)) {
          if (content?.kind === "file" && isUnder(content.path, at)) setPaneFile(id, to + content.path.slice(at.length));
        }
      }
    }
    onDone(kind === "trash" ? null : to);
  }

  return (
    <form
      className="flex min-w-0 flex-none flex-col gap-2 border-b px-4 py-2 text-xs"
      data-testid="explorer-change"
      onSubmit={(e) => {
        e.preventDefault();
        void go();
      }}
      onKeyDown={(e) => {
        // Stopped here for the reason the search field gives: the pane is one keypress away.
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        // Asked for already, and no longer this bar's to call off.
        if (!busy) onCancel();
      }}
    >
      <div className="min-w-0 text-foreground [overflow-wrap:anywhere]">
        {t(`explorer.change.${kind}.title`)} <Literal text={name} />
        {kind === "trash" && change.isDir && <> {t("explorer.change.trash.folder")}</>}
      </div>
      {unsaved.length > 0 && (
        <div className="text-pretty text-foreground" data-testid="explorer-change-unsaved">
          {t(kind === "trash" ? "explorer.change.trash.unsaved" : "explorer.change.rename.unsaved", {
            n: unsaved.length,
          })}
        </div>
      )}
      {kind !== "trash" && (
        <Input
          autoFocus
          data-testid="explorer-change-name"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          aria-label={t("explorer.change.name")}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          className="min-h-0 min-w-0 font-mono text-xs"
        />
      )}
      {kind !== "trash" && visibleRuns(typed).some((run) => typeof run !== "string") && (
        // A field draws a direction character by obeying it.
        <div className="min-w-0 text-foreground [overflow-wrap:anywhere]" data-testid="explorer-change-reads">
          {t("explorer.change.reads")} <Literal text={typed} />
        </div>
      )}
      {busy && <div data-testid="explorer-change-busy">{t("explorer.change.busy")}</div>}
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button
          type="submit"
          size="xs"
          variant={kind === "trash" ? "destructive" : "outline"}
          disabled={!ready}
          title={ready || busy ? undefined : t("explorer.change.needsName")}
          data-testid="explorer-change-go"
        >
          {t(`explorer.change.${kind}.go`)}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          // Focus lands on the way out of the one bar that takes something away.
          autoFocus={kind === "trash"}
          data-testid="explorer-change-cancel"
          disabled={busy}
          onClick={onCancel}
        >
          {t(kind === "trash" ? "explorer.change.keep" : "explorer.change.cancel")}
        </Button>
      </div>
    </form>
  );
}
