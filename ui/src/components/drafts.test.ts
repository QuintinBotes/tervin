import { beforeEach, expect, it, vi } from "vitest";
import * as api from "../lib/api";
import { DRAFTS, holdUnsaved, moveDrafts } from "./drafts";

const told: string[][] = [];
const settled = () => new Promise((done) => setTimeout(done));

beforeEach(async () => {
  vi.spyOn(api, "unsavedFilesSet").mockImplementation(async (paths) => void told.push(paths));
  DRAFTS.clear();
  await settled();
  told.length = 0;
});

// #1025: the host asks before Tervin quits, and an edit lives nowhere but here.
it("the_host_is_told_which_files_have_unsaved_changes_and_not_on_every_key", async () => {
  DRAFTS.set("/repo/a.rs", "o");
  await settled();
  DRAFTS.set("/repo/a.rs", "on");
  await settled();
  expect(told).toEqual([["/repo/a.rs"]]);

  moveDrafts("/repo/a.rs", "/repo/b.rs");
  await settled();
  expect(told.at(-1)).toEqual(["/repo/b.rs"]);
  DRAFTS.delete("/repo/b.rs");
  await settled();
  expect(told.at(-1)).toEqual([]);
  expect(told).toHaveLength(3);
});

it("a_list_the_host_did_not_hear_is_sent_again", async () => {
  vi.useFakeTimers();
  vi.mocked(api.unsavedFilesSet).mockRejectedValueOnce(new Error("no"));
  DRAFTS.set("/repo/a.rs", "o");
  await vi.advanceTimersByTimeAsync(0);
  expect(told).toEqual([]);
  await vi.advanceTimersByTimeAsync(1000);
  vi.useRealTimers();
  expect(told).toEqual([["/repo/a.rs"]]);
});

it("an_edit_a_notebook_or_a_spec_keeps_itself_is_named_until_it_is_let_go", async () => {
  const letGo = holdUnsaved(".tervin/notebooks/release.md");
  await settled();
  expect(told.at(-1)).toEqual([".tervin/notebooks/release.md"]);
  letGo();
  await settled();
  expect(told.at(-1)).toEqual([]);
});
