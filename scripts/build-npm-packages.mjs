#!/usr/bin/env node
/**
 * Assemble the npm packages from binaries that have already been built.
 *
 * ## The shape, and why it is this one
 *
 * A parent package with the `bin` shim, and one package per platform carrying one
 * executable and declaring the `os` and `cpu` npm resolves it by. The parent lists them as
 * `optionalDependencies`, npm installs the one the machine can run and skips the rest, and
 * the shim resolves it at run time. esbuild, Biome and swc all ship this way.
 *
 * The alternative is a `postinstall` that downloads the binary, and it is refused here for
 * three separate reasons rather than as a preference: it does nothing under
 * `--ignore-scripts`, which more and more installs run with; it needs the network from
 * wherever the install happens, which is not the machine npm's own proxy configuration was
 * written for; and what it writes to disk is outside the lockfile, so no integrity hash
 * covers the thing that actually runs. This shape has none of those problems, and the
 * price is that the release has to build the binaries before the packages, which it does.
 *
 * ## What this script will not do
 *
 * It does not build anything and it does not publish anything. Building is `cargo`'s job
 * and publishing is one line in `.github/workflows/release.yml`; a script that did all
 * three would be the one place where "did the binary get rebuilt?" stops having an answer.
 * Everything it writes goes under `--out`, which defaults to `target/npm` and is inside
 * the directory `.gitignore` already excludes: no generated file is ever committed, and
 * re-running it on a dirty tree cannot leave one behind.
 *
 * ## What it checks
 *
 * Three things, each of which has a way of being wrong that nothing downstream would
 * notice:
 *
 * - **The binary is for the platform the package claims.** `os` and `cpu` are what npm
 *   resolves by, and they are metadata: an arm64 binary in the x64 package installs
 *   perfectly and dies with "Bad CPU type in executable" on somebody else's machine. The
 *   Mach-O header says which it is, so the header is read.
 * - **The executable bit survives packing.** npm's tarball stores the mode and npm's
 *   installer restores it, but only for files that had it — and a copy through the wrong
 *   API, or a checkout on a filesystem with no mode bits, drops it silently. The check is
 *   an unpack rather than a read of the staged tree, because the tarball is what is
 *   published.
 * - **The same inputs produce the same tarball.** Packed twice and compared, so "assembled
 *   deterministically" is a measurement rather than an intention. Pass
 *   `--no-determinism-check` to skip it if npm's own packing ever stops being reproducible;
 *   that is a reason to look, not a reason for a release to fail.
 *
 * ## Usage
 *
 *     node scripts/build-npm-packages.mjs \
 *       --binary darwin-arm64=target/aarch64-apple-darwin/release/tervin \
 *       --binary darwin-x64=target/x86_64-apple-darwin/release/tervin
 *
 *     --version <v>   what to stamp into every package. Defaults to Cargo.toml's.
 *     --out <dir>     where to assemble. Defaults to target/npm.
 *     --scope @owner  rename every package into that scope, for the GitHub Packages
 *                     mirror, which accepts nothing else.
 *     --no-determinism-check   pack once instead of twice.
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, "..");
const SOURCE = path.join(REPO, "npm");

/**
 * One fixed modification time for everything staged.
 *
 * Any constant would do; this one is the epoch npm's own packer normalises to, so a
 * tarball built here and a tarball built by `npm pack` from a checkout carry the same
 * timestamps rather than differing in a field neither of them means anything by.
 */
const STAMP = new Date("1985-10-26T08:15:00.000Z");

/**
 * The platforms, and how each one is recognised.
 *
 * `key` is `${process.platform}-${process.arch}` as Node reports it and as npm's `os` and
 * `cpu` fields are written; `dir` is the source directory under `npm/`; `cpuType` is the
 * Mach-O `cputype` for that architecture — `CPU_TYPE_ARM64` is `CPU_TYPE_ARM | ABI64`,
 * which is `12 | 0x01000000`, and `CPU_TYPE_X86_64` is `7 | 0x01000000`, both from
 * `<mach/machine.h>`.
 */
const PLATFORMS = [
  { key: "darwin-arm64", dir: "darwin-arm64", target: "aarch64-apple-darwin", cpuType: 0x0100000c },
  { key: "darwin-x64", dir: "darwin-x64", target: "x86_64-apple-darwin", cpuType: 0x01000007 },
];

