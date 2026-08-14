/**
 * The theme editor.
 *
 * Spec 05.5 asks for the non-gimmick half of Warp's theme generator: take a theme,
 * change the sixteen ANSI colours and the surface tokens, save it, export it as a file.
 * The picker in Settings already draws each theme in its own colours, so this is that
 * preview made editable.
 *
 * Three decisions worth knowing before reading the code.
 *
 * **It starts from a copy of a real theme, never from nothing.** A blank form would
 * demand twenty hex values before it could render anything at all, and the first draft
 * of a theme is almost always "this one, but the background is darker".
 *
 * **The preview is scoped.** `applyTheme` takes an element, so the draft is written as
 * custom properties onto one panel rather than onto the document root. Painting the
 * whole workspace on every keystroke would make the editor unreadable at exactly the
 * moment the colours are wrong, and would leave the workspace in a half-finished theme
 * if the editor were closed.
 *
 * **Contrast is reported, never enforced.** The spec is explicit — "a theme failing
 * contrast is flagged, not blocked" — and it is right: a low-contrast theme is a
 * legitimate thing to author, and a Save button that refuses to save is the silent dead
 * end DESIGN.md rejects. Every measurement is shown, every control stays live, and what
 * counts as worth flagging is argued in `ContrastReport` rather than assumed.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import * as api from "../lib/api";
import { applyThemePatch, describeError, useWorkspace } from "../lib/store";
import {
  ANSI_REQUIRED,
  SURFACE_OPTIONAL,
  SURFACE_REQUIRED,
  applyTheme,
  findTheme,
} from "../design/themes";
import type { Theme } from "../design/themes";
import {
  draftFrom,
  isThemeId,
  readThemeFile,
  themeFileText,
  themeFromDraft,
  themeIdFromName,
  type ThemeDraft,
} from "../design/theme-file";
import { WCAG, contrastGroups, wcagLevel, type ContrastPair } from "../design/contrast";

/**
 * What each surface token is for, in the words the design system uses.
 *
 * A field called `raised` with no gloss is a colour nobody can choose deliberately. The
 * map is keyed by the token so a new one is a compile error here rather than a row that
 * quietly renders with no explanation.
 */
const SURFACE_ROLES: Record<string, string> = {
  bg: "Application background",
  panel: "Panels and the terminal surface",
  raised: "Popovers, the palette, hovered controls",
  line: "Dividers between regions",
  ink: "Primary text",
  muted: "Secondary text",
  accent: "Focus, primary action, the brand seam",
  green: "A command or test that passed",
  amber: "Warning, plan mode, pending review",
  red: "Failure, and destructive actions",
  terminalBg: "Terminal background",
  terminalFg: "Terminal foreground",
  cursor: "Cursor",
  selection: "Selection background",
  ink2: "Terminal output and secondary body text",
  dim: "Timestamps, key hints, placeholders",
  accentHi: "Accent on hover",
  overlay: "Overlay surfaces",
  hairline: "Borders inside lists",
  blockHover: "Block row hover",
};

export interface ThemeEditorProps {
  /** The theme the draft is copied from. */
  base: Theme;
  /**
   * True when `base` is a theme the user already saved, which fixes its id and offers
   * to delete it. A new theme is a copy of whatever was applied, under a new id.
   */
  editing: boolean;
  onClose: () => void;
}

