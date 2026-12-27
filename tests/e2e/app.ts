/**
 * Where a run's files live, how the application is launched, and how it is stopped
 * and started again mid-run.
 *
 * This is shared by `wdio.conf.ts`, which launches the app before any worker starts,
 * and by the specs that have to reach the process afterwards — `persistence.e2e.ts`
 * cannot make a claim about surviving a restart without performing one, and
 * `failure-modes.e2e.ts` needs the app's own process to find the shell underneath it.
 * Both would otherwise have to guess at the paths and the environment the launcher
 * chose, and a guess that drifts is a scenario asserting against a profile the app
 * never opened.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

/** The checkout this run was started from. */
const repoRoot = path.resolve(moduleDir, "..", "..");

// Everything a run leaves behind lands under one directory, which .gitignore covers
// whole. A screenshot of a developer's window is not a repository artefact.
export const artifactDir = path.join(repoRoot, "artifacts", "e2e");
export const screenshotDir = path.join(artifactDir, "screenshots");
export const logDir = path.join(artifactDir, "logs");

// The app's own two streams, kept out of WebdriverIO's protocol log so that a red run
// has the app's side of the story in one place. See app-launcher.ts.
export const appStdoutLog = path.join(logDir, "app-stdout.log");
export const appStderrLog = path.join(logDir, "app-stderr.log");

// What the run executed, written by the workers and read back by the launcher. Beside
// the logs rather than inside them: it is the one file that answers "did this run do
// anything at all", which is the first question a green CI job has to survive. See
// scenarios.ts.
export const scenarioLog = path.join(logDir, "scenarios.log");
export const appLauncherPath = path.join(artifactDir, "launch-app.sh");
export const appPidFile = path.join(artifactDir, "app.pid");

// Overridable so a bisect or a release-candidate check can point at another build
// without editing this file; the default is what `pnpm e2e:build` produces.
export const appBinaryPath =
  process.env.TERVIN_E2E_BINARY ?? path.join(repoRoot, "target", "debug", "tervin");

/**
 * A value put in the app's environment so a pane has something to prove it strips.
 *
 * `terminal-core` removes the variables that mark a process as living inside an agent
 * session before it spawns a pane's shell, and it has to do that even when Tervin
 * itself was launched from inside an agent session.
 * A run that never had the variable in the first place would satisfy the assertion by
 * accident, so the harness sets one — the whole point of the check is that the parent
 * has it and the child does not. `terminal-pane.e2e.ts` reads it back out of the
 * running app's own environment rather than trusting this line.
 *
 * Safe to set: `agent-runtime`'s `INHERITED_SESSION_VARS` scrubs the same name before
 * launching an agent, so no Thread sees it either.
 */
export const PARENT_AGENT_SESSION = "tervin-e2e-parent-session";

