/**
 * The workspace a run starts from is built, not inherited.
 *
 * This is the scenario that would have caught the state this harness was adopted
 * in: `@wdio/tauri-service` spawns the app with no working directory of its own, so
 * it inherited wdio's — this repository — and `AppState::new` rooted the project at
 * the Tervin checkout and started a file index over it. Every assertion below is
 * about a value the app resolved before the first frame, so a regression in the
 * fixture, the profile, or the way the app is launched fails here rather than
 * showing up later as an intermittent scenario somewhere else.
 *
 * Local only: every path is inside the throwaway profile wdio.conf.ts creates.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FIXTURE_HEAD_SHA, fixtureRepo } from "./fixture";
import { ipc, waitForWorkspace } from "./ipc";

const specDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(specDir, "..", "..");

// Set by wdio.conf.ts at module load and inherited by this worker, which is the
// point of the write-back there: recomputing it here would name a profile the app
// never opened.
const profileHome = process.env.TERVIN_E2E_HOME;
if (!profileHome) {
  throw new Error("TERVIN_E2E_HOME is not set; run this through `pnpm e2e`, not `wdio run`.");
}
const repo = fixtureRepo(profileHome);

// Only the fields asserted below, rather than the whole shape: these are declared
// here because pulling the real types out of ui/src/lib/api.ts would compile the UI
// under this directory's tsconfig, which deliberately does not carry vite's types.
// A field that gets renamed still fails — the assertion reads `undefined`.
interface ShellEnvironment {
  shell: string | null;
  project_root: string;
  home: string | null;
  integration: { shell: string; rc_path: string | null }[];
}

interface RepoStatus {
  root: string;
  branch: string | null;
  head_sha: string | null;
  dirty: boolean;
  files: { path: string }[];
}

describe("The workspace a run starts from", () => {
  before(async () => {
    await waitForWorkspace();
  });

  it("opens the fixture repository and not the Tervin checkout", async () => {
    const environment = await ipc<ShellEnvironment>("environment");

    expect(environment.project_root).toBe(repo);

    // Stated as its own assertion because it is the actual defect: with no seeded
    // project, `default_project_root()` walks up from the inherited working
    // directory and lands here, and the run indexes Tervin's own source.
    expect(environment.project_root).not.toBe(repoRoot);
  });

  it("reads and writes the throwaway profile rather than the developer's", async () => {
    const environment = await ipc<ShellEnvironment>("environment");

    // `home` is `dirs::home_dir()`, which is the value of HOME: this is the app
    // reporting back the profile it resolved every stored path against.
    expect(environment.home).toBe(profileHome);

    // `Shell::from_env()` reads $SHELL, so this is the pinned value making the round
    // trip. Inherited instead, a fish or bash developer would get a different
    // integration status, different aliases, and a different shell in every pane.
    expect(environment.shell).toBe("zsh");
  });

  it("looks for every shell's startup file inside the profile", async () => {
    const environment = await ipc<ShellEnvironment>("environment");

    // A throwaway HOME is not on its own enough to isolate a run: `Shell::rc_path`
    // reads $ZDOTDIR for zsh and only falls back to the home directory
    // (crates/shell-integration/src/lib.rs), so a developer who sets it would have
    // Tervin reading — and offering to write to — their real `.zshrc`. Asserted as a
    // property over every shell rather than for zsh alone, because the next variable
    // of this shape will be added to a different arm of that match.
    const outside = environment.integration
      .filter((s) => s.rc_path !== null && !s.rc_path.startsWith(profileHome + path.sep))
      .map((s) => `${s.shell}: ${s.rc_path}`);
    expect(outside).toEqual([]);
  });

  it("sees the fixture's committed history and its dirty working tree", async () => {
    const status = await ipc<RepoStatus>("git_status", { path: null });

    // Compared through realpath because git answers with the canonical path and the
    // profile lives under macOS's /var, which is a symlink to /private/var.
    expect(fs.realpathSync(status.root)).toBe(fs.realpathSync(repo));

    // Pinned by `git init -b main`, not by whatever `init.defaultBranch` the
    // developer set: the branch name is on screen in the Git chip.
    expect(status.branch).toBe("main");

    // The determinism claim in one value. Same tree, same author, same timestamps,
    // so the same commit on every machine — see FIXTURE_HEAD_SHA in fixture.ts.
    expect(status.head_sha).toBe(FIXTURE_HEAD_SHA);

    // One modified tracked file and one untracked file, which are different states
    // and the reason the fixture builds both.
    expect(status.dirty).toBe(true);
    expect(status.files.map((f) => f.path).sort()).toEqual(["scratch.txt", "src/inventory.py"]);
  });
});
