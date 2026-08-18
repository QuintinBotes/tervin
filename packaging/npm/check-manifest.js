#!/usr/bin/env node
/**
 * Refuse a publish this package could not keep its own promise about.
 *
 * `package.json` runs this as `prepublishOnly`, so it stands between `npm publish` and the
 * registry — including `npm publish --dry-run`, which is the rehearsal the runbook in
 * `docs/HANDOFF.md` § Publishing has the owner read before the real one.
 *
 * It exists because the safe path and the hand path are not the same path. The `npm` job in
 * `.github/workflows/release.yml` rewrites this manifest from the build's own outputs, so a
 * publish from CI cannot carry a checksum nobody computed. The **first** publish is by hand —
 * npm will not accept a trusted publisher for a package that does not exist yet — and by hand
 * the manifest is whatever is committed. `bin/tervin.js` verifies the download against it and
 * `README.md` tells the caller that verifying it is what npm is being trusted for, so a
 * manifest nobody filled in makes both false at the moment they matter, in a version that
 * cannot be unpublished cleanly.
 *
 * Most checks here are about the two files in this directory and what they say to each other.
 * The last one is not, and is the reason this file is not only about them: those two can agree
 * perfectly on a release that this tree has already moved past, which is what `npx tervin`
 * handing over the *first* public build looks like from inside the package. `CHANGELOG.md` is
 * where this project records that gap, so it is read from here as well as from
 * `ui/src/design/docs-consistency.test.ts` — a test suite is not a gate, and by hand nothing
 * else stands between `npm publish` and a version that cannot be unpublished cleanly.
 */

"use strict";

const fs = require("node:fs");
const path = require("node:path");

const HERE = __dirname;

// The repository this package is published out of. Taken from this file rather than from the
// working directory, because `prepublishOnly` runs wherever npm was started and the checkout
// is the thing being asked about.
const ROOT = path.join(HERE, "..", "..");

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(HERE, name), "utf8"));
}

/**
 * The `###` entries under `## Unreleased`, which is this project's own record of work that no
 * release carries — or `null` when `CHANGELOG.md` could not be read at all.
 *
 * `null` rather than an empty list for the unreadable case. "No entries" is the state a
 * release produces and is a pass; "could not look" is not an answer, and reading it as one
 * would let the check that matters most here disappear the moment somebody ran this from
 * somewhere unexpected.
 */
function unreleasedEntries() {
  let text;
  try {
    text = fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8");
  } catch {
    return null;
  }
  const heading = "\n## Unreleased";
  const start = text.indexOf(heading);
  if (start < 0) return [];
  const rest = text.slice(start + heading.length);
  const end = rest.indexOf("\n## ");
  return (end === -1 ? rest : rest.slice(0, end))
    .split("\n")
    .filter((line) => line.startsWith("### "))
    .map((line) => line.slice(4).trim());
}

/**
 * A digest `bin/tervin.js` could actually match against.
 *
 * Lowercase, because the comparison there is `!==` against
 * `crypto.createHash("sha256").digest("hex")`, which is lowercase. An uppercase digest is not
 * a stricter checksum, it is one that can never match — a refusal on every install rather than
 * a mismatch anyone can see from here.
 */
const DIGEST = /^[0-9a-f]{64}$/;

const problems = [];

const pkg = readJson("package.json");
const manifest = readJson("manifest.json");
const version = manifest.version;

if (pkg.version !== version) {
  problems.push(
    `package.json version is ${pkg.version} and manifest.json version is ${version}. ` +
      `npm publishes the first and the launcher downloads the second, so this package ` +
      `would install a build it is not named after.`,
  );
}

