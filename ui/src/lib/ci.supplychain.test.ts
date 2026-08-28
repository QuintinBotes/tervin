/**
 * The supply chain CI is allowed to run: which actions, and which dependencies.
 *
 * Two halves of one question. The first is that every third-party action is named by
 * commit rather than by tag. The second is that the three advisory checks — `cargo
 * audit`, `cargo deny check` and `pnpm audit` — are wired into the workflow at all, and
 * that the npm one narrows its *subject* rather than its threshold.
 *
 * A `uses:` is arbitrary code execution inside a job that already holds this
 * repository's checkout and its token. `actions/checkout@v7` does not name code — it
 * names a pointer the action's owner, or whoever takes their account, can repoint at any
 * moment, and repointing it changes what runs here with no commit and no diff in this
 * repository at all. `release.yml` is where that costs the most: its jobs carry
 * `contents: write`, the Apple signing secrets, the tap's deploy key, and an
 * `id-token: write` job that can mint an npm publishing identity for the `tervin`
 * package. A SHA is the only reference GitHub resolves to exactly one tree.
 *
 * Spec 00.6 recorded this as done and it was not: nineteen references across the two
 * workflows were still moving tags when spec 13 came back to check. That is the reason
 * this file exists rather than a line in a checklist — a fact nobody re-reads decays,
 * and the next person to add a step will copy the form of the step above it.
 *
 * The trailing `# v7.0.1` is required as well as the SHA, and not as decoration. Forty
 * hex characters say nothing about how old the pin is, and Dependabot — which covers
 * `github-actions` in .github/dependabot.yml — rewrites the SHA and that comment
 * together, so demanding it keeps the readable half from being dropped by hand.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI,
 * the same reason `ci.coverage.test.ts` next to it reads `.github/workflows` from here.
 *
 * What it cannot claim: that the pinned commits are the ones the version comments name.
 * Checking that needs the network and the answer changes under the test, so the comment
 * is trusted here and was resolved through `gh api repos/<owner>/<repo>/git/ref/tags/<tag>`
 * when each pin was written. Nor does it claim the pinned code is safe — pinning fixes
 * *which* code runs, not whether it deserves the token.
 *
 * And it cannot claim the three advisory checks *pass*. Whether they do is decided by
 * running them against a database that moves without any commit here, which is the whole
 * reason they are CI steps and not assertions. This file asserts only that they are
 * wired, the same distinction `ci.coverage.test.ts` draws about `pnpm typecheck`.
 *
 * The third part is the credentials that job holds rather than the code it runs, and it
 * arrived with signing. An Apple Developer ID and an App Store Connect private key are the
 * two most valuable things in this repository's secret store — one signs software under a
 * name Apple has verified — so two properties of how `release.yml` handles them are held
 * here rather than in a comment on the step, which is where they were and where the next
 * edit would not have read them.
 *
 * The fourth is the npm publishing channel, and it is here for the reason the third is: it
 * is a credential question wearing a packaging question's clothes. Publishing over OIDC
 * means this repository has *no* npm token at all — nothing to leak, nothing that expires,
 * nothing that a compromised action could read — and every requirement for it fails
 * quietly. An npm older than 11.5.1 does not say "I cannot do OIDC", it looks for a token
 * and reports an authentication failure. `NODE_AUTH_TOKEN` set to an empty string is not
 * absent: npm sends it and never reaches the identity token. A `repository.url` whose case
 * differs from the GitHub URL fails provenance with a 422 about a mismatch nobody can see
 * by eye. Each of those is one line, each looks like boilerplate, and each turns the whole
 * point of the arrangement off without turning the publish red.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, relative } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
const WORKFLOWS = join(REPO, ".github", "workflows");
const CI = join(WORKFLOWS, "ci.yml");
const RELEASE = join(WORKFLOWS, "release.yml");
const DENY = join(REPO, "deny.toml");
const ADVISORIES = join(REPO, "SECURITY.md");

interface Use {
  /** Repository-relative path, so a failure can be opened without translating it. */
  file: string;
  /** 1-indexed, to match what an editor and GitHub's blame view both show. */
  line: number;
  /** The reference as written: `owner/repo@ref`, `./local/path`, or `docker://…`. */
  ref: string;
  /** Whatever followed it on the line, comment marker included, or "". */
  trailing: string;
}

/**
 * A `uses:` key and what it names.
 *
 * Anchored at the start of the line so `uses` appearing as part of a longer word or
 * inside a quoted string cannot match, and the optional `- ` covers both forms the
 * workflows use: the first step of a list, and a `uses:` under a step that also has a
 * `name:`.
 */
