/**
 * @vitest-environment jsdom
 *
 * The palette limited to one kind of row (#985), by a typed prefix or by a press.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { CommandPalette, limitOf } from "./CommandPalette";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  vi.spyOn(api, "gitBranches").mockResolvedValue([
    { name: "retry-loop", is_current: false, is_remote: false, upstream: null, ahead: 0, behind: 0 } as unknown as api.Branch,
  ]);
  vi.spyOn(api, "gitLog").mockResolvedValue([]);
  vi.spyOn(api, "pathComplete").mockResolvedValue([
    { path: "src/retry.rs", is_dir: false, score: 1, indices: [] } as unknown as api.Completion,
  ]);
  vi.spyOn(api, "knowledgeSearch").mockResolvedValue({ passages: [] } as unknown as Awaited<ReturnType<typeof api.knowledgeSearch>>);
  useWorkspace.setState({ paletteOpen: true, tabs: [], panes: {}, activeTabId: null, notices: [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const settle = () => act(() => new Promise((r) => setTimeout(r, 220)));

async function open(query: string) {
  const view = render(<CommandPalette onNewPane={() => {}} />);
  fireEvent.change(view.getByTestId("palette-input"), { target: { value: query } });
  await settle();
  const kinds = () => [...new Set(view.queryAllByTestId("palette-result").map((r) => r.querySelector("span")!.textContent))];
  const on = () =>
    [...view.getByTestId("palette-limit").querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent);
  return { view, kinds, on, field: view.getByTestId("palette-input") as HTMLInputElement };
}

describe("the palette limited to one kind", () => {
  it("a_prefix_leaves_only_that_kind_and_says_which_is_on", async () => {
    const { kinds, on } = await open("Branch: retry");
    expect(kinds()).toEqual(["Branch"]);
    expect(on()).toEqual(["Branch"]);
    // The words alone are looked for, and no other source is asked.
    expect(api.pathComplete).not.toHaveBeenCalledWith(expect.stringContaining("retry"), expect.anything(), null, 30);
    expect(api.knowledgeSearch).not.toHaveBeenCalled();
  });

  it("a_press_writes_the_prefix_keeps_the_words_and_a_second_press_takes_it_off", async () => {
    const { view, kinds, on, field } = await open("retry");
    expect(kinds()).toEqual(expect.arrayContaining(["Branch", "File"]));
    expect(on()).toEqual([]);
    const press = (name: string) =>
      fireEvent.click([...view.getByTestId("palette-limit").querySelectorAll("button")].find((b) => b.textContent === name)!);

    press("File");
    await settle();
    expect(field.value).toBe("file: retry");
    expect(document.activeElement).toBe(field);
    expect(kinds()).toEqual(["File"]);
    expect(api.pathComplete).toHaveBeenLastCalledWith("retry", "files", null, 30);

    press("File");
    await settle();
    expect(field.value).toBe("retry");
    expect(on()).toEqual([]);
  });

  it("the_name_alone_lists_that_kind_and_an_empty_answer_says_it_was_limited", async () => {
    const { view, kinds, field } = await open("surface:");
    expect(kinds()).toEqual(["Surface"]);
    fireEvent.change(field, { target: { value: "surface: zzzz" } });
    await settle();
    expect(view.getByTestId("palette-empty").textContent).toContain("No Surface row matches “zzzz”");
    // Return may not put "surface: zzzz" on a prompt.
    fireEvent.keyDown(field, { key: "Enter" });
    expect(useWorkspace.getState().paletteOpen).toBe(true);
  });

  it("too_few_characters_for_a_text_search_is_not_said_to_be_no_match", async () => {
    const { view } = await open("text: ab");
    expect(view.getByTestId("palette-empty").textContent).toContain("three characters");
  });

  it("a_colon_after_anything_else_is_part_of_the_words", () => {
    expect(limitOf("fix: retry")).toEqual({ kind: null, words: "fix: retry" });
    expect(limitOf("http://x")).toEqual({ kind: null, words: "http://x" });
    expect(limitOf("file:///tmp/x")).toEqual({ kind: null, words: "file:///tmp/x" });
    expect(limitOf("ssh host: a:b")).toEqual({ kind: "SSH host", words: "a:b" });
  });
});
