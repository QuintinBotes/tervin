/**
 * What may be drawn of a typed line before it is answered (#1009).
 *
 * The far side here is a row of text and a clock. A real shell behind a real `ssh`, with a
 * terminal between them, is in `terminal-guesses.dom.test.tsx`.
 */

import { describe, expect, it } from "vitest";
import { DEL, FAST_MS, Guesses, PATIENCE_MS, PAUSE_MS, SLOW_MS, type CursorRow } from "./guesses";

/** A line at a prompt on a machine `link` milliseconds away. */
class Line {
  readonly guesses = new Guesses();
  now = 10_000;
  y = 0;
  before = "$ ";
  after = "";
  cols = 80;

  constructor(public link = 200) {}

  row(): CursorRow {
    const cells = (this.before + this.after).padEnd(this.cols);
    return {
      y: this.y,
      x: this.before.length,
      cols: this.cols,
      text: (from, to) => cells.slice(from, to),
      free: (x) => cells[x] === " ",
    };
  }
  key(...keys: string[]) {
    for (const key of keys) this.guesses.typed(key, this.row(), this.now);
  }
  /** The far side's cursor is now after `before`. */
  answer(before: string, after = "") {
    this.now += this.link;
    this.before = before;
    this.after = after;
    this.guesses.seen(this.row(), this.now);
  }
  /** Type and answer one letter at a time, until the link's speed and its echo are known. */
  learn(text = "abc") {
    for (const ch of text) {
      this.key(ch);
      this.answer(this.before + ch);
    }
  }
  shown() {
    return this.guesses.shown(this.row());
  }
}

/** A line whose far side has been seen to echo `abc`, slowly. */
function known(link?: number): Line {
  const line = new Line(link);
  line.learn();
  return line;
}

