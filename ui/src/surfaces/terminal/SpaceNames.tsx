/** The spaces of this window by name, with what waits in each. Nothing at all with one (#930). */

import { SpaceTabs } from "../../design/tervin/SpaceTabs";
import { goToSpace, renameSpace } from "../../lib/asides";
import { broadcastIn } from "../../lib/broadcasttabs";
import { listPanes } from "../../lib/panes";
import { spaceHere, spacesInUse } from "../../lib/spaces";
import { paneWantsYou, useWorkspace } from "../../lib/store";

export function SpaceNames() {
  const s = useWorkspace();
  const spaces = spacesInUse(s);
  if (spaces.length < 2) return null;
  return (
    <SpaceTabs
      spaces={spaces.map((space) => ({
        ...space,
        waiting: s.tabs
          .filter((tab) => tab.space === space.id && tab.root)
          .flatMap((tab) => listPanes(tab.root!))
          .filter((id) => paneWantsYou(s, id)).length,
        // A tab out of sight in another space cannot say it is typed into, so the name does.
        broadcast: s.tabs.some((tab) => tab.space === space.id && broadcastIn(s, tab) !== null),
      }))}
      here={spaceHere(s)}
      onGo={(id) => goToSpace(useWorkspace, id)}
      onRename={(id, name) => renameSpace(useWorkspace, id, name)}
    />
  );
}
