/**
 * The baseline decision, driven against real PNGs in a temporary directory.
 *
 * `verifyAgainstBaseline` is deliberately a function of bytes and a directory rather
 * than of a running window, and this file is why: every branch a baseline suite has —
 * matched, absent, refused, rewritten, differed by a pixel, differed by a size — can be
 * driven here in milliseconds, so the scenario in `visual.e2e.ts` only has to prove the
 * two things a browser is genuinely needed for, that the window can be photographed and
 * that the picture it produces is the committed one.
 *
 * Nothing here is mocked. Every frame goes through `image.ts`'s encoder and decoder
 * before any claim is made about it, every baseline is written to and read back from a
 * real `mkdtemp` directory, and every artefact a mismatch is said to leave is opened and
 * decoded rather than checked for existence — a zero-byte file passes `existsSync`.
 *
 * Two of these exist to keep a comment honest rather than to catch a bug.
 * `BASELINE_COLOUR_THRESHOLD` is zero and says in its own paragraph that this is what
 * lets it separate two surface tokens one unit apart, where `image.ts`'s default
 * cannot; both halves of that are asserted, because a constant whose stated reasoning
 * has drifted from its behaviour is worse than one with no comment at all.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_BINDINGS } from "../../ui/src/lib/keymap";
import {
  DEFAULT_COLOUR_THRESHOLD,
  compare,
  decode,
  encode,
  type DeviceRect,
  type Image,
} from "./image";
import {
  BASELINED_SURFACES,
  BASELINE_COLOUR_THRESHOLD,
  BASELINE_CSS_HEIGHT,
  BASELINE_CSS_WIDTH,
  BASELINE_UPDATE_ENV,
  BASELINE_WIDTHS,
  IGNORED_REGIONS,
  NEVER_IN_A_BASELINE,
  SURFACES_THE_PICTURES_ARE_TAKEN_ON,
  WIDEST_WIDTH_THE_DESIGN_PASS_NAMES,
  baselineFiles,
  clearRendererState,
  describeWidthAttempt,
  ignoredRegionsFor,
  macosMajor,
  observedConditions,
  rectWithin,
  refuseUnlessComparable,
  surfaceRoute,
  verifyAgainstBaseline,
  visualArtefactFiles,
  whyTheWindowIsNotThatSize,
  type BaselineRecord,
  type BaselineRequest,
  type CaptureConditions,
  type Display,
  type Viewport,
} from "./visual";

/** A frame of one colour, as a real encode/decode round trip rather than a literal. */
function solid(width: number, height: number, colour: readonly number[]): Image {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = colour[0] ?? 0;
    data[i * 4 + 1] = colour[1] ?? 0;
    data[i * 4 + 2] = colour[2] ?? 0;
    data[i * 4 + 3] = colour[3] ?? 255;
  }
  return decode(encode({ width, height, data }));
}

/** The same frame with one rectangle repainted, again through PNG bytes. */
function repainted(base: Image, rect: DeviceRect, colour: readonly number[]): Image {
  const data = Buffer.from(base.data);
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      const i = (y * base.width + x) * 4;
      data[i] = colour[0] ?? 0;
      data[i + 1] = colour[1] ?? 0;
      data[i + 2] = colour[2] ?? 0;
      data[i + 3] = colour[3] ?? 255;
    }
  }
  return decode(encode({ width: base.width, height: base.height, data }));
}

/**
 * The two surface tokens `themes.ts` holds one unit apart, which are the reason this
 * lane's threshold is zero rather than `image.ts`'s default.
 */
const SURFACE = [23, 25, 24, 255];
const SURFACE_ONE_LEVEL_UP = [24, 26, 25, 255];

/** The conditions this file's frames are taken under, as a machine would report them. */
const CONDITIONS: CaptureConditions = {
  theme: "dark",
  cssWidth: 1440,
  cssHeight: 900,
  scaleFactor: 2,
  macos: "26.0",
};

/** Where the surface sat in the frame. Arbitrary, but consistent across a comparison. */
const CROP: DeviceRect = { x: 0, y: 0, width: 24, height: 16 };

const scratch: string[] = [];

afterEach(() => {
  while (scratch.length > 0) fs.rmSync(scratch.pop()!, { recursive: true, force: true });
});

/** Removed after the case that asked for it, so runs do not pile up in `$TMPDIR` (#400). */
function tempRoots(name: string): { baselineRoot: string; artefactRoot: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `tervin-visual-${name}-`));
  scratch.push(dir);
  return {
    baselineRoot: path.join(dir, "baselines"),
    artefactRoot: path.join(dir, "artifacts"),
  };
}

/** Store a picture and its conditions the way a committed baseline is stored. */
function commitBaseline(
  baselineRoot: string,
  name: string,
  image: Image,
  record: BaselineRecord,
): { png: string; json: string } {
  const { theme, cssWidth } = record.conditions;
  const files = baselineFiles(theme, name, cssWidth, baselineRoot);
  fs.mkdirSync(path.dirname(files.png), { recursive: true });
  fs.writeFileSync(files.png, encode(image));
  fs.writeFileSync(files.json, `${JSON.stringify(record, null, 2)}\n`);
  return files;
}

