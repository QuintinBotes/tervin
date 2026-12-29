/**
 * @vitest-environment jsdom
 *
 * The quick terminal's edge, size, screen and when it goes (#990), as Settings stores them. The
 * host's reading of the row is `quick.rs`'s own tests; where the window lands is not seen here.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../../lib/api";
import { QUICK_DEFAULT, QuickTerminalLook } from "./quickterminal";
import { mergeLikeTheHost } from "../../settingsrows.harness";

let row: string | null;

beforeEach(() => {
  row = null;
  vi.spyOn(api, "settingsGet").mockImplementation(async () => row);
  mergeLikeTheHost();
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    expect(key).toBe("quickTerminal");
    row = value;
  });
});

afterEach(cleanup);

async function mount() {
  const view = render(<QuickTerminalLook />);
  await act(async () => {});
  return view;
}

describe("the quick terminal's window in Settings", () => {
  it("starts_as_the_host_has_it_with_nothing_stored", async () => {
    const rust = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../../crates/tervin-app/src/quick.rs"), "utf8");
    expect(rust).toContain(`DEFAULT_SIZE: f64 = ${QUICK_DEFAULT.size};`);
    expect(rust).toMatch(/edge: Edge::Top,\s+size: DEFAULT_SIZE,\s+screen: Which::Mouse,\s+hide_on_blur: true,\s+keep_on_top: true,/);

    const view = await mount();
    expect(view.container.textContent).toContain("40% of the screen's height");
    const slider = view.getByLabelText("Quick terminal size") as HTMLInputElement;
    expect(rust).toContain(`SIZE_BOUNDS: (f64, f64) = (${slider.min}, ${Number(slider.max).toFixed(1)});`);
    expect(row).toBeNull();
  });

  it("each_choice_is_stored_without_undoing_what_the_file_changed_meanwhile", async () => {
    const view = await mount();
    fireEvent.click(view.getByText("Left"));
    await act(async () => {});
    expect(JSON.parse(row!)).toEqual({ edge: "left" });
    expect(view.container.textContent).toContain("40% of the screen's width");

    // `settings.toml` was saved while Settings stood open.
    row = JSON.stringify({ ...QUICK_DEFAULT, edge: "left", screen: "main" });
    fireEvent.click(view.getByLabelText("Hide when you go to another window"));
    fireEvent.change(view.getByLabelText("Quick terminal size"), { target: { value: "0.6" } });
    await act(async () => {});
    expect(JSON.parse(row)).toEqual({ ...QUICK_DEFAULT, edge: "left", screen: "main", hideOnBlur: false, size: 0.6 });
  });

  it("shows_what_is_stored_after_the_file_is_saved_and_after_a_choice_that_could_not_be", async () => {
    let reloaded = () => {};
    vi.spyOn(api, "on").mockImplementation(async (event, handler) => {
      if (event === "config://reloaded") reloaded = () => handler({} as never);
      return () => {};
    });
    const view = await mount();
    row = JSON.stringify({ ...QUICK_DEFAULT, edge: "left" });
    await act(async () => reloaded());
    expect(view.container.textContent).toContain("40% of the screen's width");

    vi.mocked(api.settingsSet).mockRejectedValueOnce(new Error("disk full"));
    fireEvent.click(view.getByText("Top"));
    await act(async () => {});
    expect(view.container.textContent).toContain("40% of the screen's width");
  });
});