const USES = /^\s*(?:-\s+)?uses:\s*(\S+)\s*(.*)$/;

/**
 * Every `uses:` in one workflow's text.
 *
 * Line-based rather than YAML-parsed, because no YAML parser is a dependency of this
 * project and adding one to run a check over two files is the wrong trade. The cost is
 * stated rather than hidden: a line reading `uses:` inside a `run:` script would be
 * collected and would fail this test. That is a false positive — noisy, visible, and
 * fixable — and it is the direction to be wrong in. A pin this scan *missed* would be
 * the silent failure, and the anchored pattern is what rules that out: a real `uses:`
 * key cannot avoid matching it.
 *
 * Comment lines are dropped first. They have to be: the pinning rationale in both
 * workflows says the word `uses:` in prose, and the one on the line above the very first
 * pin would otherwise be read as an unpinned action.
 */
function usesIn(text: string, file: string): Use[] {
  const found: Use[] = [];
  text.split("\n").forEach((line, i) => {
    if (/^\s*#/.test(line)) return;
    const m = USES.exec(line);
    if (!m) return;
    // A `uses:` may legally be quoted. Neither workflow quotes one today, and stripping
    // here means the day someone does is not the day this test invents a failure.
    const ref = m[1]!.replace(/^['"]|['"]$/g, "");
    found.push({ file, line: i + 1, ref, trailing: m[2]!.trim() });
  });
  return found;
}

/** Every workflow file, read from disk. */
function workflows(): { file: string; text: string }[] {
  return readdirSync(WORKFLOWS)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
    .map((name) => ({
      file: relative(REPO, join(WORKFLOWS, name)),
      text: readFileSync(join(WORKFLOWS, name), "utf8"),
    }));
}

function everyUse(): Use[] {
  return workflows().flatMap(({ file, text }) => usesIn(text, file));
}

/**
 * Why one `uses:` is not pinned, or null when it is.
 *
 * `./…` is exempt and is the one exemption: a path reference is this repository at the
 * commit already being run, so there is no third party to pin and no SHA that would say
 * anything the checkout has not already decided. `docker://` is not exempt — an image
 * tag moves exactly like a git tag — and neither workflow has one today, so that arm has
 * never fired and is written from the rule rather than from a case.
 */
function unpinned(use: Use): string | null {
  if (use.ref.startsWith("./")) return null;

  if (use.ref.startsWith("docker://")) {
    return /@sha256:[0-9a-f]{64}$/.test(use.ref)
      ? null
      : "an image tag, which moves. Name the digest: docker://image@sha256:<64 hex>.";
  }

  if (!/@[0-9a-f]{40}$/.test(use.ref)) {
    const at = use.ref.lastIndexOf("@");
    const named = at === -1 ? "(no ref at all, so the default branch)" : use.ref.slice(at + 1);
    return (
      `pinned to \`${named}\`, which is a tag or a branch and can be repointed at other ` +
      `code without any diff here. Resolve it with ` +
      `\`gh api repos/${use.ref.slice(0, at === -1 ? undefined : at)}/git/ref/tags/${named}\` ` +
      `— dereference an annotated tag to its commit — and write the 40-hex SHA.`
    );
  }

  if (!/^#\s*\S/.test(use.trailing)) {
    return (
      "pinned to a commit but carrying no version comment. Write `# v1.2.3` after it: a " +
      "bare SHA says nothing about how stale the pin is, and Dependabot updates the SHA " +
      "and the comment as a pair."
    );
  }

  return null;
}

function report(bad: { use: Use; why: string }[]): string {
  return bad.map(({ use, why }) => `  ${use.file}:${use.line}  ${use.ref}\n    ${why}`).join("\n");
}

describe("what CI is allowed to run", () => {
  it("every_action_this_repository_runs_is_pinned_to_a_commit", () => {
    const bad = everyUse()
      .map((use) => ({ use, why: unpinned(use) }))
      .filter((r): r is { use: Use; why: string } => r.why !== null);

    expect(
      report(bad),
      `${bad.length} action reference(s) do not name a commit. Each one is code that can ` +
        `change under this repository without a diff, running in a job that holds its ` +
        `checkout and its token.`,
    ).toEqual("");
  });

  it("a_reintroduced_tag_is_reported_with_its_file_and_line", () => {
    // The assertion above passes on an empty scan, and passes just as quietly if
    // `unpinned` stops recognising a tag. So the checker is run here against text that
    // is known bad — written inline rather than committed, because a workflow file that
    // exists to fail a test is a workflow GitHub would also try to run.
    const hostile = [
      "jobs:",
      "  build:",
      "    steps:",
      "      - uses: actions/checkout@v7",
      "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
      "      - uses: some/action@main",
      "      # - uses: actions/checkout@v7",
      "      - uses: ./.github/actions/local",
      "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1",
    ].join("\n");

    const bad = usesIn(hostile, ".github/workflows/hostile.yml")
      .map((use) => ({ use, why: unpinned(use) }))
      .filter((r): r is { use: Use; why: string } => r.why !== null);

    // Three: the tag, the branch, and the bare SHA with no version comment. Not the
    // commented-out line, not the local path, and not the correctly formed pin.
    expect(bad.map((b) => b.use.line)).toEqual([4, 5, 6]);
    expect(report(bad)).toContain(".github/workflows/hostile.yml:4  actions/checkout@v7");
    expect(report(bad)).toContain("some/action@main");
    expect(report(bad)).toContain("no version comment");
  });

  it("a_broken_scan_cannot_report_success", () => {
    // The pinning assertion is satisfied by finding nothing, so a wrong REPO path, a
    // renamed directory or a pattern that stopped matching would read as a clean bill of
    // health. These are the floors that make its silence mean something.
    // Both by name, not the whole set: a third workflow is ordinary work, and the
    // assertion above already covers it the moment it lands. What these two prove is that
    // the walk reached the real directory rather than an empty or wrong one.
    const files = workflows().map((w) => w.file);
    expect(files).toContain(".github/workflows/ci.yml");
    expect(files).toContain(".github/workflows/release.yml");

    // Twenty against twenty-eight actually present. A floor rather than the exact count,
    // because adding or removing a step is ordinary work and should not fail here — but
    // no plausible edit halves the number, so a scan that has stopped seeing lines is
    // caught well before it reports zero.
    expect(everyUse().length).toBeGreaterThan(20);

    // And that what was read is the real content rather than lines of the right shape:
    // the two references whose compromise would be worst are the ones that check out the
    // source and the one that publishes the release.
    const refs = everyUse().map((u) => u.ref);
    expect(refs.some((r) => r.startsWith("actions/checkout@"))).toBe(true);
    expect(refs.some((r) => r.startsWith("softprops/action-gh-release@"))).toBe(true);
  });
});

/** `ci.yml` as lines, unmodified. */
function ciLines(): string[] {
  return readFileSync(CI, "utf8").split("\n");
}

/**
 * `ci.yml` with its comments removed, which is the text a search for a command must run
 * against.
 *
 * Load-bearing here for the same reason it is in `ci.coverage.test.ts`, and more so: the
 * comment above the `pnpm audit` step names `--audit-level=critical` in order to say why
 * that flag is not used. A scan over the raw file would find it and report the flag as
 * present — the exact inversion of the check.
 */
function ciCommands(): string {
  return ciLines()
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");
}

/**
 * The contiguous run of comment lines immediately above the first line matching `needle`,
 * outermost first, or `[]` when there is none.
 */
function commentBlockAbove(needle: RegExp): string[] {
  const lines = ciLines();
  const at = lines.findIndex((line) => needle.test(line));
  if (at === -1) return [];
  const block: string[] = [];
  for (let i = at - 1; i >= 0 && /^\s*#/.test(lines[i]!); i--) block.unshift(lines[i]!.trim());
  return block;
}

describe("the supply-chain lane", () => {
  it("the_supply_chain_checks_are_wired_into_ci", () => {
    const yaml = ciCommands();

    // Three separate steps rather than one script, so a red lane says which of the three
    // questions failed rather than that "the supply chain" did.
    expect(
      yaml,
      "No CI step runs `cargo audit`. The RustSec database is the only check here that " +
        "can go red on a commit that changed nothing, which is exactly what it is for: an " +
        "advisory filed against a crate already in Cargo.lock arrives without a diff.",
    ).toMatch(/\bcargo audit\b/);

    expect(
      yaml,
      "No CI step runs `cargo deny check`. Nothing then reads deny.toml, so the licence " +
        "allow list, the source restriction and the ban list are a file with no reader.",
    ).toMatch(/\bcargo deny check\b/);

    expect(
      yaml,
      "No CI step runs `pnpm audit`. The Rust half of the dependency graph would be " +
        "audited and the npm half would not.",
    ).toMatch(/\bpnpm audit\b/);

    // Both tools resolve their own dependency trees at install time. Without `--locked`
    // the program doing the auditing is built from whatever crates.io published that
    // morning — a moving part inside the job whose entire claim is that nothing moves.
    const unlocked = yaml
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /\bcargo install\b/.test(line) && !/--locked\b/.test(line));

    expect(
      unlocked,
      `${CI} installs a cargo tool without \`--locked\`:\n` +
        `${unlocked.map((l) => `  ${l}`).join("\n")}\n` +
        `Two runs of the same commit would then be audited by two different builds of the ` +
        `same tool, and a difference between them would look like a finding.`,
    ).toEqual([]);

    // `cargo deny check` runs against defaults when there is no deny.toml, so the step
    // above can be present and check almost nothing. These are the four the step names.
    expect(existsSync(DENY), `${DENY} does not exist, so \`cargo deny check\` runs on its defaults`).toBe(
      true,
    );
    const deny = readFileSync(DENY, "utf8");
    for (const section of ["[advisories]", "[bans]", "[licenses]", "[sources]"]) {
      expect(deny, `deny.toml declares no ${section} section`).toContain(section);
    }

    // The source restriction is the one that catches the change that does not look like
    // one: a dependency repointed at a git URL keeps its name, its version and its place
    // in the tree, and the diff is a single line in a manifest.
    expect(deny, "deny.toml does not refuse an unknown registry").toMatch(
      /unknown-registry\s*=\s*"deny"/,
    );
    expect(deny, "deny.toml does not refuse a git source").toMatch(/unknown-git\s*=\s*"deny"/);
  });

  it("the_npm_audit_narrows_its_subject_rather_than_its_threshold", () => {
    const yaml = ciCommands();

    // The dev tree is red today and the shipped tree is not. `--prod` audits what a user
    // installs and leaves out what only ever runs on a developer's machine or a runner.
    expect(
      yaml,
      "`pnpm audit` in ci.yml does not carry `--prod`. Without it the step audits the " +
        "WebdriverIO harness and the build tooling as well, which is red today — so the " +
        "next edit is either a threshold flag or a deleted step.",
    ).toMatch(/\bpnpm audit\b[^\n]*--prod\b/);

    // The failure this whole file exists to catch, stated as a rule rather than as an
    // instance: a lane tuned until it is green is a lane that reports the tuning.
    const tuned = yaml
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /--audit-level\b/.test(line));

    expect(
      tuned,
      `${CI} passes an audit threshold:\n` +
        `${tuned.map((l) => `  ${l}`).join("\n")}\n` +
        `That goes green by lowering the bar rather than by naming the subject, and it ` +
        `hides advisories nobody chose to accept. Narrow what is audited and write down ` +
        `what was left out.`,
    ).toEqual([]);

    // A narrowing with no written reason is the same failure one step removed, so the
    // comment above the step is part of the check. Two things are required of it: the
    // flag by name, and where what it excludes is written down.
    const why = commentBlockAbove(/^\s*run:\s*pnpm audit\b/).join(" ");

    expect(
      why,
      "The `pnpm audit --prod` step in ci.yml carries no comment naming the flag. A " +
        "narrowed audit that does not say it is narrowed reads as a full one.",
    ).toContain("--prod");

    expect(
      why,
      "The `pnpm audit --prod` step in ci.yml does not point at SECURITY.md, which is " +
        "where the advisories it excludes are named. Narrowing the subject is honest only " +
        "while the excluded part is written down somewhere a reader can find it.",
    ).toContain("SECURITY.md");

    // And that the document it points at actually names them, by advisory id. The number
    // of ids is deliberately not asserted: the dev tree's advisory set moves without any
    // commit here, and a floor on it would fail for an advisory being *fixed* as readily
    // as for one being dropped from the page.
    const advisories = readFileSync(ADVISORIES, "utf8");
    expect(
      advisories,
      "SECURITY.md does not mention `pnpm audit --prod`, so the lane narrows its " +
        "subject and no page explains that it does.",
    ).toContain("pnpm audit --prod");
    expect(
      advisories.match(/GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}/g) ?? [],
      "SECURITY.md names no advisory id. The excluded advisories have to be listed as " +
        "the specific things they are, not summarised as a count.",
    ).not.toEqual([]);
  });
});

/** `release.yml` as lines, with its comment lines dropped. */
function releaseCommands(): { line: number; text: string }[] {
  return readFileSync(RELEASE, "utf8")
    .split("\n")
    .map((text, index) => ({ line: index + 1, text }))
    .filter(({ text }) => !/^\s*#/.test(text));
}

/**
 * The credentials a signed release is built with, in the two shapes `tauri-macos-sign`
 * accepts. Only one of them may appear in the workflow, and the reason is in the rule below.
 */
const APP_SPECIFIC_PASSWORD = /\bAPPLE_(?:ID|PASSWORD|TEAM_ID)\b/;

describe("the credentials the release job holds", () => {
  it("the_release_workflow_never_hands_tauri_an_apple_id", () => {
    // The trap, stated as the mechanism rather than as a preference. `tauri-macos-sign`
    // reads APPLE_ID + APPLE_PASSWORD + APPLE_TEAM_ID *before* it reads the App Store
    // Connect key — the pinned CLI's own error names them in that order — and it tests each
    // for presence, not for content. An unset GitHub secret interpolates to an empty string,
    // so `APPLE_ID: ${{ secrets.APPLE_ID }}` under a step's `env:` is a complete set of
    // credentials made of three empty strings: notarisation is attempted with an empty Apple
    // ID and the build fails, instead of falling through to the key that is actually
    // configured. That is what those three lines did here for the whole of v1.0.2, unnoticed
    // because no release had a certificate to get that far.
    //
    // A step's `env:` cannot omit a key, so there is no careful way to write them. The rule
    // is that they do not appear at all: the API key route reaches the build through
    // `$GITHUB_ENV`, which sets nothing when there is nothing to set.
    const offences = releaseCommands().filter(({ text }) => APP_SPECIFIC_PASSWORD.test(text));

    expect(
      offences.map(({ line, text }) => `  .github/workflows/release.yml:${line}  ${text.trim()}`),
      "The release workflow names an app-specific-password credential. Empty is not absent " +
        "here: an unset secret resolves to \"\", `tauri-macos-sign` accepts three empty " +
        "strings as a complete set, and the release fails with an error about an Apple ID " +
        "nobody configured rather than notarising with the App Store Connect key that is " +
        "set. Use APPLE_API_KEY, APPLE_API_ISSUER and APPLE_API_KEY_PATH, exported through " +
        "$GITHUB_ENV only when all three secrets really exist.",
    ).toEqual([]);
  });

  it("the_app_store_connect_key_is_written_outside_the_checkout_and_deleted_either_way", () => {
    const lines = releaseCommands();

    // $RUNNER_TEMP and not the workspace. `actions/upload-artifact` in this job publishes a
    // directory glob, and a private key written under the checkout is one path change away
    // from being uploaded beside the .dmg.
    const written = lines.filter(({ text }) => /AuthKey_.*\.p8/.test(text) && /RUNNER_TEMP/.test(text));
    expect(
      written.length,
      "No step writes the App Store Connect key under $RUNNER_TEMP. Apple hands the .p8 " +
        "over once, notarytool needs it as a file, and the only safe place for it is outside " +
        "the checkout this job uploads artefacts from.",
    ).toBeGreaterThan(0);

    // Deleted whatever happened. A cleanup step without `if: always()` is skipped by exactly
    // the runs somebody will want to re-examine — a failed or cancelled one — which is when
    // the key sits longest.
    const removed = lines.findIndex(({ text }) => /\brm\b[^\n]*AuthKey_\*\.p8/.test(text));
    expect(
      removed,
      "Nothing in the release workflow removes the App Store Connect key it wrote. A hosted " +
        "runner is destroyed after the job, which is a reason not to rely on that being the " +
        "only thing between the key and somebody else.",
    ).toBeGreaterThan(-1);

    // Backwards to the step this line belongs to, and `if: always()` has to be inside it.
    // Anchored on the step boundary rather than on a line count, so moving the step does not
    // quietly stop the check.
    const opens = lines
      .slice(0, removed)
      .map((entry, index) => ({ ...entry, index }))
      .filter(({ text }) => /^\s*-\s+(?:name|uses):/.test(text));
    const step = opens[opens.length - 1];
    expect(step, "the removal is not inside any step").toBeTruthy();
    const body = lines.slice(step!.index, removed + 1).map(({ text }) => text);

    expect(
      body.some((text) => /^\s*if:\s*always\(\)\s*$/.test(text)),
      "The step that removes the App Store Connect key does not carry `if: always()`, so a " +
        "failed or cancelled release leaves a private key on the runner — which is the run " +
        "somebody is most likely to go back and look at.\n" +
        body.map((text) => `  ${text}`).join("\n"),
    ).toBe(true);
  });

  it("a_reintroduced_apple_id_is_caught_and_a_removal_without_always_is_too", () => {
    // Both assertions above pass by finding nothing and by finding something, which are the
    // two ways a scan reports success while doing neither. Driven here against text that is
    // known bad, written inline for the reason the pinning control gives: a workflow file
    // that exists to fail a test is a workflow GitHub would also try to run.
    expect(APP_SPECIFIC_PASSWORD.test("          APPLE_ID: ${{ secrets.APPLE_ID }}")).toBe(true);
    expect(APP_SPECIFIC_PASSWORD.test("          APPLE_TEAM_ID: ${{ secrets.APPLE_TEAM_ID }}")).toBe(
      true,
    );
    // Not the key's own three, which share the prefix and are the credentials that replaced
    // them. A pattern that caught these would ban the fix along with the defect.
    expect(APP_SPECIFIC_PASSWORD.test("          APPLE_API_KEY: x")).toBe(false);
    expect(APP_SPECIFIC_PASSWORD.test("          APPLE_API_ISSUER: x")).toBe(false);
    expect(APP_SPECIFIC_PASSWORD.test("          APPLE_API_KEY_PATH: x")).toBe(false);

    // And that the file being read is the real one rather than an empty or wrong path: the
    // step that publishes the release is the line whose absence would make every check here
    // vacuous.
    const text = releaseCommands().map(({ text: line }) => line);
    expect(text.some((line) => /softprops\/action-gh-release@/.test(line))).toBe(true);
    expect(text.some((line) => /xcrun notarytool submit/.test(line))).toBe(true);
  });
});

// ------------------------------------------------------------------ the npm channel

/** Where the npm packages are assembled from. */
const NPM = join(REPO, "npm");

/**
 * The parent package, then the two platform packages.
 *
 * Written out rather than read from the directory so that a package deleted by accident is
 * a failure here rather than a set this test quietly stops covering. `PLATFORMS` in
 * `scripts/build-npm-packages.mjs` is the same list and the same argument.
 */
const NPM_PARENT = "tervin";
const NPM_PLATFORMS = ["darwin-arm64", "darwin-x64"];

interface Manifest {
  name?: string;
  version?: string;
  os?: string[];
  cpu?: string[];
  files?: string[];
  bin?: Record<string, string>;
  scripts?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  tervinBinaries?: Record<string, string>;
  repository?: { type?: string; url?: string };
}

function npmManifest(dir: string): Manifest {
  return JSON.parse(readFileSync(join(NPM, dir, "package.json"), "utf8")) as Manifest;
}

/**
 * One job's lines from `release.yml`, comments dropped and original line numbers kept.
 *
 * Comments have to go for the same reason `ciCommands` drops them: the step that refuses a
 * registry token in the npm job explains itself by naming `NODE_AUTH_TOKEN` several times,
 * and a scan over the raw text would read the enforcement as the offence.
 *
 * A job ends at the next key indented two spaces, which is what every job in this file is.
 */
function releaseJob(name: string): { line: number; text: string }[] {
  const all = releaseCommands();
  const start = all.findIndex(({ text }) => text === `  ${name}:`);
  expect(start, `.github/workflows/release.yml has no "${name}" job`).toBeGreaterThan(-1);
  const rest = all.slice(start + 1);
  const end = rest.findIndex(({ text }) => /^ {2}[A-Za-z][\w-]*:\s*$/.test(text));
  return end === -1 ? rest : rest.slice(0, end);
}

/**
 * A line that puts a registry credential into the environment.
 *
 * An assignment, not a mention. `NODE_AUTH_TOKEN` under a step's `env:`, or anything
 * reading the `NPM_TOKEN` secret — and deliberately not `${NODE_AUTH_TOKEN+set}`, which is
 * the guard that exists to prove the variable is not defined at all.
 */
const REGISTRY_TOKEN = /^\s*(?:NODE_AUTH_TOKEN|NPM_TOKEN)\s*:|secrets\.NPM_TOKEN/;

/**
 * The GitHub URL this repository is published from, read out of the workflow.
 *
 * Read rather than written down, because the claim below is that the npm manifests agree
 * with it — and two constants in two files cannot disagree only if there is one of them.
 * The case matters: npm's provenance check compares `repository.url` against the URL the
 * OIDC token names and refuses a mismatch with a 422, and `quintinbotes` and `QuintinBotes`
 * are the same URL to a browser and two different strings to that comparison.
 */
function githubUrl(): { owner: string; repo: string } {
  const text = readFileSync(RELEASE, "utf8");
  const found = /https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\b/.exec(text);
  expect(found, `${RELEASE} names no https://github.com/<owner>/<repo> to compare against`).toBeTruthy();
  return { owner: found![1]!, repo: found![2]! };
}

describe("what the npm channel publishes, and with what", () => {
  it("the_npmjs_job_holds_no_registry_token_and_can_mint_an_identity_instead", () => {
    const job = releaseJob("npm");
    // The floor first: an extractor that found the wrong lines, or none, would satisfy
    // every absence below by finding nothing at all.
    expect(job.length, "the npm job extracted to almost nothing").toBeGreaterThan(20);

    const tokens = job.filter(({ text }) => REGISTRY_TOKEN.test(text));
    expect(
      tokens.map(({ line, text }) => `  .github/workflows/release.yml:${line}  ${text.trim()}`),
      "The npm job puts a registry token in its environment. Empty is not absent here: an " +
        "unset secret resolves to \"\", npm reads NODE_AUTH_TOKEN through the .npmrc " +
        "actions/setup-node writes, and a token it can see is one it uses — so the OIDC " +
        "exchange never happens and the publish fails with an authentication error that " +
        "says nothing about trusted publishing. The mirror job is where a token belongs.",
    ).toEqual([]);

    expect(
      job.some(({ text }) => /^\s*id-token:\s*write\s*$/.test(text)),
      "The npm job does not request `id-token: write`, so there is no identity token to " +
        "exchange and npm has nothing to publish with. It is requested per job on purpose: " +
        "at the workflow level every job in this file could mint one.",
    ).toBe(true);
  });

  it("the_npmjs_job_upgrades_npm_past_the_first_release_that_can_publish_over_oidc", () => {
    const job = releaseJob("npm");
    const upgrade = job.findIndex(({ text }) => /\bnpm install -g npm@/.test(text));
    expect(
      upgrade,
      "Nothing in the npm job upgrades npm. The npm bundled with a Node release lags, " +
        "trusted publishing arrived in 11.5.1, and an older npm does not refuse — it looks " +
        "for a token, fails to find one, and reports an authentication error.",
    ).toBeGreaterThan(-1);

    expect(
      job.some(({ text }) => text.includes("11.5.1")),
      "The npm job upgrades npm and never checks what it got. `npm@latest` from a proxy or " +
        "a mirror can be older than 11.5.1, and the whole failure is silent; assert the floor.",
    ).toBe(true);

    const publish = job.findIndex(({ text }) => /\bnpm publish\b/.test(text));
    expect(publish, "the npm job never publishes").toBeGreaterThan(-1);
    expect(
      upgrade,
      "The npm job publishes before it upgrades npm, so the publish runs on the runner's " +
        "own version and the upgrade below it changes nothing.",
    ).toBeLessThan(publish);
  });

  it("a_registry_token_appears_only_in_the_job_that_mirrors_to_github_packages", () => {
    // GitHub Packages needs a token for reads as well as writes — a classic PAT with
    // `read:packages`, even for a public package — which is why it can be a mirror and can
    // never be the install route this project documents. It publishes with one, so the
    // question is not whether a token exists but whether it is confined to that job.
    const mirror = new Set(releaseJob("npm-mirror").map(({ line }) => line));
    const strays = releaseCommands()
      .filter(({ text }) => REGISTRY_TOKEN.test(text))
      .filter(({ line }) => !mirror.has(line));

    expect(
      strays.map(({ line, text }) => `  .github/workflows/release.yml:${line}  ${text.trim()}`),
      "A registry token appears outside the GitHub Packages mirror job. Two jobs rather " +
        "than two steps is the whole arrangement: the job that publishes to npmjs.com has " +
        "no token in its environment at all, and no edit to a step can put one there.",
    ).toEqual([]);

    expect(
      [...mirror].length && releaseJob("npm-mirror").some(({ text }) => REGISTRY_TOKEN.test(text)),
      "The mirror job has no token either, so this rule is passing by finding nothing.",
    ).toBe(true);
  });

  it("every_npm_manifest_names_this_repository_with_the_case_the_provenance_check_uses", () => {
    const { owner, repo } = githubUrl();
    const expected = `git+https://github.com/${owner}/${repo}.git`;
    const wrong = [NPM_PARENT, ...NPM_PLATFORMS]
      .map((dir) => ({ dir, url: npmManifest(dir).repository?.url }))
      .filter(({ url }) => url !== expected);

    expect(
      wrong.map(({ dir, url }) => `  npm/${dir}/package.json  ${url ?? "(no repository.url)"}`),
      `An npm manifest does not name ${expected}. npm compares this against the repository ` +
        `the OIDC token asserts and refuses provenance with a 422 when the two differ — ` +
        `including by case alone, which is invisible in a browser and is the whole of the ` +
        `difference between ${owner} and ${owner.toLowerCase()}.`,
    ).toEqual([]);
  });

  it("no_npm_package_installs_anything_by_running_a_script", () => {
    // The shape this channel exists instead of. A postinstall downloader does nothing under
    // `--ignore-scripts`, needs the network from wherever the install happens, and writes a
    // binary no lockfile has an integrity hash for. `prepack` and `prepare` are the same
    // defect one step earlier: both run during a publish, and a package that builds itself
    // at publish time is one whose contents nobody reviewed.
    const banned = ["preinstall", "install", "postinstall", "prepare", "prepack"];
    const offences = [NPM_PARENT, ...NPM_PLATFORMS].flatMap((dir) => {
      const scripts = npmManifest(dir).scripts ?? {};
      return banned
        .filter((name) => name in scripts)
        .map((name) => `  npm/${dir}/package.json  ${name}: ${scripts[name]}`);
    });

    expect(
      offences,
      "An npm package in this channel runs a script. The binaries are inside the packages " +
        "precisely so that nothing has to run to put them there, and the first script is " +
        "how that stops being true.",
    ).toEqual([]);
  });

  it("each_platform_package_declares_what_npm_resolves_it_by", () => {
    const parent = npmManifest(NPM_PARENT);
    const problems: string[] = [];

    for (const dir of NPM_PLATFORMS) {
      const manifest = npmManifest(dir);
      // `os` and `cpu` are what npm skips a package by. Without them it installs everywhere,
      // and a Linux machine downloads two macOS binaries it can never run.
      if (!manifest.os?.length) problems.push(`npm/${dir}/package.json declares no os`);
      if (!manifest.cpu?.length) problems.push(`npm/${dir}/package.json declares no cpu`);
      // `files` is the allowlist a publish packs from, so the binary being absent from it is
      // a package that installs perfectly and holds nothing.
      if (!manifest.files?.includes("bin/tervin")) {
        problems.push(`npm/${dir}/package.json does not list bin/tervin in files`);
      }
      // A `bin` here would fight the parent's for `node_modules/.bin/tervin`, and which one
      // wins is an install-order detail.
      if (manifest.bin) problems.push(`npm/${dir}/package.json declares a bin of its own`);

      const name = manifest.name!;
      if (parent.optionalDependencies?.[name] !== manifest.version) {
        problems.push(
          `npm/${NPM_PARENT}/package.json pins ${name} at ` +
            `${parent.optionalDependencies?.[name] ?? "nothing"} and npm/${dir} is ` +
            `${manifest.version}`,
        );
      }
    }

    // The parent itself must carry neither, or npm refuses to install it on a machine it
    // has no binary for — and then nothing is left to explain why.
    if (parent.os || parent.cpu) {
      problems.push(
        `npm/${NPM_PARENT}/package.json declares os or cpu, so npm refuses it outright on ` +
          `an unsupported machine instead of installing the shim that says what happened`,
      );
    }

    // The table the shim resolves through and the dependencies npm installs are two halves
    // of one list. `scripts/build-npm-packages.mjs` writes both; this is the check that they
    // were written from the same one.
    expect(Object.values(parent.tervinBinaries ?? {}).sort()).toEqual(
      Object.keys(parent.optionalDependencies ?? {}).sort(),
    );

    expect(problems, problems.join("\n")).toEqual([]);
  });

  it("the_release_publishes_the_platform_packages_before_the_one_that_depends_on_them", () => {
    const job = releaseJob("npm");
    const loop = job.find(({ text }) => /for package in /.test(text));
    expect(loop, "the npm job's publish step no longer loops over the packages").toBeTruthy();
    const order = /for package in ([^;]+);/.exec(loop!.text)![1]!.trim().split(/\s+/);

    expect(
      order[order.length - 1],
      `The publish loop is \`${order.join(" ")}\`. The parent pins its platform packages ` +
        `exactly, so publishing it first names two versions the registry does not have, and ` +
        `every install in that window resolves no binary and reports success.`,
    ).toEqual(NPM_PARENT);
    expect(order.slice(0, -1).sort()).toEqual([...NPM_PLATFORMS].sort());
  });

  it("the_workflow_assembles_the_packages_with_the_script_that_checks_them", () => {
    // The step that used to stand here downloaded the published release and verified its
    // checksum, because the package was a downloader and the download was the risk. There is
    // nothing to download now, so what replaces that check is the assembly script's own —
    // and a workflow that stopped calling it would lose the architecture check, the
    // executable-bit check and the reproducibility check in one silent edit.
    const script = join(REPO, "scripts", "build-npm-packages.mjs");
    expect(existsSync(script), `${script} does not exist`).toBe(true);
    const calls = releaseCommands().filter(({ text }) =>
      text.includes(`scripts/${basename(script)}`),
    );
    expect(
      calls.length,
      "No step in the release workflow runs scripts/build-npm-packages.mjs, so the npm " +
        "packages are assembled by something that does not check what it packed.",
    ).toBeGreaterThan(0);
  });
});
