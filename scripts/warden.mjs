#!/usr/bin/env node
/**
 * One command that gives Warden a true picture of this tree.
 *
 * Warden is the owner's QA platform. It knows how to run its own Playwright suites and,
 * until this script, knew nothing about a repository shaped like Tervin: ten Rust crates,
 * a React app under `ui/`, and a WebdriverIO lane driving a real Tauri window. Its
 * dashboard against a real store showed the shape of the gap, because every panel that had
 * a number in it was reading a seeded demo rather than anything this repository produced.
 *
 * So this runs the three suites Tervin actually has, converts each one's own output into
 * CTRF, ingests the lot into a store with the requirements that say which test holds which
 * claim, drives one customer journey through the real window with an agent, and builds the
 * dashboard's snapshot from what it found. Seven steps, each of them skippable, each of
 * them printing the command it ran and the last line that command wrote.
 *
 * Three decisions worth the words.
 *
 * **A red suite does not stop the pipeline.** `cargo test` exiting non-zero means tests
 * failed, and a failing test is the thing this pipeline exists to carry into the store.
 * Stopping there would throw away the evidence at the exact moment it became interesting.
 * The same argument holds for vitest and for the end-to-end lane, so all three are run for
 * their output rather than for their exit code, and the run's own exit code is non-zero at
 * the end with the failed steps named. What does stop a step is an input that is not there
 * at all, which is a broken pipeline rather than a red tree.
 *
 * **An `unlinked:` line is a failure of `.warden/requirements.yaml`, not of the run.**
 * `warden ingest` prints one for every test key a requirement names that no ingested
 * execution produced. A key that resolves to nothing is a requirement claiming coverage it
 * does not have, which is the honesty rule with a different subject, so the pipeline fails
 * on it and says which file to fix.
 *
 * **The agent step is refused rather than stubbed when there is no model key.** Warden has
 * a `--stub-provider` that calls nothing and writes a report saying so. That report would
 * still land in the dashboard's Findings panel, where a reader would have to know the flag
 * to know the finding list is empty because nobody looked. Refusing is the honest answer.
 *
 * Exit codes: 0 every selected step succeeded, 1 one or more failed and the summary names
 * them, 2 the arguments or the environment are wrong and nothing ran.
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The seven steps, in the order they run, and the names `--suite` selects them by.
 *
 * Seven rather than the five suites a person would list, because each step is separately
 * skippable and the two middle ones are separately re-runnable: converting and ingesting
 * again after editing `.warden/requirements.yaml` is the loop somebody actually works in,
 * and it takes seconds where re-running the two that need no window took 45 minutes, on
 * 2026-12-30 with part of the workspace built (docs/PERFORMANCE.md).
 */
const SUITES = ["vitest", "cargo", "e2e", "convert", "ingest", "agent", "snapshot"];

/** Steps that need the Warden CLI on disk, checked once before anything runs. */
const NEEDS_WARDEN = ["convert", "ingest", "agent", "snapshot"];

/**
 * Where the Warden CLI is looked for when neither `--warden` nor `WARDEN_CLI` says.
 *
 * A sibling checkout, because `@warden/cli` is not published: Warden is the owner's own
 * repository and its bin is a build artefact of it. Relative to this repository's root
 * rather than to the working directory, so the default means the same thing wherever the
 * command is run from.
 */
const DEFAULT_WARDEN_CLI = path.resolve(repoRoot, "..", "warden", "packages", "cli", "dist", "bin", "warden.js");

/**
 * Everything a run writes, unless `--artifacts-dir` says somewhere else.
 *
 * Under the already-gitignored `artifacts/`, and overridable for one reason: this script's
 * own tests run it as a real process, and a test that wrote into the tree's `artifacts/`
 * would leave a previous run's store and logs behind for the next real run to convert.
 */
const DEFAULT_OUT = path.join(repoRoot, "artifacts", "warden");

/**
 * The column this command's prose wraps at, matching `scripts/test-counts.mjs`.
 *
 * 88 for the same reason it gives: the widest thing printed unwrapped is a command line,
 * and a command wrapped at 72 cannot be copied.
 */
const WRAP = 88;

/**
 * How long the embedded WebDriver server is given to answer after the window is launched.
 *
 * Forty-five seconds, which is `START_TIMEOUT_MS` in `tests/e2e/app.ts` and is that number
 * for a measured reason: a debug build cold-starts a window, a shell and a SQLite
 * migration before the plugin binds, and the slowest start observed there was under
 * fifteen. Copied rather than imported because this is a plain node script with no
 * TypeScript in its path.
 */
const APP_READY_TIMEOUT_MS = 45_000;

/**
 * How long the application is given to exit on SIGTERM before it is killed.
 *
 * Five seconds, which is the contract this script was written to. Tervin flushes its
 * session on the way out, so the polite signal is tried first and the hard one is the
 * fallback rather than the default.
 */
const APP_STOP_GRACE_MS = 5_000;

/**
 * How long the WebDriver port is waited on after the application has gone.
 *
 * Twenty seconds, the number `tests/e2e/app.ts` uses and for its reason: the process is
 * already known to have exited, so this only covers the kernel finishing with the socket.
 */
const PORT_FREE_TIMEOUT_MS = 20_000;

/**
 * The key `ui/src/lib/renderer.ts`'s `chooseRenderer` reads before anything else, and the
 * value that keeps the terminal well legible in a screenshot.
 *
 * `chooseRenderer` returns this value verbatim, ahead of the `webgl → canvas → dom`
 * step-down a crash would otherwise walk. xterm's WebGL renderer paints the well into a
 * `<canvas>` the GPU composites; `browser.takeScreenshot()` on the embedded plugin is a
 * `WKSnapshotConfiguration` capture of the page (see `tests/e2e/visual.ts`'s note on
 * `photograph`), and that capture does not include what the GPU composited beside it, so
 * a picture of a `webgl` well comes back blank. `tests/e2e/renderer-comparison.e2e.ts`
 * writes the same key for a different reason, a fair throughput figure, and this reuses
 * it rather than teaching `chooseRenderer` a second name for the same pin.
 */
const RENDERER_FORCE_KEY = "tervin.renderer.force";

/** The script `execute/sync` runs to write the pin above. */
const FORCE_RENDERER_SCRIPT = `localStorage.setItem(${JSON.stringify(RENDERER_FORCE_KEY)}, "dom");`;

/**
 * Why the agent step pins the renderer, printed before it does and named in `--dry-run`.
 *
 * Measured on 2026-09-07: the agent's own nine screenshots showed every terminal well
 * blank, and the model reading them called it "Terminal tab not loading properly", a
 * finding about the camera rather than about Tervin. This sentence carries both halves,
 * so a reader of the log is not left to rediscover the second one on their own: this is a
 * fact about `browser.takeScreenshot()`, not a claim that the product ships this way, and
 * a person who has changed nothing in Settings still opens Tervin on `webgl`.
 */
const FORCE_RENDERER_REASON =
  `Forcing the renderer to dom before the agent's pictures. A WKWebView snapshot cannot ` +
  `read the WebGL canvas the default renderer draws the terminal well into, so a picture ` +
  `taken through it shows every well blank, and a model reading that blank well calls it ` +
  `a surface that has not loaded rather than a limit of the camera. This is for the ` +
  `pictures, not the product; the ladder still starts at webgl for a person.`;

