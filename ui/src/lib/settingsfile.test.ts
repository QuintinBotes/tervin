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
import { DEFAULT_APPEARANCE } from "./store";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const RUST = readFileSync(join(REPO, "crates/tervin-app/src/settings_file.rs"), "utf8");

describe("settings.toml's appearance fields", () => {
  it("names_every_field_of_the_appearance_record", () => {
    const missing = Object.keys(DEFAULT_APPEARANCE).filter((f) => !RUST.includes(`"${f}"`));
    expect(missing).toEqual([]);
  });
});