/** The parent package's directory under `npm/`. */
const PARENT = "tervin";

function die(message, detail) {
  process.stderr.write(`build-npm-packages: ${message}\n`);
  if (detail) process.stderr.write(`${detail}\n`);
  process.exit(1);
}

function say(line = "") {
  process.stdout.write(`${line}\n`);
}

// ------------------------------------------------------------------ the arguments

function parseArgs(argv) {
  const options = { binaries: new Map(), out: null, version: null, scope: null, determinism: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value === undefined) die(`${arg} needs a value after it`);
      i += 1;
      return value;
    };
    switch (arg) {
      case "--binary": {
        const value = next();
        const split = value.indexOf("=");
        if (split < 1) die(`--binary takes <platform>=<path>, not "${value}"`);
        options.binaries.set(value.slice(0, split), value.slice(split + 1));
        break;
      }
      case "--out":
        options.out = next();
        break;
      case "--version":
        options.version = next();
        break;
      case "--scope":
        options.scope = next();
        break;
      case "--no-determinism-check":
        options.determinism = false;
        break;
      default:
        die(
          `\`${arg}\` is not an option this script takes`,
          "  --binary <platform>=<path>, --version, --out, --scope, --no-determinism-check",
        );
    }
  }
  return options;
}

/**
 * The version to stamp, from `Cargo.toml`'s first line-anchored `version`.
 *
 * The same read `.github/workflows/release.yml`'s Version step and `packaging/release.sh`
 * do, and for the same reason: the workspace manifest is where this project's version
 * lives, and a second copy of it in a JavaScript constant is a second thing to bump.
 */
function workspaceVersion() {
  const cargo = fs.readFileSync(path.join(REPO, "Cargo.toml"), "utf8");
  const found = /^version = "([^"]+)"/m.exec(cargo);
  if (!found) die("Cargo.toml has no line-anchored version to read");
  return found[1];
}

/** Where a platform's binary is if `--binary` did not say. */
function defaultBinary(platform) {
  return path.join(REPO, "target", platform.target, "release", "tervin");
}

// ------------------------------------------------------------------ the binary

/**
 * Refuse a binary that is not a thin Mach-O for the architecture the package claims.
 *
 * A universal binary is refused rather than accepted, and that is deliberate. It would
 * work — macOS picks the slice — but it doubles the download for every machine, and both
 * platform packages would then be byte-identical while telling npm they are different
 * things, which is a lie in the metadata even though the bytes run.
 */
function assertMachO(file, platform) {
  let header;
  try {
    const handle = fs.openSync(file, "r");
    header = Buffer.alloc(8);
    fs.readSync(handle, header, 0, 8, 0);
    fs.closeSync(handle);
  } catch (e) {
    die(`could not read ${file}`, `  ${e.message}`);
  }

  const magic = header.readUInt32LE(0);
  // 0xCAFEBABE big-endian is the fat header, so its bytes read as 0xBEBAFECA little-endian.
  if (magic === 0xbebafeca || magic === 0xbfbafeca) {
    die(
      `${file} is a universal binary and ${platform.key} wants a thin one`,
      "  Both packages would carry every architecture, so each machine downloads the ones\n" +
        "  it cannot run. Build per target:\n" +
        `    cargo build --release --bin tervin -p tervin-app --target ${platform.target}`,
    );
  }
  // MH_MAGIC_64 is 0xFEEDFACF, written little-endian on both architectures Apple ships.
  if (magic !== 0xfeedfacf) {
    die(
      `${file} does not begin with a 64-bit Mach-O header`,
      `  Read 0x${magic.toString(16).padStart(8, "0")}, expected 0xfeedfacf. That is not a\n` +
        "  macOS executable, so the package would install and fail to run.",
    );
  }

  const cpuType = header.readUInt32LE(4);
  if (cpuType !== platform.cpuType) {
    const other = PLATFORMS.find((p) => p.cpuType === cpuType);
    die(
      `${file} is a ${other ? other.key : `cputype 0x${cpuType.toString(16)}`} binary and it ` +
        `is being staged as ${platform.key}`,
      "  npm resolves the platform packages by their `os` and `cpu` fields, so this one\n" +
        "  installs cleanly and dies with \"Bad CPU type in executable\" on somebody else's\n" +
        "  machine. Check which --binary path went where.",
    );
  }
}