/** A port nothing is using, from the kernel rather than from a guess. */
export async function freePort(): Promise<number> {
  const probe = net.createServer();
  const port = await new Promise<number>((resolve) => {
    probe.listen({ host: "127.0.0.1", port: 0 }, () => {
      resolve((probe.address() as net.AddressInfo).port);
    });
  });
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** The throwaway profile this run drives, as `wdio.conf.ts` fixed it. */
export function profileHome(): string {
  const home = process.env.TERVIN_E2E_HOME;
  if (!home) {
    throw new Error("TERVIN_E2E_HOME is not set; run this through `pnpm e2e`, not `wdio run`.");
  }
  return home;
}

/**
 * Variables removed from the app's environment by exact name.
 *
 * Each one survives a change of `HOME`, so the throwaway profile alone does not
 * isolate the run from the developer's machine.
 */
const REMOVED_BY_NAME = [
  // zsh reads its startup files from here rather than from HOME, so the shell
  // integration would be written into, and read back out of, the developer's real
  // zsh directory.
  "ZDOTDIR",
  // Absolute paths that git and fish consult before they consult HOME.
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_DATA_DIRS",
  // `ssh_key_status` shells out to `ssh-add -l`. A developer with keys loaded and a
  // developer without are looking at two different screens.
  "SSH_AUTH_SOCK",
  // pnpm exports this pointing at wherever `pnpm e2e` was run, which is a claim about
  // the working directory and this whole file is about not making one.
  "INIT_CWD",
];

/**
 * Variables removed by prefix, because each of these sets is open-ended and a list of
 * names would go stale the first time one was added.
 */
const REMOVED_BY_PREFIX = [
  // Tervin's own switches: `TERVIN_CLAUDE_BINARY` repoints the Claude adapter and the
  // rest gate tests. This also drops `TERVIN_E2E_*`, which the harness reads and the
  // app has no business seeing.
  "TERVIN_",
  // Which account an agent would run as, and whether a secret a profile names reads as
  // present — `AgentProfile` answers both from the environment, in
  // crates/agent-runtime/src/profile.rs.
  "CLAUDE_",
  "ANTHROPIC_",
  // `pnpm e2e` exports eighteen of these. terminal-core already strips them from a
  // pane's shell (crates/terminal-core/src/pty.rs); this strips them one level up,
  // from the app process they would otherwise be inherited through.
  "npm_",
  "PNPM_",
];

/**
 * The environment the app is launched with.
 *
 * `@wdio/tauri-service` spawns the binary with `{ ...process.env, ...options.env }`,
 * so everything the developer's shell exports is inherited unless it is named here.
 * `PATH` deliberately keeps everything in it: the app has to find `git`, `zsh` and the agent binaries,
 * and a synthetic PATH would be testing a machine nobody has.
 *
 * A removal is `undefined` rather than `""`. An empty variable is not an absent one —
 * the same distinction `LaunchConfig.env` makes in the other direction — and
 * `child_process.spawn` omits a key whose value is `undefined` while passing an empty
 * string through.
 */
export function launchEnv(home: string): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const name of Object.keys(process.env)) {
    if (REMOVED_BY_NAME.includes(name) || REMOVED_BY_PREFIX.some((p) => name.startsWith(p))) {
      env[name] = undefined;
    }
  }

  env.HOME = home;
  // The same PATH, behind a directory of the run's own, so a scenario can put a scripted
  // program where the app would find the developer's. Empty unless one does.
  env.PATH = [path.join(home, "bin"), process.env.PATH].filter(Boolean).join(path.delimiter);
  // `PtyConfig::login_shell` reads $SHELL and falls back to /bin/sh
  // (crates/terminal-core/src/pty.rs); session-manager and shell-integration read it
  // three more times to decide which integration to offer and how to enumerate
  // aliases. Inherited, a fish user and a zsh user would be running different tests.
  env.SHELL = "/bin/zsh";
  // A pane gets its `$TERM` from `PtyConfig::term` rather than from this one, but every
  // other subprocess the app spawns inherits it, and git decides about colour from it.
  // Pinned so a run started from a launcher that exports none at all behaves like one
  // started from a terminal.
  env.TERM = "xterm-256color";
  // Set *after* the `CLAUDE_` sweep above, deliberately: see PARENT_AGENT_SESSION.
  env.CLAUDE_CODE_CHILD_SESSION = PARENT_AGENT_SESSION;
  // A preview is a window of its own. Only a debug build reads this, and it keeps the window
  // behind whatever the person at this Mac is doing.
  env.TERVIN_PREVIEW_REHEARSAL = "behind";
  return env;
}

/**
 * Run `tervin daemon <subcommand>` against this run's profile.
 *
 * The same binary and the same environment the window is launched with, which is what
 * makes the daemon it starts the one the window then finds: the socket path is derived
 * from `HOME` (crates/tervin-core/src/paths.rs), so a daemon started with any other
 * environment would listen somewhere Tervin never looks.
 *
 * Never throws on a non-zero exit. `daemon status` answers "not running" with one, and
 * that is an answer a scenario reads rather than an error it recovers from.
 */
