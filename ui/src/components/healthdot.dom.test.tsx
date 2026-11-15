/**
 * @vitest-environment jsdom
 *
 * The daemon dot: three states, three sentences, and the fourth state it refuses to have.
 *
 * The refusal is the claim worth a test of its own. The design draws an amber word between
 * green and red, and nothing in this product observes one: a window that has lost its
 * daemon re-probes when a pane opens and not before, so between the loss and the next pane
 * there is no attempt in flight to report. A dot saying "reconnecting" would be the
 * interface inventing an activity, on the one indicator a person looks at when something
 * has already gone wrong.
 *
 * Mounted on its own: it is a function of one field of the store and nothing else.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { HealthDot } from "./HealthDot";

/** The environment, with only the supervisor the test is about set. */
function environment(supervisor: api.SupervisorStatus): api.ShellEnvironment {
  return { supervisor, project_root: "/Users/dev/proj" } as api.ShellEnvironment;
}

function dot(): HTMLElement | null {
  const { container } = render(<HealthDot />);
  return container.querySelector<HTMLElement>('[data-testid="health-dot"]');
}

beforeEach(() => {
  useWorkspace.setState({
    environment: undefined,
    // Quiet chrome off, which is not the shipped default: it hides the two sentences that
    // say nothing is wrong, and this file is about all three. What it hides and what it
    // may not is `quiet chrome, in the top bar` in `shell.dom.test.tsx`.
    appearance: { ...DEFAULT_APPEARANCE, quietChrome: false },
  });
});

afterEach(() => cleanup());

describe("what the dot says about who owns the panes", () => {
  it("says_the_daemon_is_connected_only_while_a_daemon_answered_and_is_reachable", () => {
    useWorkspace.setState({
      environment: environment({
        kind: "daemon",
        socket: "/tmp/tervin.sock",
        reason: null,
        lost: null,
      }),
    });

    const el = dot()!;
    expect(el.className).toContain("dot-green");
    // The same sentence in both, because a dot with no words beside it has to be
    // reachable without a pointer as well as with one.
    expect(el.getAttribute("aria-label")).toBe("Daemon connected");
    expect(el.title).toBe("Daemon connected");
  });

  it("names_the_reason_a_daemon_was_lost_and_never_claims_anything_exited", () => {
    useWorkspace.setState({
      environment: environment({
        kind: "daemon",
        socket: "/tmp/tervin.sock",
        reason: null,
        // The supervisor's own words, passed through: Tervin did not decide this and does
        // not paraphrase it.
        lost: "connection reset by peer",
      }),
    });

    const el = dot()!;
    expect(el.className).toContain("dot-red");
    expect(el.title).toBe("Daemon lost: connection reset by peer");
    // A lost connection is not an exit. This window cannot reach the process holding
    // those panes and does not know whether the processes are running, and a dot that
    // said a shell had ended would be the invariant `pane://supervisor-lost` exists for,
    // broken one zone up.
    for (const forbidden of ["exit", "stopped", "died", "reconnect"]) {
      expect(el.title.toLowerCase(), `the dot says "${forbidden}"`).not.toContain(forbidden);
    }
  });

  it("says_this_window_owns_its_panes_when_no_daemon_is_involved", () => {
    useWorkspace.setState({
      environment: environment({
        kind: "window",
        socket: null,
        reason: "No daemon was asked for.",
        lost: null,
      }),
    });

    const el = dot()!;
    expect(el.className).toContain("dot-muted");
    expect(el.title).toBe("This window owns its panes");
  });

  it("draws_nothing_at_all_before_the_environment_has_answered", () => {
    // Not a muted dot, which would say "this window owns its panes": a claim about a
    // read that has not come back yet.
    expect(dot()).toBeNull();
  });
});
