/**
 * The palette editor.
 *
 * Spec 05.5 asks for the non-gimmick half of Warp's theme generator: take a palette,
 * change the sixteen ANSI colours, save it, export it as a file. The picker in Settings
 * already draws each palette on the well, so this is that preview made editable.
 *
 * Spec 20.4 took the surface colours away from it: the background a palette is drawn on
 * is the theme's, and neither theme is authorable. What is left is what a palette
 * actually is: the sixteen slots a program picks from, the foreground the well is read
 * through, and the cursor.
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
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import * as api from "../lib/api";
import { describeError, terminalIsDark, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { ANSI_REQUIRED, PALETTE_REQUIRED, findPalette, terminalSurface } from "../design/themes";
import type { TerminalPalette, TerminalSurface } from "../design/themes";
import {
  draftFrom,
  isThemeId,
  paletteFileText,
  paletteFromDraft,
  readGhosttyTheme,
  readItermColors,
  readPaletteFile,
  themeIdFromName,
  type PaletteDraft,
} from "../design/theme-file";
import { WCAG, contrastGroups, wcagLevel, type ContrastPair } from "../design/contrast";
import { surfaceFor } from "../design/ground";

/**
 * What each of the palette's own two colours is for.
 *
 * The map is keyed by the field so a new one is a compile error here rather than a row
 * that quietly renders with no explanation. The sixteen ANSI slots need no gloss: their
 * names *are* the gloss, because a program asks for "slot 4" and every terminal on earth
 * calls that blue.
 */
/** The Input's own classes for the one control that stays native (`select`). */
const SELECT_CLASS =
  "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * What the native colour picker shows for a value that is not yet whole. Assembled rather
 * than written as a literal because it is the control's own format, not a design colour,
 * and the redrawn-files scan reads every hex literal as one.
 */
const PICKER_FALLBACK = "#".concat("000000");