export function daemonCommand(subcommand: "start" | "status" | "stop"): {
  code: number | null;
  output: string;
} {
  const result = spawnSync(appBinaryPath, ["daemon", subcommand], {
    env: { ...process.env, ...launchEnv(profileHome()) } as NodeJS.ProcessEnv,
    encoding: "utf8",
    // `daemon start` waits until the daemon answers before it returns, and a cold
    // debug binary takes a moment to get there. Bounded so a wedged one fails the
    // scenario rather than the whole run's timeout.
    timeout: 60_000,
  });
  return { code: result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

/** The command line and environment of a process, as `ps` reports them. */
export function processDescription(pid: number): string | null {
  try {
    // `-E` prints the environment as well as the command, which is what makes a
    // process identifiable as this run's app rather than as a developer's own Tervin.
    return execFileSync("/bin/ps", ["-p", String(pid), "-Ewwo", "command="], {
      encoding: "utf8",
    });
  } catch {
    // No such process: `ps` exits non-zero rather than printing nothing.
    return null;
  }
}

/** The running application's process id, or null when the file names nothing alive. */
export function appPid(): number | null {
  let raw: string;
  try {
    raw = fs.readFileSync(appPidFile, "utf8");
  } catch {
    return null;
  }
  const pid = Number(raw.trim());
  if (!Number.isInteger(pid) || pid <= 1) return null;

  // Checked against the command rather than taken on trust: process ids are reused,
  // and a stale file naming a recycled id would have this signalling something else
  // entirely. The launcher path is in the command line because the shim `exec`s the
  // binary with its own argv[0] replaced — so the binary path is what appears.
  const description = processDescription(pid);
  if (!description?.includes(appBinaryPath)) return null;
  return pid;
}

/**
 * The WebKit helper processes this run's window is made of.
 *
 * A Tauri window on macOS is not one process. WKWebView puts the page, the GPU work and
 * the network stack in three XPC services, and each is reparented to `launchd` the
 * moment it starts — so nothing in the process tree connects them back to the app, and
 * `ps` has no column that would. The only reliable attribution is to look before the
 * launch and again after it, which is what `startAppOnce` does; this reads what it
 * recorded.
 *
 * It matters because a memory figure quoting the app process alone would be the
 * flattering half of a four-process footprint. See docs/PERFORMANCE.md, "Against a
 * terminal on the same machine".
 */
export const appWebkitBaselineFile = path.join(artifactDir, "webkit-baseline.json");

/** Process ids of every WebKit XPC service running right now. */
function webkitPidsNow(): number[] {
  try {
    return execFileSync("/usr/bin/pgrep", ["-f", "WebKit.framework"], { encoding: "utf8" })
      .split("\n")
      .map((line) => Number(line.trim()))
      .filter((pid) => Number.isInteger(pid) && pid > 1);
  } catch {
    // `pgrep` exits 1 when nothing matches, which is a legitimate state on a machine
    // with no WebKit process running yet.
    return [];
  }
}

/**
 * Write down which WebKit processes were already running before this run started one.
 *
 * Called at module scope from `wdio.conf.ts`, which is the only point that is
 * guaranteed to be before the launch: `@wdio/tauri-service` spawns the app from its own
 * `onPrepare`, and nothing orders that against ours. A baseline taken afterwards would
 * include the window's own helpers and attribute none of them.
 */
export function recordWebkitBaseline(): void {
  fs.mkdirSync(path.dirname(appWebkitBaselineFile), { recursive: true });
  fs.writeFileSync(appWebkitBaselineFile, JSON.stringify(webkitPidsNow()));
}

/**
 * The WebKit processes this run's window is responsible for.
 *
 * The difference is taken live rather than once at launch, because the helpers do not
 * all exist when the app's WebDriver server starts answering — the page process arrives
 * a moment later, and a set captured at readiness is reliably empty. Live means a
 * WebKit process some *other* application started mid-run would be counted here; that
 * would overstate Tervin rather than flatter it, and it is the trade this makes, since
 * the alternative is a memory figure that quietly omits three quarters of the window.
 */
export function appWebkitPids(): number[] {
  let baseline: Set<number>;
  try {
    const recorded: unknown = JSON.parse(fs.readFileSync(appWebkitBaselineFile, "utf8"));
    if (!Array.isArray(recorded)) return [];
    baseline = new Set(recorded.filter((pid): pid is number => typeof pid === "number"));
  } catch {
    // No baseline means no honest answer. Empty, so a caller sees one process rather
    // than a number built on a guess about which helpers were whose.
    return [];
  }
  return webkitPidsNow().filter((pid) => !baseline.has(pid));
}

/** Wait for a condition, or throw with what it was waiting for. */
async function until(
  what: string,
  condition: () => boolean | Promise<boolean>,
  timeoutMs = 30_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await condition()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/**
 * Stop the application.
 *
 * `SIGTERM` by default, and it is worth being plain about what that is not: a Tauri app
 * installs no handler for it, so the webview never gets `pagehide` and the store's own
 * flush of the session never runs. Anything a scenario needs on disk has to be there
 * *before* this is called, and `persistence.e2e.ts` asserts that it is rather than
 * assuming it. There is no route to a real ⌘Q here — the WebDriver plugin dispatches
 * JavaScript key events into the page, which never reach the native menu.
 *
 * `SIGKILL` is the other one a scenario asks for, and it is a different claim rather
 * than a harder version of the same one: it is the crash, with no chance to write
 * anything, close anything or let go of anything. `reattach.e2e.ts` needs exactly that,
 * because a daemon that only survives an orderly exit has not survived the case it
 * exists for.
 */
async function stopApp(signal: NodeJS.Signals = "SIGTERM"): Promise<void> {
  const pid = appPid();
  if (pid === null) return;
  process.kill(pid, signal);
  await until(`the application (pid ${pid}) to exit`, () => appPid() === null, 20_000);
}

/**
 * Quit the application as ⌘Q does: `terminate:`, which runs the host's own exit and waits for it.
 *
 * Asked of the one process this run started, by its id, and never of an application by its name,
 * which on a developer's machine is theirs too.
 */
export async function quitApp(): Promise<void> {
  const pid = appPid();
  if (pid === null) throw new Error("there is no application to quit");
  const script =
    `ObjC.import("AppKit"); $.NSRunningApplication` +
    `.runningApplicationWithProcessIdentifier(${pid}).terminate`;
  const asked = execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", script], {
    encoding: "utf8",
    timeout: 20_000,
  });
  if (asked.trim() !== "true") throw new Error(`macOS did not ask pid ${pid} to quit: ${asked}`);
  await until(`the application (pid ${pid}) to quit`, () => appPid() === null, 30_000);
}

/** Start the application {@link quitApp} ended, and point this session at it. */
export async function reopenApp(): Promise<void> {
  const port = browser.options.port;
  if (!port) throw new Error("this session has no port, so the app cannot be reached to restart");
  await startApp(port);
  await browser.reloadSession();
  await pinWindow();
}

/**
 * Whether `port` can be bound right now.
 *
 * Asked by binding it, because that is the question the app's embedded server asks
 * and no other question has the same answer: an HTTP probe cannot tell "nothing is
 * listening" from "something bound it and has not finished starting". Node sets
 * `SO_REUSEADDR` on a listener and so does Rust's `TcpListener::bind`, so a socket
 * left in `TIME_WAIT` by the WebDriver connection this session had open reads as free
 * to both — a stricter probe would wait for a condition the app never waits for.
 */
function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      probe.close(() => resolve(true));
    });
  });
}

