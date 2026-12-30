/**
 * The paste ring: what it keeps, what it drops, and what it cannot reach.
 *
 * The last of those is the reason this file has a static assertion in it. "It lives in
 * memory, not in SQLite, and is cleared on quit" is a claim about the *absence* of a code
 * path, and absence is what a behavioural test is worst at proving — the list is empty
 * after a relaunch whether the write never happened or the read is broken. So the claim is
 * made where it is decidable: the module imports nothing, so it can call nothing, so there
 * is no persistence to get wrong. Same register as `exports.reachable.test.ts`, one file
 * across.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PASTE_HISTORY_CAP, clear, entries, record, summarise } from "./pasteboard";

// Module state outlives a test, which is the whole point of it and would otherwise let
// one test's entries decide another's assertions.
beforeEach(clear);

describe("what the ring keeps", () => {
  it("offers_the_most_recent_text_first", () => {
    record("git status");
    record("cargo test --workspace");

    expect(entries()).toEqual(["cargo test --workspace", "git status"]);
  });

  it("drops_the_oldest_entry_once_the_cap_is_reached", () => {
    for (let i = 1; i <= PASTE_HISTORY_CAP + 3; i++) record(`entry ${i}`);

    const kept = entries();
    expect(kept).toHaveLength(PASTE_HISTORY_CAP);
    // The three that fell off are the three oldest, and nothing newer went with them.
    expect(kept[0]).toBe(`entry ${PASTE_HISTORY_CAP + 3}`);
    expect(kept[PASTE_HISTORY_CAP - 1]).toBe("entry 4");
    expect(kept).not.toContain("entry 3");
  });

  it("moves_text_pasted_again_to_the_front_rather_than_listing_it_twice", () => {
    record("ssh build-server");
    record("git status");
    record("ssh build-server");

    // One entry, not two: the same command pasted into four panes is one thing you
    // pasted, and four rows saying so would be a sixth of the list spent on it.
    expect(entries()).toEqual(["ssh build-server", "git status"]);
  });

  it("does_not_record_an_empty_copy", () => {
    record("");

    expect(entries()).toEqual([]);
  });

  it("keeps_whitespace_because_somebody_pasted_it_on_purpose", () => {
    record("    ");

    expect(entries()).toEqual(["    "]);
  });

  it("forgets_everything_when_it_is_cleared", () => {
    record("export AWS_SECRET_ACCESS_KEY=redacted");
    clear();

    expect(entries()).toEqual([]);
  });

  it("hands_out_a_copy_a_caller_cannot_edit_the_list_through", () => {
    record("git status");
    const taken = entries();
    taken.push("never recorded");

    expect(entries()).toEqual(["git status"]);
  });
});

describe("what a row says about an entry", () => {
  it("counts_a_single_line_paste_in_characters_alone", () => {
    expect(summarise("git status")).toEqual({
      preview: "git status",
      lines: 1,
      characters: 10,
    });
  });

  it("counts_the_lines_of_a_multi_line_paste_the_way_the_paste_dialog_does", () => {
    // `pasteNeedsConfirmation` calls this two lines and the dialog says so out loud a
    // second before this row is drawn. A trailing newline is how a deliberate "run this"
    // paste looks, and counting it as a third line would make one of the two wrong.
    const summary = summarise("echo one\necho two\n");

    expect(summary).toMatchObject({ lines: 2, characters: 18 });
    expect(summary.preview).toBe("echo one");
  });

  it("previews_the_first_line_with_anything_on_it", () => {
    // A paste copied out of a document often starts blank; a row drawing that would be
    // an empty row among other empty rows.
    expect(summarise("\n\n  cargo fmt  \nnext").preview).toBe("cargo fmt");
  });

  it("has_no_preview_to_show_for_text_that_is_only_newlines", () => {
    // Nothing to draw, and the size is what the row shows instead — never a blank row.
    expect(summarise("\n\n\n")).toEqual({ preview: "", lines: 3, characters: 3 });
  });
});

describe("what the ring cannot reach", () => {
  it("imports_nothing_so_there_is_no_path_out_of_the_process", () => {
    const source = readFileSync(new URL("./pasteboard.ts", import.meta.url), "utf8");

    // Every route off this machine and onto disk starts with an import: `./api` for the
    // IPC boundary and the SQLite behind it, `./store` for anything persisted through
    // `settingsSet`. A module with no import statement has none of them, which is what
    // makes "cleared on quit" true by construction rather than by a delete path.
    const imports = source.match(/^\s*import\b.*$/gm) ?? [];
    expect(
      imports,
      `pasteboard.ts now imports something. The list holds credentials and its whole ` +
        `safety property is that it cannot leave the process, so an import here needs ` +
        `to be argued for rather than added: ${imports.join(" / ")}`,
    ).toEqual([]);
  });
});
