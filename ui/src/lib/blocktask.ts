/**
 * "Make a Task" from a Block (spec 012 US5): the New task sheet, opened filled in.
 *
 * Two routes reach it: the palette's row, on the focused pane's last finished Block, and a
 * trigger's notice, on the Block it matched in. Neither files anything and neither launches;
 * the sheet shows every word first, and the press that files it is the person's.
 */

import * as api from "./api";
import { t } from "./strings";
import { describeError, useWorkspace } from "./store";

/** What New task opens holding, and the project it was asked for in. */
export interface NewTaskFrom {
  title: string;
  body: string;
  /** Where the Block ran: a notice can be about a pane of another project. */
  cwd: string;
  root: string;
}

/** The handoff packet's own bound on a list (`handoff.rs`, `MAX_ITEMS`): a long build's errors
 *  are one cause repeated, and the Block keeps them all. */
const MAX_ITEMS = 12;

/** The title and body a finished Block gives a Task. Only what the Block recorded. */
export function taskFromBlock(block: api.Block): Pick<NewTaskFrom, "title" | "body"> {
  const command = block.command.trim().split("\n")[0]!.trim();
  const { tests, diagnostics } = block.parsed;
  const failed = (tests?.failed ?? 0) > 0 || (block.exit_code !== null && block.exit_code !== 0);
  const lines = [`From Block ${block.id}`];
  if (tests) {
    lines.push(
      `${tests.runner}: ${tests.passed} passed, ${tests.failed} failed, ${tests.skipped} skipped`,
    );
  }
  lines.push(block.exit_code === null ? "No exit code was recorded" : `Exit code ${block.exit_code}`);
  for (const found of diagnostics.slice(0, MAX_ITEMS)) {
    const at = [found.path, found.line, found.column].filter((part) => part !== null).join(":");
    lines.push(`${found.severity}: ${found.message}${found.path === null ? "" : ` (${at})`}`);
  }
  if (diagnostics.length > MAX_ITEMS) {
    lines.push(`${diagnostics.length - MAX_ITEMS} more in the Block`);
  }
  return { title: failed && command ? `Fix: ${command}` : command, body: lines.join("\n") };
}

/** Open New task on this Block, or say why not. */
export async function makeTaskFromBlock(blockId: string): Promise<void> {
  const s = useWorkspace.getState();
  // Read before the wait: the sheet is for the project the press was made in.
  const root = s.environment?.project_root ?? "";
  try {
    const block = await api.blockGet(blockId);
    if (!block || block.status === "running") {
      s.pushNotice(t("maketask.unfinished"));
      return;
    }
    s.showNewTask({ ...taskFromBlock(block), cwd: block.cwd, root });
  } catch (e: unknown) {
    s.pushNotice(t("maketask.unread", { reason: describeError(e) }));
  }
}

/** Open New task on the last Block this pane finished, or say there is none. */
export async function makeTaskFromPane(paneId: string): Promise<void> {
  const s = useWorkspace.getState();
  const backend = s.panes[paneId]?.backendId;
  try {
    const [last] = backend
      ? await api.blocksQuery({
          pane_id: backend,
          statuses: ["succeeded", "failed", "interrupted", "unknown"],
          sort: "newest_first",
          limit: 1,
        })
      : [];
    if (!last) {
      s.pushNotice(t("maketask.none"));
      return;
    }
    await makeTaskFromBlock(last.id);
  } catch (e: unknown) {
    s.pushNotice(t("maketask.unread", { reason: describeError(e) }));
  }
}
