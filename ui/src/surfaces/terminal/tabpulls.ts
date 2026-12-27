/**
 * Whether side tabs may ask GitHub for their pull requests (#974). Off until a person turns it on.
 *
 * A row of its own and not a field of the appearance record, which each window writes whole from its
 * own copy: another window changing its font size would put back a yes taken back here. The host
 * reads the same row before every request, and what is drawn is what was stored.
 */

import { create } from "zustand";
import * as api from "../../lib/api";

const KEY = "tabs.pullRequests";

export const useTabPulls = create<{ on: boolean }>()(() => ({ on: false }));

/** One at a time, so a read begun before a press cannot land after it. */
let turn: Promise<void> = Promise.resolve();
function inTurn(step: () => Promise<void>): Promise<void> {
  const done = turn.then(step);
  turn = done.catch(() => {});
  return done;
}

export const loadTabPulls = (): Promise<void> =>
  inTurn(async () => useTabPulls.setState({ on: (await api.settingsGet(KEY)) === "true" })).catch(() => {});

/** Rejects where it could not be stored, and then the switch stays where the host still has it. */
export const setTabPulls = (on: boolean): Promise<void> =>
  inTurn(async () => {
    await api.settingsSet(KEY, String(on));
    useTabPulls.setState({ on });
  });
