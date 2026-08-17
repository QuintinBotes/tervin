#!/usr/bin/env node
/**
 * Accept a visual baseline the last run reported a difference in:
 * `pnpm e2e:baseline -- paper--key-reference@1440`.
 *
 * `docs/v1/specs/23-e2e-verification.md` §23.7 asks for "a documented way to regenerate
 * baselines that requires the diff to be looked at, because a one-command blind
 * regeneration is how a visual suite stops being one". This is that way, and every rule
 * in it is a refusal rather than a convenience:
 *
 * - It only ever promotes a frame **the last run left behind** in `artifacts/e2e/visual/`.
 *   It opens no window and takes no picture, so there is no state in which it can write a
 *   baseline that nothing was ever compared against.
 * - It prints every pending difference — the diff's path, and how many of that picture's
 *   pixels are marked — before it does anything, on the accepting run as much as on the
 *   listing one.
 * - It requires each surface to be named, exactly as printed. There is no `--all`, and
 *   naming a surface with nothing pending is an error rather than a quiet no-op.
 * - With nothing pending it exits non-zero. That state means the last run matched every
 *   committed picture, and regenerating from it would overwrite a baseline nobody had a
 *   reason to touch.
 * - It copies the frame **and** the conditions recorded beside it, together, so an
 *   accepted baseline cannot end up carrying the conditions of the one it replaced.
 *
 * What it cannot do is make anybody look. It makes the diff exist, name the surface, and
 * be the thing you have to type the name of; that is the whole of the claim.
 *
 * A node script rather than a line in `package.json` for the reason `e2e-spec.mjs` is one:
 * pnpm forwards the `--` separator along with the arguments, so a command taking surface
 * names straight from `pnpm run` would receive `--` as the first of them.
 *
 * Exit codes: 0 something was accepted, 1 there is nothing to accept, 2 the caller has to
 * choose or to fix something first.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The two directories, restated here because a `.mjs` cannot import a `.ts`.
 *
 * They are `VISUAL_ARTEFACT_ROOT` and `BASELINE_ROOT` in `tests/e2e/visual.ts`, which is
 * the authority for both, and `tests/e2e/baseline-accept.test.ts` asserts these agree with
 * them rather than leaving the duplication to be noticed by a command that one day looks
 * in an empty directory and reports that everything is fine.
 */
const DEFAULT_ARTEFACT_ROOT = path.join(repoRoot, "artifacts", "e2e", "visual");
const DEFAULT_BASELINE_ROOT = path.join(repoRoot, "tests", "e2e", "baselines");

/** The suffixes `visualArtefactFiles` writes. A pending difference is keyed by the frame. */
const ACTUAL = ".actual.png";
const BASELINE = ".baseline.png";
const DIFF = ".diff.png";
const RECORD = ".json";

/**
 * The column this command's prose is wrapped at.
 *
 * Wrapped here rather than left to the terminal, because every paragraph below sits next
 * to a two-column listing of paths, and a soft wrap at whatever width the window happens
 * to be folds those into the prose. 88 because the longest line printed unwrapped is
 * `  frames     artifacts/e2e/visual/graphite--key-reference@1440.baseline.png` at 75
 * columns — the one line nobody should have to reassemble by eye — and a wrap under that
 * would fold it.
 */
const WRAP = 88;

const usage = [
  "usage: pnpm e2e:baseline [-- <surface> ...]",
  "",
  "  <surface>      a token exactly as this command prints it, e.g. paper--top-bar@1440",
  "  --artefacts D  read pending differences from D instead of artifacts/e2e/visual",
  "  --baselines D  write accepted pictures into D instead of tests/e2e/baselines",
  "",
  "The two directory options exist so this command can be driven against a directory a",
  "test wrote, the same seam tests/e2e/visual.ts opens for the same reason.",
].join("\n");

