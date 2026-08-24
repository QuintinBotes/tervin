/**
 * The workspace an end-to-end run drives: a throwaway profile, a fixture
 * repository, and a project root that is not Tervin.
 *
 * Without this, the lane points Tervin at Tervin. `@wdio/tauri-service`'s embedded
 * provider spawns the binary with no `cwd` — `spawnTauriApp` in
 * node_modules/@wdio/tauri-service/dist/esm/index.js passes `env`, `stdio` and
 * `detached` and nothing else — so the app inherits wdio's working directory, which
 * is this repository. `AppState::new` then falls back to `default_project_root()`,
 * which walks up from the process working directory to the outermost enclosing
 * repository (crates/tervin-app/src/state.rs), lands on the Tervin checkout, and
 * starts a file index over it. That is what `docs/MANUAL-TEST.md` tells you never to
 * point test material at, and it makes every result depend on the state of the
 * developer's working tree.
 *
 * The lever is the row, not the picker. `AppState::new` prefers
 * `kv['last_project_root']` over that inference whenever the stored value is a
 * directory, so a database that already carries the row never reaches the inference
 * at all — the app opens the fixture before the first frame, rather than being
 * driven to it afterwards by a scenario that would have to run first and could
 * itself fail.
 *
 * The repository's contents follow the reasoning in `scripts/testbed.sh` — small,
 * self-contained, real history, a dirty tree, and one genuinely failing test — but
 * they are written here rather than by calling it. `testbed.sh` is a convenience for
 * manual passes and has to stay free to change; a scenario asserting against it
 * would turn red the next time somebody added a file to poke at by hand.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Written at the top of a profile so a rebuild knows the directory is ours.
 *
 * `TERVIN_E2E_HOME` is a path a developer types, and this function deletes what it
 * points at. A directory that already has contents and no marker is refused rather
 * than emptied.
 */
const MARKER = ".tervin-e2e-profile";

/** Where the fixture repository lives inside a profile. */
export function fixtureRepo(profileHome: string): string {
  return path.join(profileHome, "fixture", "widget-service");
}

/**
 * Where Tervin's workspace database lives inside a profile.
 *
 * `tervin_core::paths::workspace_db` resolves this through the `dirs` crate, which
 * answers `~/Library/Application Support` on macOS and `~/.local/share` elsewhere.
 * Only the macOS answer is written here because only macOS runs this lane: Apple
 * ships no WKWebView driver, which is why the embedded provider exists at all.
 * Guessing the Linux path would be claiming a lane that has never run.
 */
export function workspaceDb(profileHome: string): string {
  if (process.platform !== "darwin") {
    throw new Error(
      `The desktop end-to-end lane runs on macOS only; this is ${process.platform}. ` +
        `See docs/TESTING.md — there is no headless lane yet.`,
    );
  }
  return path.join(
    profileHome,
    "Library",
    "Application Support",
    "tervin",
    "workspace.sqlite3",
  );
}