describe("Guesses at a typed line", () => {
  it("draws_letters_at_once_and_drops_each_when_it_is_answered", () => {
    const line = known();
    line.key("d", "e");
    expect(line.shown()).toEqual({ x: 5, text: "de", cursor: 7 });
    line.answer("$ abcd");
    expect(line.shown()).toEqual({ x: 6, text: "e", cursor: 7 });
    line.answer("$ abcde");
    expect(line.shown()).toBeNull();
  });

  it("draws_no_letter_before_one_came_back_as_itself", () => {
    const line = known();
    line.key("\r");
    line.answer("$ ");
    line.now += PATIENCE_MS;
    line.key("d");
    expect(line.shown()).toBeNull();
    line.answer("$ d");
    line.key("e");
    expect(line.shown()?.text).toBe("e");
  });

  it("draws_no_letter_of_a_password_that_is_not_echoed_or_is_masked", () => {
    for (const mask of ["", "*", "•"]) {
      const line = known();
      line.key("\r");
      line.answer("Password: ");
      line.now += PATIENCE_MS;
      let screen = "Password: ";
      for (const ch of "*h*unter2") {
        line.key(ch);
        expect(line.shown(), `${ch} behind "${mask}"`).toBeNull();
        if (mask) line.answer((screen += mask));
        else line.now += 100;
        line.guesses.expire(line.now);
        expect(line.shown()).toBeNull();
      }
    }
  });

  it("does_not_take_the_echo_of_a_line_typed_ahead_for_a_programs_own", () => {
    // `sudo ls`, and the password typed at once: the first letters land at the left edge,
    // echoed by the terminal device before sudo has turned that off.
    const line = known();
    line.key("\r", "h", "u", "n");
    line.answer("h");
    expect(line.shown()).toBeNull();
    line.answer("hu");
    expect(line.shown()).toBeNull();
    line.key("t");
    expect(line.shown()).toBeNull();
    line.answer("Password: ");
    line.key("e", "r");
    expect(line.shown()).toBeNull();
  });

  it("draws_no_more_of_a_password_whose_first_letters_were_echoed", () => {
    // Echoed before the program turned that off, and once typed twice.
    for (const [y, answer] of [[0, "Password: hun"], [1, "Password: hun"], [1, "hunter2hun"]] as const) {
      const line = known();
      line.key("\r", ..."hunter2hunter2");
      line.y = y;
      line.answer(answer);
      expect(line.shown()).toBeNull();
      for (const ch of "hunter2") {
        line.key(ch);
        expect(line.shown()).toBeNull();
      }
    }
  });

  it("takes_a_wrong_guess_back_and_waits_for_a_right_one", () => {
    const line = known();
    line.key("d", "e");
    line.answer("$ abcX");
    expect(line.shown()).toBeNull();
    line.key("f");
    expect(line.shown()).toBeNull();
  });

  it("takes_back_what_is_never_answered_and_draws_nothing_until_the_cursor_moves", () => {
    const line = known();
    line.key("d");
    expect(line.shown()).not.toBeNull();
    line.now = line.guesses.due()!;
    line.guesses.expire(line.now);
    expect(line.shown()).toBeNull();
    line.key("e", "f");
    expect(line.guesses.due()).toBeNull();
    expect(line.shown()).toBeNull();
  });

  it("asks_for_an_echo_again_after_a_pause", () => {
    const line = known();
    line.now += PAUSE_MS + 1;
    line.key("d");
    expect(line.shown()).toBeNull();
    line.answer("$ abcd");
    line.key("e");
    expect(line.shown()?.text).toBe("e");
  });

  it("deletes_what_was_typed_and_never_the_prompt", () => {
    const line = known();
    line.key(DEL);
    expect(line.shown()).toEqual({ x: 4, text: " ", cursor: 4 });
    line.key("d");
    expect(line.shown()).toEqual({ x: 4, text: "d", cursor: 5 });
    line.answer("$ ab");
    line.answer("$ abd");
    expect(line.shown()).toBeNull();
    line.key(DEL, DEL, DEL);
    expect(line.shown()).toEqual({ x: 2, text: "   ", cursor: 2 });
    line.key(DEL);
    expect(line.shown()).toBeNull();
  });

  it("a_letter_deleted_before_it_was_answered_costs_nothing", () => {
    const line = known();
    line.key("d", DEL);
    expect(line.shown()).toBeNull();
    // Both answers in one read: the screen never showed the letter.
    line.answer("$ abc");
    line.guesses.expire(line.now + PATIENCE_MS);
    line.key("e");
    expect(line.shown()?.text).toBe("e");
  });

  it("ends_at_every_key_that_is_not_one_letter", () => {
    for (const key of ["\r", "\t", "\x03", "\x1b[D", "\x1b[200~x\x1b[201~", "ab", "漢", "🙂", "\u0301"]) {
      const line = known();
      line.key("d", key);
      expect(line.shown(), JSON.stringify(key)).toBeNull();
      line.key("e");
      expect(line.shown(), JSON.stringify(key)).toBeNull();
    }
  });

  it("finds_a_command_typed_before_the_prompt_came", () => {
    const line = known();
    line.key("\r", ..."git s");
    line.answer("file");
    expect(line.shown()).toBeNull();
    line.y = 3;
    line.answer("$ gi");
    // Typed ahead, so none of it shows that this line echoes. The next letter does.
    expect(line.shown()).toBeNull();
    line.answer("$ git s");
    line.key("t");
    expect(line.shown()).toBeNull();
    line.answer("$ git st");
    line.key("a");
    expect(line.shown()).toEqual({ x: 8, text: "a", cursor: 9 });
  });

  it("finds_the_line_again_at_its_first_answered_letter", () => {
    const line = known();
    line.key("\r");
    line.y = 1;
    line.answer("$ ");
    line.key("l");
    line.answer("$ l");
    line.key("s");
    expect(line.shown()?.text).toBe("s");
  });

  it("does_not_take_the_end_of_a_prompt_for_a_typed_letter", () => {
    const line = known();
    line.key("\r", "d", "o");
    line.y = 1;
    line.answer("Password");
    line.key("g");
    expect(line.shown()).toBeNull();
  });

  it("hides_no_letter_after_the_cursor_and_does_not_reach_the_edge", () => {
    const line = known();
    line.after = "xyz";
    line.key("d");
    expect(line.shown()).toBeNull();
    const deleting = known();
    deleting.after = "xyz";
    deleting.key(DEL);
    expect(deleting.shown()).toBeNull();
    const narrow = known();
    narrow.cols = 8;
    narrow.key("d");
    expect(narrow.shown()).not.toBeNull();
    narrow.key("e");
    expect(narrow.shown()).toBeNull();
  });

  it("draws_nothing_on_a_fast_link_and_does_not_flicker_near_the_limit", () => {
    const line = known(SLOW_MS);
    line.key("d");
    expect(line.shown()).toBeNull();
    line.answer("$ abcd");

    const slow = known(SLOW_MS + 1);
    slow.link = FAST_MS;
    slow.learn("d");
    slow.key("e");
    expect(slow.shown()).not.toBeNull();
    slow.answer("$ abcde");
    slow.link = FAST_MS - 1;
    slow.learn("f");
    slow.key("g");
    expect(slow.shown()).toBeNull();
  });

  it("one_late_answer_does_not_make_a_link_slow", () => {
    const line = new Line(10);
    line.learn("ab");
    line.link = 900;
    line.learn("c");
    line.key("d");
    expect(line.shown()).toBeNull();
  });
});