export function ThemeEditor({ base, editing, onClose }: ThemeEditorProps) {
  const s = useWorkspace();
  const [draft, setDraft] = useState<ThemeDraft>(() =>
    editing
      ? draftFrom(base)
      : draftFrom(base, suggestId(base, s.customThemes), `${base.name} copy`),
  );
  /** The one message line: what was refused, or where a file went. */
  const [message, setMessage] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const previewRef = useRef<HTMLDivElement | null>(null);

  const built = useMemo(() => themeFromDraft(draft), [draft]);
  const theme = "theme" in built ? built.theme : null;

  // The preview, written onto one element rather than the document root. Re-run on the
  // built theme rather than on the draft: a keystroke that leaves a colour half-typed
  // must leave the last whole theme on screen instead of blanking the panel.
  useEffect(() => {
    const element = previewRef.current;
    if (element && theme) applyTheme(theme, element);
  }, [theme]);

  const set = (patch: Partial<ThemeDraft>) => {
    setMessage(null);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const setColour = (group: "surface" | "ansi", key: string, value: string) => {
    setMessage(null);
    setDraft((d) => ({ ...d, [group]: { ...d[group], [key]: value } }));
  };

  const save = () => {
    if (!theme) {
      setMessage("problem" in built ? built.problem : "This is not a theme yet.");
      return;
    }
    const refusal = s.saveCustomTheme(theme);
    if (refusal !== null) {
      setMessage(refusal);
      return;
    }
    // A new theme is applied, which is what the button says. An edit is not: that theme
    // is already wherever the user put it, and moving it would be a second change nobody
    // asked for. Nothing here forces a repaint either — the registry write above is what
    // App and every open pane resolve their theme through, so an edit to the theme on
    // screen shows the moment it is saved.
    //
    // `applyThemePatch` rather than `{ themeId: … }` because with sync on the theme in
    // force is a half of the light/dark pair. Writing `themeId` there stores a choice
    // nothing is reading and leaves the screen exactly as it was, under a button whose
    // own label promised otherwise.
    if (!editing) {
      s.setAppearance(applyThemePatch(s.appearance, s.systemAppearance, theme.id));
    }
    onClose();
  };

  // Which half of the pair "Save and apply" is about to write, or null when it writes the
  // manual choice. Said before the press rather than discovered after it: under sync,
  // applying a theme replaces one of two, and which one depends on what the OS is doing
  // at that moment.
  const applyingWhileSystemIs =
    !editing &&
    s.appearance.themeSync &&
    (s.systemAppearance === "light" || s.systemAppearance === "dark")
      ? s.systemAppearance
      : null;

  const exportToFile = () => {
    if (!theme) {
      setMessage("problem" in built ? built.problem : "This is not a theme yet.");
      return;
    }
    void api
      .themeExport(themeFileText(theme))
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
          filters: [{ name: "Theme", extensions: ["json"] }],
        });
        // Null is the dialog being dismissed, which is not an error and gets no message.
        if (typeof picked !== "string") return;
        const read = readThemeFile(await api.themeImport(picked));
        if ("problem" in read) {
          setMessage(read.problem);
          return;
        }
        setDraft(draftFrom(read.theme));
        setMessage(`Loaded ${read.theme.name} from ${picked}. Nothing is saved until you save it.`);
      } catch (e) {
        setMessage(describeError(e));
      }
    })();
  };

  return (
    <div className="col" data-testid="theme-editor" style={{ gap: "var(--sp-5)" }}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="col" style={{ gap: 2 }}>
          <div style={{ fontWeight: 600, fontSize: "var(--text-title)" }}>
            {editing ? `Editing ${base.name}` : `New theme from ${base.name}`}
          </div>
          <div className="meta" style={{ maxWidth: "68ch" }}>
            Every colour is a hex value. The sixteen terminal colours are what programs
            draw themselves with, so a prompt framework follows this palette rather than
            the chrome above it.
          </div>
        </div>
        <div className="grow" />
        <div className="col" style={{ gap: "var(--sp-1)", alignItems: "flex-end" }}>
          <div className="row" style={{ gap: "var(--sp-2)" }}>
            <button className="btn" data-testid="theme-cancel" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary" data-testid="theme-save" onClick={save}>
              {editing ? "Save changes" : "Save and apply"}
            </button>
          </div>
          {applyingWhileSystemIs !== null && (
            <span className="meta" data-testid="theme-apply-target">
              Sync is on, so this becomes the theme used while the system is{" "}
              {applyingWhileSystemIs}.
            </span>
          )}
        </div>
      </div>

      {message !== null && (
        <div
          data-testid="theme-message"
          className="meta"
          style={{
            padding: "var(--sp-3)",
            border: "1px solid var(--tervin-line)",
            borderRadius: "var(--radius-sm)",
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
              // for a theme that has never been saved. Once either is true, typing in
              // the name field must not rename the file the theme was exported to.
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
          <span className="label">Appearance</span>
          <select
            value={draft.appearance}
            data-testid="theme-appearance"
            onChange={(e) => set({ appearance: e.target.value as "dark" | "light" })}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
          <span className="meta">Answers a program asking which it is running under.</span>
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
        <span className="meta">One line on what this theme is for. Shown in the picker.</span>
      </label>

      <Preview draft={draft} theme={theme} previewRef={previewRef} />

      <ContrastReport theme={theme} />

      <ColourGroup
        title="Terminal palette"
        hint="The sixteen ANSI colours. Programs pick a slot, not a colour, so these decide what ls, git and a prompt framework look like."
        keys={ANSI_REQUIRED}
        values={draft.ansi}
        labels={null}
        onChange={(key, value) => setColour("ansi", key, value)}
      />

      <ColourGroup
        title="Surfaces"
        hint="The workspace chrome."
        keys={SURFACE_REQUIRED}
        values={draft.surface}
        labels={SURFACE_ROLES}
        onChange={(key, value) => setColour("surface", key, value)}
      />

      <ColourGroup
        title="Surfaces · derived unless set"
        hint="Left empty, each of these is mixed from the colours above, which is how the fourteen shipped themes stay a short list. Set one to pin it."
        keys={SURFACE_OPTIONAL}
        values={draft.surface}
        labels={SURFACE_ROLES}
        optional
        onChange={(key, value) => setColour("surface", key, value)}
      />

      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <button className="btn" data-testid="theme-export" onClick={exportToFile}>
          Export to a file
        </button>
        <button className="btn" data-testid="theme-import" onClick={importFromFile}>
          Import from a file…
        </button>
        <div className="grow" />
        {editing &&
          (confirmingDelete ? (
            <button
              className="btn btn-danger"
              data-testid="theme-delete-confirm"
              onClick={() => {
                s.deleteCustomTheme(draft.id);
                onClose();
              }}
            >
              Delete {base.name} · confirm
            </button>
          ) : (
            <button
              className="btn"
              data-testid="theme-delete"
              onClick={() => setConfirmingDelete(true)}
            >
              Delete theme
            </button>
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
function suggestId(base: Theme, existing: readonly Theme[]): string {
  const taken = (id: string) => existing.some((t) => t.id === id) || findTheme(id).id === id;
  const stem = themeIdFromName(base.name) || "theme";
  let candidate = `${stem}-copy`;
  for (let n = 2; taken(candidate) && n < 100; n += 1) candidate = `${stem}-copy-${n}`;
  return isThemeId(candidate) ? candidate : "theme-copy";
}

/**
 * The draft rendered in its own colours.
 *
 * A miniature of the real thing rather than a row of swatches: the terminal line proves
 * the palette against a background, and the panel strip proves ink and muted against the
 * chrome. Both are what the picker already shows for the fifteen shipped themes.
 */
function Preview({
  draft,
  theme,
  previewRef,
}: {
  draft: ThemeDraft;
  theme: Theme | null;
  previewRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div className="col" style={{ gap: "var(--sp-2)" }}>
      <div className="label">Preview</div>
      <div
        ref={previewRef}
        data-testid="theme-preview"
        style={{
          border: "1px solid var(--tervin-line)",
          borderRadius: "var(--radius-md)",
          overflow: "hidden",
        }}
      >
        <div style={{ background: draft.surface.terminalBg, padding: "var(--sp-4)" }}>
          <div
            className="mono"
            style={{
              color: draft.surface.terminalFg,
              fontSize: "var(--text-secondary)",
              whiteSpace: "nowrap",
              overflow: "hidden",
            }}
          >
            <span style={{ color: draft.ansi.brightCyan }}>~/proj</span>{" "}
            <span style={{ color: draft.ansi.brightGreen }}>main</span>{" "}
            <span style={{ color: draft.surface.accent }}>❯</span> cargo test
          </div>
          <div
            className="mono"
            style={{ fontSize: "var(--text-secondary)", marginTop: 4, whiteSpace: "nowrap" }}
          >
            <span style={{ color: draft.ansi.green }}>23 passed</span>{" "}
            <span style={{ color: draft.ansi.red }}>1 failed</span>{" "}
            <span style={{ color: draft.ansi.yellow }}>2 skipped</span>{" "}
            <span style={{ color: draft.ansi.brightBlack }}># 4.10s</span>
          </div>
          <div className="row" style={{ gap: 3, marginTop: "var(--sp-3)" }}>
            {ANSI_REQUIRED.map((slot) => (
              <span
                key={slot}
                title={slot}
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 2,
                  background: draft.ansi[slot],
                  border: "1px solid var(--tervin-line)",
                }}
              />
            ))}
          </div>
        </div>
        <div
          className="row"
          style={{
            padding: "var(--sp-2) var(--sp-4)",
            background: draft.surface.panel,
            borderTop: `1px solid ${draft.surface.line}`,
          }}
        >
          <span style={{ color: draft.surface.ink, fontSize: "var(--text-meta)" }}>
            {draft.name || "Unnamed"}
          </span>
          <div className="grow" />
          <span style={{ color: draft.surface.muted, fontSize: "var(--text-chip)" }}>
            {draft.appearance}
          </span>
        </div>
      </div>
      {theme === null && (
        <div className="meta" data-testid="theme-preview-stale">
          One colour is not a hex value yet, so this is the last whole theme.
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
 * What the theme measures, and what about it is actually wrong.
 *
 * A flag, never a gate: the spec says so, and it is right — a low-contrast theme is a
 * legitimate thing to author, and a Save that refuses would be the dead end DESIGN.md
 * rejects. What takes care is deciding *what to flag*. Ranking all nineteen pairs
 * together and warning under WCAG AA puts a warning on every one of the fifteen shipped
 * themes, because a terminal palette's bright and dim slots sit under 4.5:1 in every
 * palette ever shipped. A warning that is always on is not a warning.
 *
 * So three things are flagged, and everything else is reported as a measurement:
 *
 * 1. Chrome text under AA. This is Tervin's own interface, and there is no reading of
 *    4.5:1 under which that is fine.
 * 2. A palette slot under AA *large*, which is where a program's output stops being
 *    readable rather than merely being quiet.
 * 3. `ansi black` exactly equal to the terminal background, which makes a block filled
 *    with `setab 0` paint nothing at all.
 */
function ContrastReport({ theme }: { theme: Theme | null }) {
  if (theme === null) {
    return (
      <div className="meta" data-testid="theme-contrast-unmeasurable">
        Contrast cannot be measured until every colour is a hex value.
      </div>
    );
  }

  const { chrome, palette, background } = contrastGroups(theme);
  const weakestSlot = palette.reduce((worst, p) => (p.ratio < worst.ratio ? p : worst), palette[0]!);
  const underAa = palette.filter((p) => p.ratio < WCAG.aa);

  // Each carries the threshold it missed rather than one sentence for both groups: a
  // palette slot printed beside "WCAG AA is 4.5:1" would be reporting the wrong number
  // as the reason it was flagged.
  const flagged: { pair: ContrastPair; because: string }[] = [
    ...chrome
      .filter((p) => p.ratio < WCAG.aa)
      .map((pair) => ({ pair, because: `Tervin's own text, where WCAG AA is ${WCAG.aa}:1` })),
    ...palette.filter((p) => p.ratio < WCAG.aaLarge).map((pair) => ({
      pair,
      because: `a program's own output, unreadable under ${WCAG.aaLarge}:1`,
    })),
  ];
  const blackIsTheBackground =
    theme.ansi.black.toLowerCase() === theme.surface.terminalBg.toLowerCase();

  return (
    <div className="col" style={{ gap: "var(--sp-2)" }} data-testid="theme-contrast">
      <div className="label">Contrast</div>

      {(flagged.length > 0 || blackIsTheBackground) && (
        <div
          data-testid="theme-contrast-warning"
          className="col"
          style={{
            gap: "var(--sp-1)",
            padding: "var(--sp-3)",
            border: "1px solid var(--tervin-amber)",
            borderRadius: "var(--radius-sm)",
          }}
        >
          <div style={{ fontSize: "var(--text-secondary)" }}>
            This is a warning, not a block — the theme saves either way.
          </div>
          <ul
            className="col"
            style={{ gap: 2, margin: 0, paddingLeft: "var(--sp-6)", fontSize: "var(--text-meta)" }}
          >
            {flagged.map(({ pair, because }) => (
              <li key={pair.name}>
                {pair.name} · {formatRatio(pair.ratio)} · {wcagLevel(pair.ratio)} ·{" "}
                {because}
              </li>
            ))}
            {blackIsTheBackground && (
              <li>
                ansi black is exactly the terminal background, so a program filling a
                block with it paints nothing
              </li>
            )}
          </ul>
        </div>
      )}

      {/* Always shown, whether or not anything is flagged: the numbers are the point,
          and a report that only appears when something is wrong teaches nobody what
          their theme measures. */}
      <ul
        className="col"
        data-testid="theme-contrast-measured"
        style={{ gap: 2, margin: 0, paddingLeft: "var(--sp-6)", fontSize: "var(--text-meta)" }}
      >
        {chrome.map((p) => (
          <li key={p.name}>
            {p.name} · {formatRatio(p.ratio)} · {wcagLevel(p.ratio)}
          </li>
        ))}
        <li>
          {palette.length} palette slots · weakest {weakestSlot.name.replace(/ on .*/, "")} at{" "}
          {formatRatio(weakestSlot.ratio)} · {underAa.length} below WCAG AA, which is
          ordinary for the bright and dim slots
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
  optional = false,
  onChange,
}: {
  title: string;
  hint: string;
  keys: readonly string[];
  values: Record<string, string>;
  labels: Record<string, string> | null;
  optional?: boolean;
  onChange: (key: string, value: string) => void;
}) {
  return (
    <div className="col" style={{ gap: "var(--sp-2)" }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: "var(--text-title)" }}>{title}</div>
        <div className="meta" style={{ maxWidth: "68ch", marginTop: 2 }}>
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
                  only when it is one — otherwise it would silently show black for `#8c`
                  and for an empty optional token, which reads as a colour that was
                  chosen. The text field beside it is the one that holds what was typed. */}
              <input
                type="color"
                aria-label={`${key} swatch`}
                value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#000000"}
                onChange={(e) => onChange(key, e.target.value)}
                style={{ width: 28, height: 28, padding: 0, flex: "none" }}
              />
              <label className="col grow" style={{ gap: 0, minWidth: 0 }}>
                <span className="label">{key}</span>
                <input
                  value={value}
                  data-testid={`theme-colour-${key}`}
                  aria-label={key}
                  spellCheck={false}
                  placeholder={optional ? "derived" : "#rrggbb"}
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