// ------------------------------------------------------------------ staging

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/**
 * Write a manifest with its keys in the order the source file has them.
 *
 * Rebuilt from the committed `package.json` rather than composed here, so the reviewable
 * file is the one that ships and this script's only edits are the version, the dependency
 * pins and — for the mirror — the names.
 */
function writeManifest(file, manifest) {
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Copy one file, keeping its mode, and stamp it. */
function copy(from, to, mode) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  fs.chmodSync(to, mode);
  fs.utimesSync(to, STAMP, STAMP);
}

/** Every file under `dir`, stamped, deepest first so directories settle after their contents. */
function stampTree(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) stampTree(full);
    fs.utimesSync(full, STAMP, STAMP);
  }
  fs.utimesSync(dir, STAMP, STAMP);
}

/** `name` under `scope`, or `name` when there is no scope. */
function scoped(name, scope) {
  return scope ? `${scope}/${name}` : name;
}

function stagePlatform(platform, binary, version, scope, out) {
  const source = path.join(SOURCE, platform.dir);
  const staged = path.join(out, platform.dir);
  fs.mkdirSync(staged, { recursive: true });

  const manifest = readJson(path.join(source, "package.json"));
  manifest.name = scoped(manifest.name, scope);
  manifest.version = version;
  writeManifest(path.join(staged, "package.json"), manifest);

  assertMachO(binary, platform);
  // 0o755 rather than whatever the source file carries. A checkout on a filesystem with no
  // mode bits, or a binary written by something that did not set it, would otherwise
  // produce a package whose only defect appears on the machine that installs it.
  copy(binary, path.join(staged, "bin", "tervin"), 0o755);
  copy(path.join(source, "README.md"), path.join(staged, "README.md"), 0o644);
  copy(path.join(REPO, "LICENSE"), path.join(staged, "LICENSE"), 0o644);
  stampTree(staged);

  return { dir: staged, name: manifest.name, source: binary };
}

function stageParent(version, scope, out) {
  const source = path.join(SOURCE, PARENT);
  const staged = path.join(out, PARENT);
  fs.mkdirSync(staged, { recursive: true });

  const manifest = readJson(path.join(source, "package.json"));
  manifest.name = scoped(manifest.name, scope);
  manifest.version = version;

  // Both tables rewritten from one list, and pinned exactly. A range would let npm resolve
  // a platform package built from a different commit than the shim that runs it, which is
  // the one mismatch this shape cannot detect at run time — the binary would simply be a
  // different Tervin than the version the caller asked for.
  manifest.optionalDependencies = {};
  manifest.tervinBinaries = {};
  for (const platform of PLATFORMS) {
    const name = scoped(`tervin-${platform.key}`, scope);
    manifest.optionalDependencies[name] = version;
    manifest.tervinBinaries[platform.key] = name;
  }
  writeManifest(path.join(staged, "package.json"), manifest);

  // Executable, because `npx tervin` runs it as a program. npm re-links and re-chmods a
  // `bin` entry on install, so this is belt and braces — and it is what makes the staged
  // tree runnable directly, which is how this shim gets tested without a publish.
  copy(path.join(source, "bin", "tervin.js"), path.join(staged, "bin", "tervin.js"), 0o755);
  copy(path.join(source, "README.md"), path.join(staged, "README.md"), 0o644);
  copy(path.join(REPO, "LICENSE"), path.join(staged, "LICENSE"), 0o644);
  stampTree(staged);

  return { dir: staged, name: manifest.name };
}

// ------------------------------------------------------------------ packing and checking

function sha256(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

/**
 * `npm pack` the staged directory into `destination`, and answer with the tarball's path.
 *
 * `--ignore-scripts` because none of these packages has a lifecycle script and none may
 * gain one: this is the shape that exists so that nothing runs at install time, and a
 * `prepack` here would be the first step back towards a downloader.
 */
function pack(dir, destination) {
  fs.mkdirSync(destination, { recursive: true });
  const raw = execFileSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", destination], {
    cwd: dir,
    encoding: "utf8",
    // Left on the terminal rather than captured: npm writes its file listing to stderr,
    // and that listing is the most useful thing in this script's output when something is
    // missing from `files`.
    stdio: ["ignore", "pipe", "inherit"],
  });
  const result = packResult(raw);
  if (!result) die(`npm pack printed no JSON for ${dir}`, `  ${raw.trim()}`);
  return path.join(destination, result.filename);
}