/**
 * The four keys `ui/src/lib/renderer.ts` writes to localStorage, cleared together once
 * `warden agent` is done.
 *
 * This step only ever sets the first one, `RENDERER_FORCE_KEY`. The other three used to
 * be left alone on exactly that reasoning: this run never wrote them, so removing them
 * would be a claim about a step down it had no evidence for. That reasoning was measured
 * wrong on 2026-09-07 at 02:06. The WebKit store these keys live in is shared by every
 * build carrying the `tervin` identifier, the owner's own ordinary launch included, and
 * `chooseRenderer` cannot tell a run that was stopped before its first painted frame from
 * one that crashed: both leave `tervin.renderer.attempt` set. Both this pipeline's window
 * and the harness stop the app with signals, so a stop landing there is routine rather
 * than rare, and the next launch of anything reading that store steps the renderer down
 * and writes `tervin.renderer.fellBack` and `tervin.renderer.fellBackFrom` for a crash
 * that never happened. Clearing only the key this step wrote left those two behind for
 * that next launch, on this machine, to find. The exact counterpart is
 * `tests/e2e/visual.ts`'s `clearRendererState`, which the harness calls for the same
 * reason.
 */
const RENDERER_STATE_KEYS = [
  RENDERER_FORCE_KEY,
  "tervin.renderer.fellBack",
  "tervin.renderer.fellBackFrom",
  "tervin.renderer.attempt",
];

/** The script `execute/sync` runs to clear every key above. */
const CLEAR_RENDERER_STATE_SCRIPT = RENDERER_STATE_KEYS.map(
  (key) => `localStorage.removeItem(${JSON.stringify(key)});`,
).join(" ");

/**
 * Why the agent step clears the renderer state once its pictures are taken, printed
 * before it does and named in `--dry-run`.
 *
 * Named "clear the renderer state" rather than "unpin", because the pin this step wrote
 * is one of four keys and naming the action after that one key is what let the other
 * three go unnoticed. See `RENDERER_STATE_KEYS` for the run that measured the cost of
 * that.
 */
const CLEAR_RENDERER_STATE_REASON =
  `Clearing the renderer state now that the agent's pictures are taken: all four keys ` +
  `ui/src/lib/renderer.ts reads, not only the pin this step set. A run stopped by a ` +
  `signal before its first frame paints looks identical to a crash to anything reading ` +
  `these keys afterward, so the next launch of anything sharing this machine's WebKit ` +
  `store, this run's own next launch included, would otherwise step the renderer down ` +
  `and show a switch notice for a crash that never happened.`;

/**
 * Where the state lives when it cannot be cleared, named for a person to clear by hand.
 *
 * `tests/e2e/wdio.conf.ts` documents the path: WKWebView keeps a page's localStorage
 * under the developer's real home rather than under any `HOME` a launcher sets, so state
 * left here outlives this run, this machine's throwaway profile, and the process that
 * wrote it. `<origin>` is left as the placeholder that file uses; this script has no
 * reason to know WebKit's own encoding of `tauri://localhost` and no business guessing.
 */
const RENDERER_STORE_PATH =
  "~/Library/WebKit/tervin/WebsiteData/Default/<origin>/LocalStorage/localstorage.sqlite3";

const usage = [
  "usage: node scripts/warden.mjs [options]",
  "",
  "Runs Tervin's three test suites, converts what they wrote into CTRF, ingests it with",
  "the requirements that say which test holds which claim, drives one journey through the",
  "real window with an agent, and builds the dashboard's snapshot.",
  "",
  `  --suite <names>       comma separated, in any order: ${SUITES.join(", ")}`,
  "                        (default: all seven, in that order)",
  "  --warden <path>       the Warden CLI's entry point",
  "                        (default: $WARDEN_CLI, else a sibling warden checkout)",
  "  --port <n>            the port the window serves WebDriver on (default: 4444)",
  "  --db <path>           the store to ingest into",
  "                        (default: <artifacts-dir>/warden.sqlite)",
  "  --artifacts-dir <dir> where this run writes (default: artifacts/warden)",
  "  --requirements <path> the requirements file to link against",
  "                        (default: .warden/requirements.yaml)",
  "  --e2e-reports <dir>   where convert reads the desktop lane's reports, for a run that",
  "                        must not take an earlier lane's as its own",
  "                        (default: artifacts/e2e/warden)",
  "  --agent-provider <n>  passed to the agent as --provider (anthropic, openai, ...)",
  "  --agent-model <id>    passed to the agent as --model",
  "  --skip-build          do not rebuild the end-to-end binary before driving it",
  "  --keep-renderer       leave the agent's window on webgl instead of forcing dom for",
  "                        its pictures; today that means it photographs the terminal",
  "                        well drawing nothing, because a WKWebView snapshot cannot",
  "                        read a WebGL canvas",
  "  --dry-run             print the plan and run nothing",
  "  --help                print this and exit",
  "",
  "The agent needs a model. Set ANTHROPIC_API_KEY; or OPENAI_API_KEY on its own for the",
  "OpenAI cloud; or OPENAI_API_KEY with OPENAI_BASE_URL and --agent-provider openai",
  "--agent-model <id> for a local OpenAI-compatible server such as LM Studio.",
].join("\n");

