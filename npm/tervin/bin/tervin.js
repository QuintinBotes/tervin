#!/usr/bin/env node
/**
 * `tervin` from npm: the command-line half of Tervin, and deliberately not the window.
 *
 * ## What this package is
 *
 * One binary per platform, each in its own package — `tervin-darwin-arm64` and
 * `tervin-darwin-x64` — declared here as `optionalDependencies` carrying `os` and `cpu`.
 * npm skips the ones a machine cannot run and installs the one it can, and this file
 * resolves it. That is the shape esbuild, Biome and swc use, and the reason to copy it is
 * what it avoids rather than what it does: there is no `postinstall`, so nothing here
 * breaks under `--ignore-scripts`, nothing needs to reach the network from behind a proxy
 * that npm is already configured for, and the bytes that end up on disk are the bytes the
 * lockfile has an integrity hash for. A downloader has none of those properties, and the
 * one that used to stand here had all three of those problems.
 *
 * ## What it is not
 *
 * **There is no `Tervin.app` on this route, so there is no window.** A macOS application
 * is a bundle, and every part of Tervin that talks to the system reaches it through the
 * bundle's identity: the `Info.plist` that names `dev.tervin.app`, which is what macOS
 * remembers a notification permission or a Full Disk Access grant against; the `tervin://`
 * URL scheme, which is registered by that plist and by nothing else; and Touch ID, which
 * `LAContext` refuses to a process with no code identity to attach the prompt to. A bare
 * executable has none of that, and opening a window from it would produce something that
 * looks like Tervin, forgets every permission on the next build, and cannot be reached by
 * a link. So this refuses, names the routes that install the bundle, and exits.
 *
 * That is also why the words below are an allowlist rather than a list of exceptions. The
 * binary answers `daemon`, `ctl`, `mcp`, `man` and `completions` before any window exists
 * and opens the workspace for everything else — including `--version` — so passing an
 * unrecognised word through is exactly the failure this file exists to prevent.
 */

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const pkg = require("../package.json");

/**
 * Which package carries the binary for this machine.
 *
 * Read out of this package's own manifest rather than written here, and keyed by
 * `${process.platform}-${process.arch}` because that is what npm's own `os` and `cpu`
 * fields are keyed by — so a key with no entry is exactly a machine npm would have
 * installed nothing for. One table rather than two: `scripts/build-npm-packages.mjs`
 * writes `tervinBinaries` and `optionalDependencies` from the same list, and the mirror
 * on GitHub Packages carries the same packages under a scope, where a name hard-coded
 * here would resolve to nothing.
 */
const BINARY_PACKAGES = pkg.tervinBinaries ?? {};

/**
 * The words the binary answers without opening a window.
 *
 * `crates/tervin-app/src/main.rs` dispatches these in this order before `tervin_app::run`,
 * and each is answered by a `run_subcommand` that returns `None` for any first word it does
 * not own. Everything else falls through to the workspace.
 */
const VERBS = ["daemon", "ctl", "mcp", "man", "completions"];

/**
 * The flag Claude Code's `PreToolUse` hook is invoked with.
 *
 * `agent_runtime::claude::hooks::HOOK_FLAG`. It is checked ahead of everything else in
 * `main`, and it is here for the same reason the verbs are: a hook configured against this
 * command must reach the hook client rather than the window. Nothing writes that
 * configuration on this route — it names the binary inside a bundle — but a person who
 * points one here should get the hook and not a workspace.
 */
const HOOK_FLAG = "--tervin-hook";

/** Answered a question. */
const EXIT_OK = 0;
/** Could not do the thing. Matches `cli::EXIT_FAILED`. */
const EXIT_FAILED = 1;
/** Asked for something this command does not do. Matches `cli::EXIT_USAGE`. */
const EXIT_USAGE = 2;

/** The routes that install the bundle, printed wherever this one cannot help. */
const BUNDLE_ROUTES = [
  "  brew tap quintinbotes/tervin https://github.com/QuintinBotes/tervin",
  "  brew trust quintinbotes/tervin",
  "  brew install --formula tervin",
  "",
  "  curl -fsSL https://raw.githubusercontent.com/QuintinBotes/tervin/main/packaging/install.sh | sh",
];

function say(line) {
  process.stdout.write(`${line}\n`);
}

function refuse(message, detail) {
  process.stderr.write(`tervin: ${message}\n`);
  if (detail) process.stderr.write(`${detail}\n`);
}

/**
 * The binary for this machine, or why there is not one.
 *
 * Resolved through the platform package's `package.json` rather than through the binary's
 * own path, which is what esbuild does and for a reason worth keeping: a package's
 * `exports` map can refuse a deep path, and `package.json` is the one file every resolver
 * agrees on. Neither platform package declares `exports` today, so both forms work; this
 * one keeps working if one ever does.
 *
 * The executable bit is checked as well as the file's presence, because those are two
 * different failures with two different fixes. A binary that arrived without it is a
 * packaging defect — `scripts/build-npm-packages.mjs` unpacks its own tarball and asserts
 * the mode precisely so this branch stays theoretical — and telling somebody "not
 * installed" when the file is right there would send them to reinstall a package they
 * already have.
 */