// Concatenated with the artifact's filename, so a missing trailing slash is a 404 rather
// than a wrong path anybody reads.
const baseUrl = String(manifest.baseUrl ?? "");
const tag = /\/releases\/download\/v([^/]+)\/$/.exec(baseUrl);
if (!tag) {
  problems.push(
    `manifest.json baseUrl is "${baseUrl}", which does not end in a ` +
      `/releases/download/v<version>/ the launcher can append a filename to.`,
  );
} else if (tag[1] !== version) {
  problems.push(
    `manifest.json baseUrl downloads from tag v${tag[1]} and this package is version ` +
      `${version}. One of them is the release that was cut.`,
  );
}

const artifacts = Object.entries(manifest.artifacts ?? {});
if (artifacts.length === 0) {
  problems.push("manifest.json lists no artifacts, so there is nothing for npx tervin to fetch.");
}

for (const [platform, artifact] of artifacts) {
  const file = String(artifact.file ?? "");
  const sha256 = String(artifact.sha256 ?? "");
  if (!DIGEST.test(sha256)) {
    problems.push(
      `manifest.json artifacts["${platform}"].sha256 is "${sha256}", which is not a ` +
        `sha256. This package tells the caller the checksum travels inside it; published ` +
        `like this, nothing verifies the 13 MB of Mach-O it downloads and runs.`,
    );
  }
  // The version as a whole `-` or `_` delimited part of the name, rather than anywhere in
  // it: `Tervin-0.1.0-macos-universal.tar.gz` in a 0.1.10 release matches a substring test.
  const part = new RegExp(`(^|[-_])${version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([-_.]|$)`);
  if (!part.test(file)) {
    problems.push(
      `manifest.json artifacts["${platform}"].file is "${file}", which is not named for ` +
        `version ${version}. The release workflow uploads Tervin-<version>-macos-universal` +
        `.tar.gz, so this asset is a 404 at install time.`,
    );
  }
}

const files = pkg.files ?? [];
if (!files.includes("manifest.json")) {
  problems.push(
    `package.json files does not list manifest.json, so the published package would not ` +
      `contain the file bin/tervin.js requires — a failure on somebody else's machine.`,
  );
}
const self = path.basename(__filename);
if (files.includes(self)) {
  problems.push(
    `package.json files lists ${self}. This runs before a publish and has no job inside ` +
      `one; shipping it puts a script in every install that only the publisher can use.`,
  );
}

// The order, which is the whole of what a hand publish gets wrong.
//
// Everything above can be right about a release that this tree has already left behind: the
// version matches, the URL resolves, the digest is real, and `npx tervin` then hands every
// caller the first public build from a route that looked like it worked. That is worse than
// the honest 404 the name currently returns, and a published version cannot be unpublished
// cleanly. `docs/HANDOFF.md` § Publishing is the order — cut the release, point this package
// at it, publish — and this is that order enforced rather than described. A release renames
// `## Unreleased` to the version that shipped it, so the entries under it going quiet is
// exactly the moment the publish becomes the right one to make.
const pending = unreleasedEntries();
if (pending === null) {
  problems.push(
    `CHANGELOG.md could not be read at ${path.join(ROOT, "CHANGELOG.md")}, so nothing here ` +
      `can tell whether this package points at a release that carries this tree. This runs ` +
      `as prepublishOnly from the repository; run it from packaging/npm in a checkout.`,
  );
} else if (pending.length > 0) {
  problems.push(
    `CHANGELOG.md files ${pending.length} entries under ## Unreleased, so v${version} is a ` +
      `release this tree has already moved past — publishing would point npx tervin at it. ` +
      `First: ${pending[0]}`,
  );
}

if (problems.length > 0) {
  process.stderr.write(
    `tervin: this package cannot be published as it stands.\n\n` +
      problems.map((problem) => `  - ${problem}\n`).join("") +
      `\nThe values come from the release, not from here: the tag, the asset name and the\n` +
      `checksum are what .github/workflows/release.yml uploaded, and the release publishes\n` +
      `SHA256SUMS.txt beside them. docs/HANDOFF.md § Publishing is the order.\n`,
  );
  process.exit(1);
}

process.stdout.write(`tervin: manifest.json describes v${version} and every checksum is one\n`);