async function main(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(usage);
    return 0;
  }
  if (args.error !== undefined) {
    console.error(`warden: ${args.error}\n\n${usage}`);
    return 2;
  }

  const plan = SUITES.filter((name) => args.suites.includes(name));

  if (args.dryRun) {
    printPlan(args, plan);
    return 0;
  }

  // Both preflight checks happen before the first suite, deliberately. A run that spends
  // forty minutes on `cargo test` and then discovers it has no Warden CLI, or no model
  // key for the step it was started for, has wasted the forty minutes and told the person
  // nothing they could not have been told at the start.
  const started = new Date().toISOString();
  // A refusal is written to the summary too: a pane nobody watched still leaves the
  // sentence that says why nothing ran.
  const refuse = (name, sentence) => {
    console.error(paragraph(`warden: ${sentence}`));
    stepRows.push(refusedRow(name, sentence));
    writeSummary(args, started, plan.includes("agent") ? modelSentence(args) : null, 2);
    return 2;
  };
  const needsWarden = plan.find((name) => NEEDS_WARDEN.includes(name));
  if (needsWarden !== undefined && !fs.existsSync(args.warden)) {
    return refuse(
      needsWarden,
      `there is no Warden CLI at ${args.warden}. @warden/cli is not on npm, so ` +
        `there is nothing to install: it is built from the owner's warden checkout. ` +
        `Clone it beside this repository and run \`pnpm install --frozen-lockfile\` and ` +
        `\`pnpm -w build\` there, or point --warden (or $WARDEN_CLI) at the ` +
        `packages/cli/dist/bin/warden.js an existing checkout already built.`,
    );
  }

  const model = modelFromEnvironment(args);
  if (plan.includes("agent")) {
    if (model === null) {
      return refuse(
        "agent",
        `the agent step needs a model and no key is set. Export ANTHROPIC_API_KEY; ` +
          `or OPENAI_API_KEY on its own for the OpenAI cloud; or OPENAI_API_KEY with ` +
          `OPENAI_BASE_URL and --agent-provider openai --agent-model <id> for a local ` +
          `OpenAI-compatible server such as LM Studio. ` +
          `Warden's --stub-provider is deliberately not used here: it calls no model and ` +
          `writes a report anyway, and that report reaches the dashboard's findings panel ` +
          `looking exactly like a run where an agent looked and found nothing.`,
      );
    }
    // Printed here, before the first suite and so before anything is built, because which
    // endpoint the run will call is the one preflight answer a person cannot get back
    // afterwards: the agent sends the window's page text and its screenshots to it.
    console.log(`${paragraph(modelSentence(args))}\n`);
  }

  fs.mkdirSync(path.join(args.out, "ctrf"), { recursive: true });
  fs.mkdirSync(path.join(args.out, "logs"), { recursive: true });
  fs.mkdirSync(path.join(args.out, "agent"), { recursive: true });

  const failures = [];
  const record = (name, why) => {
    if (why !== null) failures.push({ name, why });
  };

  for (const name of plan) {
    console.log(`\n${"=".repeat(WRAP)}\n${name}\n${"=".repeat(WRAP)}`);
    const spawned = stepRows.length;
    let why;
    try {
      why = await STEPS[name](args, model);
    } catch (e) {
      // Caught rather than allowed to reject, because a step that throws is one step. An
      // unhandled rejection here would abandon the steps after it and, worse, leave the
      // window the agent step launched running with the WebDriver port still bound.
      why = `threw: ${e?.stack ?? e?.message ?? String(e)}`;
    }
    record(name, why);
    // A step that spawned nothing has no exit code to show, only the sentence it stopped on.
    if (why !== null && stepRows.length === spawned) stepRows.push(refusedRow(name, why));
  }
  const endpoint = plan.includes("agent") ? modelSentence(args) : null;

  if (failures.length === 0) {
    console.log(`\n${paragraph(`All ${plan.length} steps succeeded.`)}`);
    if (plan.includes("snapshot")) console.log(`\n${howToSeeIt(args)}`);
    writeSummary(args, started, endpoint, 0);
    return 0;
  }
  writeSummary(args, started, endpoint, 1, failures);

  // The clause about suites is conditional because it is a claim: a run whose only
  // failure was the snapshot has no red suite to explain, and saying so anyway would be a
  // sentence about something that did not happen.
  const reddest = failures.some((failure) => ["vitest", "cargo", "e2e"].includes(failure.name))
    ? ` A suite that reported failing tests still wrote its output, so the steps after it ran on it.`
    : ``;
  console.error(
    `\n${paragraph(
      `${failures.length} of ${plan.length} steps failed, and each line below says what ` +
        `was observed.${reddest}`,
    )}\n\n${failures.map((failure) => `  ${failure.name.padEnd(10)}${wrapUnder(failure.why, 12)}`).join("\n")}\n`,
  );
  return 1;
}

// ---------------------------------------------------------------------------------------
// The seven steps. Each returns null on success, or a sentence saying what went wrong.
// ---------------------------------------------------------------------------------------