/** The fixture's files, written before the first commit. */
const COMMITTED: Record<string, string> = {
  "README.md": `# widget-service

A deliberately small service, used to exercise Tervin under test.

Nothing here is real. It exists so Blocks, Threads, the file explorer and Git have
something to act on that is not Tervin's own source tree.
`,

  "AGENTS.md": `# Instructions for agents working here

- This is a throwaway test project. Nothing in it ships.
- Prefer small, surgical edits.
- The suite is stdlib \`unittest\`. Run it with \`python3 -m unittest -v\`.
`,

  "src/__init__.py": "",

  "src/widget.py": `"""A widget, and the arithmetic it is bad at."""


def price_with_tax(price, rate):
    # Deliberately wrong: the rate is applied twice.
    taxed = price + (price * rate)
    return taxed + (price * rate)


def discount(price, percent):
    if percent < 0 or percent > 100:
        raise ValueError("percent must be between 0 and 100")
    return price * (1 - percent / 100)


def describe(name, price):
    return f"{name}: {price:.2f}"
`,

  "src/inventory.py": `"""Stock tracking, such as it is."""

from collections import defaultdict


class Inventory:
    def __init__(self):
        self._counts = defaultdict(int)

    def add(self, sku, count=1):
        self._counts[sku] += count

    def remove(self, sku, count=1):
        self._counts[sku] -= count
        return self._counts[sku]

    def total(self):
        return sum(self._counts.values())
`,

  // stdlib unittest, so the suite runs on a bare machine with no pip install.
  "test_widget.py": `import unittest

from src.widget import price_with_tax, discount, describe


class TestWidget(unittest.TestCase):
    def test_price_with_tax(self):
        # This one fails: price_with_tax applies the rate twice.
        self.assertEqual(price_with_tax(100.0, 0.1), 110.0)

    def test_discount(self):
        self.assertEqual(discount(100.0, 25), 75.0)

    def test_describe(self):
        self.assertEqual(describe("bolt", 1.5), "bolt: 1.50")


if __name__ == "__main__":
    unittest.main()
`,

  "docs/NOTES.md": `# Notes

The tax calculation has been wrong since the first commit. Nobody has fixed it
because nobody reads the tests.
`,

  ".gitignore": `__pycache__/
*.pyc
`,
};

/**
 * The commit `buildFixture` produces, which is fixed on purpose.
 *
 * Same tree, same identity, same timestamps, therefore the same hash on every
 * machine and every run. A scenario that asserts it is asserting the determinism
 * claim itself: when this value stops matching, either the contents above changed —
 * in which case update this line deliberately — or something machine-specific
 * reached the build and the fixture is no longer the same fixture everywhere.
 */
export const FIXTURE_HEAD_SHA = "32fbe788548d60af18e1a23d8bdab4bc3bf0d6e2";

/** A tracked file edited after the commit, so the Git surface has a real diff. */
const DIRTY_EDIT = `

def restock(self, sku, count):
    self.add(sku, count)
`;

/** An untracked file, which is a different Git state from a modified one. */
const UNTRACKED = "scratch file, untracked\n";

/**
 * Environment for every `git` call that builds the fixture.
 *
 * The developer's own configuration must not reach it. A global
 * `init.defaultBranch` would change the branch name the Git chip shows, a global
 * `commit.gpgsign` would stop the run to ask for a passphrase, and a template
 * directory or hooks path would add files no scenario knows about. `/dev/null` is a
 * readable, empty config file, which is what `GIT_CONFIG_GLOBAL` wants.
 *
 * Identity and timestamps are fixed so the repository is byte-identical on every
 * machine and on every run: same tree, same commit hash, so a scenario is free to
 * name one. The date is in the past rather than `now` for the same reason — `now`
 * would give a different hash every run.
 */
const GIT_ENV: NodeJS.ProcessEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "Tervin Fixture",
  GIT_AUTHOR_EMAIL: "fixture@tervin.invalid",
  GIT_COMMITTER_NAME: "Tervin Fixture",
  GIT_COMMITTER_EMAIL: "fixture@tervin.invalid",
  GIT_AUTHOR_DATE: "2024-01-01T00:00:00+00:00",
  GIT_COMMITTER_DATE: "2024-01-01T00:00:00+00:00",
};

/** Run a command, and fail with what it printed rather than with an exit code. */
function run(
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv; input?: string },
): void {
  const { cwd, env, input } = options;
  try {
    execFileSync(command, args, { cwd, env, input, stdio: "pipe" });
  } catch (e) {
    const err = e as { stderr?: Buffer; message: string };
    const detail = err.stderr?.toString().trim();
    throw new Error(
      `${command} ${args.join(" ")} failed in ${cwd}${detail ? `: ${detail}` : `: ${err.message}`}`,
    );
  }
}

/**
 * Refuse to delete a directory that is not a profile this module made.
 *
 * The check is ancestry rather than equality: `TERVIN_E2E_HOME=/Users` would not be
 * the home directory and would still take it with it.
 */
