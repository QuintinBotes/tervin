/**
 * SC-005: no code path but the steprunner submits a host's install, add or approve verb.
 *
 * `hostinstall.ts` composes those lines as a `StepRunRequest`'s steps and spawns nothing; any
 * other file in `ui/src` or `crates` naming one of the verbs would be a second route to a
 * host's configuration that the person never saw listed. Tests and this file are not routes.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
// Not `\b` at the end: it ends a word before an accent, so "plugin installé" would read as the verb.
const VERB = /\bplugins? (?:install|add|approve)(?![\p{L}\d_])|plugin marketplace add|plugins marketplace add/u;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", "target", "fixtures", "tests"].includes(entry.name)) return [];
      return files(path);
    }
    if (!/\.(ts|tsx|rs)$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) return [];
    return [path];
  });
}

describe("host install verbs", () => {
  it("no_host_install_add_or_approve_verb_is_spawned_outside_the_steprunner", () => {
    const naming = [...files(join(ROOT, "ui", "src")), ...files(join(ROOT, "crates"))]
      .filter((path) => VERB.test(readFileSync(path, "utf8")))
      .map((path) => relative(ROOT, path));
    expect(naming).toEqual(["ui/src/lib/hostinstall.ts"]);
  });
});
