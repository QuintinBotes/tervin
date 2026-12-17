/**
 * Nothing Tervin says about an Orbit run claims a gate or an observation (spec 018 FR-009, SC-004).
 *
 * Orbit's workers run outside Tervin's hooks: no rule asked about any of their actions and
 * Tervin saw none of them happen, only Orbit's report that they did. So "approved", "gated"
 * and "observed" are words no Orbit string may use, in the catalogue or in the host module
 * that reads Orbit, whose string literals are read here because a refusal it composes is
 * drawn as it is.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { STRINGS } from "./strings";

const FORBIDDEN = /\b(approved|gated|observed)\b/i;

/** The repository root, from either working directory vitest may be started in. */
function repo(): string {
  for (const candidate of [".", ".."]) {
    const root = resolve(process.cwd(), candidate);
    try {
      readFileSync(resolve(root, "crates/tervin-app/src/orbit.rs"));
      return root;
    } catch {
      continue;
    }
  }
  throw new Error("crates/tervin-app/src/orbit.rs was not found");
}

/** Every string literal in a Rust file, comments left out. */
function literals(source: string): string[] {
  const code = source
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");
  return [...code.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]!);
}

describe("Orbit's strings", () => {
  it("no_orbit_row_claims_a_gate_or_an_observation", () => {
    const keys = Object.keys(STRINGS).filter((key) => key.startsWith("orbit."));
    expect(keys.length).toBeGreaterThan(0);
    const said = keys
      .map((key) => [key, STRINGS[key as keyof typeof STRINGS] as string] as const)
      .filter(([, value]) => FORBIDDEN.test(value));
    expect(said).toEqual([]);

    const host = literals(readFileSync(resolve(repo(), "crates/tervin-app/src/orbit.rs"), "utf8"));
    expect(host.length).toBeGreaterThan(20);
    expect(host.filter((value) => FORBIDDEN.test(value))).toEqual([]);
  });
});
