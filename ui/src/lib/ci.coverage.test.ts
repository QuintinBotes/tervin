/**
 * Everything this repository contains must be compiled by CI, including the code that
 * tests it.
 *
 * The E2E harness landed with two blind spots, both invisible in the diff that created
 * them. `tests/e2e/` carries its own tsconfig, and CI ran a bare `tsc --noEmit`, which
 * reads the root config alone — so `wdio.conf.ts` and every scenario beside it were
 * type-checked exactly once, by hand, in the session that wrote them. And the embedded
 * WebDriver's registration sits behind `#[cfg(feature = "e2e")]`, which `cargo clippy
 * --workspace` does not resolve, so nothing in CI ever compiled that line either. A
 * rename in the plugin would have gone green and broken the desktop suite for whoever
 * ran it next.
 *
 * Both holes are the same shape: a check that looks like it covers the repository and
 * covers the part of it that existed when the check was written. So this test asserts
 * the general property rather than the two instances — a third tsconfig, added later,
 * fails here until something runs it.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI.
 * `ipc.registered.test.ts` reaches into `crates/` from here for the same reason.
 *
 * What it cannot claim: that the checks pass, only that they are wired. Whether `pnpm
 * typecheck` is clean is decided by running it.
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
const WORKFLOW = join(REPO, ".github", "workflows", "ci.yml");

/**
 * Directories the walk must not descend into. The first four are build output and
 * dependencies; `.claude` is here because it holds whole worktree copies of this
 * repository, and a config found inside one is a second copy of a file already checked
 * rather than a new one to wire up.
 */
const SKIP = new Set(["node_modules", "target", "ui-dist", "dist", "artifacts", ".git", ".claude"]);

/** Every `tsconfig.json` / `tsconfig.*.json` in the tree, relative to the repository root. */
function tsconfigs(dir: string = REPO, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) tsconfigs(join(dir, entry.name), found);
    } else if (/^tsconfig(\..+)?\.json$/.test(entry.name)) {
      found.push(relative(REPO, join(dir, entry.name)));
    }
  }
  return found;
}

const scripts = (
  JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  }
).scripts;

/**
 * Every command `pnpm <name>` ultimately runs, with `pnpm <other>` hops expanded.
 *
 * Only `a && b` sequencing is understood, which is all this package.json uses. A script
 * that chained through a shell construct would come back as one opaque command and be
 * matched as text, which is wrong but not silently: the tsconfig it ran would report as
 * unchecked rather than as checked.
 */
function commandsOf(name: string, seen = new Set<string>()): string[] {
  if (seen.has(name)) return [];
  seen.add(name);
  const script = scripts[name];
  if (script === undefined) return [];
  const out: string[] = [];
  for (const step of script.split("&&")) {
    const hop = /^\s*pnpm\s+(?:run\s+)?([\w:-]+)\s*$/.exec(step);
    if (hop) out.push(...commandsOf(hop[1]!, seen));
    else out.push(step.trim());
  }
  return out;
}

/** True when some step of `pnpm typecheck` runs tsc against exactly this config. */
function typechecked(config: string): boolean {
  return commandsOf("typecheck").some((cmd) => {
    if (!/\btsc\b/.test(cmd)) return false;
    const project = /\s(?:-p|--project)\s+(\S+)/.exec(cmd);
    // Without `-p`, tsc searches upward from the working directory, and npm scripts run
    // at the repository root: that resolves to the root config and to nothing else.
    return project === null ? config === "tsconfig.json" : project[1] === config;
  });
}

/**
 * The workflow's command text with comments removed.
 *
 * Load-bearing: the comments in `ci.yml` explain these very checks and name the commands
 * they are about, so a search over the raw file would find `tsc --noEmit` in the prose
 * that warns against it.
 */
function workflowCommands(): string {
  return readFileSync(WORKFLOW, "utf8")
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");
}

describe("CI's compile coverage", () => {
  it("every_tsconfig_in_the_repository_is_reached_by_pnpm_typecheck", () => {
    const configs = tsconfigs();

    expect(configs, `no tsconfig found under ${REPO} — the walk is broken`).not.toEqual([]);

    const unchecked = configs.filter((c) => !typechecked(c)).sort();

    expect(
      unchecked,
      `${unchecked.length} tsconfig(s) are compiled by nothing:\n` +
        `${unchecked.map((c) => `  ${c}`).join("\n")}\n` +
        `The files they cover type-check only when someone remembers to run tsc by hand. ` +
        `Add a \`typecheck:<name>\` script running \`tsc -p <config> --noEmit\` and chain it ` +
        `from \`typecheck\` in package.json.`,
    ).toEqual([]);
  });

  it("the_workflow_type_checks_through_the_script_and_not_a_bare_tsc", () => {
    const yaml = workflowCommands();

    expect(
      yaml,
      "No CI step runs `pnpm typecheck`. Naming the script rather than a tsc invocation is " +
        "what makes a newly added tsconfig covered by editing package.json alone.",
    ).toMatch(/\bpnpm (?:run )?typecheck\b/);

    const bare = yaml
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /\btsc\b/.test(line) && !/\s(?:-p|--project)\s/.test(line));

    expect(
      bare,
      `${WORKFLOW} runs tsc without \`-p\`:\n` +
        `${bare.map((l) => `  ${l}`).join("\n")}\n` +
        `That reads the root config and no other, which is how tests/e2e went unchecked. ` +
        `Run \`pnpm typecheck\` instead.`,
    ).toEqual([]);
  });

  it("the_e2e_feature_arm_is_compiled_by_a_step_of_its_own", () => {
    // `--workspace` resolves default features, and `e2e` is not one — so the plugin
    // registration in crates/tervin-app/src/lib.rs needs an invocation that turns it on.
    // Any of clippy, check, build or test would compile it; the workflow uses clippy.
    expect(
      workflowCommands(),
      "No CI step builds tervin-app with `--features e2e`, so the `#[cfg(feature = \"e2e\")]` " +
        "arm that registers the embedded WebDriver is compiled by nothing here. It is the " +
        "only code path `pnpm e2e` depends on and the only one a workspace-wide check skips.",
    ).toMatch(/cargo (?:clippy|check|build|test)[^\n]*--features e2e\b/);
  });

  it("a_broken_scan_cannot_report_success", () => {
    // Each assertion above passes trivially against an empty read: no configs found means
    // none unchecked, and a filter over no lines is an empty list. These floors are what
    // stop a wrong REPO path or a renamed workflow from reading as a clean bill of health.
    expect(tsconfigs().length).toBeGreaterThan(1);
    expect(tsconfigs()).toContain("tsconfig.json");
    // Non-empty rather than a count: how many commands the chain has is a shape that may
    // legitimately change — project references would collapse it to one — and a floor on
    // it would then fail for a reason that has nothing to do with coverage.
    expect(commandsOf("typecheck")).not.toEqual([]);
    expect(workflowCommands()).toMatch(/cargo clippy/);
  });
});
