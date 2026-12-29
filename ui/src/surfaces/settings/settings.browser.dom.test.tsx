/**
 * @vitest-environment jsdom
 *
 * Settings, Browser (#1038): what it says of the window that keeps sign-ins, and the second press
 * Forget takes. What is deleted is held in `crates/tervin-app/src/browser_profile.rs`.
 */

import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../../lib/api";
import { BrowserSection } from "./browser";

const none: api.BrowserProfileStatus = { unavailable: null, there: false, last_used_ms: null, open: false, sites: null };

async function draw(over: Partial<api.BrowserProfileStatus>) {
  cleanup();
  vi.spyOn(api, "browserProfileStatus").mockResolvedValue({ ...none, ...over });
  const view = render(<BrowserSection />);
  await act(async () => {});
  return view.container.textContent!;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("says_what_is_kept_and_names_the_sites_only_while_the_window_is_open", async () => {
  expect(await draw({ unavailable: "Needs macOS 26." })).toContain("Needs macOS 26.");
  expect(screen.queryByTestId("kept-sign-ins-settings")).toBeNull();
  expect(await draw({})).toContain("Nothing is kept.");
  expect(screen.queryByRole("button", { name: "Forget everything" })).toBeNull();
  const kept = { there: true, last_used_ms: 1_700_000_000_000 };
  expect(await draw(kept)).toContain("listed only while the window is open");
  expect(await draw({ ...kept, open: true, sites: ["a.test", "b.test"] })).toContain("a.test, b.test");
  expect(await draw({ ...kept, open: true })).not.toContain("No site has anything kept");
  expect(await draw({ there: true })).toContain("its file is gone");
});

it("forget_takes_a_second_press_and_says_what_is_left", async () => {
  await draw({ there: true, last_used_ms: 1_700_000_000_000 });
  const left = "Not everything was deleted. Still there: the key.";
  const forget = vi.spyOn(api, "browserProfileForget").mockRejectedValue({ code: "browser_profile", message: left });
  fireEvent.click(screen.getByRole("button", { name: "Forget everything" }));
  expect(forget).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Forget" }));
  await act(async () => {});
  expect(forget).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("alert").textContent).toBe(left);
});
