/**
 * The words an arena lane is drawn with (spec 031), decided here and read by the surfaces.
 *
 * Every word is evidence from the lane's own Thread. A lane is a full launch of its own
 * agent, so it is priced, counted or silent exactly as that agent's adapter reports, and
 * three lanes side by side must never read as if one of them were free or one had stopped.
 */

import type { ThreadView } from "./store";
import { t } from "./strings";

/**
 * What a lane's Thread has been observed costing, as the card and Review say it.
 *
 * The newest `cost.updated` snapshot, read the way `railCost` in `App.tsx` reads it: money
 * where the runtime priced the work, otherwise every token field added up, and nothing
 * consults `capabilities.cost_reporting`, because a declaration is a promise and a snapshot
 * is the thing itself. It is read again here rather than imported because `App.tsx` imports
 * this directory, so the arrow only goes one way; the decision is still that one.
 *
 * `undefined` is a lane whose Thread this window has never held: a lane is a child of the
 * window that launched it, so after a relaunch nothing here can say whether it is running,
 * and "stopped" would be a claim nobody observed.
 */
export function laneCost(thread: ThreadView | undefined): string {
  if (!thread) return t("arena.notObservedRunningInThis");
  for (let i = thread.events.length - 1; i >= 0; i--) {
    const event = thread.events[i];
    if (event?.payload.type !== "cost.updated") continue;
    const value = (event.payload as { snapshot?: unknown }).snapshot;
    if (!value || typeof value !== "object") break;
    const snapshot = value as Record<string, unknown>;
    const number = (key: string): number | null => {
      const field = snapshot[key];
      return typeof field === "number" && Number.isFinite(field) ? field : null;
    };
    const usd = number("total_cost_usd");
    // Two decimals, the resolution money is read at, as every other cost in the product.
    if (usd !== null) return `$${usd.toFixed(2)}`;
    let tokens: number | null = null;
    for (const key of ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"]) {
      const field = number(key);
      if (field !== null) tokens = (tokens ?? 0) + field;
    }
    // Exact rather than `formatTokens`'s 3.9k: a lane row has the width, and two lanes a few
    // hundred tokens apart would otherwise read as equal.
    if (tokens !== null) return t("arena.tokensOnlyTok", { tokens: tokens.toLocaleString("en-US") });
    break;
  }
  return t("arena.notReported");
}
