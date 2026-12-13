import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";

type Read = { value: api.ProjectNotes } | { problem: string } | null;

/**
 * The notes about the open project: what an agent proposed and what a person approved.
 *
 * Read on arrival, when the project moves and when the window takes focus. An agent's
 * process writes the row and tells this window nothing, and a note nobody has decided is
 * not worth a timer.
 */
export function useKnowledge() {
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  const [read, setRead] = useState<Read>(null);
  /** What the last press did, in a sentence. */
  const [said, setSaid] = useState<string | null>(null);
  const turn = useRef(0);

  const reread = useCallback(() => {
    const mine = ++turn.current;
    const keep = (value: Read) => { if (mine === turn.current) setRead(value); };
    api.memoryList().then((value) => keep({ value }), (error: unknown) => keep({ problem: describeError(error) }));
  }, []);

  useEffect(() => {
    setRead(null);
    setSaid(null);
    reread();
    window.addEventListener("focus", reread);
    return () => {
      turn.current += 1;
      window.removeEventListener("focus", reread);
    };
  }, [project, reread]);

  /** Whether the press did what it said, so an editor knows to empty itself. */
  async function press(change: Promise<api.NoteChange>): Promise<boolean> {
    try {
      const done = await change;
      // The row is kept when the file was not written, and the two are said apart.
      setSaid(done.problem ?? (done.written ? t("diagnostics.knowledge.written", { path: done.written }) : null));
      return true;
    } catch (error) {
      setSaid(describeError(error));
      return false;
    } finally {
      reread();
    }
  }

  const held = read !== null && "value" in read ? read.value : null;
  const notes = (state: api.NoteState) => (held?.notes ?? []).filter((note) => note.state === state);
  return {
    project,
    sentence: read === null ? t("diagnostics.knowledge.reading")
      : "problem" in read ? t("diagnostics.knowledge.unread", { detail: read.problem })
        : t("diagnostics.knowledge.line", { path: read.value.path }),
    ready: held !== null,
    said,
    proposed: notes("proposed"), approved: notes("approved"), refused: notes("refused"),
    approve: (id: string) => press(api.memoryDecide(id, true, "")),
    refuse: (id: string, reason: string) => press(api.memoryDecide(id, false, reason)),
    add: (text: string) => press(api.memoryAppend(held?.project ?? "", text)),
    promote: async (id: string, name: string): Promise<boolean> => {
      try {
        const path = await api.memoryPromote(id, name);
        setSaid(t("diagnostics.knowledge.written", { path }));
        return true;
      } catch (error) {
        setSaid(describeError(error));
        return false;
      } finally {
        reread();
      }
    },
  };
}
