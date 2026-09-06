/**
 * `scripts/warden.mjs`, driven as the command it is.
 *
 * The same shape as `test-counts.test.ts` beside it, and for the same reason: this is a
 * command whose whole contract is its exit code and what it printed, so every case here
 * runs it as a real node process and reads both. Nothing is imported from it and nothing
 * inside it is stubbed.
 *
 * What is stubbed is the *neighbour*: `--warden` names the Warden CLI, and every claim
 * below is about the pipeline's own decisions rather than about Warden's. A fake CLI
 * written into a temporary directory is the seam for that, and it is a real process
 * printing real lines on a real pipe, not a mock of one.
 *
 * **What these cases deliberately do not do is run a suite.** A vitest case that shelled
 * out to `vitest run` would re-enter the suite it is part of, and one that ran
 * `cargo test --workspace` would cost more than every other test in this repository put
 * together. So the suites are exercised through `--dry-run`, which prints the command a
 * step would run and runs nothing, and the claims that need a real subprocess are the ones
 * that reach Warden rather than a suite.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI, the
 * same reason `test-counts.test.ts` and `ci.coverage.test.ts` do.
 */

import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
const COMMAND = join(REPO, "scripts", "warden.mjs");

const scratch: string[] = [];

/** A directory this test owns, so no case writes into the repository's own artifacts. */
function temporary(): string {
  const dir = mkdtempSync(join(tmpdir(), "tervin-warden-pipeline-"));
  scratch.push(dir);
  return dir;
}

afterEach(() => {
  while (scratch.length > 0) rmSync(scratch.pop()!, { recursive: true, force: true });
});

interface Run {
  status: number;
  output: string;
  /**
   * The same output with every run of whitespace collapsed to one space.
   *
   * The script wraps its prose at 88 columns, so a phrase it is asserted to say can fall
   * across a line break and a plain `toContain` on three words would then fail for the
   * width of a terminal rather than for anything the script said. Single tokens are
   * asserted against `output`; sentences against this.
   */
  flat: string;
}

/**
 * The script, run as a process, with both model keys removed.
 *
 * Removed by default rather than per case: a machine that happens to export
 * `ANTHROPIC_API_KEY` would otherwise turn the refusal case green for the wrong reason and
 * let the agent step try to launch a window from inside a unit test.
 */
function run(args: string[], env: Record<string, string> = {}): Run {
  const inherited = { ...process.env };
  delete inherited.ANTHROPIC_API_KEY;
  delete inherited.OPENAI_API_KEY;
  delete inherited.OPENAI_BASE_URL;
  const result = spawnSync(process.execPath, [COMMAND, ...args], {
    encoding: "utf8",
    cwd: REPO,
    env: { ...inherited, ...env },
  });
  const output = `${result.stdout}${result.stderr}`;
  return { status: result.status ?? -1, output, flat: output.replace(/\s+/g, " ") };
}

/**
 * A stand-in for `packages/cli/dist/bin/warden.js` that prints `lines` and exits `code`.
 *
 * Written as a real file and run by node, because the claim under test is that the script
 * reads what the CLI actually wrote to its pipes. A function returning a string would
 * prove the assertion and not the plumbing.
 */
function fakeWarden(lines: string[], code = 0): string {
  const dir = temporary();
  const file = join(dir, "warden.mjs");
  writeFileSync(
    file,
    `${lines.map((line) => `console.log(${JSON.stringify(line)});`).join("\n")}\nprocess.exit(${code});\n`,
  );
  return file;
}

describe("the arguments", () => {
  it("names_every_suite_it_knows_when_asked_for_one_it_does_not", () => {
    const asked = run(["--suite", "typecheck"]);

    expect(asked.status, asked.output).not.toBe(0);
    expect(asked.output).toContain("typecheck");
    for (const suite of ["vitest", "cargo", "e2e", "convert", "ingest", "agent", "snapshot"]) {
      expect(asked.output, `the refusal should name the ${suite} suite`).toContain(suite);
    }
  });

  it("refuses_an_option_it_does_not_have_rather_than_ignoring_it", () => {
    const asked = run(["--suites", "vitest"]);

    expect(asked.status, asked.output).not.toBe(0);
    expect(asked.output).toContain("--suites");
  });

  it("prints_its_usage_without_running_anything", () => {
    const asked = run(["--help"]);

    expect(asked.status, asked.output).toBe(0);
    expect(asked.output).toContain("--skip-build");
    expect(asked.output).toContain("--warden");
    // A usage that printed the plan would mean `--help` had already decided to run.
    expect(asked.output).not.toContain("cargo test --workspace");
  });
});

