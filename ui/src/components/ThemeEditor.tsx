/**
 * The palette editor.
 *
 * Spec 05.5 asks for the non-gimmick half of Warp's theme generator: take a palette,
 * change the sixteen ANSI colours, save it, export it as a file. The picker in Settings
 * already draws each palette on the well, so this is that preview made editable.
 *
 * Spec 20.4 took the chrome away from it, and the subtraction is the point rather than a
 * loss. There are exactly two chromes and neither is authorable, so a form that offered
 * fourteen surface colours would have been offering to author a third — and the well the
 * palette is drawn on is the chrome's under both. What is left is what a palette actually
 * is: the sixteen slots a program picks from, the foreground the well is read through,
 * and the cursor.
 *
 * Three decisions worth knowing before reading the code.
 *
 * **It starts from a copy of a real palette, never from nothing.** A blank form would
 * demand eighteen hex values before it could render anything at all, and the first draft
 * of a palette is almost always "this one, but the blue is darker".
 *
 * **The preview is scoped.** The draft is drawn on one panel rather than on the
 * workspace. Painting every pane on each keystroke would make the editor unreadable at
 * exactly the moment the colours are wrong, and would leave the terminal in a
 * half-finished palette if the editor were closed.
 *
 * **Contrast is reported, never enforced.** The spec is explicit — "a theme failing
 * contrast is flagged, not blocked" — and it is right: a low-contrast palette is a
 * legitimate thing to author, and a Save button that refuses to save is the silent dead
 * end DESIGN.md rejects. Every measurement is shown, every control stays live, and what
 * counts as worth flagging is argued in `ContrastReport` rather than assumed.
 */

import { useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import * as api from "../lib/api";
import { activeChromeId, describeError, useWorkspace } from "../lib/store";
import {
  ANSI_REQUIRED,
  CHROMES,
  PALETTE_REQUIRED,
  findChrome,
  findPalette,
} from "../design/themes";
import type { ChromeTheme, TerminalPalette } from "../design/themes";
import {
  draftFrom,
  isThemeId,
  paletteFileText,
  paletteFromDraft,
  paletteFromImportedPalette,
  readPaletteFile,
  themeIdFromName,
  type PaletteDraft,
} from "../design/theme-file";
import { ansiFromImage } from "../design/theme-image";
import { WCAG, contrastGroups, wcagLevel, type ContrastPair } from "../design/contrast";

/**
 * What each of the palette's own two colours is for.
 *
 * The map is keyed by the field so a new one is a compile error here rather than a row
 * that quietly renders with no explanation. The sixteen ANSI slots need no gloss: their
 * names *are* the gloss, because a program asks for "slot 4" and every terminal on earth
 * calls that blue.
 */
const PALETTE_ROLES: Record<string, string> = {
  foreground: "Default text in the well",
  cursor: "Cursor",
};

export interface PaletteEditorProps {
  /** The palette the draft is copied from. */
  base: TerminalPalette;
  /**
   * True when `base` is a palette the user already saved, which fixes its id and offers
   * to delete it. A new palette is a copy of whatever was applied, under a new id.
   */
  editing: boolean;
  onClose: () => void;
}

export function PaletteEditor({ base, editing, onClose }: PaletteEditorProps) {
  const s = useWorkspace();
  const [draft, setDraft] = useState<PaletteDraft>(() =>
    editing
      ? draftFrom(base)
      : draftFrom(base, suggestId(base, s.customPalettes), `${base.name} copy`),
  );
  /** The one message line: what was refused, what was carried forward, or where a file went. */
  const [message, setMessage] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const built = useMemo(() => paletteFromDraft(draft), [draft]);
  const palette = "palette" in built ? built.palette : null;
  // The chrome the workspace is actually in. The preview needs a well and there are only
  // two; showing the one on screen means the colours are judged against the background
  // they will be read on rather than against a background chosen for the editor.
  const chrome = findChrome(activeChromeId(s.appearance, s.systemAppearance));

  const set = (patch: Partial<PaletteDraft>) => {
    setMessage(null);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const setColour = (group: "text" | "ansi", key: string, value: string) => {
    setMessage(null);
    setDraft((d) => ({ ...d, [group]: { ...d[group], [key]: value } }));
  };

  const save = () => {
    if (!palette) {
      setMessage("problem" in built ? built.problem : "This is not a palette yet.");
      return;
    }
    const refusal = s.saveCustomPalette(palette);
    if (refusal !== null) {
      setMessage(refusal);
      return;
    }
    // A new palette is applied, which is what the button says. An edit is not: that
    // palette is already wherever the user put it, and moving it would be a second
    // change nobody asked for. Nothing here forces a repaint either — the registry write
    // above is what every open pane resolves its palette through, so an edit to the one
    // on screen shows the moment it is saved.
    //
    // One field, and only since 20.4. Applying used to have to choose between three,
    // because with sync on the palette in force was half of a light/dark pair; sync
    // moves the chrome now and the palette is a single choice again.
    if (!editing) s.setAppearance({ themeId: palette.id });
    onClose();
  };

  const exportToFile = () => {
    if (!palette) {
      setMessage("problem" in built ? built.problem : "This is not a palette yet.");
      return;
    }
    void api
      .themeExport(paletteFileText(palette))
      // The path the host resolved, not one composed here: the config directory differs
      // by platform, and a path in a sentence is a path that is wrong somewhere.
      .then((path) => setMessage(`Written to ${path}`))
      .catch((e) => setMessage(describeError(e)));
  };

  const importFromFile = () => {
    void (async () => {
      try {
        const picked = await open({
          multiple: false,
          directory: false,
          // Two formats through one button, told apart by extension below: Tervin's
          // own JSON export, and a profile exported from Terminal.app — which is the
          // route the palette survey's Terminal.app row points at, so it has to exist.
          filters: [{ name: "Theme", extensions: ["json", "terminal"] }],
        });
        // Null is the dialog being dismissed, which is not an error and gets no message.
        if (typeof picked !== "string") return;
        if (picked.toLowerCase().endsWith(".terminal")) {
          await importTerminalFile(picked);
          return;
        }
        const read = readPaletteFile(await api.themeImport(picked));
        if ("problem" in read) {
          setMessage(read.problem);
          return;
        }
        setDraft(draftFrom(read.palette));
        setMessage(
          // `carried` is present only for a file written before the split, and then it
          // is the more important half of the sentence: something in that file is not
          // in the form, and the person who wrote it is the one who will look for it.
          `${read.carried ? `${read.carried} ` : ""}Loaded ${read.palette.name} from ` +
            `${picked}. Nothing is saved until you save it.`,
        );
      } catch (e) {
        setMessage(describeError(e));
      }
    })();
  };

  const importTerminalFile = async (picked: string) => {
    const read = await api.themeImportTerminal(picked);
    if (read.outcome.state === "refused") {
      // An answer, not an error: "this palette is in Generic RGB" is something the
      // user acts on, and it arrives in the same message line every import speaks in.
      setMessage(read.outcome.reason);
      return;
    }
    // The same seam the onboarding survey imports through, so the two routes cannot
    // read the same sixteen colours into different palettes. Only the sixteen come
    // across; the foreground and cursor stay the draft's, and the built palette's own
    // note says so.
    const built = paletteFromImportedPalette(
      {
        source: read.display_name,
        path: read.path,
        profile: read.profile,
        colors: read.outcome.colors,
      },
      base,
    );
    if ("problem" in built) {
      setMessage(built.problem);
      return;
    }
    setDraft(draftFrom(built.palette));
    const notes = read.outcome.notes?.length ? `${read.outcome.notes.join(" ")} ` : "";
    setMessage(
      `${notes}Loaded the sixteen ANSI colours from ${picked}. Nothing is saved until ` +
        `you save it.`,
    );
  };

  const generateFromImage = () => {
    void (async () => {
      try {
        const picked = await open({
          multiple: false,
          directory: false,
          filters: [{ name: "Image", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp"] }],
        });
        if (typeof picked !== "string") return;
        const image = await api.themeImage(picked);
        // Decoded here because only the webview has an image decoder; the host handed
        // over bytes it size-capped and never parsed. The canvas is scaled down first —
        // the generator samples hues, and 12 million pixels say nothing 65 thousand do
        // not.
        const ansi = ansiFromImage(await decodeOnCanvas(`data:${image.mime};base64,${image.base64}`));
        setMessage(null);
        setDraft((d) => ({ ...d, ansi: { ...ansi } }));
        setMessage(
          `Sixteen colours generated from ${picked} — the image's own hues where it ` +
            `has them, raised only as far as legibility on the well requires. The ` +
            `foreground and cursor are unchanged. Nothing is saved until you save it.`,
        );
      } catch (e) {
        setMessage(describeError(e));
      }
    })();
  };

  return (
    <div className="col" data-testid="theme-editor" style={{ gap: "var(--sp-5)" }}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="col" style={{ gap: "var(--sp-0)" }}>
          <div className="title">
            {editing ? `Editing ${base.name}` : `New palette from ${base.name}`}
          </div>
          {/* "Every colour is a hex value" is what the eighteen fields below show, and
              "so a prompt framework follows this palette" is one instance of the clause
              before it. The boundary is the half that stays: a palette does not reach the
              background, and both chromes put the same dark well under it. */}
          <div className="meta" style={{ maxWidth: "68ch" }}>
            These are what programs draw themselves with. The background behind them is the
            chrome's, and a palette cannot change it.
          </div>
        </div>
        <div className="grow" />
        <div className="row" style={{ gap: "var(--sp-2)" }}>
          <button className="btn" data-testid="theme-cancel" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" data-testid="theme-save" onClick={save}>
            {editing ? "Save changes" : "Save and apply"}
          </button>
        </div>
      </div>

      {message !== null && (
        <div
          data-testid="theme-message"
          className="meta"
          // An inner card inside the Settings dialog, so `--radius-md` and not the
          // control rung it was written at. The fill stays `--tervin-raised`: this is
          // the one thing on the surface that has to be noticed, and Paper Chrome's
          // `panel2` is a step off the card under both chromes — darker under Paper,
          // lighter under Graphite — which is the only fill in the token set that reads
          // as *a different surface* rather than as more of the same one.
          style={{
            padding: "var(--sp-3)",
            border: "1px solid var(--tervin-line)",
            borderRadius: "var(--radius-md)",
            background: "var(--tervin-raised)",
            color: "var(--tervin-ink)",
            wordBreak: "break-word",
          }}
        >
          {message}
        </div>
      )}

      <div className="row" style={{ gap: "var(--sp-5)", alignItems: "flex-start", flexWrap: "wrap" }}>
        <label className="col" style={{ gap: "var(--sp-1)" }}>
          <span className="label">Name</span>
          <input
            value={draft.name}
            data-testid="theme-name"
            spellCheck={false}
            onChange={(e) => {
              const name = e.target.value;
              // The id follows the name only while it is still the suggestion, and only
              // for a palette that has never been saved. Once either is true, typing in
              // the name field must not rename the file the palette was exported to.
              const following = !editing && draft.id === themeIdFromName(draft.name);
              set(following ? { name, id: themeIdFromName(name) } : { name });
            }}
          />
        </label>
        <label className="col" style={{ gap: "var(--sp-1)" }}>
          <span className="label">Id</span>
          <input
            value={draft.id}
            data-testid="theme-id"
            spellCheck={false}
            readOnly={editing}
            onChange={(e) => set({ id: e.target.value })}
            style={{ fontFamily: "var(--font-mono)" }}
          />
          <span className="meta">
            {editing
              ? "Fixed: it is the file name and what the workspace stores."
              : "The file name an export writes, and what the workspace stores."}
          </span>
        </label>
        <label className="col" style={{ gap: "var(--sp-1)" }}>
          <span className="label">Drawn for</span>
          <select
            value={draft.drawnFor}
            data-testid="theme-appearance"
            onChange={(e) => set({ drawnFor: e.target.value as "dark" | "light" })}
          >
            <option value="dark">A dark background</option>
            <option value="light">A light background</option>
          </select>
          {/* The measurements below are what say by how much, which is the report's own
              job rather than something this field has to promise. */}
          <span className="meta">
            Says what these hues were chosen against. The well is dark under both chromes,
            so a palette drawn for a light page reads low here.
          </span>
        </label>
      </div>

      <label className="col" style={{ gap: "var(--sp-1)" }}>
        <span className="label">Note</span>
        <input
          value={draft.note}
          data-testid="theme-note"
          onChange={(e) => set({ note: e.target.value })}
          style={{ width: "100%" }}
        />
        <span className="meta">One line on what this palette is for. Shown in the picker.</span>
      </label>

      <Preview draft={draft} palette={palette} chrome={chrome} />

      <ContrastReport palette={palette} />

      <ColourGroup
        title="Terminal palette"
        hint="Programs pick a slot, not a colour, so these sixteen decide what ls, git and a prompt framework look like."
        keys={ANSI_REQUIRED}
        values={draft.ansi}
        labels={null}
        onChange={(key, value) => setColour("ansi", key, value)}
      />

      <ColourGroup
        title="Text and cursor"
        hint="What the well is read through when a program names no colour at all."
        keys={PALETTE_REQUIRED}
        values={draft.text}
        labels={PALETTE_ROLES}
        onChange={(key, value) => setColour("text", key, value)}
      />

      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <button className="btn" data-testid="theme-export" onClick={exportToFile}>
          Export to a file
        </button>
        <button className="btn" data-testid="theme-import" onClick={importFromFile}>
          Import from a file…
        </button>
        <button className="btn" data-testid="theme-generate" onClick={generateFromImage}>
          Generate from an image…
        </button>
        <div className="grow" />
        {editing &&
          (confirmingDelete ? (
            <>
              <button
                className="btn btn-danger"
                data-testid="theme-delete-confirm"
                onClick={() => {
                  s.deleteCustomPalette(draft.id);
                  onClose();
                }}
              >
                Delete {base.name} · confirm
              </button>
              {/* The way back. Nothing else clears `confirmingDelete`, so without this
                  the control stays armed for the life of the editor and the only escape
                  is Cancel, which throws away every unsaved edit to the draft. An armed
                  destructive control a reader cannot disarm without losing their work is
                  the dead-end control DESIGN.md rejects; the product's other confirm
                  arms — Settings' reset-all, ReviewPanel's revert, ThreadPanel's — all
                  offer this. "Keep it" rather than the "Cancel" the other two say,
                  because this editor already has a Cancel and it closes the whole
                  editor: two buttons named Cancel one row apart, meaning different
                  things, is worse than the dead end. Settings' reset-all says "Keep
                  them" for the same reason. */}
              <button
                className="btn"
                data-testid="theme-delete-cancel"
                onClick={() => setConfirmingDelete(false)}
              >
                Keep it
              </button>
            </>
          ) : (
            <button
              className="btn"
              data-testid="theme-delete"
              onClick={() => setConfirmingDelete(true)}
            >
              Delete palette
            </button>
          ))}
      </div>
    </div>
  );
}

/**
 * The most pixels the palette generator reads from an image.
 *
 * 256 on the long edge, because the generator averages hues over bands of the wheel
 * and a thumbnail carries the same averages a 48-megapixel original does — while
 * `getImageData` on the original would hold ~48 MB of RGBA in the webview for a
 * one-off read.
 */
const GENERATOR_EDGE = 256;

/**
 * Decode an image on a canvas, scaled down, into the pixels the generator reads.
 *
 * A canvas because it is the only image decoder on this side of the boundary — the
 * host handed over bytes it size-capped and never parsed — and jsdom has none at all,
 * which is why the generator itself takes pixels rather than a URL and is tested
 * against a real decoded PNG in `design/theme-image.test.ts`.
 */
async function decodeOnCanvas(url: string): Promise<{
  width: number;
  height: number;
  data: Uint8ClampedArray;
}> {
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("The file could not be decoded as an image."));
    image.src = url;
  });
  const scale = Math.min(1, GENERATOR_EDGE / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The canvas could not be created, so nothing was generated.");
  context.drawImage(image, 0, 0, width, height);
  return { width, height, data: context.getImageData(0, 0, width, height).data };
}

/**
 * An id for a copy that nothing else is using.
 *
 * `-copy`, then `-copy-2`, because the registry refuses a duplicate id and refusing on
 * Save something the editor could have avoided at Open is a worse first minute.
 */
function suggestId(base: TerminalPalette, existing: readonly TerminalPalette[]): string {
  const taken = (id: string) =>
    existing.some((p) => p.id === id) || findPalette(id).id === id;
  const stem = themeIdFromName(base.name) || "palette";
  let candidate = `${stem}-copy`;
  for (let n = 2; taken(candidate) && n < 100; n += 1) candidate = `${stem}-copy-${n}`;
  return isThemeId(candidate) ? candidate : "palette-copy";
}

/**
 * The draft rendered on the well it will actually be drawn on.
 *
 * A miniature of the real thing rather than a row of swatches: the terminal line proves
 * the palette against the background a program will see. The background is the chrome's
 * and comes from the chrome object rather than from a token, because this element is not
 * the workspace and must show the well even while sitting inside a light panel.
 */
function Preview({
  draft,
  palette,
  chrome,
}: {
  draft: PaletteDraft;
  palette: TerminalPalette | null;
  chrome: ChromeTheme;
}) {
  return (
    <div className="col" style={{ gap: "var(--sp-2)" }}>
      <div className="label">Preview · {chrome.name}</div>
      <div
        data-testid="theme-preview"
        style={{
          border: "1px solid var(--tervin-well-line)",
          borderRadius: "var(--radius-md)",
          overflow: "hidden",
        }}
      >
        <div style={{ background: chrome.tokens.well, padding: "var(--sp-4)" }}>
          <div
            className="mono"
            style={{
              color: draft.text.foreground,
              fontSize: "var(--text-secondary)",
              whiteSpace: "nowrap",
              overflow: "hidden",
            }}
          >
            <span style={{ color: draft.ansi.brightCyan }}>~/proj</span>{" "}
            <span style={{ color: draft.ansi.brightGreen }}>main</span>{" "}
            <span style={{ color: draft.text.cursor }}>❯</span> cargo test
          </div>
          <div
            className="mono"
            style={{ fontSize: "var(--text-secondary)", marginTop: "var(--sp-1)", whiteSpace: "nowrap" }}
          >
            <span style={{ color: draft.ansi.green }}>23 passed</span>{" "}
            <span style={{ color: draft.ansi.red }}>1 failed</span>{" "}
            <span style={{ color: draft.ansi.yellow }}>2 skipped</span>{" "}
            <span style={{ color: draft.ansi.brightBlack }}># 4.10s</span>
          </div>
          {/* `.ansi-swatch` owns the size, the corner and the edge, so the picker's
              strip in Settings and this one cannot come to differ again — they had, at
              10 and 14 square with only one of the two carrying a border. The edge is
              the well's, because this strip is drawn on the well. */}
          <div className="row" style={{ gap: "var(--sp-1)", marginTop: "var(--sp-3)" }}>
            {ANSI_REQUIRED.map((slot) => (
              <span
                key={slot}
                title={slot}
                className="ansi-swatch"
                style={{ background: draft.ansi[slot] }}
              />
            ))}
          </div>
        </div>
      </div>
      {palette === null && (
        <div className="meta" data-testid="theme-preview-stale">
          One colour is not a hex value yet, so this is the last whole palette.
        </div>
      )}
    </div>
  );
}

/** A measured ratio, printed the way a contrast checker prints one. */
function formatRatio(ratio: number): string {
  return `${ratio.toFixed(2)}:1`;
}

/**
 * What the palette measures, under both chromes, and what about it is actually wrong.
 *
 * A flag, never a gate: the spec says so, and it is right — a low-contrast palette is a
 * legitimate thing to author, and a Save that refuses would be the dead end DESIGN.md
 * rejects. What takes care is deciding *what to flag*. Ranking all seventeen pairs
 * together and warning under WCAG AA puts a warning on every one of the fifteen shipped
 * palettes, because a terminal palette's bright and dim slots sit under 4.5:1 in every
 * palette ever shipped. A warning that is always on is not a warning.
 *
 * So three things are flagged, and everything else is reported as a measurement:
 *
 * 1. The foreground under AA. That is the colour the well is read through, and there is
 *    no reading of 4.5:1 under which that is fine.
 * 2. A slot under AA *large*, which is where a program's output stops being readable
 *    rather than merely being quiet.
 * 3. `ansi black` exactly equal to the well, which makes a block filled with `setab 0`
 *    paint nothing at all.
 *
 * Every number is taken against **both** wells and the weaker is the one shown. A
 * palette is not chosen per chrome, so a measurement against the chrome that happens to
 * be on would be a number that changes when the room gets dark.
 */
function ContrastReport({ palette }: { palette: TerminalPalette | null }) {
  if (palette === null) {
    return (
      <div className="meta" data-testid="theme-contrast-unmeasurable">
        Contrast cannot be measured until every colour is a hex value.
      </div>
    );
  }

  // The chrome each number came from, kept beside the number: "1.9:1" with no well named
  // is a measurement nobody can reproduce.
  const measured = CHROMES.map((c) => ({ chrome: c, groups: contrastGroups(palette, c) }));
  const worstOf = (pick: (g: (typeof measured)[number]["groups"]) => ContrastPair) =>
    measured.reduce(
      (worst, m) => (pick(m.groups).ratio < pick(worst.groups).ratio ? m : worst),
      measured[0]!,
    );

  const textWorst = worstOf((g) => g.text);
  const text = textWorst.groups.text;
  const slotsWorst = measured.reduce((worst, m) => {
    const low = (x: typeof m) => Math.min(...x.groups.palette.map((p) => p.ratio));
    return low(m) < low(worst) ? m : worst;
  }, measured[0]!);
  const slots = slotsWorst.groups.palette;
  const weakestSlot = slots.reduce((worst, p) => (p.ratio < worst.ratio ? p : worst), slots[0]!);
  const underAa = slots.filter((p) => p.ratio < WCAG.aa);
  const background = slotsWorst.groups.background;

  // Each carries the threshold it missed rather than one sentence for both groups: a
  // slot printed beside "WCAG AA is 4.5:1" would be reporting the wrong number as the
  // reason it was flagged.
  const flagged: { pair: ContrastPair; because: string }[] = [
    ...(text.ratio < WCAG.aa
      ? [
          {
            pair: text,
            because: `what the well is read through, where WCAG AA is ${WCAG.aa}:1`,
          },
        ]
      : []),
    ...slots
      .filter((p) => p.ratio < WCAG.aaLarge)
      .map((pair) => ({
        pair,
        because: `a program's own output, unreadable under ${WCAG.aaLarge}:1`,
      })),
  ];
  const blackIsTheWell = CHROMES.some(
    (c) => palette.ansi.black.toLowerCase() === c.tokens.well.toLowerCase(),
  );

  return (
    <div className="col" style={{ gap: "var(--sp-2)" }} data-testid="theme-contrast">
      <div className="label">Contrast</div>

      {(flagged.length > 0 || blackIsTheWell) && (
        <div
          data-testid="theme-contrast-warning"
          className="col"
          // The inner-card rung, beside the message box above at the same one. The
          // border stays amber and stays one pixel: spec 20.8's rule is that a state
          // colour is an edge and never a field, and this box can be the whole height
          // of the report.
          style={{
            gap: "var(--sp-1)",
            padding: "var(--sp-3)",
            border: "1px solid var(--tervin-amber)",
            borderRadius: "var(--radius-md)",
          }}
        >
          <div style={{ fontSize: "var(--text-secondary)" }}>
            This is a warning, not a block — the palette saves either way.
          </div>
          <ul
            className="col"
            style={{ gap: "var(--sp-0)", margin: 0, paddingLeft: "var(--sp-6)", fontSize: "var(--text-meta)" }}
          >
            {flagged.map(({ pair, because }) => (
              <li key={pair.name}>
                {pair.name} · {formatRatio(pair.ratio)} · {wcagLevel(pair.ratio)} · {because}
              </li>
            ))}
            {blackIsTheWell && (
              <li>
                ansi black is exactly the well, so a program filling a block with it
                paints nothing
              </li>
            )}
          </ul>
        </div>
      )}

      {/* Always shown, whether or not anything is flagged: the numbers are the point,
          and a report that only appears when something is wrong teaches nobody what
          their palette measures. */}
      <ul
        className="col"
        data-testid="theme-contrast-measured"
        style={{ gap: "var(--sp-0)", margin: 0, paddingLeft: "var(--sp-6)", fontSize: "var(--text-meta)" }}
      >
        <li>
          {text.name} · {formatRatio(text.ratio)} · {wcagLevel(text.ratio)} · measured on
          the {textWorst.chrome.name} well, the weaker of the two
        </li>
        <li>
          {slots.length} palette slots on the {slotsWorst.chrome.name} well · weakest{" "}
          {weakestSlot.name.replace(/ on .*/, "")} at {formatRatio(weakestSlot.ratio)} ·{" "}
          {underAa.length} below WCAG AA, which is ordinary for the bright and dim slots
        </li>
        <li>
          ansi black · {formatRatio(background.ratio)} · a fill rather than a text colour,
          so it is measured and not counted above
        </li>
      </ul>
    </div>
  );
}

/** One block of colour fields: a swatch picker and the hex value, on the same value. */
function ColourGroup({
  title,
  hint,
  keys,
  values,
  labels,
  onChange,
}: {
  title: string;
  hint: string;
  keys: readonly string[];
  values: Record<string, string>;
  labels: Record<string, string> | null;
  onChange: (key: string, value: string) => void;
}) {
  return (
    <div className="col" style={{ gap: "var(--sp-2)" }}>
      <div>
        <div className="title">{title}</div>
        <div className="meta" style={{ maxWidth: "68ch", marginTop: "var(--sp-0)" }}>
          {hint}
        </div>
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(232px, 1fr))",
          gap: "var(--sp-2)",
        }}
      >
        {keys.map((key) => {
          const value = values[key] ?? "";
          return (
            <div className="row" key={key} style={{ gap: "var(--sp-2)" }}>
              {/* The native picker only understands `#rrggbb`, so it is fed the value
                  only when it is one — otherwise it would silently show black for `#8c`,
                  which reads as a colour that was chosen. The text field beside it is the
                  one that holds what was typed. The two literals here are the native
                  control's own format and its fallback, not design colours. */}
              <input
                type="color"
                aria-label={`${key} swatch`}
                value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#000000"}
                onChange={(e) => onChange(key, e.target.value)}
                // Square at the shell rung. It was 28, which was a rung until spec 20.9
                // pinned the set at 20/22/26/30 and found 28 read by one native colour
                // well and nothing else. A native control does not have to match — the
                // macOS notification deliberately does not — but this one sits in a row
                // of Tervin's own fields, so it takes Tervin's height.
                style={{ width: "var(--h-26)", height: "var(--h-26)", padding: 0, flex: "none" }}
              />
              {/* No cancelling gap here, and the word is deliberately not written as a
                  declaration: `design/geometry.test.ts` scans this file as text. `.col`
                  declares none, so a zero one cancels something that was never there —
                  this was the last of seven, handed to spec 20.10.6 by name. */}
              <label className="col grow" style={{ minWidth: 0 }}>
                <span className="label">{key}</span>
                <input
                  value={value}
                  data-testid={`theme-colour-${key}`}
                  aria-label={key}
                  spellCheck={false}
                  placeholder="#rrggbb"
                  onChange={(e) => onChange(key, e.target.value)}
                  style={{ fontFamily: "var(--font-mono)", width: "100%" }}
                />
                {labels?.[key] && <span className="meta">{labels[key]}</span>}
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
}
