import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("the_retention_window_deletes_only_from_the_tables_covered_by_the_ui_copy", () => {
  const store = readFileSync(
    new URL("../../../crates/block-engine/src/store.rs", import.meta.url),
    "utf8",
  );
  const review = "Look at the two retention sentences again in PromptHistory.tsx and PromptsAbout.tsx.";
  const tables = new Set<string>();

  for (const name of ["prune_events_reporting", "prune_scrollback"]) {
    const method = store.match(new RegExp(`^    pub fn ${name}\\([\\s\\S]*?^    \\}`, "m"));
    expect(method, `Could not read ${name}. ${review}`).not.toBeNull();
    // The rationale mentions SQL that should not count as a deletion.
    const code = method![0].replace(/^\s*\/\/.*$/gm, "");
    for (const [, table] of code.matchAll(/\bDELETE\s+FROM\s+["`\[]?(\w+)/gi)) {
      tables.add(table!.toLowerCase());
    }
  }

  expect([...tables].sort(), review).toEqual([
    "events",
    "pane_scrollback",
    "prompts_fts",
    "raw_payloads",
    "threads",
  ]);
});
