/**
 * What may and may not cut a release tag.
 *
 * `.github/workflows/tag-on-version-change.yml` cuts the tag `release.yml` builds from and
 * then starts it, and that one tag produces a GitHub release, an npm publish and a Homebrew
 * tap update. An npm version number, once published, is never reusable — `npm unpublish`
 * frees the name, not the number — so every guard below protects something that cannot be
 * undone by fixing the workflow afterwards.
 *
 * These are assertions about the file rather than about a run. Nobody has watched this
 * workflow fire; `docs/TESTING.md` says so, and a test that parses YAML cannot say
 * otherwise. What it can do is fail when a guard is deleted, which is the failure mode
 * that matters here: each of these conditions looks like boilerplate and is not.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
const AUTOTAG = join(REPO, ".github", "workflows", "tag-on-version-change.yml");

/** The workflow, as text. The guards are line-shaped, so this is not parsed. */
function autotag(): string {
  return readFileSync(AUTOTAG, "utf8");
}

/** The `if:` expression on the single job, with newlines and padding collapsed. */
function jobCondition(): string {
  const text = autotag();
  const start = text.indexOf("if: >-");
  expect(start, "the job has no `if:` at all, so nothing gates it").toBeGreaterThan(-1);
  const rest = text.slice(start + "if: >-".length);
  const end = rest.indexOf("runs-on:");
  return rest.slice(0, end).replace(/\s+/g, " ").trim();
}

describe("what may cut a release tag", () => {
  it("a_ci_run_that_did_not_succeed_cannot_cut_a_tag", () => {
    // `workflow_run` fires on failure and on cancellation as well as on success. Without
    // this, a red main publishes to a registry that will not take the number back.
    expect(jobCondition()).toContain("github.event.workflow_run.conclusion == 'success'");
  });

  it("a_run_that_was_not_a_push_to_this_repository_cannot_cut_a_tag", () => {
    // CI also runs on `pull_request`, and this job holds `contents: write`. Both halves
    // are asserted: the event, and that the head is not somebody's fork.
    const condition = jobCondition();
    expect(condition).toContain("github.event.workflow_run.event == 'push'");
    expect(condition).toContain(
      "github.event.workflow_run.head_repository.full_name == github.repository",
    );
  });

  it("the_tag_lands_on_the_commit_ci_tested_rather_than_on_whatever_main_points_at_now", () => {
    // `workflow_run` arrives after the fact. Checking out the branch would tag a commit
    // that no green run ever covered, which is the whole value of gating on success.
    const text = autotag();
    expect(text).toContain("ref: ${{ github.event.workflow_run.head_sha }}");
    expect(text, "the tag is created at an explicit sha, not at HEAD").toMatch(
      /git tag -a "\$\{TAG\}" "\$\{HEAD_SHA\}"/,
    );
  });

  it("a_shallow_clone_cannot_answer_the_question_this_job_asks", () => {
    // The job's whole decision is "does a tag name this version". A default checkout
    // fetches no tags, so without this the answer is always "no" and every green build
    // on main tries to tag.
    expect(autotag()).toContain("fetch-depth: 0");
  });

  it("a_version_that_already_has_a_tag_is_left_alone_rather_than_re_released", () => {
    // Idempotence, and the definition of "the version changed". A re-run, a revert and
    // reapply, or any push that leaves the version alone must all find the tag and stop.
    const text = autotag();
    expect(text).toContain('git rev-parse -q --verify "refs/tags/${TAG}"');
    // The remote is the authority. A local-only check lets two runs race into one tag.
    expect(text).toContain('git ls-remote --tags origin "refs/tags/${TAG}"');
    // And it stops rather than failing: an unchanged version is the normal case.
    expect(text).toMatch(/has not moved[\s\S]{0,80}exit 0/);
  });

  it("three_version_files_that_disagree_stop_the_tag_before_anything_is_published", () => {
    // The .dmg is named from tauri.conf.json and the release is numbered from Cargo.toml.
    // release.yml already refuses on a mismatch; refusing here too is the difference
    // between a failed build and a published release whose filename contradicts it.
    const text = autotag();
    expect(text).toContain("crates/tervin-app/tauri.conf.json");
    expect(text).toContain("package.json");
    expect(text).toMatch(/versions disagree/);
  });

  it("cutting_the_tag_is_followed_by_starting_the_release_against_it", () => {
    // The defect this is the record of: a `push` event created with the default
    // `GITHUB_TOKEN` does not trigger another workflow, so `release.yml`'s `on: push: tags`
    // never sees a tag this job cut. v1.0.2 was tagged and sat unreleased until the release
    // was dispatched by hand, and v1.0.1 before it. Everything reported success.
    //
    // `workflow_dispatch` is one of the two events that rule exempts, which is why the fix
    // is a dispatch and not a personal access token.
    const text = autotag();
    expect(text, "the job cannot start a workflow without this").toContain("actions: write");
    expect(text).toMatch(/gh workflow run release\.yml --ref "\$TAG"/);
  });

  it("the_release_is_dispatched_against_the_tag_and_never_against_a_branch", () => {
    // Every publishing step in release.yml is gated on `github.ref_type == 'tag'`. A run
    // dispatched against `main` builds for the better part of an hour and then skips the
    // release, the npm publish and the tap — which is what happened while v1.0.2 was
    // stuck, and it is worse than a failure because it reports success.
    const text = autotag();
    expect(text).not.toMatch(/gh workflow run release\.yml --ref (main|"\$\{?GITHUB_REF)/);
    // And the tag only reaches the dispatch step once it has actually been pushed, so a
    // version that already had a tag cannot dispatch a second release for it.
    expect(text).toMatch(/git push origin "refs\/tags\/\$\{TAG\}"\n\s+echo[^\n]*\n\s+echo "TAG=\$\{TAG\}" >> "\$GITHUB_ENV"/);
    expect(text).toMatch(/if \[ -z "\$\{TAG:-\}" \]/);
  });

  it("nothing_else_in_this_repository_pushes_a_tag", () => {
    // A second tag-pushing path would make every guard above optional. If one is added,
    // it needs the same conditions and this test needs to know about it.
    const workflows = ["ci.yml", "release.yml", "tag-on-version-change.yml"];
    const pushers = workflows.filter((name) => {
      const text = readFileSync(join(REPO, ".github", "workflows", name), "utf8");
      return /git push .*(origin )?["']?refs\/tags/.test(text);
    });
    expect(pushers).toEqual(["tag-on-version-change.yml"]);
  });
});
