/**
 * @vitest-environment jsdom
 *
 * The first-run page (#570): shown at the first launch, not at the next, and back from
 * Help in the palette whenever it is asked for.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import { useWorkspace } from "../lib/store";

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(resetWorkspace);

afterEach(() => {
  cleanup();
  // Back to what every other test mounting `App` assumes.
  localStorage.setItem("tervin.welcomed", "1");
});

describe("the first-run page", () => {
  it("opens_at_the_first_launch_says_the_three_things_and_not_at_the_next", async () => {
    localStorage.removeItem("tervin.welcomed");
    const first = await mountApp();
    const page = first.getByTestId("welcome");
    expect(page.textContent).toContain("Where agents are started");
    expect(page.textContent).toContain("What “observed” means");
    expect(page.textContent).toContain("Off until you turn them on");
    // It holds the keyboard like every other overlay.
    expect(useWorkspace.getState().welcomeOpen).toBe(true);

    fireEvent.click(within(page).getByTestId("welcome-close"));
    expect(first.queryByTestId("welcome")).toBeNull();
    cleanup();

    resetWorkspace();
    const second = await mountApp();
    expect(second.queryByTestId("welcome")).toBeNull();
  });

  it("comes_back_from_help_in_the_palette", async () => {
    const view = await mountApp();
    expect(view.queryByTestId("welcome")).toBeNull();
    act(() => useWorkspace.getState().setPalette(true));
    fireEvent.change(view.getByTestId("palette-input"), { target: { value: "welcome" } });
    const row = view
      .getAllByTestId("palette-result")
      .find((r) => r.textContent?.includes("Welcome to Tervin"));
    expect(row, "no Welcome row under Help").toBeDefined();
    fireEvent.click(row!);
    expect(view.getByTestId("welcome")).toBeDefined();
  });
});