const STEPS = {
  /**
   * The UI suite, with the JSON reporter the converter reads.
   *
   * `--maxWorkers=4` because CLAUDE.md's Commands block says so, and it says so because an
   * uncapped run starved on a loaded machine with no assertion failure anywhere. The
   * output file is named absolutely because vitest resolves a relative one against its own
   * root, which `vite.config.ts` sets to `ui`, and `--artifacts-dir` can be anywhere.
   */
  async vitest(args) {
    const report = path.join(args.out, "vitest.json");
    // Removed before the run rather than trusted to be overwritten. A run that dies before
    // the reporter writes leaves the previous run's report in place, and every step after
    // this one would then convert and ingest last week's results as this run's.
    fs.rmSync(report, { force: true });

    const result = await run("vitest", "pnpm", [
      "exec",
      "vitest",
      "run",
      "--reporter=default",
      "--reporter=json",
      `--outputFile.json=${report}`,
      "--maxWorkers=4",
    ], { log: path.join(args.out, "logs", "vitest.log") });

    if (!fs.existsSync(report)) {
      return `vitest wrote no report to ${short(report)}, so there is nothing to convert`;
    }
    // Non-zero here is a red suite, which is a result rather than a broken step: the
    // report exists and carries the failures into the store.
    return result.code === 0 ? null : `the UI suite reported failures (exit ${result.code}); the report was still written`;
  },

  /**
   * The Rust suite, kept whole.
   *
   * `--no-fail-fast` because without it `cargo test` stops at the first binary that fails
   * and every binary after it never runs, so the log reads as a smaller suite rather than
   * as an interrupted one. A count taken off a fail-fast log is wrong by construction, and
   * this log is about to become one.
   *
   * The daemon's terminal library first, because a fresh checkout does not have it and the
   * workspace will not link without it. In place already, the script does nothing.
   */
  async cargo(args) {
    const log = path.join(args.out, "cargo.log");
    // For the reason vitest's report goes first: the library below can fail before this is written.
    fs.rmSync(log, { force: true });
    const fetched = await run("cargo", "sh", ["scripts/libghostty-vt.sh"], {
      log: path.join(args.out, "logs", "libghostty-vt.log"),
    });
    if (fetched.code !== 0) return `scripts/libghostty-vt.sh failed (exit ${fetched.code}), so nothing would link`;
    const result = await run("cargo", "cargo", ["test", "--workspace", "--no-fail-fast"], { log });

    if (!fs.existsSync(log)) return `no log was written to ${short(log)}`;
    return result.code === 0 ? null : `the Rust suite reported failures (exit ${result.code}); the log was still written`;
  },

  /**
   * The desktop lane, which is the only step that opens a window.
   *
   * `pnpm e2e` already builds: its body is `pnpm e2e:build && wdio run …`. Running the
   * build first and then `pnpm e2e` would build twice, so `--skip-build` picks the inner
   * half rather than adding a step in front of the outer one.
   */
  async e2e(args) {
    const result = args.skipBuild
      ? await run("e2e", "pnpm", ["exec", "wdio", "run", "tests/e2e/wdio.conf.ts"], {
          log: path.join(args.out, "logs", "e2e.log"),
        })
      : await run("e2e", "pnpm", ["e2e"], { log: path.join(args.out, "logs", "e2e.log") });

    const reports = wdioReports(args);
    if (reports.length === 0) {
      return (
        `the lane left no reporter output under artifacts/e2e/warden/, so there is nothing ` +
        `to convert. That directory is written by tests/e2e/warden-reporter.ts; a lane that ` +
        `ran and wrote none means the reporter is not registered in tests/e2e/wdio.conf.ts.`
      );
    }
    return result.code === 0 ? null : `the desktop lane reported failures (exit ${result.code}); ${reports.length} spec reports were still written`;
  },

  /**
   * Each suite's own output, turned into the one format the store reads.
   *
   * The jobs are `convertJobs` below, which the dry run prints, so what is planned and what
   * is executed are one list read twice.
   */
  async convert(args) {
    const jobs = convertJobs(args).filter((job) => fs.existsSync(job.input));

    if (jobs.length === 0) {
      return (
        `nothing to convert: none of ${short(path.join(args.out, "vitest.json"))}, ` +
        `${short(path.join(args.out, "cargo.log"))} or artifacts/e2e/warden/*.json is there. ` +
        `Run the suites first, or ask for them with --suite vitest,cargo,e2e,convert.`
      );
    }

    // Emptied before it is filled, rather than written over. The ingest step is handed this
    // whole directory, so a report this run does not rewrite is ingested as this run's: a
    // spec that has since been deleted, or a lane that produced fewer files than last time,
    // would come back as an execution of a HEAD that never produced it.
    const ctrf = path.join(args.out, "ctrf");
    fs.rmSync(ctrf, { recursive: true, force: true });
    fs.mkdirSync(ctrf, { recursive: true });

    const failed = [];
    for (const job of jobs) {
      const result = await run(`convert ${job.name}`, process.execPath, [args.warden, ...job.argv], {
        log: path.join(args.out, "logs", `convert-${job.name.replace(/\W+/g, "-")}.log`),
      });
      if (result.code !== 0) failed.push(job.name);
    }
    return failed.length === 0 ? null : `warden convert failed for ${failed.join(", ")}`;
  },

  /**
   * Everything converted, into the store, with the requirements linked to it.
   *
   * The `unlinked:` check is the point of the step and is why it fails rather than warns.
   * Warden prints that line for a test key a requirement names that no ingested execution
   * produced, which means the requirement claims coverage nothing observed. The file that
   * is wrong is Tervin's, so the failure names it.
   */
  async ingest(args) {
    if (!fs.existsSync(args.requirements)) {
      return (
        `there is no requirements file at ${args.requirements}. That file is what links a ` +
        `claim to the test that holds it; without it the store has results and nothing to ` +
        `measure them against, and every coverage number the dashboard draws would be zero.`
      );
    }

    const argv = [
      args.warden,
      "ingest",
      "--db",
      args.db,
      "--reports",
      path.join(args.out, "ctrf"),
      "--requirements",
      args.requirements,
      "--environment",
      "local",
    ];
    const sha = await headSha();
    // Omitted rather than faked when git cannot answer: `warden ingest` has its own
    // default, and a trigger ref invented here would be a provenance field that says
    // something nobody observed.
    if (sha !== null) argv.push("--trigger-ref", sha);

    const result = await run("ingest", process.execPath, argv, {
      log: path.join(args.out, "logs", "ingest.log"),
    });

    executionId = strip(result.text).match(/^ingested .* as (EXEC-\S+)$/m)?.[1] ?? null;

    const unlinked = result.text
      .split("\n")
      .map((line) => strip(line).trim())
      .filter((line) => line.startsWith("unlinked:"));

    if (unlinked.length > 0) {
      console.error(
        `\n${paragraph(
          `${unlinked.length} requirement key${unlinked.length === 1 ? "" : "s"} named a test ` +
            `that no ingested execution produced. The keys are written in ${args.requirements}, ` +
            `so that is the file to fix: a key has to be one a real run reports, exactly as ` +
            `the converter writes it.`,
        )}\n\n${unlinked.map((line) => `  ${line}`).join("\n")}\n`,
      );
      return `${unlinked.length} unlinked requirement key${unlinked.length === 1 ? "" : "s"}; see ${args.requirements}`;
    }

    return result.code === 0 ? null : `warden ingest exited ${result.code}`;
  },

  /**
   * One customer journey through the real window, watched by a model.
   *
   * The window is the one the end-to-end lane drives, under a throwaway HOME so the run
   * reads and writes its own workspace rather than the developer's: Tervin resolves every
   * path it persists from the platform config and data directories, and both are rooted at
   * HOME, so this one variable relocates the whole profile. Recreated each run, because a
   * profile left over from the last one is state the journey did not create and is not
   * told about.
   */
  async agent(args, model) {
    const binary = path.join(repoRoot, "target", "debug", "tervin");
    const cuj = path.join(repoRoot, ".warden", "cuj", "surfaces.yaml");

    if (!fs.existsSync(cuj)) {
      return (
        `there is no journey at ${short(cuj)}. The exploratory strategy without one is a ` +
        `model looking at whatever the window opened on, which is not the claim this step ` +
        `makes, so it is refused rather than run.`
      );
    }
    // Before the build, because the plugin does not retry a failed bind: it logs and gives
    // up, and the window that lost the race becomes one nothing can drive. A run that
    // waited out the ready timeout for that would report it as a slow start.
    if (!(await portIsFree(args.port))) {
      return (
        `something is already listening on port ${args.port}. The window's WebDriver plugin ` +
        `does not retry a bind it lost, so it would come up undrivable; stop whatever holds ` +
        `the port, or pass --port.`
      );
    }

    if (!args.skipBuild) {
      // `pnpm e2e:build` whole: the binary embeds the bundle `pnpm build` writes to
      // `ui-dist`, which `tauri.conf.json` names as `frontendDist`, and the final stamp
      // lets the harness recognise a later relink without the e2e feature.
      // Building only the Rust half against a stale `ui-dist` launches a
      // window serving a UI that is not this commit's, and the agent then photographs and
      // reports on a tree nobody asked about while the step says the build was clean.
      const built = await run("build the window", "pnpm", ["e2e:build"], {
        log: path.join(args.out, "logs", "agent-build.log"),
      });
      if (built.code !== 0) return `the end-to-end build failed (exit ${built.code})`;
    }
    if (!fs.existsSync(binary)) {
      return (
        `there is no binary at ${short(binary)}. The window serves WebDriver from a plugin ` +
        `behind the \`e2e\` Cargo feature and serves the UI from the bundle that build ` +
        `embeds, so it has to be \`pnpm e2e:build\`; drop --skip-build and this step runs it.`
      );
    }

    const home = path.join(args.out, "home");
    fs.rmSync(home, { recursive: true, force: true });
    fs.mkdirSync(home, { recursive: true });

    const appLog = fs.openSync(path.join(args.out, "logs", "agent-app.log"), "w");
    const appLogPath = path.join(args.out, "logs", "agent-app.log");

    /**
     * One launch of the window under the throwaway HOME, and a way to ask whether it has
     * since died.
     *
     * Pulled out of the single call it used to be, because the renderer-forcing dance
     * below needs a second launch under the same HOME and the same env, and a copy of
     * the spawn options beside the original is the kind of pair that goes stale silently.
     */
    const launch = () => {
      console.log(`  launching ${short(binary)} with TAURI_WEBDRIVER_PORT=${args.port}, HOME=${short(home)}`);
      const child = spawn(binary, [], {
        env: {
          ...process.env,
          HOME: home,
          TAURI_WEBDRIVER_PORT: String(args.port),
          WDIO_EMBEDDED_SERVER: "true",
          // `PtyConfig::login_shell` reads $SHELL and session-manager reads it again to
          // decide which integration to offer, so an inherited one would have a fish user
          // and a zsh user driving different windows.
          SHELL: "/bin/zsh",
          // A pane takes its own $TERM from `PtyConfig::term`; every other subprocess the
          // app spawns inherits this one, and git decides about colour from it.
          TERM: "xterm-256color",
        },
        stdio: ["ignore", appLog, appLog],
      });
      let died = null;
      child.on("exit", (code, signal) => {
        died = signal ? `was killed by ${signal}` : `exited with status ${code}`;
      });
      return { child, died: () => died };
    };

    let launched = launch();
    let app = launched.child;

    try {
      const ready = await waitForWebDriver(args.port, launched.died, appLogPath);
      if (ready !== null) return ready;

      if (!args.keepRenderer) {
        // Printed before the dance runs rather than after, so a run that fails inside it
        // still leaves a log that says what it was doing when it stopped.
        console.log(`\n${paragraph(FORCE_RENDERER_REASON)}`);
        await withWebDriverSession(args.port, FORCE_RENDERER_SCRIPT);

        // The window has to be restarted rather than merely pinned and left running:
        // `chooseRenderer` is read once, when a pane's terminal is constructed, and by
        // the time this line runs the journey's first pane may already have mounted
        // onto whatever renderer was pinned before this session wrote the key.
        await stopApp(app, args.port);
        launched = launch();
        app = launched.child;
        const readyAgain = await waitForWebDriver(args.port, launched.died, appLogPath);
        if (readyAgain !== null) return readyAgain;
      }

      const argv = [
        args.warden,
        "agent",
        "--strategy",
        "exploratory",
        "--url",
        "tauri://localhost",
        "--cuj",
        cuj,
        "--artifacts-dir",
        args.out,
        "--output",
        path.join(args.out, "agent", "exploratory.json"),
      ];
      if (model.provider !== null) argv.push("--provider", model.provider);
      if (model.model !== null) argv.push("--model", model.model);

      // A `finally` of its own, separate from the one around the whole step below, so a
      // thrown error out of `run` or an agent killed mid-journey still reaches the
      // cleanup: clearing the renderer state is not scoped to how `warden agent` ended,
      // and a failing run left the well on dom exactly as much as a passing one did.
      let agentFailure = null;
      try {
        const result = await run("agent", process.execPath, argv, {
          log: path.join(args.out, "logs", "agent.log"),
        });
        agentFailure = result.code === 0 ? null : `warden agent exited ${result.code}`;
      } finally {
        if (!args.keepRenderer) {
          // Printed before the call rather than after, for the same reason the pin's own
          // reason is: a run that fails inside it still leaves a log saying what it was
          // doing when it stopped.
          console.log(`\n${paragraph(CLEAR_RENDERER_STATE_REASON)}`);
          const unpinFailure = await unpinRenderer(args.port);
          if (unpinFailure !== null) {
            agentFailure = agentFailure === null ? unpinFailure : `${agentFailure}; and ${unpinFailure}`;
          }
        }
      }
      return agentFailure;
    } finally {
      await stopApp(app, args.port);
      fs.closeSync(appLog);
    }
  },

  /**
   * The dashboard's snapshot, built from the store this run just wrote.
   *
   * The dashboard lives in the Warden checkout, which is derived from the CLI path rather
   * than asked for separately: the two are always halves of one checkout, and a second
   * flag would be a second way to get them out of step.
   */
  async snapshot(args) {
    const dashboard = path.join(wardenRepo(args), "apps", "dashboard");
    if (!fs.existsSync(path.join(dashboard, "package.json"))) {
      return (
        `no dashboard at ${dashboard}. It is derived from --warden by climbing out of ` +
        `packages/cli/dist/bin, so a --warden pointing somewhere else needs the checkout ` +
        `laid out the way Warden's own repository is.`
      );
    }

    const result = await run("snapshot", "pnpm", ["--dir", dashboard, "snapshot"], {
      log: path.join(args.out, "logs", "snapshot.log"),
      env: {
        WARDEN_STORE: args.db,
        WARDEN_AGENT_REPORTS: path.join(args.out, "agent"),
      },
    });
    return result.code === 0 ? null : `the dashboard snapshot exited ${result.code}`;
  },
};