/** Whether the embedded WebDriver server is answering on `port`. */
async function webDriverAnswers(port: number): Promise<boolean> {
  try {
    return (await fetch(`http://127.0.0.1:${port}/status`)).ok;
  } catch {
    return false;
  }
}

/** The last lines of a file, for an error message that has to stand on its own. */
function tail(file: string, lines = 15): string {
  try {
    const text = fs.readFileSync(file, "utf8").trimEnd();
    return text ? text.split("\n").slice(-lines).join("\n") : "(empty)";
  } catch (e) {
    return `(unreadable: ${(e as Error).message})`;
  }
}

/** How long one attempt is given to produce a WebDriver server. */
// A debug build cold-starts a window, a shell and a SQLite migration before the plugin
// binds; a successful start on this machine logs `WebDriver server listening` about a
// second after the process appears, and the slowest observed was under fifteen. Forty-
// five is generous against that and is bounded from above rather than below: two
// attempts plus the 20s stop between them have to fit inside the 180s mocha timeout of
// the test that asked for the restart, or a second attempt could never finish.
const START_TIMEOUT_MS = 45_000;

/**
 * One attempt at bringing the app up on `port`.
 *
 * Resolves to `null` on success, or to a sentence describing what was observed
 * instead. Doing this by hand rather than with a bare poll is the point: a restart
 * that fails does so for one of three reasons — the process died, it came up but its
 * WebDriver server never bound the port, or it is still starting — and a poll that
 * waits out a minute and then says "timed out" leaves the reader to guess which. That
 * guess cost a full re-run the first time this went red.
 *
 * Exported, with its launcher and its waits overridable, for `app-restart.test.ts`:
 * each branch below is driven with a real process and a real socket rather than
 * asserted to be written down correctly.
 */
