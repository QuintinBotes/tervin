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
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
const COMMAND = join(REPO, "scripts", "warden.mjs");

const scratch: string[] = [];

/** A directory this test owns, removed after the case that asked for it. */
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
 * The script, run as a process, into a directory of this case's own and with both model
 * keys removed.
 *
 * `--artifacts-dir` first, so a case can still pass its own and win: the script's default is
 * the repository's `artifacts/warden`, and a case that ran with it would leave a store, a
 * throwaway HOME and a set of logs there for the next real run of the pipeline to convert
 * and ingest as its own.
 *
 * The keys are removed by default rather than per case: a machine that happens to export
 * `ANTHROPIC_API_KEY` would otherwise turn the refusal case green for the wrong reason and
 * let the agent step try to launch a window from inside a unit test.
 */
function run(args: string[], env: Record<string, string> = {}, out: string = temporary()): Run {
  const inherited = { ...process.env };
  delete inherited.ANTHROPIC_API_KEY;
  delete inherited.OPENAI_API_KEY;
  delete inherited.OPENAI_BASE_URL;
  const result = spawnSync(process.execPath, [COMMAND, "--artifacts-dir", out, ...args], {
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

describe("convert", () => {
  it("roots_the_vitest_conversion_at_the_checkout_and_prints_the_path_it_will_pass", () => {
    const planned = run(["--suite", "convert", "--dry-run"]);

    expect(planned.status, planned.output).toBe(0);
    // The identity of a test in the store is `<file path>::<name>`, and the requirements
    // file writes those paths from the checkout root, so `ui` as the root would leave every
    // vitest key a segment short. The plan is asserted to carry the path the step passes,
    // because a plan printing a shorter form of the command is read instead of the code.
    expect(planned.output).toContain(`--repo-root ${REPO}`);
    expect(planned.output).not.toContain("--repo-root ui");
  });

  it("empties_the_report_directory_it_is_about_to_re_derive", () => {
    const out = temporary();
    mkdirSync(join(out, "ctrf"), { recursive: true });
    const stale = join(out, "ctrf", "e2e-gone.json");
    writeFileSync(stale, `{"results":{}}`);
    writeFileSync(join(out, "vitest.json"), `{"testResults":[]}`);

    const converted = run(
      ["--suite", "convert", "--warden", fakeWarden(["converted 1 report"])],
      {},
      out,
    );

    expect(converted.status, converted.output).toBe(0);
    // The ingest step is handed this whole directory. A report the lane no longer produces
    // would otherwise be ingested again as an execution of this run's HEAD.
    expect(existsSync(stale), "a report from a previous run should not survive").toBe(false);
  });
});

describe("the agent step", () => {
  it("builds_the_bundle_the_window_serves_and_not_only_the_binary", () => {
    const planned = run(["--suite", "agent", "--dry-run"]);

    expect(planned.status, planned.output).toBe(0);
    // `pnpm e2e:build` is `pnpm build && cargo build -p tervin-app --features e2e`, and the
    // binary embeds the bundle the first half writes. Building only the Rust half launches
    // a window serving whatever `ui-dist` held, which the agent would then photograph.
    expect(planned.flat).toContain("pnpm e2e:build");
    expect(planned.output).not.toMatch(/^\s+cargo build -p tervin-app/m);
  });

  it("names_the_endpoint_the_run_will_call_before_it_builds_anything", () => {
    const cloud = run(["--suite", "agent", "--dry-run"], { OPENAI_API_KEY: "x" });
    const local = run(["--suite", "agent", "--dry-run"], {
      OPENAI_API_KEY: "x",
      OPENAI_BASE_URL: "http://127.0.0.1:1234/v1",
    });

    // One key, two endpoints, and the difference is whether the window's page text and its
    // screenshots leave the machine. A run says which before it spends the time.
    expect(cloud.output).toContain("api.openai.com");
    expect(local.output).toContain("http://127.0.0.1:1234/v1");
    expect(local.output).not.toContain("api.openai.com");
  });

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

/**
 * The renderer is forced to dom before the agent's own screenshots, because a WKWebView
 * snapshot cannot read the WebGL canvas the default renderer draws the well into: a run
 * on 2026-09-07 came back with all nine of the agent's pictures showing a blank well, and
 * the model reading them called it "Terminal tab not loading properly" rather than a
 * limit of the camera.
 *
 * A later run the same night, at 02:06, showed why clearing only the key this step wrote
 * is not enough either. `ui/src/lib/renderer.ts` reads four keys, not one, and WKWebView
 * keeps them all under the developer's real home rather than under any throwaway one a
 * launcher sets, so they are shared by every build carrying the `tervin` identifier. This
 * step stops the app with signals, and a stop before the first painted frame leaves
 * `tervin.renderer.attempt` set exactly as a crash would; a cleanup that removed only the
 * pin left `tervin.renderer.fellBack` and `tervin.renderer.fellBackFrom` behind for the
 * next launch of anything reading that store, the owner's own included, to find and show
 * a switch notice for a crash that never happened. The fix is naming the action after
 * what it does, clearing the renderer state, and clearing all four keys when it does.
 *
 * There is no fake WebDriver server in this file for these cases to drive, and adding one
 * would mean giving the agent step a way to point its window launch at something other
 * than `target/debug/tervin`, which nothing here asks for. So the claim these cases hold
 * is the one `--dry-run` can prove without a window: the plan names the pin, both reasons,
 * and the requests in the order they run, pin before the agent and clear after it. The
 * requests' own shape, `POST /session` answering `{value: {sessionId}}` and
 * `execute/sync` taking `{script, args}`, and the cleanup's graceful failure when the port
 * cannot be reached, were checked separately against a real HTTP server standing in for
 * the plugin, outside this suite.
 */
describe("the renderer forced for the agent's pictures", () => {
  it("a_dry_run_names_the_pin_the_reason_and_orders_pin_agent_clear_state", () => {
    const planned = run(["--suite", "agent", "--dry-run"]);

    expect(planned.status, planned.output).toBe(0);
    // Both halves of the honesty rule: what changed, and that it is scoped to the
    // pictures rather than to what a person's own Tervin opens on.
    expect(planned.flat).toContain("Forcing the renderer to dom");
    expect(planned.flat).toContain("WKWebView snapshot cannot");
    expect(planned.flat).toContain("webgl for a person");
    expect(planned.flat).toContain("tervin.renderer.force");
    expect(planned.flat).toContain("localStorage.setItem(");
    expect(planned.flat).toContain("localStorage.removeItem(");

    // The cleanup is named for what it does, not for the one key this step itself wrote.
    expect(planned.flat).toContain("Clearing the renderer state");
    expect(planned.flat).not.toContain("unpin");

    // The dance itself, in the order it has to run: open a session, force the pin,
    // close the session, relaunch the window under it, hand off to `warden agent`, and
    // only then open a second session to clear the state back off.
    const sessionAt = planned.output.search(
      /POST http:\/\/127\.0\.0\.1:\d+\/session\s+\{capabilities: \{alwaysMatch: \{\}\}\}/,
    );
    const executeAt = planned.output.search(/\/execute\/sync\s+\{script:/);
    const deleteAt = planned.output.search(/DELETE http:\/\/127\.0\.0\.1:\d+\/session\/<id>/);
    const relaunchAt = planned.flat.indexOf("relaunched under the same HOME");
    const agentAt = planned.flat.indexOf("agent --strategy exploratory");

    expect(sessionAt, planned.output).toBeGreaterThan(-1);
    expect(executeAt, planned.output).toBeGreaterThan(sessionAt);
    expect(deleteAt, planned.output).toBeGreaterThan(executeAt);
    expect(relaunchAt, planned.flat).toBeGreaterThan(deleteAt);
    expect(agentAt, planned.flat).toBeGreaterThan(relaunchAt);

    // The cleanup's own three requests, searched for only after the agent's command line
    // so a match against the pin's identical `POST .../session` shape cannot be mistaken
    // for the cleanup's.
    const afterAgent = planned.output.slice(planned.output.indexOf("agent --strategy exploratory"));
    const clearSessionAt = afterAgent.search(
      /POST http:\/\/127\.0\.0\.1:\d+\/session\s+\{capabilities: \{alwaysMatch: \{\}\}\}/,
    );
    const clearExecuteAt = afterAgent.search(/\/execute\/sync\s+\{script:/);
    const clearDeleteAt = afterAgent.search(/DELETE http:\/\/127\.0\.0\.1:\d+\/session\/<id>/);

    expect(clearSessionAt, planned.output).toBeGreaterThan(-1);
    expect(clearExecuteAt, planned.output).toBeGreaterThan(clearSessionAt);
    expect(clearDeleteAt, planned.output).toBeGreaterThan(clearExecuteAt);

    // All four keys, not the one this step itself set: the finding this plan exists to
    // prove was fixed. Counted rather than merely contained, because a script naming the
    // pin once and nothing else would also pass a plain `toContain("removeItem")`.
    const script = afterAgent.slice(clearExecuteAt, clearDeleteAt);
    for (const key of [
      "tervin.renderer.force",
      "tervin.renderer.fellBack",
      "tervin.renderer.fellBackFrom",
      "tervin.renderer.attempt",
    ]) {
      expect(script, `the cleanup script should remove ${key}`).toContain(key);
    }
    expect((script.match(/removeItem/g) ?? []).length).toBe(4);
  });

  it("keep_renderer_removes_the_pin_and_the_cleanup_and_documents_why_in_help", () => {
    const planned = run(["--suite", "agent", "--dry-run", "--keep-renderer"]);

    expect(planned.status, planned.output).toBe(0);
    expect(planned.flat).not.toContain("Forcing the renderer to dom");
    expect(planned.flat).not.toContain("Clearing the renderer state");
    expect(planned.output).not.toContain("/session");
    expect(planned.output).not.toContain("execute/sync");
    expect(planned.flat).not.toContain("localStorage.setItem(");
    expect(planned.flat).not.toContain("localStorage.removeItem(");
    // The one launch that is left, not a second one under a pin nobody asked to skip.
    expect(planned.flat).not.toContain("relaunched under the same HOME");

    const help = run(["--help"]);
    expect(help.output).toContain("--keep-renderer");
    // The flag's own help says what it costs today, not only what it does: the ladder
    // has nowhere to fall to, because nothing here photographs the alternative.
    expect(help.flat).toContain("WKWebView snapshot cannot");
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

/**
 * A stand-in `pnpm` put first on PATH, so a case can run the vitest and agent steps without
 * re-entering this suite or building a window.
 *
 * It writes an empty report wherever `--outputFile.json=` points, prints one line and exits
 * `code`: a real process on a real pipe, as `fakeWarden` is, so the summary is read off what
 * the script observed rather than off anything this file told it.
 */
function fakePnpm(code = 0): Record<string, string> {
  const dir = temporary();
  const file = join(dir, "pnpm");
  writeFileSync(
    file,
    `#!/bin/sh\nfor a in "$@"; do case "$a" in --outputFile.json=*) printf '{}' > "\${a#--outputFile.json=}";; esac; done\necho "fake pnpm $1"\nexit ${code}\n`,
  );
  chmodSync(file, 0o755);
  return { PATH: `${dir}:${process.env.PATH ?? ""}` };
}

interface Summary {
  schema: string;
  started: string;
  ended: string;
  exit: number;
  endpoint_sentence: string | null;
  store: string;
  execution_id: string | null;
  failures: { name: string; why: string }[];
  steps: {
    name: string;
    argv: string[] | null;
    exit: number | null;
    last_line: string;
    started: string;
    ended: string;
    refused_because: string | null;
  }[];
}

function summary(out: string): Summary {
  return JSON.parse(readFileSync(join(out, "run.json"), "utf8")) as Summary;
}

describe("run.json, the step summary a Run's trace reads", () => {
  it("a_run_writes_its_step_summary_beside_its_logs", () => {
    const out = temporary();
    // An empty report folder, so the result does not depend on an e2e lane run in this checkout.
    const ran = run(["--suite", "convert", "--warden", fakeWarden([])], { WARDEN_E2E_REPORTS: temporary() }, out);

    expect(ran.status, ran.output).toBe(1);
    const written = summary(out);
    expect(written.schema).toBe("tervin.warden-run/1");
    expect(written.exit).toBe(1);
    expect(written.endpoint_sentence).toBeNull();
    expect(written.execution_id).toBeNull();
    expect(written.store).toBe(join(out, "warden.sqlite"));
    expect(Date.parse(written.started)).not.toBeNaN();
    expect(Date.parse(written.ended)).toBeGreaterThanOrEqual(Date.parse(written.started));
    // Convert spawned nothing, so its row is the script's refusal and not an exit code
    // nobody observed.
    expect(written.steps).toHaveLength(1);
    expect(written.steps[0]!.name).toBe("convert");
    expect(written.steps[0]!.exit).toBeNull();
    expect(written.steps[0]!.argv).toBeNull();
    expect(written.steps[0]!.refused_because).toContain("nothing to convert");
  });

  it("the_summary_names_the_execution_id_ingest_printed", () => {
    const out = temporary();
    // The lines Warden's `ingest` prints, in its order, with one key nothing answered.
    const warden = fakeWarden([
      "ingested 1358 result(s) from 2 report(s) as EXEC-af84b7fe",
      "linked 8 requirement(s)",
      "unlinked: REQ-ONE ui/src/gone.test.ts::a test nobody runs",
    ]);
    const ran = run(["--suite", "ingest", "--warden", warden], {}, out);

    expect(ran.status, ran.output).toBe(1);
    const written = summary(out);
    expect(written.execution_id).toBe("EXEC-af84b7fe");
    // The step's exit was 0, so the summary has to say why the run was not.
    expect(written.steps[0]!.exit).toBe(0);
    expect(written.failures.map((failure) => failure.name)).toEqual(["ingest"]);
    expect(written.failures[0]!.why).toContain("1 unlinked requirement key");
  });

  it("a_run_told_where_the_desktop_reports_are_reads_no_other_lanes", () => {
    const lane = temporary();
    writeFileSync(join(lane, "old.json"), "{}");
    const own = run(["--suite", "convert", "--dry-run"], { WARDEN_E2E_REPORTS: lane });
    const told = run(["--suite", "convert", "--dry-run", "--e2e-reports", temporary()], { WARDEN_E2E_REPORTS: lane });
    expect(own.output).toContain("e2e-old.json");
    expect(told.output).not.toContain("e2e-old.json");
    // The lane writes to its own folder, so the ones read here would be an earlier lane's.
    const both = run(["--suite", "e2e,convert", "--dry-run", "--e2e-reports", lane]);
    expect(both.status).not.toBe(0);
    expect(both.output).toContain("without the e2e step");
  });

  it("a_dry_run_writes_no_summary", () => {
    const out = temporary();
    const planned = run(["--suite", "convert", "--dry-run"], {}, out);

    expect(planned.status, planned.output).toBe(0);
    expect(existsSync(join(out, "run.json"))).toBe(false);
  });

  it("the_summary_carries_the_endpoint_sentence_only_when_the_agent_step_was_planned", () => {
    const out = temporary();
    // The fake pnpm fails `e2e:build`, so the step stops before any window is launched.
    const ran = run(
      ["--suite", "agent", "--warden", fakeWarden([])],
      { ...fakePnpm(1), OPENAI_API_KEY: "x", OPENAI_BASE_URL: "http://127.0.0.1:1234/v1" },
      out,
    );
    expect(ran.status, ran.output).toBe(1);
    expect(summary(out).endpoint_sentence).toContain("http://127.0.0.1:1234/v1");

    const without = temporary();
    run(["--suite", "convert", "--warden", fakeWarden([])], { OPENAI_API_KEY: "x" }, without);
    expect(summary(without).endpoint_sentence).toBeNull();
  });

  it("a_run_refused_before_its_first_step_writes_the_refusal_as_its_only_row", () => {
    const out = temporary();
    const refused = run(["--suite", "convert", "--warden", join(temporary(), "no", "warden.js")], {}, out);

    expect(refused.status, refused.output).toBe(2);
    const written = summary(out);
    expect(written.exit).toBe(2);
    expect(written.steps).toHaveLength(1);
    expect(written.steps[0]!.exit).toBeNull();
    expect(written.steps[0]!.refused_because?.replace(/\s+/g, " ")).toContain("@warden/cli is not on npm");
  });

  it("a_vitest_only_run_holds_one_step_and_no_skipped_ones", () => {
    const out = temporary();
    const ran = run(["--suite", "vitest"], fakePnpm(0), out);

    expect(ran.status, ran.output).toBe(0);
    const written = summary(out);
    expect(written.steps).toHaveLength(1);
    expect(written.steps[0]!).toMatchObject({
      name: "vitest",
      exit: 0,
      last_line: "fake pnpm exec",
      refused_because: null,
    });
    expect(written.steps[0]!.argv?.slice(0, 3)).toEqual(["pnpm", "exec", "vitest"]);
  });
});

describe("what the config says the browser engine reaches", () => {
  it("the_config_does_not_say_click_and_fill_fail_without_the_walk_testing_md_records", () => {
    const config = readFileSync(join(REPO, "warden.config.ts"), "utf8").replace(/\s*\/\/\s*/g, " ");
    const testing = readFileSync(join(REPO, "docs", "TESTING.md"), "utf8").replace(/\s+/g, " ");

    // docs/TESTING.md records the agent walking 8 of 8 journey steps on 455a347; a comment
    // saying the clicks fail, with no word of that walk, is the stale half of two true facts.
    expect(testing).toContain("the agent walking 8 of 8 journey steps");
    expect(config).not.toContain("`click` and `fill` do not");
    expect(config).toContain("8 of 8");
    expect(config).toContain("455a347");
    expect(config).toContain("XPath");
  });
});

describe("run.json, after review", () => {
  it("a_summary_that_cannot_be_written_leaves_the_exit_code_as_it_was", () => {
    const out = temporary();
    mkdirSync(join(out, "run.json"));
    const refused = run(["--suite", "convert", "--warden", join(temporary(), "no", "warden.js")], {}, out);

    expect(refused.status, refused.output).toBe(2);
    expect(refused.flat).toContain("the step summary could not be written");
  });

  it("a_process_that_never_started_is_refused_and_not_drawn_as_ran", () => {
    const out = temporary();
    const ran = run(["--suite", "vitest"], { PATH: temporary() }, out);

    expect(ran.status, ran.output).toBe(1);
    const step = summary(out).steps[0]!;
    expect(step.exit).toBeNull();
    expect(step.refused_because).toContain("could not start pnpm");
  });

  it("a_refused_agent_plan_still_says_what_its_model_would_have_been", () => {
    const out = temporary();
    run(["--suite", "agent", "--warden", fakeWarden([])], {}, out);

    expect(summary(out).endpoint_sentence).toContain("No model key is set");
  });
});
