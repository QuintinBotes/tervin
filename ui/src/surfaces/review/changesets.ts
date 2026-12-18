/**
 * What Review lists as a change set, and how many there are, for the sidebar's count
 * (spec 048 T076).
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

/**
 * Whether an agent's copy is read as a change set: a Thread holds it and git did not report
 * it clean. A copy git could not ask about is read, so it counts until it is read clean.
 */
export function isChangeSetCopy(w: api.KeptWorktree): boolean {
  return w.in_use && w.uncommitted !== 0;
}

/**
 * The project (when it has anything uncommitted) plus each copy {@link isChangeSetCopy}
 * accepts. Asked again whenever the project's status is refreshed, never on a timer:
 * `thread_worktrees` already carries each copy's count, so no diff is read for it.
 */
export function useChangeSetCount(): number {
  const status = useWorkspace((s) => s.gitStatus);
  const [copies, setCopies] = useState(0);
  useEffect(() => {
    let live = true;
    api.threadWorktrees().then(
      (kept) => { if (live) setCopies(kept.filter(isChangeSetCopy).length); },
      // Unread is not zero changed, but a count nobody can defend is not drawn either.
      () => { if (live) setCopies(0); },
    );
    return () => { live = false; };
  }, [status]);
  return (status && status.files.length > 0 ? 1 : 0) + copies;
}
