/**
 * One dot for who owns this window's pseudo-terminals, and three sentences it can say.
 *
 * **There is no reconnecting state, and its absence is the whole design of this control.**
 * The design file draws an amber word between green and red, and nothing in this product
 * observes one: `DaemonSupervisor::reconnected` re-probes when a pane opens, so between a
 * lost connection and the next pane there is no attempt in flight to report. A dot that
 * said "reconnecting" would be the interface inventing an activity, which is the same
 * defect as a capability upgraded on configuration and costs more, because it is the
 * indicator a person watches when something has already gone wrong.
 *
 * **A lost connection is not an exit**, which is why the red sentence says the daemon was
 * lost and never that anything stopped. CLAUDE.md states it as an invariant about
 * `pane://supervisor-lost` and it is the same claim one zone up: this window cannot reach
 * the process holding those panes, and it does not know whether the processes are running.
 *
 * The three states are the ones Settings already draws in its supervisor row, and
 * the tones agree with it except in one place, deliberately: Settings draws a lost daemon
 * amber among a column of configuration rows, and the bar draws it red, because in the
 * chrome amber means *something is waiting on you* and nothing here is.
 *
 * **Under quiet chrome only the red dot is drawn.** Green and muted both say nothing is
 * wrong, which is what an absent dot says in a bar where every other field is absent when
 * it has nothing to report. A lost daemon is never hidden by a preference.
 *
 * Nothing is drawn before the environment has arrived. A muted dot then would say "this
 * window owns its panes", which is a claim about a read that has not answered.
 */

import type * as api from "../lib/api";
import { useWorkspace } from "../lib/store";

/** The tone class and the sentence, from the supervisor's own fields. */
function health(supervisor: api.SupervisorStatus): { tone: string; says: string } {
  // `lost` first and whatever the kind, because it is the field that moves after the
  // snapshot was taken: the kind stays `daemon` when the connection goes, and a reader
  // that asked about the kind first would draw green over a daemon nothing can reach.
  if (supervisor.lost) return { tone: "dot-red", says: `Daemon lost: ${supervisor.lost}` };
  if (supervisor.kind === "daemon") return { tone: "dot-green", says: "Daemon connected" };
  return { tone: "dot-muted", says: "This window owns its panes" };
}

export function HealthDot() {
  const supervisor = useWorkspace((s) => s.environment?.supervisor ?? null);
  const quiet = useWorkspace((s) => s.appearance.quietChrome);
  if (!supervisor) return null;
  if (quiet && !supervisor.lost) return null;

  const { tone, says } = health(supervisor);
  return (
    <span
      className={`dot ${tone}`}
      data-testid="health-dot"
      // A dot with a name rather than an `aria-hidden` mark beside a word: this is the
      // one indicator in the bar with no text next to it, so the sentence is the whole of
      // what it says and it has to be reachable without a pointer.
      role="img"
      aria-label={says}
      title={says}
    />
  );
}