describe("--suite selection", () => {
  it("a_dry_run_lists_the_selected_suites_and_no_others", () => {
    const planned = run(["--suite", "vitest,cargo", "--dry-run"]);

    expect(planned.status, planned.output).toBe(0);
    expect(planned.output).toContain("vitest run");
    expect(planned.flat).toContain("cargo test --workspace --no-fail-fast");
    // The three that were not asked for. `snapshot` is checked by its command rather than
    // by its name, because the word appears in the usage line the plan prints above it.
    expect(planned.output).not.toContain("wdio run");
    expect(planned.output).not.toContain("agent --strategy exploratory");
    expect(planned.output).not.toContain("apps/dashboard");
  });

  it("a_dry_run_with_no_suite_named_plans_all_seven_steps", () => {
    const planned = run(["--dry-run"]);

    expect(planned.status, planned.output).toBe(0);
    for (const step of [
      "vitest run",
      "cargo test --workspace --no-fail-fast",
      "wdio run",
      "convert --from vitest-json",
      "convert --from cargo-log",
      "convert --from wdio-json",
      "ingest --db",
      "agent --strategy exploratory",
      "apps/dashboard",
    ]) {
      expect(planned.flat, `the plan should hold ${step}`).toContain(step);
    }
  });
});

describe("the agent step", () => {
  it("is_refused_with_a_sentence_rather_than_stubbed_when_no_model_key_is_set", () => {
    const refused = run(["--suite", "agent", "--warden", fakeWarden([])]);

    expect(refused.status, refused.output).not.toBe(0);
    expect(refused.output).toContain("ANTHROPIC_API_KEY");
    expect(refused.output).toContain("OPENAI_API_KEY");
    // The honesty rule in one assertion: a run with no model must not produce a report
    // that reads like one, and Warden has a `--stub-provider` that would.
    expect(refused.flat).toContain("--stub-provider");
    // And it refuses before it launches anything, which is the half an exit code cannot
    // show: the window is spawned by the line that names the port.
    expect(refused.output).not.toContain("TAURI_WEBDRIVER_PORT");
  });
});

describe("the Warden CLI", () => {
  it("says_it_is_not_on_npm_and_how_to_build_it_when_the_path_names_nothing", () => {
    const missing = run([
      "--suite",
      "convert",
      "--warden",
      join(temporary(), "no", "such", "warden.js"),
    ]);

    expect(missing.status, missing.output).not.toBe(0);
    expect(missing.flat).toContain("@warden/cli is not on npm");
    expect(missing.flat).toContain("pnpm -w build");
  });
});

describe("ingest", () => {
  it("an_unlinked_requirement_key_fails_the_pipeline_and_is_repeated_in_the_failure", () => {
    const dir = temporary();
    const requirements = join(dir, "requirements.yaml");
    writeFileSync(requirements, "- id: REQ-SURFACE-terminal\n  title: The Terminal surface\n");
    const warden = fakeWarden([
      "ingested 3 executions",
      "unlinked: REQ-SURFACE-terminal src/app.keybindings.dom.test.tsx::a chord that is not there",
    ]);

    const ingested = run([
      "--suite",
      "ingest",
      "--warden",
      warden,
      "--db",
      join(dir, "warden.sqlite"),
      "--requirements",
      requirements,
    ]);

    expect(ingested.status, ingested.output).not.toBe(0);
    expect(ingested.output).toContain("REQ-SURFACE-terminal");
    // The failure has to say which file is wrong. `unlinked:` is Warden reporting a key
    // that no run produced, and the key is written in Tervin's requirements file, so that
    // file is the thing to fix rather than the store or the converter.
    expect(ingested.output).toContain(requirements);
  });

  it("a_run_whose_keys_all_resolve_leaves_the_pipeline_green", () => {
    const dir = temporary();
    const requirements = join(dir, "requirements.yaml");
    writeFileSync(requirements, "- id: REQ-SURFACE-terminal\n  title: The Terminal surface\n");
    const warden = fakeWarden(["ingested 3 executions", "linked 12 requirements"]);

    const ingested = run([
      "--suite",
      "ingest",
      "--warden",
      warden,
      "--db",
      join(dir, "warden.sqlite"),
      "--requirements",
      requirements,
    ]);

    expect(ingested.status, ingested.output).toBe(0);
    expect(ingested.output).toContain("linked 12 requirements");
  });

  it("says_which_file_is_missing_when_the_requirements_are_not_there", () => {
    const dir = temporary();
    const requirements = join(dir, "requirements.yaml");

    const ingested = run([
      "--suite",
      "ingest",
      "--warden",
      fakeWarden([]),
      "--db",
      join(dir, "warden.sqlite"),
      "--requirements",
      requirements,
    ]);

    expect(ingested.status, ingested.output).not.toBe(0);
    expect(ingested.output).toContain(requirements);
  });
});