function locate() {
  const key = `${process.platform}-${process.arch}`;
  const name = BINARY_PACKAGES[key];
  if (!name) {
    return {
      problem: `there is no Tervin build for ${key}`,
      detail:
        `  This version publishes ${Object.keys(BINARY_PACKAGES).join(" and ") || "nothing"}.\n` +
        "  The code is written for Unix generally and has been run on nothing else, so\n" +
        "  anything more would be a guess. Build from a checkout:\n" +
        "  https://github.com/QuintinBotes/tervin",
    };
  }

  let manifest;
  try {
    manifest = require.resolve(`${name}/package.json`);
  } catch {
    return {
      problem: `${name} is not installed, so there is no binary to run`,
      detail:
        `  It is an optional dependency of this package, and npm installs it on ${key}.\n` +
        "  An install run with --ignore-optional or --no-optional skips it, and an old\n" +
        "  lockfile can omit it. Reinstalling without those flags is the fix:\n" +
        "\n" +
        "    npm install tervin",
    };
  }

  const binary = path.join(path.dirname(manifest), "bin", "tervin");
  if (!fs.existsSync(binary)) {
    return {
      problem: `${name} is installed and carries no binary at ${binary}`,
      detail: "  That is a defect in the published package rather than in your machine.",
    };
  }
  try {
    fs.accessSync(binary, fs.constants.X_OK);
  } catch {
    return {
      problem: `${binary} is not executable`,
      detail:
        "  The file is there, so this is a packaging defect rather than a missing install.\n" +
        "  `chmod +x` on that path is a workaround; please report it as well.",
    };
  }
  return { binary, name };
}

/** What this command does, and what it does not. */
function usage(stream) {
  const lines = [
    `tervin ${pkg.version} — the Tervin command line`,
    "",
    "  tervin daemon start|status|stop   the pane supervisor that outlives the window",
    "  tervin ctl <verb>                 ask a running Tervin a question",
    "  tervin mcp                        serve the ledger to an agent over stdin and stdout",
    "  tervin man                        the tervin(1) page",
    "  tervin completions <shell>        zsh, bash, fish or pwsh",
    "  tervin --version                  this version, and the binary it found",
    "",
    "This package installs the command line and no application bundle, so it cannot open",
    "the workspace. Without a bundle there is no Info.plist for macOS to remember a",
    "permission against, no tervin:// scheme, and no Touch ID. The window comes from:",
    "",
    ...BUNDLE_ROUTES,
    "",
  ];
  stream.write(`${lines.join("\n")}\n`);
}

function main() {
  const args = process.argv.slice(2);
  const first = args[0];

  if (!first || first === "--help" || first === "-h" || first === "help") {
    // stdout and 0 when it was asked for, stderr and 2 when it was not: `tervin | less`
    // should show the page, and a mistyped word should not look like it worked.
    usage(first ? process.stdout : process.stderr);
    return first ? EXIT_OK : EXIT_USAGE;
  }

  const found = locate();

  if (first === "--version" || first === "-v") {
    // The package's version rather than the binary's, and they are the same number by
    // construction: `scripts/build-npm-packages.mjs` stamps one version into every package
    // it assembles and copies that build's binary into it. The path is printed with it so
    // the claim can be checked rather than taken.
    say(`tervin ${pkg.version}`);
    say(found.binary ?? `no binary for ${process.platform}-${process.arch}`);
    return EXIT_OK;
  }

  if (!VERBS.includes(first) && first !== HOOK_FLAG) {
    refuse(
      `\`${first}\` is not something the command line answers`,
      "\n  It would open the workspace window, and this package has no application bundle to\n" +
        "  open one from. Every word this command does answer:\n",
    );
    usage(process.stderr);
    return EXIT_USAGE;
  }

  if (found.problem) {
    refuse(found.problem, found.detail);
    return EXIT_FAILED;
  }

  // `stdio: "inherit"` because two of these are not one-shot answers: `mcp` speaks a
  // protocol over stdin and stdout, and `daemon start` writes to the terminal that asked
  // for it. Piping through this process would put a JavaScript buffer between an agent and
  // the server it is talking to for no benefit at all.
  const run = spawnSync(found.binary, args, { stdio: "inherit" });
  if (run.error) {
    refuse(`could not run ${found.binary}`, `  ${run.error.message}`);
    return EXIT_FAILED;
  }
  if (run.signal) {
    // Reported rather than folded into an exit code. A process killed by a signal has no
    // exit status of its own, and inventing one loses the only fact there is about how it
    // ended — `daemon start` killed by SIGTERM is a different thing to explain than a
    // daemon that refused to start.
    refuse(`the binary was killed by ${run.signal}`);
    return EXIT_FAILED;
  }
  return run.status ?? EXIT_FAILED;
}

process.exit(main());
