/**
 * `CLAUDE.md` describes the repository an agent will actually find.
 *
 * It is read at the start of every session, before anything has been looked at, which
 * makes a stale line here the most expensive kind: it is believed rather than checked.
 * `docs.evidence.test.ts` already holds every backticked test name in this repository's
 * Markdown to a real definition, and `docs.cratemap.test.ts` holds the crate graph to
 * the tree. What neither covers is the rest of this file — a command whose comment
 * describes half of what it runs, an invariant that names a shape the code no longer
 * has, and a shell snippet that would pass review without anyone running it.
 *
 * So each check here pins one sentence of the document to the thing it is about, and
 * the sweep is *run* rather than pattern-matched: a documented command that does not
 * work is worse than an undocumented one, because it costs the reader the time to find
 * out. It lives under `ui/` because that is vitest's root, not because it is about the
 * UI.
 */

import { describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
const CLAUDE = readFileSync(join(REPO, "CLAUDE.md"), "utf8");

/**
 * Run a snippet from the document, from stdin so nothing has to survive a second quoting.
 *
 * **`bash`, not `sh`, and that is a fact about the sweep rather than a preference.** The
 * NUL-byte sweep reads NUL-separated paths with `read -r -d ''`, and `-d` is a bash
 * extension: `sh` is bash on macOS and dash on Ubuntu, where the loop reads nothing and
 * the sweep prints nothing at all. Under `/bin/sh` this test therefore passed on a
 * developer's machine and reported an empty sweep on CI — a false clean bill of health
 * for the one check that exists to stop a silent one.
 */
function sh(script: string): string {
  return execFileSync("/bin/bash", ["-s"], { cwd: REPO, input: script, encoding: "utf8" });
}

describe("the commands block", () => {
  /**
   * `typecheck` has chained two `tsc` invocations since the e2e harness landed, and the
   * comment beside it named one. A reader who runs it and reads the comment concludes
   * the e2e sources are unchecked; a reader who trusts the comment and skips the command
   * finds out in CI. The projects are read out of `package.json` rather than listed here
   * so that adding a third fails this rather than passing quietly.
   */
  it("names every TypeScript project the typecheck script actually runs", () => {
    const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
    const scripts = pkg.scripts as Record<string, string>;
    const typecheck = scripts.typecheck;
    expect(typecheck, "package.json no longer has a typecheck script").toBeDefined();

    // `typecheck` is a chain of other scripts; each leaf is one `tsc` run, and a run
    // without `-p` is the root `tsconfig.json` by tsc's own default.
    const leaves = [...typecheck!.matchAll(/(?:pnpm|npm run|yarn) ([\w:-]+)/g)].map(
      ([, name]) => scripts[name!]!,
    );
    expect(leaves.length, "the typecheck script no longer chains other scripts").toBeGreaterThan(1);
    const projects = leaves.map((cmd) => /-p\s+(\S+)/.exec(cmd)?.[1] ?? "tsconfig.json");

    // The same three spellings the chain above is read with, rather than `npm run` alone.
    // Converting the document to the manager `packageManager` pins turned this red on a
    // line whose comment had not changed, which is a guard failing for the wrong reason.
    const comment = /^(?:pnpm|npm run|yarn) typecheck\s+#\s*(.+)$/m.exec(CLAUDE)?.[1];
    expect(comment, "CLAUDE.md's commands block no longer runs typecheck").toBeDefined();

    // Longest first, and each match consumed: `tsconfig.json` is a suffix of
    // `tests/e2e/tsconfig.json`, so naming only the second would otherwise satisfy both.
    let remaining = comment!;
    for (const project of [...projects].sort((a, b) => b.length - a.length)) {
      expect(remaining, `the comment does not name ${project}`).toContain(project);
      remaining = remaining.replace(project, "");
    }
  });
});

describe("the NUL-byte sweep the document prints", () => {
  /** The one fenced `sh` block in the document whose body reports unreadable files. */
  function sweep(): string {
    const found = [...CLAUDE.matchAll(/```sh\n([\s\S]*?)```/g)]
      .map(([, body]) => body!)
      .filter((body) => body.includes("not text:"));
    expect(found.length, "CLAUDE.md no longer prints exactly one sweep").toBe(1);
    return found[0]!;
  }

  /**
   * The claim is the whole point of writing it down: a NUL byte makes a file binary to
   * `grep`, so a scan skips it in silence, and that has already happened here — an agent
   * killed mid-`Edit` left one in `FileExplorer.tsx`. A sweep that is quoted but never
   * run is the same silence one level up, so this runs the document's own text and
   * compares it against reading the bytes.
   *
   * 30s rather than the 5s default because this runs the snippet for real, beside the
   * rest of the suite rather than alone, and reads every tracked source twice — once
   * through the snippet's `grep` and once here, from the bytes.
   *
   * The snippet used to spawn a `grep` per file as well, five hundred and sixty of them,
   * and that is what took this past the bound in two full runs out of six: 35.7s and
   * 37.7s, almost all of it in `fork` rather than in the tree. It batches now. **The
   * bound did not move, and that is the point** — a ceiling wide enough to absorb what
   * it was measuring would no longer catch a snippet that hangs, which is the only thing
   * a ceiling is for.
   */
  it("finds exactly the files grep will not read as text", { timeout: 30_000 }, () => {
    // The sweep is a claim about how `grep -I` answers, and a `grep` that answers
    // differently makes it report nothing. Under an empty pattern the `grep` macOS ships
    // treats a file holding a NUL as binary and exits 1, which is what lets the sweep
    // name it; a `grep` that matches instead and exits 0 leaves the sweep silent and this
    // comparison failing on a document that is correct for the tool it was written for.
    //
    // Not the difference that took CI red — that was `/bin/sh`, and `sh()` above carries
    // it. This is the other way the same guarantee can go, and it is cheap to hold.
    //
    // Probed rather than assumed from `process.platform`, because that is the wrong
    // question twice over: CI runs this lane on ubuntu-latest, and a macOS with a
    // different `grep` first on its PATH — `ugrep` and GNU `grep` are both one `brew
    // install` away — answers like the Linux one while claiming to be a Mac.
    //
    // Returning early rather than failing is this repository's standard for a test that
    // needs something the machine does not have.
    const probe = join(tmpdir(), `tervin-grep-probe-${process.pid}`);
    try {
      writeFileSync(probe, Buffer.from([0x61, 0x00, 0x62, 0x0a]));
      const answers = spawnSync("grep", ["-qI", "", probe], { env: { ...process.env, LC_ALL: "C" } });
      // 1 is "no line matched", which under `-I` and an empty pattern means binary.
      // Anything else — 0 from a grep that matched it as text — means the sweep in the
      // document cannot distinguish the two here, and there is nothing to compare.
      if (answers.status !== 1) return;
    } finally {
      try {
        rmSync(probe, { force: true });
      } catch {
        // The probe file is in the system temporary directory and is the size of a
        // word; a failure to remove it is not a fact about the sweep.
      }
    }

    // NUL-separated, like the snippet: `git ls-files` prints a path with a space in it
    // as one line and the shell's word splitting turned it into two names that do not
    // exist. This check read the same list, so it agreed with the snippet about two
    // files nobody has.
    const scanned = sh("git ls-files -z '*.rs' '*.ts' '*.tsx'").split("\0").filter(Boolean);
    expect(scanned.length, "the scan listed no tracked sources at all").toBeGreaterThan(100);

    // What `grep -I` means, computed from the bytes instead of from a process: a NUL
    // makes the file binary, and a zero-length file has no line to match. The document
    // says both, and a check that only knew about the first would call the second a bug.
    //
    // A tracked path that is not on disk is the third answer, and it is a different
    // claim: `readFileSync` used to throw `ENOENT` here, so an ordinary `git rm` that
    // had not been committed yet failed this test with a stack trace rather than with
    // the thing it is about.
    const damaged: string[] = [];
    const absent: string[] = [];
    for (const path of scanned) {
      let bytes: Buffer;
      try {
        bytes = readFileSync(join(REPO, path));
      } catch {
        absent.push(path);
        continue;
      }
      if (bytes.length === 0 || bytes.includes(0)) damaged.push(path);
    }

    const lines = sh(sweep()).trim().split("\n").filter(Boolean);
    const under = (prefix: string): string[] =>
      lines.filter((line) => line.startsWith(prefix)).map((line) => line.slice(prefix.length));

    // Both directions, because the whole repair is that these two are not one answer.
    expect(under("not text: ").sort()).toEqual(damaged.sort());
    expect(under("unreadable: ").sort()).toEqual(absent.sort());
    expect(
      lines.filter((line) => !/^(not text|unreadable): /.test(line)),
      "the sweep printed something under neither heading",
    ).toEqual([]);
  });

  /**
   * And the sweep is not vacuous. The check above compares two readings of a tree that
   * is currently almost clean, so it would also pass against a snippet that reported
   * nothing at all. This asks the document's own test — the `grep` line lifted out of
   * the snippet — about a file that really does carry a NUL.
   *
   * The probes go to a temporary directory rather than into `ui/src`, because making
   * `git ls-files` see a file means touching the index, and this repository is worked in
   * by more than one process at a time.
   */
  it("distinguishes a file carrying a NUL from an ordinary source file", () => {
    const check = /^\s*(LC_ALL=C grep \S+ '')/m.exec(sweep())?.[1];
    expect(check, "the sweep no longer decides with a single grep").toBeDefined();

    const dir = mkdtempSync(join(tmpdir(), "tervin-nul-"));
    try {
      writeFileSync(join(dir, "damaged.tsx"), Buffer.from("const a = 1;\0const b = 2;\n"));
      writeFileSync(join(dir, "intact.tsx"), "const a = 1;\nconst b = 2;\n");

      // The snippet reports on a non-zero status, so a hit is the failing exit.
      const verdict = (name: string) =>
        sh(`${check} '${join(dir, name)}' && echo text || echo "not text"`).trim();
      expect(verdict("damaged.tsx")).toBe("not text");
      expect(verdict("intact.tsx")).toBe("text");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  /**
   * The same claim, asked of the batched pass that now stands in front of that loop.
   *
   * It matters more here than the check above does, because the batch is what decides who
   * never reaches the per-file `grep` at all: a batched `grep` that named a NUL-carrying
   * file among its text files would make the sweep skip it in silence, and the comparison
   * two tests up would still pass — a tree with nothing wrong in it reads identically to
   * a sweep that has gone blind. That is the same silence the whole snippet exists to
   * prevent, one level further in, so the flags are lifted out of the document and run.
   *
   * `-l` and not `-L`, and the difference is not cosmetic: the BSD `grep` macOS ships
   * omits a binary file from `-L` output while still exiting 1 for it, so the obvious
   * spelling of "the files that did not match" silently loses the only file that matters.
   */
  it("keeps a file carrying a NUL out of the batched pass's list of text files", () => {
    const batch = /\|\s*xargs -0 (env LC_ALL=C grep \S+ '')/.exec(sweep())?.[1];
    expect(batch, "the sweep no longer names its text files with one batched grep").toBeDefined();

    const dir = mkdtempSync(join(tmpdir(), "tervin-nul-batch-"));
    try {
      const damaged = join(dir, "damaged.tsx");
      const intact = join(dir, "intact.tsx");
      writeFileSync(damaged, Buffer.from("const a = 1;\0const b = 2;\n"));
      writeFileSync(intact, "const a = 1;\nconst b = 2;\n");

      // `|| true` because the assertion is about what was named, not about the exit
      // status: `sh()` throws on a non-zero one, and a batch that named nothing would
      // then arrive as a stack trace instead of as the list this is comparing.
      const named = sh(`${batch} '${damaged}' '${intact}' || true`)
        .trim()
        .split("\n")
        .filter(Boolean);

      // Both directions in one equality: the intact file is named, the damaged one is
      // not, and nothing else is. A batch that named neither would be correct-but-useless
      // — every file would fall through to a process again — and this fails on it too.
      expect(named).toEqual([intact]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the load-bearing invariants", () => {
  /**
   * The invariant is that there is one list, so a count written into prose beside it is
   * the second list in miniature — and History being the surface no search could find is
   * what that costs.
   */
  it("counts the surfaces the exported list declares", () => {
    const app = readFileSync(join(REPO, "ui", "src", "App.tsx"), "utf8");
    const block = /export const SURFACES[\s\S]*?\n\];/.exec(app);
    expect(block, "App.tsx declares no SURFACES list").not.toBeNull();
    const declared = [...block![0].matchAll(/id:\s*"/g)].length;

    const words = [
      "zero",
      "one",
      "two",
      "three",
      "four",
      "five",
      "six",
      "seven",
      "eight",
      "nine",
      "ten",
      "eleven",
      "twelve",
    ];
    const written = /There are (\w+) surfaces and exactly one list of them/.exec(CLAUDE)?.[1];
    expect(written, "CLAUDE.md no longer states the surface invariant").toBeDefined();
    expect(words[declared], `the list declares ${declared}`).toBe(written);
  });

  /**
   * `TaskProgress` gaining a `total` is a one-word diff that reads as a convenience and
   * silently authorises a determinate bar, which is a picture of a number no source in
   * this repository can produce.
   */
  it("keeps a task's progress a count with no denominator", () => {
    const task = readFileSync(join(REPO, "crates", "tervin-core", "src", "task.rs"), "utf8");
    const fields = /pub struct TaskProgress \{([\s\S]*?)\n\}/.exec(task)?.[1] ?? "";
    expect(fields, "TaskProgress no longer has a `done`").toContain("pub done:");
    expect(fields, "TaskProgress grew a denominator").not.toContain("total");
  });

  /**
   * Guided's `None` is the feature: a mode that always has something to say has to start
   * guessing at the first line it does not understand. A return type that stopped being
   * an `Option` would take the absence away without any caller having to ask for it.
   */
  it("keeps the Guided sentence expressible as nothing at all", () => {
    const explain = readFileSync(join(REPO, "crates", "rules-engine", "src", "explain.rs"), "utf8");
    expect(explain).toMatch(/pub fn explain\(parse: &LineParse\) -> Option<String>/);
  });

  /**
   * `Unproven` is the arm that separates "Tervin could not check" from "you have not
   * installed this". Collapsing it into `NotInstalled` is the honesty rule broken in the
   * direction that blames the reader's machine.
   */
  it("keeps an unchecked PATH distinguishable from an absent binary", () => {
    const core = join(REPO, "crates", "tervin-core", "src");
    const source = readFileSync(join(core, "binaries.rs"), "utf8");
    const arms = /pub enum Located \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? "";
    for (const arm of ["OnPath", "OnLoginPath", "NotInstalled", "Unproven"]) {
      expect(arms, `Located lost its ${arm} arm`).toContain(arm);
    }
    expect(arms, "Unproven no longer carries the reason it could not be checked").toContain(
      "Unproven { reason",
    );
  });
});