/** A request with this file's usual conditions, so each test states only its own point. */
function request(
  overrides: Partial<BaselineRequest> & Pick<BaselineRequest, "name" | "image">,
): BaselineRequest {
  return { conditions: CONDITIONS, crop: CROP, ...overrides };
}

describe("A frame decided against the picture committed for it", () => {
  it("reports_no_differing_pixel_when_it_reproduces_its_baseline", () => {
    const { baselineRoot, artefactRoot } = tempRoots("match");
    const frame = solid(24, 16, SURFACE);
    commitBaseline(baselineRoot, "sidebar", frame, { conditions: CONDITIONS, crop: CROP });

    const verdict = verifyAgainstBaseline(
      request({ name: "sidebar", image: solid(24, 16, SURFACE), baselineRoot, artefactRoot }),
    );

    expect(verdict.outcome).toBe("matched");
    expect(verdict.message).toContain("0 of 384 comparable pixels differ");
    // Nothing written on a green run. A directory that fills with "actual" frames on
    // every pass is one nobody can read after a failure.
    expect(verdict.artefacts).toEqual([]);
    expect(fs.existsSync(artefactRoot)).toBe(false);
  });

  it("catches_one_surface_token_repainted_one_level_up_which_the_default_threshold_cannot", () => {
    const { baselineRoot, artefactRoot } = tempRoots("one-level");
    const before = solid(24, 16, SURFACE);
    const after = solid(24, 16, SURFACE_ONE_LEVEL_UP);
    commitBaseline(baselineRoot, "pane-header", before, { conditions: CONDITIONS, crop: CROP });

    // The claim `BASELINE_COLOUR_THRESHOLD`'s paragraph makes about what it buys, and
    // the cost `image.ts` states for its own default, asserted against each other on
    // the same pair of frames. If these ever agree, one of the two comments is wrong.
    expect(compare(before, after, { colourThreshold: DEFAULT_COLOUR_THRESHOLD }).differing).toBe(0);
    expect(compare(before, after, { colourThreshold: BASELINE_COLOUR_THRESHOLD }).differing).toBe(
      24 * 16,
    );

    const verdict = verifyAgainstBaseline(
      request({ name: "pane-header", image: after, baselineRoot, artefactRoot }),
    );

    expect(verdict.outcome).toBe("differed");
    expect(verdict.message).toContain("384 of 384 comparable pixels differ");
  });

  it("leaves_the_diff_the_frame_and_the_baseline_and_names_all_three", () => {
    const { baselineRoot, artefactRoot } = tempRoots("artefacts");
    const before = solid(24, 16, SURFACE);
    const changed: DeviceRect = { x: 4, y: 4, width: 3, height: 2 };
    const after = repainted(before, changed, [200, 40, 40, 255]);
    commitBaseline(baselineRoot, "key-reference", before, { conditions: CONDITIONS, crop: CROP });

    const verdict = verifyAgainstBaseline(
      request({ name: "key-reference", image: after, baselineRoot, artefactRoot }),
    );

    expect(verdict.outcome).toBe("differed");
    expect(verdict.message).toContain("6 of 384 comparable pixels differ");
    // The exit criterion §23.7.4 states: the artefact names the surface. Asserted on the
    // path rather than on the message, because the path is what an `ls` shows.
    const expected = visualArtefactFiles("dark", "key-reference", 1440, artefactRoot);
    expect(verdict.artefacts).toEqual([expected.diff, expected.actual, expected.baseline]);
    for (const file of verdict.artefacts) {
      expect(verdict.message).toContain(file);
      expect(path.basename(file)).toContain("key-reference");
    }

    // Opened and decoded rather than checked for existence: a zero-byte file exists.
    // The diff is read back and every pixel pixelmatch marked red is enumerated, so
    // this asserts the picture points at the change rather than that a picture was
    // written — the same claim `image.test.ts` makes about the primitive.
    const diff = decode(fs.readFileSync(expected.diff));
    const red: string[] = [];
    for (let y = 0; y < diff.height; y++) {
      for (let x = 0; x < diff.width; x++) {
        const at = (y * diff.width + x) * 4;
        if (diff.data[at] === 255 && diff.data[at + 1] === 0 && diff.data[at + 2] === 0) {
          red.push(`${x},${y}`);
        }
      }
    }
    expect(red.sort()).toEqual(["4,4", "4,5", "5,4", "5,5", "6,4", "6,5"].sort());

    expect(decode(fs.readFileSync(expected.actual)).data.equals(after.data)).toBe(true);
    expect(decode(fs.readFileSync(expected.baseline)).data.equals(before.data)).toBe(true);

    // A fourth file, and deliberately not in `artefacts`: that list is what a reader
    // should open, and this one is not for reading. It is what lets `pnpm e2e:baseline`
    // accept this frame by copying two files that were written together, rather than
    // promoting the picture and leaving it described by the conditions of the one it
    // replaced. See `visualArtefactFiles`.
    expect(verdict.artefacts).not.toContain(expected.record);
    expect(JSON.parse(fs.readFileSync(expected.record, "utf8"))).toEqual({
      conditions: CONDITIONS,
      crop: CROP,
    });
  });

  it("fails_rather_than_passing_when_there_is_no_picture_to_compare_against", () => {
    const { baselineRoot, artefactRoot } = tempRoots("absent");

    const verdict = verifyAgainstBaseline(
      request({ name: "sidebar", image: solid(24, 16, SURFACE), baselineRoot, artefactRoot }),
    );

    // Not "matched", and not a skip. This is the whole of the guard: a baseline lane
    // whose pictures were never committed would otherwise be green on every machine.
    expect(verdict.outcome).toBe("absent");
    expect(verdict.message).toContain(BASELINE_UPDATE_ENV);
    expect(verdict.message).toContain(baselineFiles("dark", "sidebar", 1440, baselineRoot).png);
  });

  it("fails_when_the_picture_is_there_and_the_conditions_beside_it_are_not", () => {
    const { baselineRoot, artefactRoot } = tempRoots("orphan");
    const files = baselineFiles("dark", "sidebar", 1440, baselineRoot);
    fs.mkdirSync(path.dirname(files.png), { recursive: true });
    fs.writeFileSync(files.png, encode(solid(24, 16, SURFACE)));

    const verdict = verifyAgainstBaseline(
      request({ name: "sidebar", image: solid(24, 16, SURFACE), baselineRoot, artefactRoot }),
    );

    // A picture with no conditions beside it cannot be compared safely: a frame does not
    // carry the display it was taken on, which is the whole reason the sidecar exists.
    expect(verdict.outcome).toBe("absent");
  });

  it("says_the_surface_changed_size_instead_of_reporting_a_comparison_it_could_not_make", () => {
    const { baselineRoot, artefactRoot } = tempRoots("resized");
    commitBaseline(baselineRoot, "pane-header", solid(24, 16, SURFACE), {
      conditions: CONDITIONS,
      crop: CROP,
    });

    const verdict = verifyAgainstBaseline(
      request({
        name: "pane-header",
        image: solid(24, 20, SURFACE),
        crop: { x: 0, y: 0, width: 24, height: 20 },
        baselineRoot,
        artefactRoot,
      }),
    );

    expect(verdict.outcome).toBe("differed");
    expect(verdict.message).toContain("is 24x20 device pixels and its baseline is 24x16");
    // Two pictures rather than three: there is no diff of two frames that are not the
    // same size, and writing one would mean inventing pixels to compare.
    const expected = visualArtefactFiles("dark", "pane-header", 1440, artefactRoot);
    expect(verdict.artefacts).toEqual([expected.baseline, expected.actual]);
    expect(fs.existsSync(expected.diff)).toBe(false);
  });

  it("names_a_surface_that_moved_as_a_layout_shift_rather_than_as_a_repaint", () => {
    const { baselineRoot, artefactRoot } = tempRoots("moved");
    const before = solid(24, 16, SURFACE);
    commitBaseline(baselineRoot, "sidebar", before, { conditions: CONDITIONS, crop: CROP });

    const verdict = verifyAgainstBaseline(
      request({
        name: "sidebar",
        image: solid(24, 16, SURFACE_ONE_LEVEL_UP),
        crop: { x: 0, y: 8, width: 24, height: 16 },
        baselineRoot,
        artefactRoot,
      }),
    );

    expect(verdict.message).toContain("was at (0, 0) when the baseline was taken and is at (0, 8)");
    expect(verdict.message).toContain("layout shift rather than a repaint");
  });
});