/**
 * How to look at what the snapshot just built, printed after it and in the dry run's plan.
 *
 * The command sits on its own line and is never wrapped, because it is there to be copied
 * and a command folded across two lines cannot be.
 */
function howToSeeIt(args) {
  const dashboard = path.join(wardenRepo(args), "apps", "dashboard");
  return `${paragraph("To see it, serve the dashboard the snapshot was written into:")}\n\n  pnpm --dir ${dashboard} exec next dev --port 3001`;
}

// ---------------------------------------------------------------------------------------
// The conversions, and the plan.
// ---------------------------------------------------------------------------------------

/**
 * Every conversion this run would do, with the input each one needs.
 *
 * One list, read by the convert step and by `--dry-run`, so the command that is printed is
 * the command that is run. A job whose input is not there is still in the list, because the
 * plan has to be readable before the suites have written anything.
 *
 * `--repo-root` is the checkout root and not `ui`, for vitest as for everything else: a
 * test's identity in the store is `<file path>::<name>`, `.warden/requirements.yaml` writes
 * those keys as they read from the checkout root, and a `filePath` rooted at `ui` would
 * leave every one of them a segment short and come back as `unlinked:`.
 */
function convertJobs(args) {
  const ctrf = path.join(args.out, "ctrf");
  const vitestJson = path.join(args.out, "vitest.json");
  const cargoLog = path.join(args.out, "cargo.log");

  const jobs = [
    {
      name: "vitest",
      input: vitestJson,
      argv: ["convert", "--from", "vitest-json", vitestJson, "--out", path.join(ctrf, "vitest.json"), "--repo-root", repoRoot],
    },
    {
      name: "cargo",
      input: cargoLog,
      argv: ["convert", "--from", "cargo-log", cargoLog, "--out", path.join(ctrf, "cargo.json")],
    },
  ];

  // One CTRF report per spec file rather than one for the lane, so the store keeps the
  // provenance `warden ingest` builds an execution from: a spec that never ran is an absent
  // report rather than a report that quietly lost its scenarios. That is why these are
  // `e2e-<spec>.json` and not the `<tool>.json` the brief names, which several spec files
  // cannot all be; `warden ingest` reads the tool out of the report body, not the name.
  for (const report of wdioReports(args)) {
    const stem = path.basename(report, ".json");
    jobs.push({
      name: `e2e ${stem}`,
      input: report,
      argv: ["convert", "--from", "wdio-json", report, "--out", path.join(ctrf, `e2e-${stem}.json`)],
    });
  }

  return jobs;
}

/**
 * What each step would run, printed and not run.
 *
 * The seam the tests drive, and it is worth having for its own sake: this pipeline shells
 * out to two other repositories and a person about to spend three quarters of an hour on it is
 * entitled to read what it is going to do first.
 *
 * Every line here is the argument vector the step passes, with the same absolute paths, and
 * the conversions are read out of `convertJobs` rather than written a second time. A plan
 * that prints a shorter or prettier form of a command is the one thing a dry run cannot
 * afford: it is read instead of the code, so a difference between the two is invisible.
 */
