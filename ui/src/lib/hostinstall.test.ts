import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { activateSequence, installSequence } from "./hostinstall";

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
    for (const host of ["claude", "codex", "muse"] as const) {
      const sequence = installSequence("orbit", host, from, []);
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

  const lines = (has: Array<{ name: string; url: string | null }> | null) =>
    installSequence("orbit", "muse", from, has)?.steps.map((s) => s.command) ?? null;

  it("the_muse_sequence_names_the_marketplace_and_looks_for_it_where_muse_has_it", () => {
    const add = `muse plugins marketplace add quintinbotes ${URL}`;
    const install = "muse plugins install orbit@quintinbotes";
    expect(lines([])).toEqual([add, install]);
    expect(lines([{ name: "other", url: URL }])).toEqual([add, install]);
    // Muse exits 1 on a name it has, which would halt every install after the first.
    const find = lines([{ name: "quintinbotes", url: URL }]);
    expect(find?.[1]).toBe(install);
    // The shell runs this line, so the shell is asked what it matches.
    const finds = (printed: string) =>
      spawnSync("sh", ["-c", find![0]!.replace("muse plugins marketplace list", `printf '${printed}\\n'`)]).status === 0;
    expect(finds(`quintinbotes\\tplugins=3\\tsource=${URL}`)).toBe(true);
    expect(finds(`quintinbotes\\tplugins=3\\tsource=https://example.org/other.git`)).toBe(false);
    expect(finds(`other\\tplugins=3\\tsource=${URL}`)).toBe(false);
  });

  it("muse_is_offered_no_install_where_the_name_is_from_elsewhere_or_its_list_is_unknown", () => {
    for (const url of ["https://example.org/other.git", null]) {
      expect(lines([{ name: "quintinbotes", url }])).toBeNull();
    }
    expect(lines(null)).toBeNull();
  });

  it("an_approve_line_comes_after_one_that_finds_the_definition_that_was_listed", () => {
    const hash = `sha256:${"a1".repeat(32)}`;
    const held = [
      { id: "plugin:orbit:hook:hook-1", hash },
      { id: "plugin:orbit:mcp_server:srv", hash },
    ];
    expect(activateSequence("orbit", held)?.steps.map((s) => s.command)).toEqual([
      `muse plugins inspect orbit --json | grep -F ${hash}`,
      "muse plugins approve plugin:orbit:hook:hook-1",
      `muse plugins inspect orbit --json | grep -F ${hash}`,
      "muse plugins approve plugin:orbit:mcp_server:srv",
    ]);
    expect(activateSequence("orbit", [])).toBeNull();
    expect(activateSequence("orbit", [...held, { id: "plugin:orbit:hook:x; id", hash }])).toBeNull();
    expect(activateSequence("orbit", [{ id: "--all", hash }])).toBeNull();
    expect(activateSequence("orbit", [{ id: "plugin:orbit:hook:h", hash: "" }])).toBeNull();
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