function main(argv) {
  const args = parseArgs(argv);
  if (args.error !== undefined) {
    console.error(`e2e:baseline: ${args.error}\n\n${usage}`);
    return 2;
  }

  const pending = readPending(args.artefactRoot, args.baselineRoot);
  const roots = `  diffs      ${args.artefactRoot}\n  pictures   ${args.baselineRoot}`;

  if (pending.length === 0) {
    console.error(
      `Nothing to accept.\n\n${roots}\n\n` +
        paragraph(
          `No run has left a difference in the diffs directory, so the last one matched ` +
            `every committed picture. Accepting a baseline from that state would overwrite ` +
            `a picture nobody had a reason to touch, which is why this fails rather than ` +
            `quietly doing nothing.`,
        ) +
        `\n\n` +
        paragraph(`To regenerate a baseline, first produce the difference:`) +
        `\n\n  pnpm e2e\n  pnpm e2e:spec -- tests/e2e/visual.e2e.ts\n\n` +
        paragraph(
          `Let it go red, look at the diff it leaves, and run this command again. Two jobs ` +
            `leave no diff and are therefore not this command's: capturing a surface that ` +
            `has no committed picture at all, and moving a baseline to a machine whose ` +
            `conditions the stored one refuses. Both are TERVIN_E2E_UPDATE_BASELINES, in ` +
            `tests/e2e/baselines/README.md.`,
        ),
    );
    return 1;
  }

  console.log(`Visual differences left by the last run.\n\n${roots}\n`);
  for (const entry of pending) console.log(describe(entry));

  if (args.names.length === 0) {
    console.error(
      paragraph(
        `Nothing was accepted: this command does not take a difference on trust. Open the ` +
          `diff, decide whether the change is wanted, and then name the surface:`,
      ) +
        `\n\n  pnpm e2e:baseline -- ${pending[0].token}\n\n` +
        paragraph(
          `Several may be named in one command. There is no form of it that accepts every ` +
            `pending difference without naming each one.`,
        ),
    );
    return 2;
  }

  // Every name is checked before any file is written, so a command with one bad token
  // leaves the pictures exactly as it found them. A half-applied acceptance is the one
  // outcome nobody can reason about afterwards: the tree then holds a baseline somebody
  // meant to take and one they did not, with nothing to say which is which.
  const chosen = [];
  for (const name of args.names) {
    const entry = pending.find((candidate) => candidate.token === name);
    if (entry === undefined) {
      console.error(
        paragraph(
          `e2e:baseline: nothing pending is called ${name}. This command accepts only a ` +
            `surface the last run produced a difference for, and those are: ` +
            `${pending.map((candidate) => candidate.token).join(", ")}.`,
        ),
      );
      return 2;
    }
    const refusal = whyNotAcceptable(entry);
    if (refusal !== null) {
      console.error(paragraph(`e2e:baseline: refusing ${entry.token}: ${refusal}`));
      return 2;
    }
    chosen.push(entry);
  }

  for (const entry of chosen) {
    fs.mkdirSync(path.dirname(entry.committed.png), { recursive: true });
    // Copied rather than re-encoded: the bytes that become the baseline are the bytes the
    // diff above was computed from, and the two files move together for the reason
    // `visualArtefactFiles` gives — a picture whose sidecar describes the frame it
    // replaced is wrong in exactly the case that matters, a surface that moved.
    fs.copyFileSync(entry.actual, entry.committed.png);
    fs.copyFileSync(entry.recordPath, entry.committed.json);
    console.log(
      `Accepted ${entry.token}.\n` +
        `  wrote      ${short(entry.committed.png)}\n` +
        `  wrote      ${short(entry.committed.json)}\n`,
    );
  }

  console.log(
    paragraph(
      `The picture and the conditions it was taken under were written together, so this ` +
        `baseline carries no other machine's. Commit both files, then run \`pnpm e2e\`: ` +
        `the green comes from that run, against the picture that is by then committed.`,
    ),
  );
  return 0;
}

function parseArgs(argv) {
  const names = [];
  let artefactRoot = DEFAULT_ARTEFACT_ROOT;
  let baselineRoot = DEFAULT_BASELINE_ROOT;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    // pnpm forwards the separator along with the arguments; see this file's header.
    if (arg === "--") continue;
    if (arg === "--artefacts" || arg === "--baselines") {
      const value = argv[++i];
      if (value === undefined) return { error: `${arg} needs a directory` };
      if (arg === "--artefacts") artefactRoot = path.resolve(value);
      else baselineRoot = path.resolve(value);
      continue;
    }
    if (arg.startsWith("-")) return { error: `unknown option ${arg}` };
    names.push(arg);
  }
  return { names, artefactRoot, baselineRoot };
}

