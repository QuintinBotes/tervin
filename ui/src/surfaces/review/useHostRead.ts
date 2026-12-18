import { useCallback, useEffect, useRef, useState } from "react";
import { describeError, useWorkspace } from "../../lib/store";

/**
 * One read of the host that follows the open project: its last answer, or why it has none.
 *
 * `read` is null where there is nothing to ask for, and must be stable between renders,
 * because a new one is a new question. An answer for a project this window has since left
 * is never drawn: the state carries what it answered and is ignored for anything else.
 */
export function useHostRead<T>(read: (() => Promise<T>) | null) {
  const project = useWorkspace((s) => `${s.projectSwitches}\u0000${s.environment?.project_root ?? ""}`);
  const [asked, setAsked] = useState(0);
  const [answer, setAnswer] = useState<{ project: string; read: unknown; value: T | null; problem: string | null } | null>(null);
  // StrictMode replays the mount effect. Reuse its request: even a read can start
  // several CLI processes. A refresh or a change of project is a different request.
  const pending = useRef<{ project: string; read: typeof read; asked: number; promise: Promise<T> } | null>(null);
  useEffect(() => {
    if (!read) {
      pending.current = null;
      return;
    }
    let live = true;
    const last = pending.current;
    const request = last && last.project === project && last.read === read && last.asked === asked
      ? last : { project, read, asked, promise: read() };
    pending.current = request;
    request.promise.then(
      (value) => { if (live) setAnswer({ project, read, value, problem: null }); },
      (error: unknown) => { if (live) setAnswer({ project, read, value: null, problem: describeError(error) }); },
    );
    return () => { live = false; };
  }, [read, project, asked]);
  const current = answer !== null && answer.project === project && answer.read === read ? answer : null;
  return {
    value: current?.value ?? null,
    problem: current?.problem ?? null,
    loading: read !== null && current === null,
    again: useCallback(() => setAsked((n) => n + 1), []),
  };
}
