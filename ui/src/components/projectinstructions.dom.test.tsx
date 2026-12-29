/**
 * @vitest-environment jsdom
 *
 * The instructions list says, per host, what becomes of a root `AGENTS.md` (spec 004, US5, T020).
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { ProjectInstructions } from "./ProjectInstructions";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function draw(kinds: api.InstructionKind[]) {
  vi.spyOn(api, "projectInstructions").mockResolvedValue({
    project_root: "/p",
    adoptable: [],
    discovered: {
      files: kinds.map((kind) => ({ path: `/p/${kind}`, kind, scope: { scope: "project_root" }, bytes: 1 })),
      mcp: [],
      truncated: false,
    },
  } as api.ProjectInstructions);
  const view = render(<ProjectInstructions />);
  return (await view.findByTestId("agents-md-per-host")).textContent;
}

describe("the AGENTS.md row", () => {
  it("the_button_that_asks_for_one_is_there_only_while_there_is_none", async () => {
    await draw(["agents"]);
    expect(document.querySelector('[data-testid="agentsmd-ask"]')).toBeNull();
    cleanup();
    vi.spyOn(api, "projectInstructions").mockResolvedValue({
      project_root: "/p",
      adoptable: [],
      discovered: { files: [], mcp: [], truncated: false },
    } as unknown as api.ProjectInstructions);
    expect(await render(<ProjectInstructions />).findByTestId("agentsmd-ask")).toBeTruthy();
  });

  it("the_claude_answer_says_ignored_and_names_the_claude_md_beside_it", async () => {
    expect(await draw(["agents", "claude_md"])).toBe(
      "Claude: ignored, CLAUDE.md is present. Codex: read. Muse: read after workspace trust.",
    );
    cleanup();
    expect(await draw(["agents", "claude_local"])).toContain("Claude: ignored, CLAUDE.local.md is present.");
  });

  it("claude_reads_it_where_it_is_alone", async () => {
    expect(await draw(["agents"])).toBe("Claude: read. Codex: read. Muse: read after workspace trust.");
  });
});
