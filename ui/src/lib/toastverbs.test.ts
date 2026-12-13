import { describe, expect, it } from "vitest";
import { SURFACES } from "../App";
import { TOAST_VERBS } from "./toastverbs";

describe("toast verbs", () => {
  it("every_row_names_a_tone_and_a_verb", () => {
    expect(TOAST_VERBS).toMatchObject({
      agentLaunched: { tone: "good", verb: "View" },
      verdictRequested: { tone: "warn", verb: "Review" },
      approved: { tone: "good", verb: "Terminal" },
    });
    for (const { tone, verb } of Object.values(TOAST_VERBS)) {
      expect(["info", "good", "warn", "bad"]).toContain(tone);
      expect(verb.trim()).not.toBe("");
    }
  });

  it("every_verb_opens_a_surface_in_the_one_list", () => {
    for (const { opens } of Object.values(TOAST_VERBS)) {
      expect(SURFACES.some(({ id }) => id === opens)).toBe(true);
    }
  });

  it("a_deletion_has_no_undo_verb", () => {
    expect(Object.entries(TOAST_VERBS)).not.toContainEqual([
      expect.stringMatching(/delet/i),
      expect.objectContaining({ verb: expect.stringMatching(/^undo$/i) }),
    ]);
  });
});