describe("A run whose conditions are not the baseline's", () => {
  it("refuses_over_a_scale_factor_rather_than_reporting_a_diff_of_every_pixel", () => {
    const { baselineRoot, artefactRoot } = tempRoots("scale");
    commitBaseline(baselineRoot, "sidebar", solid(24, 16, SURFACE), {
      conditions: { ...CONDITIONS, scaleFactor: 2 },
      crop: CROP,
    });

    const verdict = verifyAgainstBaseline(
      request({
        name: "sidebar",
        // Deliberately a frame that would differ in every pixel, so a run that compared
        // anyway could not be mistaken for one that refused.
        image: solid(24, 16, [255, 255, 255, 255]),
        conditions: { ...CONDITIONS, scaleFactor: 1 },
        baselineRoot,
        artefactRoot,
      }),
    );

    expect(verdict.outcome).toBe("refused");
    expect(verdict.message).toContain("scale factor of 2 and this display reports 1");
    // The exit criterion in two halves: it fails with the refusal, and it does not fail
    // with a diff. No count, and nothing on disk to open.
    expect(verdict.message).not.toContain("pixels differ");
    expect(verdict.artefacts).toEqual([]);
    expect(fs.existsSync(artefactRoot)).toBe(false);
  });

  it("refuses_over_a_viewport_width_because_the_layout_branches_on_it", () => {
    expect(
      refuseUnlessComparable(CONDITIONS, { ...CONDITIONS, cssWidth: 720 }),
    ).toContain("1440x900 CSS-pixel viewport and this one is 720x900");
  });

  it("refuses_over_a_theme_and_says_it_is_a_wire_crossed_in_the_harness", () => {
    // The path a baseline is read from already carries the theme, so this can only fire
    // when the harness asked for one file and photographed the other.
    expect(refuseUnlessComparable(CONDITIONS, { ...CONDITIONS, theme: "light" })).toContain(
      "is a wire crossed in the harness",
    );
  });

  it("refuses_over_a_macos_major_release_and_compares_across_a_patch_one", () => {
    expect(refuseUnlessComparable(CONDITIONS, { ...CONDITIONS, macos: "27.0" })).toContain(
      "macOS 26.0 and this is macOS 27.0",
    );
    // The judgement `macosMajor` is labelled as one: a patch release has not been
    // observed to move text, and refusing on one would train people to regenerate.
    expect(refuseUnlessComparable(CONDITIONS, { ...CONDITIONS, macos: "26.4.1" })).toBeNull();
    expect(macosMajor("26.4.1")).toBe("26");
  });

  it("says_nothing_when_every_condition_agrees", () => {
    expect(refuseUnlessComparable(CONDITIONS, { ...CONDITIONS })).toBeNull();
  });

  it("reads_the_conditions_off_the_machine_rather_than_off_a_constant", () => {
    // macOS only, and returning early rather than failing is this repository's standard
    // for a test that needs something the machine does not have. `observedConditions`
    // reads the operating system version from `sw_vers`, which exists on no other
    // platform — and the thing being asserted is that the record comes from the machine,
    // so substituting a value for the machine that is not there would assert the
    // opposite. CI runs the UI lane on ubuntu-latest, where this is not a fact about
    // Tervin at all.
    if (process.platform !== "darwin") return;

    // `sw_vers` rather than a hard-coded string, and the viewport rather than the
    // width the baseline is named for: both halves of a condition record have to come
    // from the run that took the picture or the refusal is a comparison of two guesses.
    const observed = observedConditions("light", {
      cssWidth: 1440,
      cssHeight: 900,
      devicePixelRatio: 2,
    });

    expect(observed.theme).toBe("light");
    expect(observed.scaleFactor).toBe(2);
    expect(observed.macos).toMatch(/^\d+(\.\d+)*$/);
    expect(refuseUnlessComparable(observed, observed)).toBeNull();
  });
});

