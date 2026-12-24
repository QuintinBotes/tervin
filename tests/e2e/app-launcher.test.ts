/**
 * The generated launcher is exercised by running it, not by reading it back.
 *
 * It is a shell script the whole e2e lane depends on: everything the app says about
 * a failure arrives through it, and every run's teardown signals it. A test that
 * asserted on the script's text would pass while `tee` was misplaced, so each claim
 * below launches the script for real and inspects the process and the files.
 *
 * `process.execPath` stands in for the Tervin binary. The script's contract is only
 * "exec this, duplicate its streams", and node is a program that writes to both on
 * demand and is guaranteed to be present wherever this suite runs.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { writeAppLauncher, type AppLauncherSpec } from "./app-launcher";

/** A launcher wrapping `node`, in a directory that goes away with the test run. */
function launcherIn(dir: string): AppLauncherSpec {
  fs.mkdirSync(dir, { recursive: true });
  const spec: AppLauncherSpec = {
    scriptPath: path.join(dir, "launch-app.sh"),
    binaryPath: process.execPath,
    stdoutLog: path.join(dir, "app-stdout.log"),
    stderrLog: path.join(dir, "app-stderr.log"),
    pidFile: path.join(dir, "app.pid"),
  };
  writeAppLauncher(spec);
  return spec;
}

interface Run {
  stdout: string;
  stderr: string;
  pid: number;
}

/** Run the launcher to completion, collecting what the caller's pipes received. */
function run(spec: AppLauncherSpec, source: string): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(spec.scriptPath, ["-e", source], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString()));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", () => resolve({ stdout, stderr, pid: child.pid ?? -1 }));
  });
}

const scratch: string[] = [];

afterEach(() => {
  while (scratch.length > 0) fs.rmSync(scratch.pop()!, { recursive: true, force: true });
});

/** Where a test's launcher and logs live; removed after the case that asked for it (#400). */
function scratchDir(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `tervin-launcher-${name}-`));
  scratch.push(dir);
  return dir;
}

describe("the e2e app launcher", () => {
  it("writes both of the app's streams to disk and still passes them to the caller", async () => {
    const spec = launcherIn(scratchDir("streams"));

    const result = await run(spec, `console.log("a tracing line"); console.error("a panic line");`);

    // The caller's pipes: this is what @wdio/tauri-service reads, and losing it
    // would silence the service's own diagnostics in exchange for the files below.
    expect(result.stdout).toContain("a tracing line");
    expect(result.stderr).toContain("a panic line");

    // And the files, which are the point of the shim.
    expect(fs.readFileSync(spec.stdoutLog, "utf8")).toContain("a tracing line");
    expect(fs.readFileSync(spec.stderrLog, "utf8")).toContain("a panic line");

    // Kept apart, so "what did the app log" and "what killed it" stay separable.
    expect(fs.readFileSync(spec.stdoutLog, "utf8")).not.toContain("a panic line");
    expect(fs.readFileSync(spec.stderrLog, "utf8")).not.toContain("a tracing line");
  });

  it("gives the app the launcher's own process id, so a signal reaches the app", async () => {
    const spec = launcherIn(scratchDir("pid"));

    // Reports its pid, then stays up until it is signalled — the shape of a windowed
    // app, and the case where a shell in front of it would leave a process behind.
    // Written with `process.stdout.write` because `console.log` of a number renders
    // it through `util.inspect`, which wraps it in colour escapes.
    const child = spawn(
      spec.scriptPath,
      ["-e", `process.stdout.write("pid=" + process.pid + "\\n"); setInterval(() => {}, 1000);`],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    const reported = await new Promise<number>((resolve, reject) => {
      let out = "";
      child.stdout.on("data", (d: Buffer) => {
        out += d.toString();
        const match = /pid=(\d+)/.exec(out);
        if (match?.[1]) resolve(Number(match[1]));
      });
      child.on("error", reject);
      child.on("close", () => reject(new Error(`launcher exited without reporting a pid: ${out}`)));
    });

    expect(reported).toBe(child.pid);

    // And the same id is on disk, which is the only way a spec or the run's teardown
    // can reach a process the service spawned and kept the handle to.
    expect(Number(fs.readFileSync(spec.pidFile, "utf8").trim())).toBe(child.pid);

    const exit = new Promise<string | null>((resolve) => child.on("close", (_code, signal) => resolve(signal)));
    child.kill("SIGTERM");
    expect(await exit).toBe("SIGTERM");
  });

  it("replaces the recorded process id rather than leaving the previous one behind", async () => {
    const spec = launcherIn(scratchDir("pid-replace"));

    await run(spec, `console.log("first");`);
    const first = fs.readFileSync(spec.pidFile, "utf8");
    await run(spec, `console.log("second");`);
    const second = fs.readFileSync(spec.pidFile, "utf8");

    // A file holding two ids, or an id from the launch before last, would have the
    // teardown signalling whatever now owns that number.
    expect(second.trim().split("\n")).toHaveLength(1);
    expect(second).not.toBe(first);
  });

  it("appends when the app is launched a second time, rather than erasing the first", async () => {
    const spec = launcherIn(scratchDir("append"));

    await run(spec, `console.error("first launch");`);
    await run(spec, `console.error("second launch");`);

    // A service that restarts a crashed app must not cost you the crash.
    const stderr = fs.readFileSync(spec.stderrLog, "utf8");
    expect(stderr).toContain("first launch");
    expect(stderr).toContain("second launch");
  });

  it("execs the binary it was given even when its path contains a quote or a space", async () => {
    const dir = scratchDir("quoting");
    // A file of its own at the awkward path rather than a symlink: the claim is about the
    // path this script embeds, and a symlink would be resolved before the quoting mattered.
    // A wrapper that execs the real node rather than a copy of node, because a copy runs
    // only where its libraries are found: Homebrew's node@22 loads `@rpath/libnode.*.dylib`
    // relative to its own directory, so a copy of it here printed nothing at all.
    const awkward = path.join(dir, "a dir with 'quotes'");
    fs.mkdirSync(awkward, { recursive: true });
    const binary = path.join(awkward, "node copy");
    const quoted = `'${process.execPath.replaceAll("'", `'\\''`)}'`;
    fs.writeFileSync(binary, `#!/bin/sh\nexec ${quoted} "$@"\n`);
    fs.chmodSync(binary, 0o755);

    const spec: AppLauncherSpec = {
      scriptPath: path.join(dir, "launch-app.sh"),
      binaryPath: binary,
      stdoutLog: path.join(awkward, "app-stdout.log"),
      stderrLog: path.join(awkward, "app-stderr.log"),
      pidFile: path.join(awkward, "app.pid"),
    };
    writeAppLauncher(spec);

    const result = await run(spec, `console.log("ran");`);

    expect(result.stdout).toContain("ran");
    expect(fs.readFileSync(spec.stdoutLog, "utf8")).toContain("ran");
  });
});