function printPlan(args, plan) {
  const ctrf = path.join(args.out, "ctrf");
  const wdio = wdioReports(args);
  const lines = {
    vitest: [
      `pnpm exec vitest run --reporter=default --reporter=json --outputFile.json=${path.join(args.out, "vitest.json")} --maxWorkers=4`,
    ],
    cargo: [`sh scripts/libghostty-vt.sh`, `cargo test --workspace --no-fail-fast   (tee ${short(path.join(args.out, "cargo.log"))})`],
    e2e: [
      args.skipBuild
        ? `pnpm exec wdio run tests/e2e/wdio.conf.ts`
        : `pnpm e2e   (which is pnpm e2e:build, then wdio run tests/e2e/wdio.conf.ts)`,
    ],
    convert: [
      ...convertJobs(args).map(
        (job) =>
          `node ${args.warden} ${job.argv.join(" ")}` +
          (fs.existsSync(job.input) ? `` : `   (skipped: there is no ${short(job.input)} yet)`),
      ),
      // Shown as a glob only when the lane has left nothing, because how many of these
      // there are is decided by how many spec files ran.
      ...(wdio.length === 0
        ? [
            `node ${args.warden} convert --from wdio-json artifacts/e2e/warden/<spec>.json --out ${ctrf}/e2e-<spec>.json   (skipped: the lane has left no report yet; one per spec once it has)`,
          ]
        : []),
    ],
    ingest: [
      `node ${args.warden} ingest --db ${args.db} --reports ${ctrf} --requirements ${args.requirements} --environment local --trigger-ref <HEAD>`,
    ],
    agent: [
      // Wrapped where the commands beside it are not, because it is a sentence rather than
      // something to copy, and `lay` never breaks a word so no URL in it is split.
      wrapUnder(modelSentence(args), 4),
      args.skipBuild ? null : `pnpm e2e:build   (which is sh scripts/libghostty-vt.sh, then pnpm build, then cargo build -p tervin-app --features e2e, then node scripts/e2e-stamp.mjs)`,
      `target/debug/tervin   (TAURI_WEBDRIVER_PORT=${args.port}, WDIO_EMBEDDED_SERVER=true, HOME=${short(path.join(args.out, "home"))})`,
      // The renderer-forcing dance, shown only when it will run: `--keep-renderer` skips
      // it and photographs whatever webgl draws, which is nothing today.
      args.keepRenderer ? null : wrapUnder(FORCE_RENDERER_REASON, 4),
      args.keepRenderer ? null : `POST http://127.0.0.1:${args.port}/session   {capabilities: {alwaysMatch: {}}}`,
      args.keepRenderer
        ? null
        : `POST http://127.0.0.1:${args.port}/session/<id>/execute/sync   {script: ${JSON.stringify(FORCE_RENDERER_SCRIPT)}, args: []}`,
      args.keepRenderer ? null : `DELETE http://127.0.0.1:${args.port}/session/<id>`,
      args.keepRenderer
        ? null
        : `target/debug/tervin   (relaunched under the same HOME, forced to dom for the agent's pictures)`,
      `node ${args.warden} agent --strategy exploratory --url tauri://localhost --cuj ${path.join(repoRoot, ".warden", "cuj", "surfaces.yaml")} --artifacts-dir ${args.out} --output ${path.join(args.out, "agent", "exploratory.json")}` +
        (args.agentProvider === null ? `` : ` --provider ${args.agentProvider}`) +
        (args.agentModel === null ? `` : ` --model ${args.agentModel}`),
      // The renderer state cleared once the agent is done, whatever it reported. Shown
      // after the agent's own command for the same reason it runs after it: nothing here
      // was pinned to clear if `--keep-renderer` never wrote it.
      args.keepRenderer ? null : wrapUnder(CLEAR_RENDERER_STATE_REASON, 4),
      args.keepRenderer ? null : `POST http://127.0.0.1:${args.port}/session   {capabilities: {alwaysMatch: {}}}`,
      args.keepRenderer
        ? null
        : `POST http://127.0.0.1:${args.port}/session/<id>/execute/sync   {script: ${JSON.stringify(CLEAR_RENDERER_STATE_SCRIPT)}, args: []}`,
      args.keepRenderer ? null : `DELETE http://127.0.0.1:${args.port}/session/<id>`,
    ].filter((line) => line !== null),
    snapshot: [
      `pnpm --dir ${path.join(wardenRepo(args), "apps", "dashboard")} snapshot   (WARDEN_STORE=${short(args.db)}, WARDEN_AGENT_REPORTS=${short(path.join(args.out, "agent"))})`,
    ],
  };

  console.log(`The plan, in order. Nothing below has been run.\n`);
  for (const name of plan) {
    console.log(`  ${name}`);
    for (const line of lines[name]) console.log(`    ${line}`);
    console.log("");
  }
  if (plan.includes("snapshot")) console.log(howToSeeIt(args));
}

// ---------------------------------------------------------------------------------------
// The window.
// ---------------------------------------------------------------------------------------

/**
 * Wait until the embedded WebDriver server answers, or say what happened instead.
 *
 * Three outcomes rather than one timeout, which is the whole reason this is a loop and not
 * a sleep: the process died, it came up and never bound the port, or it is still starting.
 * A poll that waits out the ceiling and then says "timed out" leaves a reader to guess
 * which, and that guess costs a whole second run.
 */
async function waitForWebDriver(port, died, log) {
  const deadline = Date.now() + APP_READY_TIMEOUT_MS;
  for (;;) {
    if (await webDriverIsReady(port)) return null;
    const how = died();
    if (how !== null) {
      return `the application ${how} without serving WebDriver on port ${port}; see ${short(log)}`;
    }
    if (Date.now() > deadline) {
      return `the application did not answer WebDriver on port ${port} within ${APP_READY_TIMEOUT_MS / 1000}s; see ${short(log)}`;
    }
    await sleep(250);
  }
}

/**
 * Whether the server on `port` says it is ready.
 *
 * `res.ok` is what `tests/e2e/app.ts` asks and is the floor here too. The body is read as
 * well because W3C `GET /status` answers `ready: false` for a server that is up and
 * refusing new sessions, and an agent handed that would fail on its first command with an
 * error about something else entirely. A body that does not parse is not held against it:
 * the question was whether something is answering, and something is.
 */
async function webDriverIsReady(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/status`);
    if (!response.ok) return false;
    try {
      const body = await response.json();
      return body?.value?.ready !== false;
    } catch {
      return true;
    }
  } catch {
    return false;
  }
}

/** SIGTERM, then SIGKILL, then wait for the kernel to let go of the port. */
async function stopApp(app, port) {
  if (app.exitCode === null && app.signalCode === null) {
    app.kill("SIGTERM");
    const deadline = Date.now() + APP_STOP_GRACE_MS;
    while (app.exitCode === null && app.signalCode === null && Date.now() < deadline) {
      await sleep(100);
    }
    if (app.exitCode === null && app.signalCode === null) {
      console.log(`  the application did not exit on SIGTERM within ${APP_STOP_GRACE_MS / 1000}s; killing it`);
      app.kill("SIGKILL");
    }
  }

  const deadline = Date.now() + PORT_FREE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await portIsFree(port)) return;
    await sleep(200);
  }
  console.log(`  port ${port} was still bound ${PORT_FREE_TIMEOUT_MS / 1000}s after the application went`);
}

/**
 * Whether `port` can be bound right now.
 *
 * Asked by binding it, because that is the question the app's embedded server asks and no
 * HTTP probe has the same answer: a probe cannot tell "nothing is listening" from
 * "something bound it and has not finished starting".
 */
function portIsFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      probe.close(() => resolve(true));
    });
  });
}

/**
 * One raw W3C WebDriver session against the app's own embedded server: open, run one
 * script, close.
 *
 * Not `webdriverio`, which this script has no dependency on and would be pulled in whole
 * for a single `execute/sync`. The shapes below are the embedded plugin's own
 * (`tauri-plugin-wdio-webdriver`'s `src/server/handlers/session.rs` and `script.rs`):
 * `POST /session` answers `{value: {sessionId, capabilities}}`, `execute/sync` takes
 * `{script, args}` and answers `{value: <return>}`, and `DELETE` on the session takes no
 * body and answers `{value: null}`. The session is closed in a `finally` so a script that
 * throws still leaves no session open for `warden agent` to find occupying the plugin's
 * one slot.
 */
async function withWebDriverSession(port, script) {
  const opened = await fetch(`http://127.0.0.1:${port}/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ capabilities: { alwaysMatch: {} } }),
  });
  if (!opened.ok) {
    throw new Error(`POST /session on port ${port} answered ${opened.status}`);
  }
  const sessionId = (await opened.json())?.value?.sessionId;
  if (typeof sessionId !== "string" || sessionId === "") {
    throw new Error(`POST /session on port ${port} answered no sessionId`);
  }
  try {
    const executed = await fetch(`http://127.0.0.1:${port}/session/${sessionId}/execute/sync`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ script, args: [] }),
    });
    if (!executed.ok) {
      throw new Error(`execute/sync on port ${port} answered ${executed.status}`);
    }
  } finally {
    await fetch(`http://127.0.0.1:${port}/session/${sessionId}`, { method: "DELETE" });
  }
}

