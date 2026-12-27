import { describe, expect, it } from "vitest";
import { inlineSuggestion, isAcceptKey, nextWord } from "./suggest";

describe("inlineSuggestion", () => {
  it("offers_the_rest_of_the_first_command_that_extends_the_line", () => {
    const history = ["git status", "git stash pop", "ls"];
    expect(inlineSuggestion("git st", history)).toBe("atus");
    // In the order given, which is the history's: the first extension wins.
    expect(inlineSuggestion("git sta", ["git stash pop", "git status"])).toBe("sh pop");
  });

  it("offers_nothing_for_a_blank_line_an_exact_match_or_no_match", () => {
    expect(inlineSuggestion("", ["ls"])).toBeNull();
    expect(inlineSuggestion("  ", ["  ls"])).toBeNull();
    expect(inlineSuggestion("ls", ["ls"])).toBeNull();
    expect(inlineSuggestion("cargo", ["git status"])).toBeNull();
  });

  it("never_offers_a_command_holding_a_line_break_or_a_control_character", () => {
    expect(inlineSuggestion("echo", ["echo a\nrm -rf x", "echo \x0f", "echo ok"])).toBe(" ok");
  });
});

describe("isAcceptKey", () => {
  const key = (init: { key: string; ctrlKey?: boolean; altKey?: boolean }, type = "keydown") => ({
    type,
    metaKey: false,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    ...init,
  });

  it("answers_only_the_chosen_key_without_modifiers", () => {
    expect(isAcceptKey(key({ key: "ArrowRight" }), "right")).toBe(true);
    expect(isAcceptKey(key({ key: "ArrowRight", altKey: true }), "right")).toBe(false);
    expect(isAcceptKey(key({ key: "End" }), "right")).toBe(false);
    expect(isAcceptKey(key({ key: "End" }), "end")).toBe(true);
    expect(isAcceptKey(key({ key: "f", ctrlKey: true }), "ctrl+f")).toBe(true);
    expect(isAcceptKey(key({ key: "f" }), "ctrl+f")).toBe(false);
    expect(isAcceptKey(key({ key: "ArrowRight" }, "keyup"), "right")).toBe(false);
  });
});

describe("nextWord", () => {
  it("is_the_rest_of_this_word_or_the_blank_and_the_word_after_it", () => {
    expect(nextWord("tus --short")).toBe("tus");
    expect(nextWord(" --short -b")).toBe(" --short");
  });
});