/**
 * The one result out of `npm pack --json`, whichever shape npm chose to print it in.
 *
 * **npm prints at least three shapes and this has to read all of them.** Packing a single
 * package it emits, depending on version: an array holding one result, the bare result
 * object, or a map from package name to result. This machine prints the array; the runner
 * that cut v1.1.0 and v1.1.1 printed the map:
 *
 *     { "tervin-darwin-arm64": { "id": …, "filename": …, "files": [ … ] } }
 *
 * The first version of this reached for `raw.indexOf("[")` and destructured an array, so
 * against that map it found the bracket of the inner `files` list, parsed that array
 * happily, and died on the comma after it. The second version handled the array and the
 * bare object and still could not read the map, because the outer object has no
 * `filename` and slicing from the inner `{` leaves a trailing brace that will not parse.
 *
 * **The second version was written from the error's byte offset rather than from the
 * document, and the deduction was wrong.** The log never printed what npm said — this
 * script pipes stdout — so "a complete array, then a comma" was read as the bare-object
 * shape when it was the map. Both look the same from a position. This one is written
 * against the document, which the v1.1.1 failure finally showed.
 *
 * So: parse, then look for the result in each of the three places it can be, rather than
 * inferring the shape from punctuation.
 */
export function packResult(raw) {
  const text = raw.trim();
  const usable = (v) => v && typeof v === "object" && typeof v.filename === "string";

  /** The result inside a parsed document, whichever of the three shapes it is. */
  const found = (parsed) => {
    if (Array.isArray(parsed)) return parsed.find(usable) ?? null;
    if (usable(parsed)) return parsed;
    // A map keyed by package name. `Object.values` rather than a known key, because the
    // key is the package's name and this function is not told which package it packed.
    if (parsed && typeof parsed === "object") {
      return Object.values(parsed).find(usable) ?? null;
    }
    return null;
  };

  try {
    const one = found(JSON.parse(text));
    if (one) return one;
  } catch {
    // Not a clean document: npm printed something beside it. The scan below is for that.
  }

  // Each opening in turn, not the first: trusting the first is what broke twice.
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== "[" && text[i] !== "{") continue;
    try {
      const one = found(JSON.parse(text.slice(i)));
      if (one) return one;
    } catch {
      // This opening did not begin the document. Keep looking.
    }
  }
  return null;
}

/**
 * Unpack a tarball and answer with the mode and digest of every file in it.
 *
 * The tarball rather than the staged directory, because the tarball is what is published:
 * a mode that is right on disk and wrong in the archive is exactly the failure worth
 * catching, and reading the staged tree back would not see it.
 */
function unpacked(tarball) {
  const into = fs.mkdtempSync(path.join(os.tmpdir(), "tervin-npm-"));
  execFileSync("tar", ["-xzf", tarball, "-C", into]);
  const root = path.join(into, "package");
  const files = new Map();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      files.set(path.relative(root, full), {
        mode: fs.statSync(full).mode & 0o777,
        sha256: sha256(full),
      });
    }
  };
  walk(root);
  return { root: into, files };
}

/**
 * The check this script exists for: what is inside the tarball, with the modes it has.
 *
 * Two claims, and the second is the one that is easy to lose. That the binary is present
 * would be caught by the first person to install it; that it is *executable* would not,
 * because npm restores the mode it finds and a file packed 0644 installs 0644 and fails
 * with EACCES on a machine nobody here owns.
 */
function verifyPlatformTarball(tarball, staged) {
  const { root, files } = unpacked(tarball);
  const entry = files.get(path.join("bin", "tervin"));
  if (!entry) {
    die(
      `${tarball} contains no bin/tervin`,
      `  It holds: ${[...files.keys()].join(", ") || "nothing"}\n` +
        "  `files` in the package manifest is the allowlist, and bin/tervin has to be in it.",
    );
  }
  if (!(entry.mode & 0o111)) {
    die(
      `bin/tervin is mode ${entry.mode.toString(8)} inside ${tarball}`,
      "  npm restores the mode it finds in the tarball, so this installs unrunnable and the\n" +
        "  first anyone hears of it is EACCES on somebody else's machine.",
    );
  }
  const source = sha256(staged.source);
  if (entry.sha256 !== source) {
    die(
      `bin/tervin inside ${tarball} is not the binary that was staged`,
      `  packed ${entry.sha256}\n  built  ${source} (${staged.source})`,
    );
  }
  fs.rmSync(root, { recursive: true, force: true });
  return entry;
}