describe("A rewrite run", () => {
  it("replaces_the_picture_and_still_reports_that_it_verified_nothing", () => {
    const { baselineRoot, artefactRoot } = tempRoots("rewrite");
    const before = solid(24, 16, SURFACE);
    const after = repainted(before, { x: 2, y: 2, width: 4, height: 4 }, [200, 40, 40, 255]);
    const files = commitBaseline(baselineRoot, "sidebar", before, {
      conditions: CONDITIONS,
      crop: CROP,
    });

    const verdict = verifyAgainstBaseline(
      request({ name: "sidebar", image: after, baselineRoot, artefactRoot, rewrite: true }),
    );

    // Never "matched". A single command that regenerates a baseline and goes green is
    // the blind regeneration §23.7 exists to prevent, so the rewrite run is red by
    // construction and the green has to come from a second, ordinary run.
    expect(verdict.outcome).toBe("rewritten");
    expect(verdict.message).toContain("verified nothing about it");
    expect(verdict.message).toContain(BASELINE_UPDATE_ENV);

    // The picture and its conditions were both replaced, and the conditions came from
    // this run rather than being carried over from the old sidecar.
    expect(decode(fs.readFileSync(files.png)).data.equals(after.data)).toBe(true);
    const record = JSON.parse(fs.readFileSync(files.json, "utf8")) as BaselineRecord;
    expect(record.conditions).toEqual(CONDITIONS);
    expect(record.crop).toEqual(CROP);

    // And the diff against what it replaced survives the run that replaced it, which is
    // the whole of what "requires the diff to be looked at" can mechanically mean.
    const expected = visualArtefactFiles("dark", "sidebar", 1440, artefactRoot);
    expect(decode(fs.readFileSync(expected.baseline)).data.equals(before.data)).toBe(true);
    expect(decode(fs.readFileSync(expected.diff)).width).toBe(24);
  });

  it("writes_no_diff_when_it_is_capturing_a_surface_for_the_first_time", () => {
    const { baselineRoot, artefactRoot } = tempRoots("first");

    const verdict = verifyAgainstBaseline(
      request({
        name: "key-reference",
        image: solid(24, 16, SURFACE),
        baselineRoot,
        artefactRoot,
        rewrite: true,
      }),
    );

    expect(verdict.outcome).toBe("rewritten");
    // An "expected" frame that is a copy of the actual one would be a diff of nothing
    // presented as a comparison, which is worse than no picture.
    expect(verdict.artefacts).toEqual([]);
    expect(fs.existsSync(artefactRoot)).toBe(false);
    expect(
      fs.existsSync(baselineFiles("dark", "key-reference", 1440, baselineRoot).png),
    ).toBe(true);
  });
});

