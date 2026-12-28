import { expect, it, vi } from "vitest";
import { DRAFTS, holdUnsaved, onFilesChanged, unsavedFiles, unsavedHere } from "./drafts";

// #1025: the host asks before Tervin quits, and `windowfiles.ts` tells it at each change.
it("an_edit_a_notebook_or_a_spec_keeps_itself_is_named_until_it_is_let_go", () => {
  const changed = vi.fn();
  const off = onFilesChanged(changed);
  DRAFTS.set("/repo/a.rs", "o");
  const letGo = holdUnsaved(".tervin/notebooks/release.md");
  expect(unsavedHere()).toEqual(["/repo/a.rs", ".tervin/notebooks/release.md"]);
  expect(changed).toHaveBeenCalledTimes(2);
  // Not one of the files this module keeps the text of, so nothing here can carry it along.
  expect(unsavedFiles()).toEqual(["/repo/a.rs"]);
  letGo();
  expect(changed).toHaveBeenCalledTimes(3);
  DRAFTS.clear();
  expect(unsavedHere()).toEqual([]);
  off();
});
