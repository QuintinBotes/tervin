/**
 * @vitest-environment jsdom
 *
 * A trigger the loop guard turned off, as the Triggers overlay draws it (spec 016 T075).
 *
 * The host stores it off and lists the guard's sentence among the problems
 * (`crates/tervin-app/tests/triggers_store.rs`); this is the row a person reads it on.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { Triggers } from "./Triggers";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SENTENCE =
  "Rebuild on error turned itself off at 21:43: its action was carried out 10 times within a minute, and the 11th was not. A trigger whose action makes it fire again stops here; turn it on again once it no longer does.";

describe("a tripped trigger", () => {
  it("a_tripped_trigger_reads_off_with_its_problem", async () => {
    vi.spyOn(api, "triggersList").mockResolvedValue({
      triggers: [
        {
          id: "t_loop",
          name: "Rebuild on error",
          pattern: "error",
          enabled: false,
          actions: [{ action: "run", command: "cargo build" }],
          source: "global",
          tripped: "2026-12-16T21:43:00Z",
        },
      ],
      project: [],
      project_consent: { state: "unasked" },
      problems: [{ id: "t_loop", name: "Rebuild on error", sentence: SENTENCE }],
      in_force: 0,
      max_enabled: 50,
      max_stored: 200,
      unreadable: null,
      revision: "r1",
    });
    const view = render(<Triggers />);

    const toggle = (await waitFor(() =>
      view.getByTestId("trigger-enabled-t_loop"),
    )) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(view.getByTestId("trigger-problem-t_loop").textContent).toBe(SENTENCE);
  });
});