/**
 * Take the renderer state back off, and say plainly when it could not be reached to do
 * so.
 *
 * Returns null on success, or a sentence on failure, matching every other function in
 * this file whose caller has to decide whether the step failed. Never throws: the caller
 * runs this from a `finally` around `warden agent`, and an exception raised there would
 * replace whatever that run already decided rather than add to it.
 */
async function unpinRenderer(port) {
  try {
    await withWebDriverSession(port, CLEAR_RENDERER_STATE_SCRIPT);
    return null;
  } catch (e) {
    const keys = RENDERER_STATE_KEYS.map((key) => `\`${key}\``).join(", ");
    console.error(
      `\n${paragraph(
        `The renderer state could not be cleared: the window did not answer on port ${port} ` +
          `to run the script (${e?.message ?? String(e)}). ${keys} may still be set in ` +
          `WebKit's own storage for this app, at ${RENDERER_STORE_PATH} under the real ` +
          `home rather than this run's throwaway one, and nothing else clears them. Remove ` +
          `those keys by hand, or the next launch of anything reading that store, this ` +
          `run's own next launch included, opens on dom with a notice nobody asked for.`,
      )}\n`,
    );
    return `the renderer state could not be cleared; see above for where it lives`;
  }
}

// ---------------------------------------------------------------------------------------
// Plumbing.
// ---------------------------------------------------------------------------------------

/**
 * Run one command, streaming its output to the terminal and to a log file at once.
 *
 * Both, rather than one: a person watching a twenty-minute suite needs the stream, and the
 * step summary needs the last line after the stream has scrolled away. The captured text
 * is returned as well, because `ingest` reads its own output for `unlinked:` lines.
 */
function run(name, command, argv, options = {}) {
  const shown = [command, ...argv].join(" ");
  const row = { name, argv: [command, ...argv], exit: null, last_line: "", started: new Date().toISOString(), ended: null, refused_because: null };
  stepRows.push(row);
  console.log(`  $ ${shown}`);
  if (options.log) console.log(`  log ${short(options.log)}`);

  return new Promise((resolve) => {
    const log = options.log ? fs.createWriteStream(options.log) : null;
    const child = spawn(command, argv, {
      cwd: repoRoot,
      env: { ...process.env, ...(options.env ?? {}) },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let text = "";
    const take = (chunk) => {
      const string = chunk.toString();
      text += string;
      process.stdout.write(string);
      log?.write(string);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);

    const finish = (code) => {
      const last = lastLine(text);
      Object.assign(row, { exit: code, last_line: last, ended: new Date().toISOString() });
      // Nothing started, so there is no exit to show: the 127 stays this script's own signal.
      if (unstarted !== null) Object.assign(row, { exit: null, refused_because: unstarted });
      console.log(`  ${name}: exit ${code}${last === "" ? "" : `, last line: ${last}`}`);
      if (log) log.end(() => resolve({ code, text }));
      else resolve({ code, text });
    };

    // Guarded, because `error` and `close` can both fire for one child and the second
    // would resolve a promise the caller has already moved past.
    let done = false;
    const once = (code) => {
      if (done) return;
      done = true;
      finish(code);
    };
    let unstarted = null;
    child.on("error", (e) => {
      if (child.pid === undefined) unstarted = `could not start ${command}: ${e.message}`;
      text += `${e.message}\n`;
      once(127);
    });
    child.on("close", (code, signal) => once(signal ? 128 : (code ?? 1)));
  });
}

/**
 * Every process this run spawned, in order, and every step that stopped before spawning one.
 *
 * Collected by `run` itself rather than by each step, so a row cannot be missed by a step
 * that forgot to report one; `run.json` is these rows.
 */
const stepRows = [];

/** The execution `warden ingest` said it wrote, from its "ingested ... as EXEC-..." line. */
let executionId = null;

function refusedRow(name, sentence) {
  const now = new Date().toISOString();
  return { name, argv: null, exit: null, last_line: "", started: now, ended: now, refused_because: sentence };
}

/**
 * `run.json` beside the logs (spec 019 FR-001), the step summary a Run's trace draws.
 *
 * Never written by `--dry-run`, which returns before this is reachable: a plan is not a run.
 * `execution_id` is the one `ingest` printed, or null where it printed none. `failures` is what
 * the run ends by saying, because a step's exit cannot tell an unlinked key from a red suite.
 */
function writeSummary(args, started, endpoint, exit, failures = []) {
  const summary = {
    schema: "tervin.warden-run/1",
    started,
    ended: new Date().toISOString(),
    exit,
    endpoint_sentence: endpoint,
    store: args.db,
    execution_id: executionId,
    failures,
    steps: stepRows,
  };
  // A summary that cannot be written is said and the run's exit kept: the steps happened
  // whether or not their record did. Written beside and renamed over, so a reader never sees
  // half a file and a link at `run.json` is replaced rather than written through.
  const file = path.join(args.out, "run.json");
  const partial = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(args.out, { recursive: true });
    fs.writeFileSync(partial, `${JSON.stringify(summary, null, 2)}\n`, { flag: "wx" });
    fs.renameSync(partial, file);
  } catch (e) {
    fs.rmSync(partial, { force: true });
    console.error(paragraph(`warden: the step summary could not be written to ${file}: ${e.message}`));
  }
}

/** The JSON files the WebdriverIO reporter leaves, one per spec, in a stable order. */
function wdioReports(args) {
  // WARDEN_E2E_REPORTS lets a test name an empty folder instead of this checkout's own.
  const dir = args.e2eReports ?? (process.env.WARDEN_E2E_REPORTS || path.join(repoRoot, "artifacts", "e2e", "warden"));
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map((name) => path.join(dir, name));
  } catch {
    return [];
  }
}

/** The commit this run is about, or null when git cannot say. */
function headSha() {
  return new Promise((resolve) => {
    const child = spawn("git", ["rev-parse", "HEAD"], { cwd: repoRoot, stdio: ["ignore", "pipe", "ignore"] });
    let text = "";
    child.stdout.on("data", (chunk) => (text += chunk.toString()));
    child.on("error", () => resolve(null));
    child.on("close", (code) => resolve(code === 0 && text.trim() !== "" ? text.trim() : null));
  });
}

/**
 * Which model the agent will use, or null when there is none.
 *
 * The provider is not guessed from the key: `--agent-provider` and `--agent-model` are
 * passed through untouched, and an absent one leaves Warden's own config to decide. What
 * is decided here is only the question this script has to answer before it launches a
 * window, which is whether a model exists at all.
 */
function modelFromEnvironment(args) {
  const keyed = Boolean(process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY);
  if (!keyed) return null;
  return { provider: args.agentProvider, model: args.agentModel };
}

/**
 * Which endpoint the agent's model calls, said before the run starts.
 *
 * `OPENAI_API_KEY` on its own is the cloud at api.openai.com; the same key with
 * `OPENAI_BASE_URL` is whatever that URL is, which here is usually LM Studio on this
 * machine. The two are one flag apart and the difference is whether the window's page text
 * and its screenshots leave the machine, so the run says which it is rather than leaving it
 * to be inferred from a bill. Both keys can be set at once, and this does not guess between
 * them: `--agent-provider` decides, and with neither named Warden's own configuration does.
 */
function modelSentence(args) {
  const anthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const openai = Boolean(process.env.OPENAI_API_KEY);
  const base = process.env.OPENAI_BASE_URL;

  if (!anthropic && !openai) {
    return `No model key is set, so the agent step will be refused rather than stubbed.`;
  }

  const named = [];
  if (anthropic) named.push(`ANTHROPIC_API_KEY is set, so an anthropic run calls api.anthropic.com`);
  if (openai) {
    named.push(
      base
        ? `OPENAI_API_KEY is set with OPENAI_BASE_URL, so an openai run calls ${base}`
        : `OPENAI_API_KEY is set with no OPENAI_BASE_URL, so an openai run calls api.openai.com`,
    );
  }
  const undecided =
    anthropic && openai && args.agentProvider === null
      ? ` Both are set and --agent-provider names neither, so Warden's own configuration picks.`
      : ``;

  return `The agent's model: ${named.join("; and ")}.${undecided}`;
}