export async function startAppOnce(
  port: number,
  options: { launcher?: string; timeoutMs?: number; portWaitMs?: number } = {},
): Promise<string | null> {
  const launcher = options.launcher ?? appLauncherPath;
  const timeoutMs = options.timeoutMs ?? START_TIMEOUT_MS;
  // Twenty seconds: `stopApp` has already waited for the process itself, so this only
  // covers the kernel finishing with the socket, which is milliseconds when it happens
  // at all. Long enough that a loaded machine is not the reason a run goes red.
  const portWaitMs = options.portWaitMs ?? 20_000;

  // Nothing may hold the port yet. The plugin does not retry a failed bind — it logs
  // and gives up (tauri-plugin-wdio-webdriver/src/server/mod.rs) — so a process that
  // wins the race to start and loses the race for the port becomes a window with no
  // way to drive it, which is exactly what a blind poll then reports as a timeout.
  try {
    await until(`port ${port} to be released`, () => portIsFree(port), portWaitMs);
  } catch {
    return `port ${port} was still bound ${portWaitMs / 1000}s after the previous application exited`;
  }

  // Only output written after this point can describe this attempt: the launcher
  // appends, deliberately, so an earlier start is still readable afterwards.
  const logFrom = fs.existsSync(appStdoutLog) ? fs.statSync(appStdoutLog).size : 0;

  // Boxed rather than a bare `let`, so reading it inside the loop is not narrowed to
  // `null` by a control-flow analysis that cannot see the callback.
  const died = { how: null as string | null };
  const child = spawn(launcher, [], {
    env: {
      ...process.env,
      ...launchEnv(profileHome()),
      TAURI_WEBDRIVER_PORT: String(port),
      WDIO_EMBEDDED_SERVER: "true",
    },
    // The app's own streams already reach disk through the launcher's `tee`, and a pipe
    // nobody reads would eventually fill and block the app rather than lose a log line.
    stdio: "ignore",
  });
  child.on("exit", (code, signal) => {
    died.how = signal ? `was killed by ${signal}` : `exited with status ${code}`;
  });
  // The application is meant to outlive the worker that started it — the run's
  // teardown owns it through the pid file, and it has to still be there for the
  // scenarios that follow. Without this the worker's event loop is held open by a
  // handle to a process it is not waiting for.
  child.unref();

  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await webDriverAnswers(port)) return null;

    if (died.how !== null) {
      return `the application ${died.how} without serving WebDriver on port ${port}`;
    }
    // The one failure that leaves a live window behind and would otherwise be
    // indistinguishable from a slow start. Sliced as bytes rather than as a string:
    // `logFrom` came from the file's size, and a character offset into a log carrying
    // ANSI escapes is a different position — which would let a previous attempt's
    // "Failed to bind" be read as this one's.
    const written = fs.existsSync(appStdoutLog)
      ? fs.readFileSync(appStdoutLog).subarray(logFrom).toString("utf8")
      : "";
    if (written.includes("Failed to bind WebDriver server")) {
      return `the application started but could not bind port ${port}`;
    }
    if (Date.now() > deadline) {
      const started = written.includes("WDIO WebDriver plugin initialized");
      return started
        ? `the WebDriver plugin started but port ${port} never answered within ${timeoutMs / 1000}s`
        : `the application was still starting after ${timeoutMs / 1000}s and its WebDriver ` +
            `plugin had not initialised`;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/**
 * Start the application again on the port this session is already talking to.
 *
 * The service spawns the app once, from its own `onPrepare`, and offers no way to ask
 * for another — so this repeats what it does: the same generated launcher, the same
 * environment, and the two variables its embedded provider sets. Reusing the port is
 * what lets the existing WebdriverIO session be pointed at the new process instead of
 * a second one being opened alongside it.
 *
 * Two attempts, and both are printed. Starting a second process while the first is
 * still letting go of the port is a race with the operating system rather than a claim
 * about Tervin, and losing it once turned this suite red one run in three — the exact
 * intermittent failure the desktop CI job must not produce. Failing the same way twice
 * is a claim about Tervin, so the second failure is fatal and reports both reasons
 * along with what the application itself wrote.
 */
async function startApp(port: number): Promise<void> {
  const reasons: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const failure = await startAppOnce(port);
    if (failure === null) {
      if (attempt > 1) console.log(`[e2e] the application came up on attempt ${attempt}`);
      return;
    }
    reasons.push(`attempt ${attempt}: ${failure}`);
    // Printed as it happens, so a green run that had to retry cannot be mistaken for
    // one that never did.
    console.log(`[e2e] restart attempt ${attempt} failed: ${failure}`);
    await stopApp();
  }
  throw new Error(
    [
      `the application never served WebDriver on port ${port}`,
      ...reasons,
      `app stdout (${appStdoutLog}):`,
      tail(appStdoutLog),
      `app stderr (${appStderrLog}):`,
      tail(appStderrLog),
    ].join("\n"),
  );
}