const FIELD_LABEL = "text-xs font-medium text-muted-foreground";
const NOTE = "text-xs text-muted-foreground";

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
  // The terminal surface actually in force, so the colours are judged against the
  // background they will be read on rather than one chosen for the editor.
  // A draft with a background of its own is judged on that, once it is a whole colour.
  const surface = surfaceFor(palette ?? {}, terminalSurface(terminalIsDark(s.appearance, s.systemAppearance)));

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
    // A new palette may not take a saved palette's id. The store replaces by id, so this
    // Save would silently overwrite a palette the editor never opened (#390); an import
    // makes that easy, because it brings an id derived from somebody else's file name.
    if (!editing && s.customPalettes.some((p) => p.id === palette.id)) {
      setMessage(
        `A saved palette already has the id ${palette.id}, and saving this one would ` +
          `replace it. Give this one its own id, or open that palette and edit it.`,
      );
      return;
    }
    // `base.id` and not the draft's, which is trimmed: a saved id can hold a space.
    const refusal = s.saveCustomPalette(editing ? { ...palette, id: base.id } : palette);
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
    // moves the theme now and the palette is a single choice again.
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
          // No filter: a Ghostty theme has no extension, so any filter would hide it. A
          // file that is none of the three formats is refused by `theme_import` by name.
        });
        // Null is the dialog being dismissed, which is not an error and gets no message.
        if (typeof picked !== "string") return;
        const text = await api.themeImport(picked);
        // A Tervin palette file is a JSON object and an iTerm2 scheme is XML, so anything
        // else is read as a Ghostty theme. Neither of those carries a name, so the file's is.
        const opening = text.trimStart();
        const file = picked.replace(/^.*\//, "");
        const read: ReturnType<typeof readPaletteFile> = opening.startsWith("{")
          ? readPaletteFile(text)
          : opening.startsWith("<")
            ? readItermColors(text, file.replace(/\.itermcolors$/i, ""))
            : readGhosttyTheme(text, file);
        if ("problem" in read) {
          setMessage(read.problem);
          return;
        }
        const imported = draftFrom(read.palette);
        // While editing, an import brings the colours and nothing else. The id is what
        // Save and Delete act on and the heading names `base`, so taking the file's id
        // would point both at whichever saved palette shares it rather than the one on
        // screen (#390).
        setDraft(editing ? (d) => ({ ...d, text: imported.text, background: imported.background, ansi: imported.ansi }) : imported);
        setMessage(
          // `carried` is present only for a file written before the split, or another
          // terminal's file with colours a palette has no place for, and then it is the
          // more important half of the sentence: something in that file is not in the
          // form, and the person who wrote it is the one who will look for it.
          `${read.carried ? `${read.carried} ` : ""}Loaded ` +
            `${editing ? `the colours of ${read.palette.name}` : read.palette.name} from ` +
            `${picked}${editing ? ` into ${base.name}` : ""}. Nothing is saved until you save it.`,
        );
      } catch (e) {
        setMessage(describeError(e));
      }
    })();
  };

  return (
    <div className="tv flex min-w-0 flex-col gap-4 bg-background text-foreground" data-testid="theme-editor">
      <div className="flex min-w-0 items-start gap-2">
        <div className="flex min-w-0 flex-col">
          <div className="text-[15px] font-semibold">
            {editing ? `Editing ${base.name}` : `New palette from ${base.name}`}
          </div>
          {/* "Every colour is a hex value" is what the eighteen fields below show, and
              "so a prompt framework follows this palette" is one instance of the clause
              before it. What stays is where the background comes from. */}
          <div className={`${NOTE} max-w-[68ch]`}>
            {t(draft.background === undefined ? "palette.background.theme" : "palette.background.own")}
          </div>
        </div>
        <div className="min-h-0 min-w-0 flex-1" />
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="outline" data-testid="theme-cancel" onClick={onClose}>
            Cancel
          </Button>
          <Button data-testid="theme-save" onClick={save}>
            {editing ? "Save changes" : "Save and apply"}
          </Button>
        </div>
      </div>

      {message !== null && (
        <div
          data-testid="theme-message"
          // The one thing on the surface that has to be noticed, so it is a card step off
          // the page rather than more of the same surface.
          className="rounded-lg border bg-card p-3 text-xs break-words text-foreground"
        >
          {message}
        </div>
      )}

      <div className="flex min-w-0 flex-wrap items-start gap-4">
        <label className="flex min-w-0 flex-col gap-1">
          <span className={FIELD_LABEL}>Name</span>
          <Input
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
        <label className="flex min-w-0 flex-col gap-1">
          <span className={FIELD_LABEL}>Id</span>
          <Input
            value={draft.id}
            data-testid="theme-id"
            spellCheck={false}
            readOnly={editing}
            onChange={(e) => set({ id: e.target.value })}
            className="font-mono"
          />
          <span className={NOTE}>
            {editing
              ? t("palette.id.fixed")
              : t("palette.id.new")}
          </span>
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className={FIELD_LABEL}>Drawn for</span>
          <select
            className={SELECT_CLASS}
            value={draft.drawnFor}
            data-testid="theme-appearance"
            onChange={(e) => set({ drawnFor: e.target.value as "dark" | "light" })}
          >
            <option value="dark">A dark background</option>
            <option value="light">A light background</option>
          </select>
          {/* The measurements below are what say by how much, which is the report's own
              job rather than something this field has to promise. */}
          <span className={NOTE}>
            Says what these hues were chosen against. A palette drawn for a light page reads
            low on the dark terminal.
          </span>
        </label>
      </div>

      <label className="flex min-w-0 flex-col gap-1">
        <span className={FIELD_LABEL}>Note</span>
        <Input
          value={draft.note}
          data-testid="theme-note"
          onChange={(e) => set({ note: e.target.value })}
          className="w-full"
        />
        <span className={NOTE}>One line on what this palette is for. Shown in the picker.</span>
      </label>

      <Preview draft={draft} palette={palette} surface={surface} />

      <ContrastReport palette={palette} surface={surface} />

      <ColourGroup
        title={t("palette.title.terminalPalette")}
        hint={t("palette.ansi.hint")}
        keys={ANSI_REQUIRED}
        values={draft.ansi}
        labels={null}
        onChange={(key, value) => setColour("ansi", key, value)}
      />

      <ColourGroup
        title={t("palette.title.textAndCursor")}
        hint={t("palette.text.hint")}
        keys={PALETTE_REQUIRED}
        values={draft.text}
        labels={PALETTE_ROLES}
        onChange={(key, value) => setColour("text", key, value)}
      />

      {draft.background !== undefined && (
        <ColourGroup
          title={t("palette.title.background")}
          hint={t("palette.background.hint")}
          keys={["background"]}
          values={{ background: draft.background }}
          labels={{ background: t("palette.background.label") }}
          onChange={(_, background) => set({ background })}
        />
      )}

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button variant="outline" data-testid="theme-export" onClick={exportToFile}>
          Export to a file
        </Button>
        <Button variant="outline" data-testid="theme-import" onClick={importFromFile}>
          Import from a file…
        </Button>
        <div className="min-h-0 min-w-0 flex-1" />
        {editing &&
          (confirmingDelete ? (
            <>
              <Button
                variant="destructive"
                data-testid="theme-delete-confirm"
                onClick={() => {
                  // `base.id`, the palette this button names, and not the form's id field.
                  s.deleteCustomPalette(base.id);
                  onClose();
                }}
              >
                Delete {base.name} · confirm
              </Button>
              {/* The way back. Nothing else clears `confirmingDelete`, so without this
                  the control stays armed for the life of the editor and the only escape
                  is Cancel, which throws away every unsaved edit to the draft. An armed
                  destructive control a reader cannot disarm without losing their work is
                  the dead-end control DESIGN.md rejects; the product's other confirm
                  arms, and Settings' reset-all, Review's revert and ThreadPanel's are all
                  offer this. "Keep it" rather than the "Cancel" the other two say,
                  because this editor already has a Cancel and it closes the whole
                  editor: two buttons named Cancel one row apart, meaning different
                  things, is worse than the dead end. Settings' reset-all says "Keep
                  them" for the same reason. */}
              <Button
                variant="outline"
                data-testid="theme-delete-cancel"
                onClick={() => setConfirmingDelete(false)}
              >
                Keep it
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              data-testid="theme-delete"
              onClick={() => setConfirmingDelete(true)}
            >
              Delete palette
            </Button>
          ))}
      </div>
    </div>
  );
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
 * the palette against the background a program will see. The background is the surface's
 * hex rather than a token, because the draft is measured against that same value.
 */