/** The parent carries a shim and no binary, so its check is that the shim is there. */
function verifyParentTarball(tarball) {
  const { root, files } = unpacked(tarball);
  if (!files.has(path.join("bin", "tervin.js"))) {
    die(
      `${tarball} contains no bin/tervin.js`,
      `  It holds: ${[...files.keys()].join(", ") || "nothing"}`,
    );
  }
  fs.rmSync(root, { recursive: true, force: true });
}

/**
 * Pack a second time into a different directory and compare.
 *
 * "Assembled deterministically" is a claim about bytes, and the only way to hold it is to
 * produce them twice. Everything this script writes is stamped with one fixed mtime and
 * built from a fixed key order, so a difference here is npm's packing rather than the
 * staging — which is worth knowing about, and is why the message says which.
 */
function assertReproducible(dir, first, out) {
  const second = pack(dir, path.join(out, "tarballs-again"));
  const before = sha256(first);
  const after = sha256(second);
  fs.rmSync(second, { force: true });
  if (before !== after) {
    die(
      `packing ${dir} twice produced two different tarballs`,
      `  ${before}\n  ${after}\n` +
        "  Everything staged carries one fixed modification time, so the difference is in\n" +
        "  npm's own packing. Pass --no-determinism-check to publish anyway; the packages\n" +
        "  are still correct, they just stop being byte-for-byte reproducible.",
    );
  }
}

// ------------------------------------------------------------------ the run

function main() {
  const options = parseArgs(process.argv.slice(2));
  const version = options.version ?? workspaceVersion();
  const out = path.resolve(REPO, options.out ?? path.join("target", "npm"));

  if (options.scope && !options.scope.startsWith("@")) {
    die(`--scope takes an npm scope beginning with @, not "${options.scope}"`);
  }

  // Cleared rather than merged into. A package that stopped being built would otherwise sit
  // in the output directory looking exactly like one that was just assembled.
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });

  const tarballs = path.join(out, "tarballs");
  const built = [];

  for (const platform of PLATFORMS) {
    const binary = path.resolve(REPO, options.binaries.get(platform.key) ?? defaultBinary(platform));
    if (!fs.existsSync(binary)) {
      die(
        `no binary for ${platform.key} at ${binary}`,
        `  Build it, or say where it is:\n` +
          `    cargo build --release --bin tervin -p tervin-app --target ${platform.target}\n` +
          `    node scripts/build-npm-packages.mjs --binary ${platform.key}=<path>`,
      );
    }
    const staged = stagePlatform(platform, binary, version, options.scope, out);
    const tarball = pack(staged.dir, tarballs);
    const entry = verifyPlatformTarball(tarball, staged);
    if (options.determinism) assertReproducible(staged.dir, tarball, out);
    built.push({
      name: staged.name,
      dir: staged.dir,
      tarball,
      mode: entry.mode.toString(8),
      sha256: sha256(tarball),
    });
  }

  const parent = stageParent(version, options.scope, out);
  const parentTarball = pack(parent.dir, tarballs);
  verifyParentTarball(parentTarball);
  if (options.determinism) assertReproducible(parent.dir, parentTarball, out);
  built.push({
    name: parent.name,
    dir: parent.dir,
    tarball: parentTarball,
    mode: "—",
    sha256: sha256(parentTarball),
  });

  fs.rmSync(path.join(out, "tarballs-again"), { recursive: true, force: true });

  say();
  say(`tervin ${version}: ${built.length} packages assembled in ${path.relative(REPO, out)}`);
  say();
  for (const item of built) {
    say(`  ${item.name}`);
    say(`    bin/tervin mode ${item.mode}`);
    say(`    ${path.relative(REPO, item.tarball)}`);
    say(`    sha256 ${item.sha256}`);
  }
  say();
  // The order matters and is stated rather than left to the caller. A parent published
  // first names optional dependencies the registry does not have yet, and every install in
  // that window resolves nothing and reports success.
  say("Publish the platform packages before the parent: the parent pins them exactly, and");
  say("one published first would resolve to nothing for as long as the gap lasts.");
}

// Only when run as a program. `packResult` above is imported by
// `ui/src/lib/npm-pack-json.test.ts`, and importing a module runs its top level.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
