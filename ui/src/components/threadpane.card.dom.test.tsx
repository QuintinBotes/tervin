/**
 * @vitest-environment jsdom
 *
 * A Thread's pane with an approval at its foot. jsdom lays nothing out, so this holds the rule that
 * keeps the two apart; that they are apart was seen in the real window.
 */

import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPane } from "./ThreadPane";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("the_panel_scrolls_in_the_rows_it_is_left_and_never_draws_over_the_approval", () => {
  vi.spyOn(api, "threadInfo").mockResolvedValue(null);
  useWorkspace.setState({
    threads: {
      thr_a: {
        id: "thr_a", profileId: "p", runtimeId: "codex", title: "a", state: "idle", events: [],
        capabilities: null, permissions: null, paneId: null, info: null,
      } as unknown as ThreadView,
    },
  });
  render(<ThreadPane paneId="pane-a" threadId="thr_a" active shown onFocus={() => {}} />);
  const panel = screen.getByTestId("thread-pane-panel");
  expect(panel.contains(screen.getByTestId("thread-composer"))).toBe(true);
  expect(panel.className).toContain("overflow-y-auto");
});