/**
 * Take the window this session drives and keep the service's hands off it.
 *
 * `@wdio/tauri-service` re-checks which window should receive input before every
 * `findElement`, `$`, `$$` and `elementClick`, by asking the app for its window states
 * over the plugin's eval channel. That channel is only reachable when the frontend
 * imports `@wdio/tauri-plugin`, which Tervin deliberately does not — a shipped bundle
 * must not carry an automation shim. So the query can never succeed: it waits out its
 * own five-second deadline, twice, and every selector costs ten seconds. The run then
 * fails on the mocha timeout rather than on anything the app did.
 *
 * Tervin has exactly one window, so there is no focus to recover in the first place.
 * The service treats an explicit `switchToWindow` as user intent and stops overriding
 * it — but it remembers that per session id, so this has to be done again after every
 * `reloadSession`.
 */
export async function pinWindow(): Promise<void> {
  await browser.switchToWindow(await browser.getWindowHandle());
}

/**
 * Stop the application, start it again, and point this session at the new process.
 *
 * Everything about a restart that a scenario can get wrong is here rather than in the
 * scenario: the app is confirmed gone before the new one starts, so the two never
 * share a `workspace.sqlite3`, and the session is re-pinned afterwards because the
 * service keys its window bookkeeping on a session id that `reloadSession` replaces.
 *
 * `signal` is how the process is asked to go. See `stopApp` for why `SIGKILL` is a
 * different scenario rather than a blunter one.
 */
export async function relaunchApp(signal: NodeJS.Signals = "SIGTERM"): Promise<void> {
  await stopApp(signal);
  await reopenApp();
}
