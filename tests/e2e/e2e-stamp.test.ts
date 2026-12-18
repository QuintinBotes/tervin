import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assertE2eStamp } from "./e2e-stamp";

// Running the build's actual writer holds its JSON and path choice against the reader.
const writer = fileURLToPath(new URL("../../scripts/e2e-stamp.mjs", import.meta.url));

describe("the e2e binary stamp", () => {
  let dir: string;
  let binaryPath: string;
  let stampPath: string;
  let sentence: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "tervin-e2e-stamp-"));
    binaryPath = path.join(dir, "tervin");
    stampPath = `${binaryPath}.e2e-stamp.json`;
    fs.writeFileSync(binaryPath, "e2e");
    // Whole seconds survive utimes round trips, so the size-only case keeps its mtime.
    const baseline = new Date("2026-01-01T00:00:00Z");
    fs.utimesSync(binaryPath, baseline, baseline);
    sentence =
      `${binaryPath} was rebuilt since \`pnpm e2e:build\` or its e2e stamp is missing or invalid; ` +
      `\`cargo test --workspace\` relinks it without the e2e feature, and \`pnpm e2e:build\` restores it.`;
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  function stamp(): void {
    execFileSync(process.execPath, [writer], {
      cwd: dir,
      env: { ...process.env, TERVIN_E2E_BINARY: binaryPath },
    });
  }

  it("accepts_the_binary_recorded_by_the_build_writer", () => {
    stamp();

    const binary = fs.statSync(binaryPath);
    expect(JSON.parse(fs.readFileSync(stampPath, "utf8"))).toEqual({
      path: binaryPath,
      size: binary.size,
      mtimeMs: binary.mtimeMs,
    });
    expect(() => assertE2eStamp(binaryPath)).not.toThrow();
  });

  it("names_the_cause_and_cure_when_the_stamp_is_missing", () => {
    expect(() => assertE2eStamp(binaryPath)).toThrow(sentence);
  });

  it("refuses_a_rewritten_binary_even_when_its_size_is_unchanged", () => {
    stamp();
    const before = fs.statSync(binaryPath);
    fs.writeFileSync(binaryPath, "off");
    // A full second makes the rewrite observable without sleeps or subsecond precision.
    fs.utimesSync(binaryPath, before.atime, new Date(before.mtimeMs + 1000));
    expect(fs.statSync(binaryPath).size).toBe(before.size);

    expect(() => assertE2eStamp(binaryPath)).toThrow(sentence);

    stamp();
    expect(() => assertE2eStamp(binaryPath)).not.toThrow();
  });

  it("refuses_a_changed_size_even_when_the_mtime_is_unchanged", () => {
    stamp();
    const before = fs.statSync(binaryPath);
    fs.writeFileSync(binaryPath, "without e2e");
    fs.utimesSync(binaryPath, before.atime, before.mtime);
    expect(fs.statSync(binaryPath).mtimeMs).toBe(before.mtimeMs);

    expect(() => assertE2eStamp(binaryPath)).toThrow(sentence);
  });

  it("refuses_a_stamp_for_another_binary_with_identical_metadata", () => {
    stamp();
    const recorded = JSON.parse(fs.readFileSync(stampPath, "utf8"));
    fs.writeFileSync(stampPath, JSON.stringify({ ...recorded, path: path.join(dir, "other") }));

    expect(() => assertE2eStamp(binaryPath)).toThrow(sentence);
  });

  it.each(["unfinished json", "null", "{}"])("names_the_cure_when_the_stamp_is_invalid_%s", (contents) => {
    fs.writeFileSync(stampPath, contents);

    expect(() => assertE2eStamp(binaryPath)).toThrow(sentence);
  });

  it("names_the_cure_when_the_stamped_binary_is_missing", () => {
    stamp();
    fs.rmSync(binaryPath);

    expect(() => assertE2eStamp(binaryPath)).toThrow(sentence);
  });
});