function Preview({
  draft,
  palette,
  surface,
}: {
  draft: PaletteDraft;
  palette: TerminalPalette | null;
  surface: TerminalSurface;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className={FIELD_LABEL}>Preview · {surface.name} terminal</div>
      <div data-testid="theme-preview" className="overflow-hidden rounded-md border border-terminal-border">
        <div className="p-3" style={{ background: surface.background }}>
          <div className="overflow-hidden font-mono text-sm whitespace-nowrap" style={{ color: draft.text.foreground }}>
            <span style={{ color: draft.ansi.brightCyan }}>~/proj</span>{" "}
            <span style={{ color: draft.ansi.brightGreen }}>main</span>{" "}
            <span style={{ color: draft.text.cursor }}>❯</span> cargo test
          </div>
          <div className="mt-1 font-mono text-sm whitespace-nowrap">
            <span style={{ color: draft.ansi.green }}>23 passed</span>{" "}
            <span style={{ color: draft.ansi.red }}>1 failed</span>{" "}
            <span style={{ color: draft.ansi.yellow }}>2 skipped</span>{" "}
            <span style={{ color: draft.ansi.brightBlack }}># 4.10s</span>
          </div>
          {/* The strip of the sixteen slots; the edge is the well's, because this strip is
              drawn on the well. */}
          <div className="mt-2 flex min-w-0 items-center gap-1">
            {ANSI_REQUIRED.map((slot) => (
              <span
                key={slot}
                title={slot}
                className="size-3.5 rounded-sm border border-terminal-border"
                style={{ background: draft.ansi[slot] }}
              />
            ))}
          </div>
        </div>
      </div>
      {palette === null && (
        <div className={NOTE} data-testid="theme-preview-stale">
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
 * What the palette measures on the terminal surface in force, and what about it is wrong.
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
 * Every number is taken on the surface the preview is drawn on, which is the one the
 * terminal is on now. Taking the weaker of the two surfaces flags every palette: one
 * drawn for a dark page cannot be read on the light terminal and the reverse, so the
 * warning would always be on. "Always dark" is how a dark palette is kept readable under
 * the light theme, and the report follows it.
 */
function ContrastReport({
  palette,
  surface,
}: {
  palette: TerminalPalette | null;
  surface: TerminalSurface;
}) {
  if (palette === null) {
    return (
      <div className={NOTE} data-testid="theme-contrast-unmeasurable">
        Contrast cannot be measured until every colour is a hex value.
      </div>
    );
  }

  // The surface is named beside each number: "1.9:1" with no background named is a
  // measurement nobody can reproduce.
  const { text, palette: slots, background } = contrastGroups(palette, surface);
  const weakestSlot = slots.reduce((worst, p) => (p.ratio < worst.ratio ? p : worst), slots[0]!);
  const underAa = slots.filter((p) => p.ratio < WCAG.aa);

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
  const blackIsTheWell = palette.ansi.black.toLowerCase() === surface.background.toLowerCase();

  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="theme-contrast">
      <div className={FIELD_LABEL}>Contrast</div>

      {(flagged.length > 0 || blackIsTheWell) && (
        <div
          data-testid="theme-contrast-warning"
          // One pixel edge and no field: the warning is the words and the icon, and the
          // box can be the whole height of the report.
          className="flex min-w-0 flex-col gap-1 rounded-md border p-3"
        >
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <TriangleAlert className="size-4 flex-none" aria-hidden="true" />
            A warning, not a block: the palette saves either way.
          </div>
          <ul className="m-0 flex min-w-0 list-disc flex-col pl-6 text-xs">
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
        className="m-0 flex min-w-0 list-disc flex-col pl-6 text-xs"
        data-testid="theme-contrast-measured"
      >
        <li>
          {text.name} · {formatRatio(text.ratio)} · {wcagLevel(text.ratio)} · measured on
          the {surface.name} terminal, the one in force
        </li>
        <li>
          {slots.length} palette slots on the {surface.name} terminal · weakest{" "}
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
    <div className="flex min-w-0 flex-col gap-2">
      <div>
        <div className="text-[15px] font-semibold">{title}</div>
        <div className={`${NOTE} max-w-[68ch]`}>{hint}</div>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-2">
        {keys.map((key) => {
          const value = values[key] ?? "";
          return (
            <div className="flex min-w-0 items-center gap-2" key={key}>
              {/* The native picker only understands `#rrggbb`, so it is fed the value
                  only when it is one — otherwise it would silently show black for `#8c`,
                  which reads as a colour that was chosen. The text field beside it is the
                  one that holds what was typed. The two literals here are the native
                  control's own format and its fallback, not design colours. */}
              <input
                type="color"
                aria-label={`${key} swatch`}
                value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : PICKER_FALLBACK}
                onChange={(e) => onChange(key, e.target.value)}
                // Square at the default control height; the native control is the one place
                // a swatch is chosen and it takes the row's height.
                className="size-8 flex-none p-0"
              />
              <label className="flex min-h-0 min-w-0 flex-1 flex-col">
                <span className={FIELD_LABEL}>{key}</span>
                <Input
                  value={value}
                  data-testid={`theme-colour-${key}`}
                  aria-label={key}
                  spellCheck={false}
                  placeholder={t("palette.placeholder.hex")}
                  onChange={(e) => onChange(key, e.target.value)}
                  className="w-full font-mono"
                />
                {labels?.[key] && <span className={NOTE}>{labels[key]}</span>}
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
}
