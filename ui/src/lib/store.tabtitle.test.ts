/**
 * Which titles a tab shortens, and which it must leave exactly as written.
 *
 * The report this answers is a screenshot: a strip carrying `Shell · 2` beside a tab
 * reading `quintinbotes@Quintins-MacBook-Pro:~/Projects/tervin`, which is what zsh's
 * stock `%n@%m:%~` writes into OSC 0 at every prompt. Sixty characters of which the last
 * eight identify the tab, in a box that truncates from the right.
 *
 * The rule is about *shape* and these are the shapes, not a list of examples that
 * happened to come up. Two failures are possible and only one of them is visible: cutting
 * too little leaves the strip as it was, and cutting too much silently renames a tab that
 * a program had named deliberately. So the second half of this file is longer than the
 * first — every case in it is a title that must survive untouched.
 */

import { describe, expect, it } from "vitest";
import { shortTabTitle, tabDisplayTitle, tabFullTitle, type Pane, type Tab } from "./store";

/** A tab focused on one pane, which is the only arrangement this function reads. */
function tab(over: Partial<Tab> = {}): Tab {
  return {
    id: "tab-1",
    title: "Shell",
    titlePinned: false,
    root: null,
    activePaneId: "pane-1",
    zoomedPaneId: null,
    ...over,
  };
}

function panes(oscTitle?: string): Record<string, Pane> {
  return {
    "pane-1": {
      id: "pane-1",
      title: "Shell",
      oscTitle,
      cwd: "/repo",
      threadId: null,
      exited: false,
      exitCode: null,
      bell: false,
    },
  };
}

describe("a title that is a path", () => {
  it("keeps_the_last_segment_and_drops_the_user_and_host_in_front_of_it", () => {
    // The screenshot, exactly.
    expect(shortTabTitle("quintinbotes@Quintins-MacBook-Pro:~/Projects/tervin")).toBe(
      "tervin",
    );
    // bash writes the same shape from `\u@\h:\w`, and fish's is the tail alone.
    expect(shortTabTitle("me@host:/srv/build-server")).toBe("build-server");
    expect(shortTabTitle("~/work/site")).toBe("site");
    expect(shortTabTitle("/Users/q/Projects/tervin")).toBe("tervin");
  });

  it("answers_the_two_roots_with_themselves_rather_than_with_nothing", () => {
    // `/` and `~` have no last segment. A tab with an empty label is unclickable in
    // practice, which is the same reason `setPaneTitle` refuses an empty title.
    expect(shortTabTitle("~")).toBe("~");
    expect(shortTabTitle("/")).toBe("/");
    expect(shortTabTitle("q@host:~")).toBe("~");
  });

  it("survives_a_trailing_slash_a_hand_set_title_can_have", () => {
    // `%~` never writes one; `printf '\033]0;~/src/'` does.
    expect(shortTabTitle("~/src/")).toBe("src");
  });

  it("keeps_a_directory_name_with_a_space_in_it_whole", () => {
    expect(shortTabTitle("~/My Documents/site")).toBe("site");
  });
});

describe("a title that is not a path", () => {
  it("is_returned_exactly_as_the_program_wrote_it", () => {
    // The half that matters more. A program that names itself has said something the
    // tab cannot improve on, and every one of these is a real title.
    for (const title of [
      "build",
      "vim",
      "file.rs (~/proj) - VIM",
      "nvim ~/src/main.rs",
      "deploy@staging",
      "npm run dev",
      "ssh prod",
      "1. bash",
    ]) {
      expect(shortTabTitle(title)).toBe(title);
    }
  });

  it("leaves_a_sentence_that_merely_opens_with_a_tilde_alone", () => {
    // The reason the test is `~/` and not `~`. Without it this would answer "home",
    // which is a tab renamed by a coincidence of punctuation.
    expect(shortTabTitle("~ is home")).toBe("~ is home");
  });

  it("does_not_treat_a_bare_at_sign_as_a_user_and_host", () => {
    // The prefix is dropped only when a path follows it, so this keeps both halves.
    expect(shortTabTitle("agent@thread")).toBe("agent@thread");
  });
});

describe("what the strip shows and what the hover says", () => {
  it("shortens_the_pane_title_and_keeps_the_whole_of_it_for_the_tooltip", () => {
    const p = panes("q@host:~/Projects/tervin");
    expect(tabDisplayTitle(tab(), p)).toBe("tervin");
    expect(tabFullTitle(tab(), p)).toBe("q@host:~/Projects/tervin");
  });

  it("returns_a_pinned_name_unchanged_from_both_so_a_tooltip_claims_nothing_extra", () => {
    // A pinned name is not a path and is not the program's; shortening one would be
    // cutting up something a person typed.
    const pinned = tab({ title: "~/deploy", titlePinned: true });
    expect(tabDisplayTitle(pinned, panes("q@host:~/Projects/tervin"))).toBe("~/deploy");
    expect(tabFullTitle(pinned, panes("q@host:~/Projects/tervin"))).toBe("~/deploy");
  });

  it("names_the_pane_by_its_directory_when_no_program_has_said_one", () => {
    // The design names a tab by its project (`shop-api`), not by a fixed "Shell".
    expect(tabDisplayTitle(tab(), panes())).toBe("repo");
    expect(tabFullTitle(tab(), panes())).toBe("/repo");
  });

  it("falls_back_to_the_tabs_own_name_when_neither_a_program_nor_a_directory_says_one", () => {
    // `.` is the placeholder a pane is opened with before any directory is known.
    const p = panes();
    p["pane-1"]!.cwd = ".";
    expect(tabDisplayTitle(tab(), p)).toBe("Shell");
    expect(tabFullTitle(tab(), p)).toBe("Shell");
  });
});
