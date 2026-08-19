/**
 * The character table keeps the rules its header states.
 *
 * The picker's behaviour is claimed in `components/unicodepicker.dom.test.tsx`; this
 * file holds the *table* to its own three rules — visible, no emoji, inside the budget
 * — because each is a rule the next added entry can quietly break: a well-meaning
 * zero-width joiner "for building sequences" is invisible in review exactly as it
 * would be in the picker, and one emoji in the data is one emoji the interface draws.
 */

import { describe, expect, it } from "vitest";
import {
  UNICODE_ENTRIES,
  UNICODE_GROUPS,
  UNICODE_TABLE_BUDGET,
  characterOf,
  codepointLabel,
  searchUnicode,
} from "./unicode-table";

describe("the curation rules", () => {
  it("every_entry_is_a_visible_character_so_the_row_shows_what_enter_inserts", () => {
    for (const entry of UNICODE_ENTRIES) {
      const ch = characterOf(entry);
      // Control, format (ZWSP, ZWJ, soft hyphen…), separator, unassigned, surrogate,
      // private use: each is a character a row cannot honestly show. The Unicode
      // categories are the definition of "invisible or unshowable", not a heuristic.
      expect(
        /[\p{Cc}\p{Cf}\p{Z}\p{Cn}\p{Cs}\p{Co}\p{M}]/u.test(ch),
        `${codepointLabel(entry)} (${entry.name}) cannot be shown by its own row`,
      ).toBe(false);
    }
  });

  it("no_entry_is_an_emoji_because_rows_in_an_overlay_are_the_interface", () => {
    for (const entry of UNICODE_ENTRIES) {
      // The same two-part line design/emoji.test.ts draws: nothing with default
      // colour presentation, and nothing from the planes Unicode added for emoji.
      expect(
        /\p{Emoji_Presentation}/u.test(characterOf(entry)),
        `${codepointLabel(entry)} (${entry.name}) is drawn as a colour pictograph`,
      ).toBe(false);
      expect(
        entry.codepoint,
        `${codepointLabel(entry)} (${entry.name}) is in the emoji planes`,
      ).toBeLessThan(0x1f000);
    }
  });

  it("the_table_stays_inside_its_budget_because_past_it_the_system_viewer_wins", () => {
    expect(UNICODE_ENTRIES.length).toBeLessThanOrEqual(UNICODE_TABLE_BUDGET);
    // And it is a real table rather than a stub a broken import would leave empty.
    expect(UNICODE_ENTRIES.length).toBeGreaterThan(200);
  });

  it("every_codepoint_appears_once_so_a_search_cannot_answer_with_two_rows_for_one_character", () => {
    const seen = new Map<number, string>();
    for (const entry of UNICODE_ENTRIES) {
      const first = seen.get(entry.codepoint);
      expect(first, `${codepointLabel(entry)} is both "${first}" and "${entry.name}"`).toBe(
        undefined,
      );
      seen.set(entry.codepoint, entry.name);
    }
  });

  it("names_are_lowercase_ascii_because_they_are_what_the_search_matches_against", () => {
    for (const entry of UNICODE_ENTRIES) {
      for (const text of [entry.name, entry.keywords ?? ""]) {
        expect(/^[a-z0-9 '()-]*$/.test(text), `${codepointLabel(entry)}: "${text}"`).toBe(true);
      }
    }
    // Group labels are prose, not search keys, so they only have to exist.
    for (const group of UNICODE_GROUPS) expect(group.label.length).toBeGreaterThan(0);
  });
});

describe("the search", () => {
  it("an_empty_query_is_the_whole_table_in_group_order_for_browsing", () => {
    expect(searchUnicode("")).toEqual(UNICODE_ENTRIES);
    expect(searchUnicode("   ")).toEqual(UNICODE_ENTRIES);
  });

  it("a_name_prefix_outranks_a_substring_and_the_shortest_name_wins_the_tie", () => {
    const arrows = searchUnicode("rightwards arrow");
    // The arrow itself, not "rightwards arrow with hook": both are prefix matches and
    // the shorter name is the more general character.
    expect(arrows[0]?.codepoint).toBe(0x2192);

    const dash = searchUnicode("dash");
    // "dagger" is a subsequence of nothing here; "em dash" carries the keyword tier's
    // problem in miniature — "en dash" and "em dash" both hold the word, and both rank
    // above anything that merely contains the letters.
    expect(dash.slice(0, 2).map((entry) => entry.codepoint).sort()).toEqual([0x2013, 0x2014]);
  });

  it("a_keyword_finds_a_character_whose_official_name_nobody_knows", () => {
    // U+2318's Unicode name is "place of interest sign"; the search that has to work
    // is the word on the key.
    expect(searchUnicode("command")[0]?.codepoint).toBe(0x2318);
    expect(searchUnicode("checkbox")[0]?.codepoint).toBe(0x2610);
  });

  it("a_codepoint_in_hex_and_the_character_itself_are_both_front_doors", () => {
    expect(searchUnicode("2192")[0]?.codepoint).toBe(0x2192);
    expect(searchUnicode("U+2192")[0]?.codepoint).toBe(0x2192);
    expect(searchUnicode(String.fromCodePoint(0x03bb))[0]?.codepoint).toBe(0x03bb);
  });

  it("a_query_matching_nothing_is_an_empty_list_rather_than_the_whole_table", () => {
    expect(searchUnicode("zalgo combining doom")).toEqual([]);
  });
});
