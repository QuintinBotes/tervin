/**
 * The pinned Agents panel's reads: `useAgents()`, the Agents surface's own hook, so a card
 * here and a row there are one derivation. Drawn by `design/tervin/Agents.tsx`.
 */

import { PinnedAgentsPanel } from "../../design/tervin/Agents";
import { useWorkspace } from "../../lib/store";
import { useAgents } from "./useAgents";

export function PinnedAgents() {
  const agents = useAgents();
  const close = useWorkspace((s) => s.setAgentsPanel);
  return <PinnedAgentsPanel rows={agents.rows} onClose={() => close(false)} />;
}
