/**
 * `AGENTS.md` is a pointer to `CLAUDE.md`, never a second copy of it (spec 004, SC-004).
 *
 * Codex and Muse read `AGENTS.md`; Claude Code ignores it beside a `CLAUDE.md`. A copy
 * would drift from the file Claude actually reads, so the pointer stays short and names
 * `CLAUDE.md` where a reader starts.
 */

import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");

it("agents_md_is_a_pointer_under_forty_lines_naming_claude_md_in_its_first_five", () => {
  const lines = readFileSync(join(REPO, "AGENTS.md"), "utf8").trimEnd().split("\n");
  expect(lines.length).toBeLessThan(40);
  expect(lines.slice(0, 5).join("\n")).toContain("CLAUDE.md");
});