/**
 * Every difference sitting in the artefact directory, keyed by the frame the run took.
 *
 * By `.actual.png` rather than by `.diff.png`, because the two shapes of difference a run
 * reports do not both produce a diff: a surface that changed *size* has no per-pixel
 * comparison to draw, and `verifyAgainstBaseline` writes the pair of frames and no diff
 * for it. Keying on the diff would make the most visible kind of change the one this
 * command silently cannot see, which would send somebody to the blunter instrument
 * (`TERVIN_E2E_UPDATE_BASELINES`) for exactly the change most worth looking at.
 *
 * The directory is swept at the start of every run — `wdio.conf.ts` — so anything in it is
 * this machine's last run and not an older one. The frame's mtime is printed anyway, since
 * "the last run" can still have been on Tuesday.
 */
function readPending(artefactRoot, baselineRoot) {
  let entries;
  try {
    entries = fs.readdirSync(artefactRoot);
  } catch {
    // An absent directory and an empty one mean the same thing: no run has left a
    // difference here. Nothing is created, because this command never writes into the
    // artefact directory.
    return [];
  }

  return entries
    .filter((entry) => entry.endsWith(ACTUAL))
    .sort()
    .map((entry) => {
      const token = entry.slice(0, -ACTUAL.length);
      const stem = path.join(artefactRoot, token);
      const actual = `${stem}${ACTUAL}`;
      const diff = `${stem}${DIFF}`;
      const replaced = `${stem}${BASELINE}`;
      const recordPath = `${stem}${RECORD}`;
      return {
        token,
        actual,
        recordPath,
        diff: fs.existsSync(diff) ? diff : null,
        replaced: fs.existsSync(replaced) ? replaced : null,
        frame: sizeOf(actual),
        record: readRecord(recordPath),
        marking: fs.existsSync(diff) ? markingOf(diff) : null,
        takenAt: new Date(fs.statSync(actual).mtimeMs),
        committed: committedFiles(token, baselineRoot),
      };
    });
}

/**
 * Where the picture this frame would replace lives, and what is recorded beside it.
 *
 * The token is `<chrome>--<name>@<width>` and the committed picture is
 * `<chrome>/<name>@<width>.png`, so the chrome is taken from the first `--` rather than
 * from a list of chrome names restated here. A token naming a chrome that has no directory
 * simply finds no committed picture, and is refused for that.
 */
function committedFiles(token, baselineRoot) {
  const cut = token.indexOf("--");
  const chrome = cut < 0 ? "" : token.slice(0, cut);
  const rest = cut < 0 ? token : token.slice(cut + 2);
  const root = path.resolve(baselineRoot);
  const png = path.resolve(root, chrome, `${rest}.png`);
  const json = path.resolve(root, chrome, `${rest}.json`);
  // The destination is built from a filename found on disk, and this command's whole job
  // is to copy a file onto it. A directory entry cannot hold a separator, but it can be
  // `..--top-bar@1440.actual.png`, which lands the write one directory above the pictures.
  // Refused rather than sanitised: a token that has to be repaired to be safe is not a
  // token this command should act on at all.
  const inside = png.startsWith(root + path.sep);
  return { png, json, inside, record: inside ? readRecord(json) : null, size: sizeOf(png) };
}

/** A sidecar, or null when it is missing or is not the shape a baseline's is. */
function readRecord(file) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  const conditions = parsed?.conditions;
  if (typeof conditions?.chrome !== "string" || typeof conditions?.scaleFactor !== "number") {
    return null;
  }
  return parsed;
}

/** A PNG's dimensions, or null when it is absent or unreadable. */
function sizeOf(file) {
  try {
    const png = PNG.sync.read(fs.readFileSync(file));
    return { width: png.width, height: png.height };
  } catch {
    return null;
  }
}

/**
 * How many pixels the diff image marks, and the box they fall in.
 *
 * Counted out of the diff itself rather than read back from a number the run recorded, so
 * the count printed and the picture a reader is sent to open cannot disagree. Exact red is
 * the predicate: pixelmatch paints a differing pixel `[255, 0, 0]`, and since
 * `tests/e2e/image.ts` passes `includeAA: true` that is every pixel it counted. Nothing is
 * set aside as anti-aliasing and painted yellow any more, so this count and the run's are
 * the same number rather than two views of one.
 *
 * The box is what usually ends the investigation without anybody opening anything: a change
 * confined to four small arcs at a card's corners is a radius, and one spread across a band
 * is a fill.
 */