function assertSafeToRebuild(profileHome: string): void {
  const home = path.resolve(os.homedir());
  const target = path.resolve(profileHome);
  if (home === target || home.startsWith(target + path.sep)) {
    throw new Error(
      `TERVIN_E2E_HOME is ${target}, which contains your real home directory. ` +
        `Point it at a new directory instead; the profile is rebuilt from scratch on every run.`,
    );
  }
  if (!fs.existsSync(target)) return;
  if (fs.existsSync(path.join(target, MARKER))) return;
  if (fs.readdirSync(target).length === 0) return;
  throw new Error(
    `TERVIN_E2E_HOME is ${target}, which already has contents that this harness did not write. ` +
      `Point it at a new or empty directory; a run rebuilds the profile from scratch.`,
  );
}

/** Quote a value for SQL, where a literal is delimited by doubling its quotes. */
function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/**
 * Build the profile, and return the paths a run needs to print.
 *
 * Rebuilt from scratch every time, including when `TERVIN_E2E_HOME` names a
 * directory a previous run used. A profile carried over would keep that run's
 * settings, Blocks and WebKit local storage, and two runs that started from
 * different states are not two runs of the same suite.
 */
export function buildFixture(profileHome: string): {
  home: string;
  repo: string;
  db: string;
} {
  assertSafeToRebuild(profileHome);
  // Resolved before anything is deleted, so an unsupported platform fails without
  // having taken a directory with it.
  const db = workspaceDb(profileHome);

  fs.rmSync(profileHome, { recursive: true, force: true });
  // Owner-only, which is what `mkdtemp` gives and what the profile then keeps: it
  // holds a workspace database and an `agents.toml`.
  fs.mkdirSync(profileHome, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(profileHome, MARKER), "");

  const repo = fixtureRepo(profileHome);
  fs.mkdirSync(repo, { recursive: true });

  for (const [relative, contents] of Object.entries(COMMITTED)) {
    const file = path.join(repo, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
  }

  // `-b main` rather than whatever `init.defaultBranch` would have chosen: the
  // branch name is on screen in the Git chip, so it is something a scenario reads.
  const git = (...args: string[]) => run("git", args, { cwd: repo, env: GIT_ENV });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "Initial commit: a widget service with one real bug");

  fs.appendFileSync(path.join(repo, "src/inventory.py"), DIRTY_EDIT);
  fs.writeFileSync(path.join(repo, "scratch.txt"), UNTRACKED);

  fs.mkdirSync(path.dirname(db), { recursive: true });

  // Written with sqlite3(1), which macOS ships, rather than with a driver: this is
  // one statement, `node:sqlite` prints an experimental warning into the run output,
  // and a dependency bought for one INSERT is a dependency to keep upgrading.
  //
  // `Store::migrate` opens with `CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY
  // KEY, value TEXT NOT NULL)` (crates/block-engine/src/store.rs), so a file holding
  // exactly that table is left alone and every other table is created around it.
  //
  // The second row is first run, and it is here for the same reason the first one is:
  // every scenario in this lane launches into a profile that has never been used, and
  // that is precisely the profile Tervin opens its setup dialog over. Without this the
  // whole suite would start behind an overlay holding the keyboard, and the screenshot
  // baselines would be of first run's four rows. `openOnboardingIfUnseen` in
  // `ui/src/lib/store.ts` opens the flow only when this row is *absent*, so writing any
  // value settles it; `skipped` is the honest one, because that is what a profile that
  // never saw the flow did with it.
  run("/usr/bin/sqlite3", [db], {
    cwd: profileHome,
    input: [
      "CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
      `INSERT OR REPLACE INTO kv (key, value) VALUES ('last_project_root', ${sqlString(repo)}), ('onboarding', 'skipped');`,
      "",
    ].join("\n"),
  });

  return { home: profileHome, repo, db };
}
