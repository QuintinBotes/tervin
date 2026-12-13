import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function rows(markdown: string): string[][] {
  return markdown
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .slice(2)
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
}

function stabilityRows(): string[][] {
  const section = read("docs/ARCHITECTURE.md")
    .split("\n## Local formats and their stability\n")[1]?.split("\n## ")[0];
  if (!section) throw new Error("ARCHITECTURE.md has no local formats and their stability section");
  return rows(section);
}

const STORES = [
  { crate: "block-engine", format: "Workspace SQLite", first: 0 },
  { crate: "tervin-work", format: "Board SQLite", first: 1 },
] as const;

function schemaVersion(crate: string): number {
  const source = `crates/${crate}/src/store.rs`;
  const version = /^const SCHEMA_VERSION: i64 = (\d+);$/m.exec(read(source))?.[1];
  if (version === undefined) throw new Error(`${source} no longer declares SCHEMA_VERSION`);
  return Number(version);
}

describe("local format claims", () => {
  it("the_stability_table_names_each_schema_version_the_code_declares", () => {
    const table = stabilityRows();
    for (const { crate, format } of STORES) {
      expect(table.find(([name]) => name === format)?.[1], format).toBe(
        `schema ${schemaVersion(crate)}`,
      );
    }
  });

  it("every_version_up_to_the_current_one_has_a_fixture_on_disk", () => {
    const fixtures = STORES.flatMap(({ crate, first }) => {
      const current = schemaVersion(crate);
      return Array.from({ length: current - first + 1 }, (_, index) => {
        const version = first + index;
        return { crate, file: `v${version}.sqlite3`, version };
      });
    });
    fixtures.push(
      { crate: "tervin-work", file: "v3-plan.sqlite3", version: 3 },
      { crate: "tervin-work", file: "v6-factory.sqlite3", version: 6 },
    );

    const missingOrWrong: string[] = [];
    for (const { crate, file, version } of fixtures) {
      const path = `crates/${crate}/tests/fixtures/schema/${file}`;
      if (!existsSync(path)) {
        missingOrWrong.push(path);
        continue;
      }
      const bytes = readFileSync(path);
      // SQLite's header includes the user_version, so a renamed fixture cannot fill a gap.
      if (
        bytes.length < 100 ||
        bytes.subarray(0, 16).toString() !== "SQLite format 3\0" ||
        bytes.readUInt32BE(60) !== version
      ) {
        missingOrWrong.push(path);
      }
    }
    expect(missingOrWrong, "Expected SQLite fixtures with their original schema stamps").toEqual([]);
  });

  it("every_format_in_the_survey_has_a_row_and_one_not_declared_says_not_stable", () => {
    const survey = rows(read("specs/046-distribution/formats-survey.md"));
    const table = stabilityRows();
    expect(survey.length).toBeGreaterThan(0);
    expect(table.map(([format]) => format).sort()).toEqual(survey.map(([format]) => format).sort());
    for (const [format, , stableSince, guard] of table) {
      // The owner has not declared a stable baseline for any surveyed format (T020).
      expect(stableSince, format).toBe("not stable");
      expect(guard, format).toBeTruthy();
    }
  });
});