function markingOf(file) {
  let png;
  try {
    png = PNG.sync.read(fs.readFileSync(file));
  } catch {
    return null;
  }
  let marked = 0;
  let left = png.width;
  let top = png.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const at = (y * png.width + x) * 4;
      if (png.data[at] !== 255 || png.data[at + 1] !== 0 || png.data[at + 2] !== 0) continue;
      marked++;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  const total = png.width * png.height;
  if (right < 0) return { marked, total, box: null };
  return {
    marked,
    total,
    box: { x: left, y: top, width: right - left + 1, height: bottom - top + 1 },
  };
}

/**
 * The block printed for one pending difference, the diff first and the count under it.
 *
 * The order is the argument. Three lines in — the surface, the diff's path, and how much of
 * that picture is marked — a reader has the pair that decides whether the rest is worth
 * reading, and the path of the thing to open if it is.
 */
function describe(entry) {
  const lines = [entry.token];
  const under = "             ";

  if (entry.diff !== null) {
    lines.push(`  diff       ${short(entry.diff)}`);
    if (entry.marking === null) {
      lines.push(`${under}the diff image could not be read, so it marks nothing legible`);
    } else if (entry.marking.box === null) {
      // A run reports a difference and its diff marks nothing only when the two have come
      // apart, which is worth saying rather than printing a zero somebody reads as "small".
      lines.push(`${under}no pixel in it is marked, although the run reported a difference`);
    } else {
      const box = entry.marking.box;
      lines.push(
        `${under}${entry.marking.marked} of ${entry.marking.total} pixels are marked, ` +
          `all inside a ${box.width}x${box.height} box at (${box.x}, ${box.y})`,
      );
    }
  } else if (entry.frame !== null && entry.committed.size !== null) {
    lines.push(
      field(
        "  no diff    ",
        `the surface is ${entry.frame.width}x${entry.frame.height} device pixels and its ` +
          `picture is ${entry.committed.size.width}x${entry.committed.size.height}, so there ` +
          `is no per-pixel comparison to draw. Look at both frames.`,
      ),
    );
  } else {
    lines.push(`  no diff    and no pair of frames to compare either`);
  }

  lines.push(`  frames     ${short(entry.actual)} (this run)`);
  if (entry.replaced !== null) lines.push(`${under}${short(entry.replaced)} (committed)`);

  const taken = entry.takenAt.toISOString().replace("T", " ").slice(0, 19);
  lines.push(field("  taken      ", `${taken} UTC${conditionsOf(entry)}`));

  const refusal = whyNotAcceptable(entry);
  if (refusal !== null) lines.push(field("  refused    ", refusal));
  else if (alreadyAccepted(entry)) {
    lines.push(`  accepted   the committed picture is already this frame`);
  }

  return `${lines.join("\n")}\n`;
}

/** `, paper chrome, 1440x900 CSS at scale 2, macOS 26.6.1`, or nothing known. */
function conditionsOf(entry) {
  if (entry.record === null) return ", under conditions nobody recorded";
  const c = entry.record.conditions;
  return (
    `, ${c.chrome} chrome, ${c.cssWidth}x${c.cssHeight} CSS at scale ${c.scaleFactor}, ` +
    `macOS ${c.macos}`
  );
}

/**
 * The conditions that have to agree before a stored frame may replace a stored picture.
 *
 * The same rule `refuseUnlessComparable` in `tests/e2e/visual.ts` applies to a live frame,
 * applied here to one that has already been taken, and it is genuinely a second check
 * rather than a restatement of the first. A run whose conditions do not match refuses to
 * compare and writes *nothing*, so the only way a difference reaches this command with the
 * wrong conditions is an artefact directory that came from somewhere else — a CI failure
 * bundle downloaded and accepted locally is the obvious one, and it is the case where the
 * mistake is invisible: the pictures look plausible, and what got committed is a report
 * about a runner's display.
 *
 * macOS is compared by major version only, matching `macosMajor` there and a judgement
 * rather than a measurement for the reason written there.
 */
