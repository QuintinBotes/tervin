/**
 * @vitest-environment jsdom
 *
 * The three rows that leave the window, on a build that cannot leave it.
 *
 * These were `identity.noopener.dom.test.tsx`'s claims, and before that the application
 * menu's. Spec 048 removed the top bar the identity menu hung from, and its rows moved to
 * the foot of More with the claims unchanged: a build with no opener draws the three rows
 * dimmed with the reason on screen, never omitted, and dims nothing else.
 *
 * Its own file because the absence is arranged by `vi.mock`, which is hoisted and applies
 * to every test in the module.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Shell } from "./Shell";
import * as api from "../lib/api";
import { keymapFor } from "../lib/keymap";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { installBrowserGaps } from "../app.harness";

// A build that does not carry the plugin at all: the import rejects, which is exactly
// what `loadOpener`'s `.catch(() => null)` is written for.
vi.mock("@tauri-apps/plugin-opener", () => {
  throw new Error("no opener in this build");
});

beforeEach(() => {
  installBrowserGaps();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
  useWorkspace.setState({
    surface: "terminal",
    railExpanded: true,
    appearance: { ...DEFAULT_APPEARANCE },
    environment: { version: "1.0.2", home: "/Users/dev", project_root: "/Users/dev/tervin" } as api.ShellEnvironment,
    notices: [],
    threads: {},
    pendingApprovals: [],
    unseenLogErrors: 0,
  });
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "gitIdentity").mockResolvedValue({ name: null, email: null });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function openMore(): HTMLElement {
  render(
    <Shell keymap={keymapFor({}, [])}>
      <p />
    </Shell>,
  );
  const nav = screen.getByRole("navigation", { name: "Places" });
  act(() => fireEvent.click(within(nav).getByRole("button", { name: /^More/ })));
  return screen.getByRole("menu");
}

const disabled = (item: HTMLElement) => item.getAttribute("aria-disabled") === "true" || item.hasAttribute("data-disabled");

describe("the More menu on a build with no opener", () => {
  it("dims_every_row_that_leaves_the_window_and_says_why_at_the_foot", async () => {
    const menu = openMore();

    for (const row of ["Documentation", "Release notes", "Report an issue"]) {
      const item = within(menu).getByRole("menuitem", { name: row });
      await waitFor(() => expect(disabled(item), `${row} is still offered`).toBe(true));
    }
    // The reason is on screen, not in three tooltips: a disabled control gets no pointer
    // events, so the reader who needs the sentence is the one a `title` cannot reach.
    expect(within(menu).getByTestId("more-no-opener").textContent).toContain("no opener");
  });

  it("leaves_the_rows_that_stay_in_the_window_alone", async () => {
    const menu = openMore();
    await waitFor(() => expect(within(menu).queryByTestId("more-no-opener")).not.toBeNull());

    // The opener is one fact about the build, and reading it as a reason to dim Settings
    // would be a refusal spreading past what it is about.
    for (const row of [/^History/, /^Diagnostics/, /^Settings/, /^Keyboard shortcuts/]) {
      const item = within(menu).getByRole("menuitem", { name: row });
      expect(disabled(item), `${row} was dimmed by something that is not about it`).toBe(false);
    }
  });
});