/** The Warden checkout the CLI path sits inside: packages/cli/dist/bin/warden.js. */
function wardenRepo(args) {
  return path.resolve(path.dirname(args.warden), "..", "..", "..", "..");
}

function parseArgs(argv) {
  let suites = null;
  let warden = process.env.WARDEN_CLI ?? DEFAULT_WARDEN_CLI;
  let port = 4444;
  // Null rather than the default path, because the default follows --artifacts-dir and the
  // two flags may arrive in either order.
  let db = null;
  let out = DEFAULT_OUT;
  let requirements = path.join(repoRoot, ".warden", "requirements.yaml");
  let e2eReports = null;
  let agentProvider = null;
  let agentModel = null;
  let skipBuild = false;
  let keepRenderer = false;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    // pnpm forwards the separator along with the arguments; `scripts/e2e-baseline.mjs`
    // hit this first and its header explains it.
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") return { help: true };
    if (arg === "--skip-build") {
      skipBuild = true;
      continue;
    }
    if (arg === "--keep-renderer") {
      keepRenderer = true;
      continue;
    }
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    const value = () => argv[++i];
    if (arg === "--suite") {
      const raw = value();
      if (raw === undefined) return { error: `--suite needs a comma separated list of names` };
      const names = raw.split(",").map((name) => name.trim()).filter(Boolean);
      const unknown = names.filter((name) => !SUITES.includes(name));
      if (unknown.length > 0) {
        return {
          error: `there is no ${unknown.join(" or ")} suite; the suites are ${SUITES.join(", ")}`,
        };
      }
      suites = [...(suites ?? []), ...names];
      continue;
    }
    if (arg === "--warden") {
      const raw = value();
      if (raw === undefined) return { error: `--warden needs a path` };
      warden = path.resolve(raw);
      continue;
    }
    if (arg === "--port") {
      const raw = value();
      port = Number(raw);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return { error: `--port needs a port number, not ${raw}` };
      }
      continue;
    }
    if (arg === "--db") {
      const raw = value();
      if (raw === undefined) return { error: `--db needs a path` };
      db = path.resolve(raw);
      continue;
    }
    if (arg === "--artifacts-dir") {
      const raw = value();
      if (raw === undefined) return { error: `--artifacts-dir needs a path` };
      out = path.resolve(raw);
      continue;
    }
    if (arg === "--requirements") {
      const raw = value();
      if (raw === undefined) return { error: `--requirements needs a path` };
      requirements = path.resolve(raw);
      continue;
    }
    if (arg === "--e2e-reports") {
      const raw = value();
      if (raw === undefined) return { error: `--e2e-reports needs a path` };
      e2eReports = path.resolve(raw);
      continue;
    }
    if (arg === "--agent-provider") {
      const raw = value();
      if (raw === undefined) return { error: `--agent-provider needs a name` };
      agentProvider = raw;
      continue;
    }
    if (arg === "--agent-model") {
      const raw = value();
      if (raw === undefined) return { error: `--agent-model needs an id` };
      agentModel = raw;
      continue;
    }
    return { error: `unknown option ${arg}` };
  }

  // The lane writes to its own folder whatever this names, so its reports would not be the ones read.
  if (e2eReports !== null && (suites ?? SUITES).includes("e2e")) {
    return { error: `--e2e-reports is for a run without the e2e step` };
  }

  return {
    suites: suites ?? [...SUITES],
    warden,
    port,
    out,
    db: db ?? path.join(out, "warden.sqlite"),
    requirements,
    e2eReports,
    agentProvider,
    agentModel,
    skipBuild,
    keepRenderer,
    dryRun,
  };
}

/** Escape sequences a coloured tool puts inside a line. */
const ANSI = /\u001b\[[0-9;]*m/g;

function strip(text) {
  return text.replace(ANSI, "");
}

/** The last line a command wrote that says anything, uncoloured. */
function lastLine(text) {
  const lines = strip(text)
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== "");
  return lines.length === 0 ? "" : lines[lines.length - 1];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** A path relative to where the command was run, when that is shorter and still true. */
function short(file) {
  const relative = path.relative(process.cwd(), file);
  return relative.startsWith("..") ? file : relative;
}

/**
 * Wrapping, kept local rather than shared with `scripts/test-counts.mjs`.
 *
 * Its own header argues the same case against lifting a copy into a module: a refactor
 * riding along in a diff is the thing CONTRIBUTING.md asks not to review.
 */
function paragraph(text) {
  return lay(text, 0).join("\n");
}

/** A paragraph whose continuation lines sit under the first, for a list. */
function wrapUnder(text, indent) {
  return lay(text, indent)
    .map((line, at) => (at === 0 ? line : " ".repeat(indent) + line))
    .join("\n");
}

/**
 * `text` as lines that fit in `WRAP` once `indent` columns are taken off the front.
 *
 * A word longer than the space left starts its own line and is never broken: the long
 * words here are commands and paths to copy, and a command split across two lines cannot
 * be.
 */
function lay(text, indent) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line !== "" && indent + line.length + 1 + word.length > WRAP) {
      lines.push(line);
      line = word;
    } else line = line === "" ? word : `${line} ${word}`;
  }
  if (line !== "") lines.push(line);
  return lines;
}

const code = await main(process.argv.slice(2));
// Flushed before the exit rather than after it. `process.stdout` is asynchronous when it
// is a pipe, which is what it is under every caller that reads this command's output, and
// `process.exit` on an unflushed pipe truncates the last thing it said.
await new Promise((resolve) => process.stdout.write("", resolve));
process.exit(code);
