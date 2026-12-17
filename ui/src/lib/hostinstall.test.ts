import { describe, expect, it } from "vitest";
import { installSequence } from "./hostinstall";

const URL = "https://github.com/QuintinBotes/claude-plugins.git";
const from = { marketplace: "quintinbotes", url: URL };

describe("install sequences (spec 004, US4)", () => {
  it("the_claude_sequence_is_marketplace_add_then_install_with_user_scope", () => {
    expect(installSequence("orbit", "claude", from)).toEqual({
      name: "Install orbit on Claude",
      steps: [
        { name: null, command: `claude plugin marketplace add ${URL}` },
        { name: null, command: "claude plugin install orbit@quintinbotes --scope user" },
      ],
    });
  });

  it("the_codex_sequence_is_marketplace_add_then_add", () => {
    expect(installSequence("orbit", "codex", from)).toEqual({
      name: "Install orbit on Codex",
      steps: [
        { name: null, command: `codex plugin marketplace add ${URL}` },
        { name: null, command: "codex plugin add orbit@quintinbotes" },
      ],
    });
  });

  it("the_git_url_is_a_listed_line_in_every_sequence_that_adds_a_marketplace", () => {
    for (const host of ["claude", "codex"] as const) {
      const sequence = installSequence("orbit", host, from);
      expect(sequence?.steps.some((step) => step.command.endsWith(` ${URL}`))).toBe(true);
    }
  });

  it("the_marketplace_is_added_even_when_the_host_has_one_of_that_name", () => {
    // Review finding 1: a name is not a source. Skipping the add would install from whatever
    // the host's own marketplace of that name points at, with no URL on screen.
    expect(installSequence("orbit", "codex", from)?.steps[0]?.command).toBe(
      `codex plugin marketplace add ${URL}`,
    );
  });

  it("a_name_or_source_that_is_not_plain_is_never_composed_into_a_line", () => {
    // Each of these comes from a host's JSON and would reach a shell prompt.
    expect(installSequence("orbit; rm -rf ~", "claude", from)).toBeNull();
    expect(installSequence("orbit", "claude", { marketplace: "q$(id)", url: URL })).toBeNull();
    expect(
      installSequence("orbit", "claude", { marketplace: "quintinbotes", url: `${URL} && id` }),
    ).toBeNull();
    expect(
      installSequence("orbit", "claude", { marketplace: "quintinbotes", url: "file:///etc" }),
    ).toBeNull();
    expect(installSequence("-orbit", "claude", from)).toBeNull();
    expect(
      installSequence("orbit", "claude", { marketplace: "quintinbotes", url: "https://example.org:70000/x.git" }),
    ).toBeNull();
  });
});
