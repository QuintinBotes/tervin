/**
 * `settings.toml` (#333) checks the appearance record's fields in Rust, against a list
 * written beside the reader in `crates/tervin-app/src/settings_file.rs`. A field added here
 * and not there would be refused in the file and never written back to it, so every field
 * of `DEFAULT_APPEARANCE` has to be named there: read from the file, or kept out with why.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ordinarySettings } from "./settingshistory";
import { DEFAULT_APPEARANCE, appearanceFromStored, useWorkspace } from "./store";
import { LOOK_BOUNDS } from "./terminallook";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const RUST = readFileSync(join(REPO, "crates/tervin-app/src/settings_file.rs"), "utf8");

describe("settings.toml's appearance fields", () => {
  it("names_every_field_of_the_appearance_record", () => {
    const missing = Object.keys(DEFAULT_APPEARANCE).filter((f) => !RUST.includes(`"${f}"`));
    expect(missing).toEqual([]);
  });

  it("bounds_the_terminal's_look_as_the_window_does", () => {
    for (const [field, bounds] of Object.entries(LOOK_BOUNDS)) {
      const row = new RegExp(`\\("${field}", Kind::(?:Int|Num)\\(([^,]+), ([^)]+)\\)\\)`).exec(RUST);
      expect([Number(row?.[1]), Number(row?.[2])], field).toEqual(bounds);
    }
  });

  // A stored row and a change put back from the history pass no check in Rust.
  it("no_stored_or_restored_value_leaves_a_terminal_that_cannot_be_drawn", () => {
    const stored = appearanceFromStored({ letterSpacing: { toString: null }, fontWeight: "x", interfaceZoom: 10 });
    expect(stored).toMatchObject({ letterSpacing: 0, fontWeight: 400, interfaceZoom: 1.5 });
    const before = useWorkspace.getState().appearance;
    useWorkspace.getState().setAppearance({ letterSpacing: -100 });
    expect(useWorkspace.getState().appearance.letterSpacing).toBe(-2);
    useWorkspace.setState({ appearance: before });
  });

  // The settings history (#926) puts a change back with one press, so what the file may not
  // set because it loosens a guard may not be in the history either.
  it("keeps_what_it_refuses_out_of_the_settings_history", () => {
    const refused = [...RUST.matchAll(/kept_out: &\[\n([\s\S]*?)\n {8}\],/g)].flatMap((block) =>
      [...block[1]!.matchAll(/\(\s*"([^"]+)",/g)].map((m) => m[1]!),
    );
    expect(refused).toContain("clipboardWrites");
    expect(refused).toContain("agent.approve");
    const covered = ordinarySettings({
      appearance: DEFAULT_APPEARANCE,
      disclosure: "standard",
      keybindings: Object.fromEntries(refused.filter((id) => id.includes(".")).map((id) => [id, "mod+k"])),
    });
    expect(
      refused.filter((id) => covered.has(`appearance.${id}`) || covered.has(`keybindings.${id}`)),
    ).toEqual([]);
  });
});