describe("An ignored region", () => {
  it("suppresses_a_difference_inside_it_and_none_beside_it", () => {
    const { baselineRoot, artefactRoot } = tempRoots("ignore");
    const before = solid(24, 16, SURFACE);
    const inside: DeviceRect = { x: 4, y: 4, width: 4, height: 4 };
    const outside: DeviceRect = { x: 14, y: 4, width: 2, height: 2 };
    commitBaseline(baselineRoot, "key-reference", before, {
      conditions: CONDITIONS,
      crop: CROP,
    });

    const onlyInside = repainted(before, inside, [200, 40, 40, 255]);
    expect(
      verifyAgainstBaseline(
        request({
          name: "key-reference",
          image: onlyInside,
          ignore: [inside],
          baselineRoot,
          artefactRoot,
        }),
      ).outcome,
    ).toBe("matched");

    const alsoOutside = repainted(onlyInside, outside, [200, 40, 40, 255]);
    const verdict = verifyAgainstBaseline(
      request({
        name: "key-reference",
        image: alsoOutside,
        ignore: [inside],
        baselineRoot,
        artefactRoot,
      }),
    );

    expect(verdict.outcome).toBe("differed");
    // Sixteen ignored, so the denominator is what was actually looked at rather than
    // the frame — "you told me not to look" must never read as "they are the same".
    expect(verdict.message).toContain("4 of 368 comparable pixels differ (16 ignored)");
  });

  it("is_clipped_to_the_crop_and_rebased_onto_its_origin", () => {
    // The arithmetic every ignore rect goes through between the layout and `image.ts`.
    // A control read at (100, 40) inside a surface cropped from (80, 32) is at (20, 8)
    // in the picture, and a rect written the other way round lands in the wrong quarter
    // of it — the mistake `image.ts` says it cannot catch, done here so it cannot occur.
    const crop: DeviceRect = { x: 80, y: 32, width: 200, height: 60 };

    expect(rectWithin(crop, { x: 100, y: 40, width: 30, height: 12 })).toEqual({
      x: 20,
      y: 8,
      width: 30,
      height: 12,
    });
    // A control that hangs over the crop's edge is clipped rather than refused: it was
    // measured off the live layout, so overhanging is an ordinary fact about a control
    // near a border and not a mistake about units.
    expect(rectWithin(crop, { x: 260, y: 80, width: 60, height: 40 })).toEqual({
      x: 180,
      y: 48,
      width: 20,
      height: 12,
    });
  });

  it("locates_as_nothing_when_it_does_not_touch_the_crop", () => {
    const crop: DeviceRect = { x: 80, y: 32, width: 200, height: 60 };
    // Disjoint, and edge-adjacent: a rect that ends exactly where the crop begins
    // shares no pixel with it, and reporting a zero-width intersection would put an
    // empty rect into `image.ts`, which refuses one.
    expect(rectWithin(crop, { x: 0, y: 0, width: 40, height: 20 })).toBeNull();
    expect(rectWithin(crop, { x: 20, y: 32, width: 60, height: 60 })).toBeNull();
  });
});