const CONDITIONS_THAT_MUST_AGREE = ["chrome", "cssWidth", "cssHeight", "scaleFactor"];

function whyNotAcceptable(entry) {
  if (entry.record === null) {
    return (
      `no conditions were recorded beside this frame, so promoting it would leave a picture ` +
      `described by the conditions of the one it replaced. Re-run the visual lane to produce ` +
      `a difference this command can accept.`
    );
  }
  if (entry.frame === null) {
    return `${short(entry.actual)} could not be decoded as a PNG.`;
  }
  if (!entry.committed.inside) {
    return (
      `the picture it names is outside the pictures directory. Nothing in this command ` +
      `writes anywhere but there, and a name that would is refused rather than repaired.`
    );
  }
  if (entry.committed.record === null) {
    return (
      `there is no committed picture at ${short(entry.committed.png)} with conditions beside ` +
      `it, so there is nothing this frame was measured against. A first capture is not this ` +
      `command's job: see TERVIN_E2E_UPDATE_BASELINES.`
    );
  }

  const taken = entry.record.conditions;
  const stored = entry.committed.record.conditions;
  for (const field of CONDITIONS_THAT_MUST_AGREE) {
    if (taken[field] === stored[field]) continue;
    return (
      `this frame was taken with ${field} ${taken[field]} and the committed picture records ` +
      `${stored[field]}. A difference measured under conditions the baseline was not taken ` +
      `under is a report about the machine, not about the app — accepting it would commit ` +
      `that machine's display as what Tervin looks like. Take this picture where the ` +
      `baseline lives, or move the baseline with TERVIN_E2E_UPDATE_BASELINES.`
    );
  }
  if (major(taken.macos) !== major(stored.macos)) {
    return (
      `this frame was taken on macOS ${taken.macos} and the committed picture records ` +
      `${stored.macos}. Text rendering moves with a major release, so this difference is a ` +
      `report about the operating system rather than about the app. See ` +
      `TERVIN_E2E_UPDATE_BASELINES for moving a baseline deliberately.`
    );
  }

  const crop = entry.record.crop;
  if (crop.width !== entry.frame.width || crop.height !== entry.frame.height) {
    return (
      `the frame is ${entry.frame.width}x${entry.frame.height} device pixels and the record ` +
      `beside it describes a ${crop.width}x${crop.height} crop, so the two files were not ` +
      `written by the same capture and only one of them can be right.`
    );
  }
  return null;
}

/** The major component of a macOS version string; see `macosMajor` in `visual.ts`. */
function major(version) {
  return String(version).split(".")[0];
}

/**
 * Whether the committed picture is already byte-for-byte this frame.
 *
 * Nothing removes an artefact once it has been accepted — evidence a run produced is not
 * this command's to delete, and a reviewer may want the diff after committing — so a second
 * listing would otherwise show an accepted difference looking exactly like an outstanding
 * one. The next run sweeps the directory; until then this line is the difference.
 */
function alreadyAccepted(entry) {
  try {
    return fs.readFileSync(entry.actual).equals(fs.readFileSync(entry.committed.png));
  } catch {
    return false;
  }
}

/** A path relative to where the command was run, when that is shorter and still true. */
function short(file) {
  const relative = path.relative(process.cwd(), file);
  return relative.startsWith("..") ? file : relative;
}

/** One paragraph, wrapped at `WRAP`. */
function paragraph(text) {
  return lay(text, 0).join("\n");
}

/** A labelled line whose continuations sit under the text rather than under the label. */
function field(label, text) {
  return lay(text, label.length)
    .map((line, at) => (at === 0 ? label : " ".repeat(label.length)) + line)
    .join("\n");
}

/**
 * `text` as lines that fit in `WRAP` once `indent` columns are taken off the front.
 *
 * A word longer than the space left starts its own line and is never broken: the long
 * words here are paths, and a path split across two lines cannot be copied.
 */
function lay(text, indent) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line !== "" && indent + line.length + 1 + word.length > WRAP) {
      lines.push(line);
      line = word;
    } else line = line === "" ? word : `${line} ${word}`;
  }
  if (line !== "") lines.push(line);
  return lines;
}

process.exit(main(process.argv.slice(2)));
