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
 * repository at all. The release workflow was where that cost the most: its jobs carried
 * `contents: write`, the Apple signing secrets and the tap's deploy key. It was removed on
 * 2026-09-01 with the rest of the release pipeline, and the check now covers whatever
 * workflows remain under `.github/workflows`, which today is `ci.yml` alone; a workflow
 * added later is covered the moment it lands, since the directory is read rather than
 * listed. A SHA is the only reference GitHub resolves to exactly one tree.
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
 * A third part used to hold two properties of how the release workflow handled the Apple
 * signing credentials: that it never handed `tauri-macos-sign` an Apple ID, and that the
 * App Store Connect key was written outside the checkout and deleted whatever happened. Both
 * went with the workflow on 2026-09-01. If a workflow that holds a credential comes back,
 * so should a rule about how it holds it, written here rather than in a comment on the step.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
const WORKFLOWS = join(REPO, ".github", "workflows");
const CI = join(WORKFLOWS, "ci.yml");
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
 * project and adding one to run a check over one file is the wrong trade. The cost is
 * stated rather than hidden: a line reading `uses:` inside a `run:` script would be
 * collected and would fail this test. That is a false positive — noisy, visible, and
 * fixable — and it is the direction to be wrong in. A pin this scan *missed* would be
 * the silent failure, and the anchored pattern is what rules that out: a real `uses:`
 * key cannot avoid matching it.
 *
 * Comment lines are dropped first. They have to be: the pinning rationale in `ci.yml`
 * says the word `uses:` in prose, and the one on the line above the very first pin would
 * otherwise be read as an unpinned action.
 */
function usesIn(text: string, file: string): Use[] {
  const found: Use[] = [];
  text.split("\n").forEach((line, i) => {
    if (/^\s*#/.test(line)) return;
    const m = USES.exec(line);
    if (!m) return;
    // A `uses:` may legally be quoted. No workflow quotes one today, and stripping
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
 * anything the checkout has not already decided. `docker://` is not exempt, since an image
 * tag moves exactly like a git tag, and no workflow here has one today, so that arm has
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
    // By name, not the whole set: a second workflow is ordinary work, and the assertion
    // above already covers it the moment it lands. What this proves is that the walk
    // reached the real directory rather than an empty or wrong one. It was two names until
    // 2026-09-01, when release.yml went with the release pipeline.
    const files = workflows().map((w) => w.file);
    expect(files).toContain(".github/workflows/ci.yml");

    // Ten against eighteen actually present. A floor rather than the exact count,
    // because adding or removing a step is ordinary work and should not fail here, but
    // no plausible edit halves the number, so a scan that has stopped seeing lines is
    // caught well before it reports zero.
    expect(everyUse().length).toBeGreaterThan(10);

    // And that what was read is the real content rather than lines of the right shape:
    // the reference whose compromise would be worst is the one that checks out the source.
    const refs = everyUse().map((u) => u.ref);
    expect(refs.some((r) => r.startsWith("actions/checkout@"))).toBe(true);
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