describe("The ignore-list and the surfaces it belongs to", () => {
  it("names_one_region_and_it_is_the_field_the_keyboard_reference_opens_focused", () => {
    // Asserted rather than left implicit, because "there is no ignore-list", "the list
    // is empty on purpose" and "the list has exactly the entries somebody measured" are
    // three different claims. This line used to make the second, and said the day a
    // caret appeared in one of the two cards that open with a focused field it would
    // change with the scenario that found it. That day came: on a window holding key
    // focus the keyboard reference's filter draws a blinking caret and a
    // `:focus-visible` ring, and on one that does not it draws neither.
    //
    // The other two surfaces are still empty and still a measurement:
    // `the_ignore_list_covers_every_region_that_moves…` photographs each twice at both
    // stored widths with nothing ignored and reports no differing pixel.
    expect(IGNORED_REGIONS.map((region) => `${region.baseline} → ${region.selector}`)).toEqual([
      'key-reference → [data-testid="key-reference-search"]',
    ]);
    expect(ignoredRegionsFor("sidebar")).toEqual([]);
    expect(ignoredRegionsFor("pane-header")).toEqual([]);
    expect(ignoredRegionsFor("key-reference")).toHaveLength(1);
    // The pad is the entry's other half and is as easy to lose in an edit: without it
    // the rect stops at the field's border box and the ring drawn four pixels outside
    // it is compared, which is the thing this entry exists to stop comparing.
    expect(ignoredRegionsFor("key-reference")[0]!.pad).toBe(4);
  });

  it("would_reject_an_entry_naming_a_baseline_nobody_photographs", () => {
    const stored = BASELINED_SURFACES.map((surface) => surface.name);
    for (const region of IGNORED_REGIONS) {
      // An entry for a surface nobody photographs is an ignore rect that suppresses
      // nothing while reading as a suppression — the same defect as one whose selector
      // has stopped matching, which `expectSurfaceMatchesBaseline` refuses at run time.
      // Vacuous while the list is empty, and the guard the first entry has to pass.
      expect(stored).toContain(region.baseline);
      // Not a style rule. §23.7 asks the ignore-list to carry "a comment saying why"
      // because an entry is what a later reader has to be able to argue with, and
      // "flaky" is not something anybody can argue with.
      expect(region.why.length).toBeGreaterThan(80);
      expect(region.selector).toMatch(/^\[data-testid="[^"]+"\]$/);
    }
    expect(BASELINED_SURFACES.map((s) => s.name)).toEqual(
      // Named rather than counted, so adding a fourth baseline is a deliberate act with
      // a diff on this line: every picture is one somebody has to look at when it moves.
      ["sidebar", "pane-header", "key-reference"],
    );
  });

  it("keeps_the_terminal_out_of_every_committed_picture", () => {
    // The rule, as data rather than as a sentence in a comment: a pane draws the
    // developer's own prompt and the run's temporary profile path, and a picture of one
    // in this repository would be a person's identity in a committed file.
    expect(NEVER_IN_A_BASELINE).toEqual(['[data-testid="pane-well"] .xterm']);
    for (const surface of BASELINED_SURFACES) {
      expect(NEVER_IN_A_BASELINE).not.toContain(surface.selector);
    }
  });
});

describe("The widths a picture is stored at", () => {
  it("are_the_window_minimum_and_the_width_it_opens_at", () => {
    // Named rather than counted, for the same reason `BASELINED_SURFACES` is: adding a
    // width multiplies the committed pictures by the number of surfaces, and every one of
    // them is a picture somebody has to look at when it moves.
    expect(BASELINE_WIDTHS.map((width) => width.cssWidth)).toEqual([900, 1440]);
    // **Both come from `tauri.conf.json` now, and that is the change.** They were 720 and
    // 1440, one on each side of `NARROW` in `App.tsx`, which made them two *arrangements*
    // of the shell rather than two sizes of one. The v3 window minimum is 1280 by 760,
    // which puts 860 out of reach, so the collapse was deleted and the narrow width is the
    // narrowest window a person can make. Spec 048 lowered that minimum to 900, where the
    // sidebar is a rail. Read out of the config rather than restated, so
    // the pair cannot drift from the window they are pictures of.
    const conf = fs.readFileSync(
      path.join(import.meta.dirname, "..", "..", "crates", "tervin-app", "tauri.conf.json"),
      "utf8",
    );
    expect(BASELINE_WIDTHS[0]!.cssWidth).toBe(Number(/"minWidth"\s*:\s*(\d+)/.exec(conf)![1]));
    expect(BASELINE_WIDTHS[1]!.cssWidth).toBe(Number(/"width"\s*:\s*(\d+)/.exec(conf)![1]));
    // Each carries its own reason, which is what stops a third arriving without one.
    for (const width of BASELINE_WIDTHS) expect(width.what.length).toBeGreaterThan(40);
    // The window is pinned to the wider of the two between scenarios, and the list ends
    // with it so a run leaves the window where the next spec expects it.
    expect(BASELINE_WIDTHS[BASELINE_WIDTHS.length - 1]!.cssWidth).toBe(BASELINE_CSS_WIDTH);
  });

  it("do_not_include_the_third_width_the_design_pass_names", () => {
    // 2560 is a 27" display and is one of the three sizes `app.density.dom.test.tsx` is
    // written against. It is not stored, and it was
    // expected to be unstorable — a window cannot be wider than the display — which turned
    // out to be wrong: `set_window_rect` grants the viewport and the snapshot comes back
    // whole. Six pictures were taken there, looked at, and deleted, because both bands at
    // 2560 are the 1440 arrangement with a wider gap. This line is what keeps that
    // decision from being undone by accident.
    expect(WIDEST_WIDTH_THE_DESIGN_PASS_NAMES).toBe(2560);
    expect(BASELINE_WIDTHS.map((width) => width.cssWidth)).not.toContain(
      WIDEST_WIDTH_THE_DESIGN_PASS_NAMES,
    );
  });
});

describe("A frame taken at a width no picture is stored at", () => {
  /** The conditions of a window that was told 2560 and given what the display had. */
  const AT_A_WIDTH_NOBODY_ASKED_FOR: CaptureConditions = { ...CONDITIONS, cssWidth: 1728 };

  it("is_refused_rather_than_compared_against_a_picture_of_another_arrangement", () => {
    const { baselineRoot, artefactRoot } = tempRoots("stray-width");
    const frame = solid(24, 16, SURFACE);

    const verdict = verifyAgainstBaseline(
      request({
        name: "sidebar",
        image: frame,
        conditions: AT_A_WIDTH_NOBODY_ASKED_FOR,
        baselineRoot,
        artefactRoot,
      }),
    );

    expect(verdict.outcome).toBe("refused");
    // It names the width it got and the widths it stores, because the two together are
    // the diagnosis: a window that did not become the size it was told to.
    expect(verdict.message).toContain("1728 CSS pixels is not one of the widths");
    expect(verdict.message).toContain("900");
    expect(verdict.message).toContain("1440");
    // A refusal is not a comparison, so nothing is written and no count is reported.
    expect(verdict.message).not.toContain("pixels differ");
    expect(verdict.artefacts).toEqual([]);
    expect(fs.existsSync(artefactRoot)).toBe(false);
  });

  it("is_refused_even_by_the_rewrite_that_would_otherwise_store_it", () => {
    // The half that matters most. A comparison at a stray width is a red run somebody
    // reads; a *rewrite* at one writes `sidebar@1728.png` into the repository, where the
    // filename is the only thing a later reader has to tell them which arrangement it is
    // a picture of — and every other machine would then refuse it for the width.
    const { baselineRoot, artefactRoot } = tempRoots("stray-width-rewrite");
    const verdict = verifyAgainstBaseline(
      request({
        name: "sidebar",
        image: solid(24, 16, SURFACE),
        conditions: AT_A_WIDTH_NOBODY_ASKED_FOR,
        baselineRoot,
        artefactRoot,
        rewrite: true,
      }),
    );

    expect(verdict.outcome).toBe("refused");
    expect(verdict.artefacts).toEqual([]);
    expect(
      fs.existsSync(baselineFiles("dark", "sidebar", 1728, baselineRoot).png),
    ).toBe(false);
    expect(fs.existsSync(baselineRoot)).toBe(false);
  });

  it("compares_normally_at_each_width_the_suite_does_store", () => {
    // The other side of the guard, so it cannot pass by refusing everything. Both stored
    // widths go through the ordinary path against a picture committed at that width.
    for (const width of BASELINE_WIDTHS) {
      const { baselineRoot, artefactRoot } = tempRoots(`width-${width.cssWidth}`);
      const conditions: CaptureConditions = { ...CONDITIONS, cssWidth: width.cssWidth };
      const frame = solid(24, 16, SURFACE);
      commitBaseline(baselineRoot, "sidebar", frame, { conditions, crop: CROP });

      const verdict = verifyAgainstBaseline(
        request({ name: "sidebar", image: frame, conditions, baselineRoot, artefactRoot }),
      );
      expect(`${width.cssWidth}: ${verdict.outcome}`).toBe(`${width.cssWidth}: matched`);
    }
  });
});

describe("A viewport the window did not become", () => {
  /** A 2x display roughly the size of the one this suite was built on. */
  const DISPLAY: Display = {
    width: 1728,
    height: 1117,
    availWidth: 1728,
    availHeight: 1079,
    devicePixelRatio: 2,
  };

  function viewport(cssWidth: number, cssHeight: number): Viewport {
    return { cssWidth, cssHeight, devicePixelRatio: 2 };
  }

  it("says_nothing_when_the_window_became_the_size_it_was_told_to", () => {
    expect(
      whyTheWindowIsNotThatSize(
        { cssWidth: 1440, cssHeight: 900 },
        viewport(1440, 900),
        DISPLAY,
        2,
      ),
    ).toBeNull();
  });

  it("names_the_width_asked_for_the_width_that_arrived_and_the_display_that_refused_it", () => {
    const why = whyTheWindowIsNotThatSize(
      { cssWidth: WIDEST_WIDTH_THE_DESIGN_PASS_NAMES, cssHeight: BASELINE_CSS_HEIGHT },
      viewport(1728, 900),
      DISPLAY,
      2,
    )!;

    // All three numbers, because the message is the only record of this attempt that
    // survives the run: without the width that arrived it reads as a harness fault, and
    // without the display it is a number nobody on another machine can compare against.
    expect(why).toContain("asked for a 2560x900 CSS-pixel viewport");
    expect(why).toContain("the page reports 1728x900");
    expect(why).toContain("this display is 1728x1117 CSS pixels");
    expect(why).toContain("1728x1079 once the menu bar and the Dock are out");
    // And the physical size the request became, which is what a window manager was
    // actually asked for.
    expect(why).toContain("needs a 5120x1800 window");
  });

  it("still_names_the_ratio_when_the_page_came_back_at_a_fraction_of_the_request", () => {
    // The other failure this function is the message for, and the one that produced a
    // 720-wide baseline under a name saying 1440 before `setCssWidth` multiplied: a
    // physical-pixel window API given CSS pixels.
    const why = whyTheWindowIsNotThatSize(
      { cssWidth: 1440, cssHeight: 900 },
      viewport(720, 450),
      DISPLAY,
      2,
    )!;
    expect(why).toContain("asked for a 1440x900 CSS-pixel viewport");
    expect(why).toContain("the page reports 720x450");
    expect(why).toContain("A page that came back at 1/2 of what was asked for");
  });

  it("is_described_with_the_display_whether_the_size_was_granted_or_refused", () => {
    // The granted sentence carries the display too. A log line that only says where it
    // is when something went wrong cannot be compared across two machines, which is the
    // comparison this record exists for.
    const granted = describeWidthAttempt({
      asked: { cssWidth: 1440, cssHeight: 900 },
      achieved: viewport(1440, 900),
      display: DISPLAY,
      ratioBefore: 2,
      refusal: null,
    });
    expect(granted).toContain("1440x900 was granted");
    expect(granted).toContain("on a 1728x1117 CSS-pixel display");

    const refused = describeWidthAttempt({
      asked: { cssWidth: 2560, cssHeight: 900 },
      achieved: viewport(1728, 900),
      display: DISPLAY,
      ratioBefore: 2,
      refusal: whyTheWindowIsNotThatSize(
        { cssWidth: 2560, cssHeight: 900 },
        viewport(1728, 900),
        DISPLAY,
        2,
      ),
    });
    expect(refused).toContain("2560x900 was refused");
    expect(refused).toContain("the viewport is 1728x900");
    expect(refused).toContain("on a 1728x1117 CSS-pixel display");
  });
});

describe("Where a baseline is filed", () => {
  it("carries_the_theme_and_the_css_width_so_two_of_them_cannot_collide", () => {
    const dark = baselineFiles("dark", "sidebar", 1440, "/tmp/roots");
    const light = baselineFiles("light", "sidebar", 1440, "/tmp/roots");
    const narrow = baselineFiles("dark", "sidebar", 720, "/tmp/roots");

    expect(dark.png).toBe("/tmp/roots/dark/sidebar@1440.png");
    expect(dark.json).toBe("/tmp/roots/dark/sidebar@1440.json");
    // Three different pictures of one surface, and the filename is what keeps them
    // apart: theme and width are both conditions, and a suite that filed them together
    // would compare a light window against a dark one and call it a regression.
    expect(new Set([dark.png, light.png, narrow.png]).size).toBe(3);
  });
});

describe("The surfaces the pictures are taken on", () => {
  it("still_name_actions_the_keymap_defines", () => {
    // The claim derivation cannot make for itself, and the reason `agents.test.ts` has
    // one of these: `surfaceRoute` throws on an id that was renamed away, correctly, but
    // it throws inside a desktop run that has already built the UI, built the binary and
    // opened a window. This is the same question asked in milliseconds.
    for (const action of SURFACES_THE_PICTURES_ARE_TAKEN_ON) {
      expect(
        DEFAULT_BINDINGS.some((b) => b.id === action),
        `\`${action}\` is pressed by tests/e2e/visual.e2e.ts and is not in DEFAULT_BINDINGS`,
      ).toBe(true);
    }
  });

  it("resolve_to_a_rail_name_and_a_chord_that_can_be_pressed", () => {
    for (const action of SURFACES_THE_PICTURES_ARE_TAKEN_ON) {
      const route = surfaceRoute(action);
      // The name the rail draws rather than the keymap's own row. `goToSurface` matches
      // an item's `aria-label` with `startsWith`, so a label still carrying " surface"
      // would match nothing and wait its whole timeout out.
      expect(route.label.length, `${action} produced no label`).toBeGreaterThan(0);
      expect(route.label.endsWith(" surface")).toBe(false);
      // At least the key itself. A modifier-only chord cannot fire and `parseChord`
      // refuses one, so this stands for that refusal having held as well.
      expect(route.chord.length, `${action} produced no keys`).toBeGreaterThan(0);
    }
  });

  it("say_which_binding_they_mean_when_the_action_is_gone", () => {
    // The message a red run prints. It names the id, so a reader greps the keymap for it
    // rather than counting surfaces in a screenshot.
    expect(() => surfaceRoute("surface.nothing.is.bound.to.this")).toThrow(
      /is not in DEFAULT_BINDINGS/,
    );
  });
});

describe("clearRendererState", () => {
  it("names_all_four_keys_ui_src_lib_renderer_ts_writes", () => {
    // `clearRendererState` never runs here: there is no `browser` in this suite, and
    // calling it would throw before the assertion below ever ran. What is checked
    // instead is the same thing a red run of the real thing would depend on, the source
    // text `browser.execute` sends into the page, which for an inline function is the
    // function's own `toString()`. A key dropped from the body would not fail loudly in
    // the harness either: the marker it stopped clearing would simply survive a stop and
    // reappear on the next launch, which is the finding this helper exists to fix.
    const script = clearRendererState.toString();
    for (const key of [
      "tervin.renderer.force",
      "tervin.renderer.fellBack",
      "tervin.renderer.fellBackFrom",
      "tervin.renderer.attempt",
    ]) {
      expect(script, `clearRendererState should remove ${key}`).toContain(key);
    }
  });
});
