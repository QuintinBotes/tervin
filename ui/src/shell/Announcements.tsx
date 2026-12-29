/**
 * What the window says aloud that it does not draw: a command that ended somewhere the
 * person is not looking.
 *
 * The terminal's own live region cannot cover it, because xterm clears that region on
 * blur and the pane that just finished a build is precisely the pane not narrating it.
 * Polite, and in the document from the first frame with nothing in it, which is what
 * makes the sentence arriving an announcement and not a new node nothing was watching.
 *
 * The top bar held this region until spec 048 removed the bar. The other region, an agent
 * waiting, is the waiting slot's own.
 */

import { finishedElsewhere, OFF_SCREEN } from "@/App";
import { useMasked } from "@/lib/cover";
import { useWorkspace } from "@/lib/store";

export function Announcements() {
  const finished = useWorkspace((s) => s.finishedBlocks);
  const masked = useMasked();
  return (
    <span data-testid="finished-announcement" role="status" aria-live="polite" style={OFF_SCREEN}>
      {finishedElsewhere(finished, masked)}
    </span>
  );
}
