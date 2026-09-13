/**
 * Appearance: the chrome, the terminal palette, the fonts, the renderer, and everything
 * else about how this window reads while you are working in it.
 *
 * The design's first section, and the widest: what is here is everything today's
 * Appearance and Terminal sections held, composed on Glow's `Select`, `Segmented`,
 * `Toggle` and the settings row.
 *
 * Everything previews live. A chrome or a font change is applied as CSS variables and
 * pushed into the running terminals in place, so you judge a choice by looking at your
 * actual work rather than at a swatch.
 */

import { useState } from "react";
import { MAX_INACTIVE_PANE_DIM, activeChromeId, useWorkspace } from "../../lib/store";
import { PASTE_HISTORY_CAP } from "../../lib/pasteboard";
import { restoreClaim } from "../../lib/session";
import { t } from "../../lib/strings";
import { SCROLLBACK_SEARCH_LINES, attachedRenderers } from "../../components/TerminalPane";
import {
  forceRenderer,
  pinnedRenderer,
  rendererFellBack,
  resetRendererFallback,
  type RendererMode,
} from "../../lib/renderer";
import { CHROMES, PALETTES, findChrome, findPalette } from "../../design/themes";
import type { TerminalPalette } from "../../design/themes";
import { weakestPair } from "../../design/contrast";
import { PaletteEditor } from "../../components/ThemeEditor";
import { Button } from "../../design/glow/Button";
import { Field } from "../../design/glow/Field";
import { Select } from "../../design/glow/Select";
import { ChoiceRow, Group, ROW_LABEL_COLUMN, SettingRow, SwitchRow } from "./controls";
import {
  RENDERER_NAMES,
  rendererFellBackNote,
  rendererInUse,
  systemAppearanceNote,
} from "./useSettings";

/**
 * The chrome: Paper or Graphite, chosen or followed from the operating system.
 *
 * **Two, and the list is not going to grow.** Before spec 20.4 this control chose
 * between fifteen full themes twice over, one for when the system was light and one for
 * when it was dark, because a theme carried the terminal's sixteen colours as well as
 * the workspace's furniture. It does not any more, so following the system moves the
 * furniture and leaves the prompt alone, and a pair of pickers has nothing left to
 * express: there is one light chrome and one dark one.
 *
 * Three states for the switch, and the third is why this is a component rather than
 * another `Toggle`. Tervin either has observed the system setting, has not asked yet, or
 * asked and could not be answered, and only the first two are a switch. A host that
 * cannot report its appearance gets a sentence saying so, because a toggle that would
 * never move is the silent dead end this product rejects by name.
 *
 * The observation is shown beside the switch on purpose. "Follow the system" is a
 * promise about something the user cannot see Tervin seeing, and naming what was
 * observed is what makes it checkable rather than trusted.
 */
function ChromeChoice() {
  const s = useWorkspace();
  const a = s.appearance;
  const system = s.systemAppearance;
  const inForce = activeChromeId(a, s.systemAppearance);
  const followable = system !== "unreadable";

  // Why the picker cannot act while the system is deciding. Beside the control as text
  // rather than in a tooltip, which is Glow's rule for every disabled control: a `title`
  // is unreadable by touch, by keyboard, and by anyone who does not hover.
  const locked = a.themeSync && followable;

  return (
    <Group
      label={t("settings.label.chrome")}
      hint={t("settings.chrome.hint")}
    >
      {/* Three previews you press, rather than a list you open. The design's own sentence
          is "chrome selector Glow / Graphite / Paper with a small preview of each", and a
          `Select` cannot carry the preview: its row is a letter on a provider's colour.
          What each of these carries is the chrome's furniture and the well inside it, at
          once, which is the whole reason the swatch exists.

          `Button` with `pressed`, so the state is `aria-pressed` and the refusal is the
          component's own `disabledReason` drawn beside it. */}
      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        {CHROMES.map((c) => {
          const face = (
            <>
              {/* Both halves of the chrome at once: its furniture and the well inside it.
                  Read off the chrome object rather than written as two literals, so a
                  token change moves the chip with it, and so this can show the chrome you
                  are *not* in, which is the whole reason the chip exists.

                  **The one colour in this section that is not a `var()`, and it is the
                  sanctioned one.** Everything else Tervin draws reads a token off the
                  running document; a document carries one chrome's tokens, so the chrome
                  you are not in has no token to read and this control's whole job is to
                  draw it. The stops are still not a hardcode: they come off the
                  `ChromeTheme` object, so the chip moves when the chrome does.

                  **Three bands rather than two, and the middle one is why.** The chip was
                  `bg` against `well` alone, and under Paper that reads as a near-white
                  half beside a near-black one while under Graphite it reads as a solid
                  dark square: its `bg` and its `well` are six values apart per channel, a
                  seam of 1.05:1 that no screen resolves. Neither chip was wrong. Graphite
                  really is a near-black well inside near-black furniture and the chip was
                  saying so; what made the pair read as broken is that only one of them
                  showed a division at all, so the honest drawing of one chrome looked
                  like a placeholder beside the other. The fix is a hairline in the drawn
                  chrome's own `line`, the token that separates furniture from well
                  everywhere else in the product.

                  3%, because a `135deg` gradient across the 26px square runs about 37px
                  corner to corner and 3% of that is 1.1px, one hairline, the weight
                  `line` carries wherever else it is drawn. Centred on 55.5% so the two
                  panels keep the proportion the two-stop version had.

                  `.theme-swatch` owns the geometry, pinned so a second picker cannot
                  arrive at a different size. */}
              <span
                aria-hidden
                className="theme-swatch"
                style={{
                  background: `linear-gradient(135deg, ${c.tokens.bg} 0 54%, ${c.tokens.line} 54% 57%, ${c.tokens.well} 57% 100%)`,
                }}
              />
              {c.name}
            </>
          );
          return locked ? (
            <Button
              key={c.id}
              variant="ghost"
              size="inline"
              testId={`chrome-${c.id}`}
              pressed={inForce === c.id}
              disabled
              // On each of the three, and the repetition is the point rather than a cost:
              // Glow's rule is that a disabled control carries its own reason, because a
              // reader lands on one control and not on the row. The line under them says
              // the same thing in full and names what the system was observed to be.
              disabledReason={t("settings.chrome.systemDeciding")}
              onClick={() => s.setAppearance({ chromeId: c.id })}
            >
              {face}
            </Button>
          ) : (
            <Button
              key={c.id}
              variant="ghost"
              size="inline"
              testId={`chrome-${c.id}`}
              pressed={inForce === c.id}
              title={c.note}
              onClick={() => s.setAppearance({ chromeId: c.id })}
            >
              {face}
            </Button>
          );
        })}
      </div>

      {followable ? (
        <>
          <SwitchRow
            on={a.themeSync}
            onChange={(themeSync) => s.setAppearance({ themeSync })}
            label={t("settings.label.followTheSystemLight")}
            testId="theme-sync"
            // What was actually observed, named. `null` is startup and nothing else: the
            // system is read once before the first paint, so this settles immediately.
            hint={systemAppearanceNote(system)}
          />
          {a.themeSync && (
            // The DEC mode 2031 clause is a comment now rather than a third line here.
            // Nothing on this row claims a program is told when the chrome changes, so
            // dropping the sentence cannot make Tervin look more capable than it is.
            // and the fact behind it is that there would be nothing to tell: a program
            // that set 2031 asked to hear about the *well* it draws in, and the well is
            // dark under every chrome, so this control moves nothing it can see.
            <div className="meta" data-testid="chrome-followed">
              Paper while the system is light, Graphite while it is dark. The system is
              choosing, so the buttons above are disabled.
            </div>
          )}
        </>
      ) : (
        // Both halves an empty state owes a reader, what is absent and the way out,
        // in one sentence each. What went is the mechanism: the window theme is a macOS
        // 10.14 feature and a host that cannot report it cannot be followed, which is
        // why this arm exists and is not something the reader has to be told to act.
        <div className="meta" data-testid="theme-sync-unavailable">
          Following the system is not available here: this machine did not answer when
          Tervin asked. The chrome stays the one chosen above.
        </div>
      )}
    </Group>
  );
}

/**
 * The least scrollback the slider offers.
 *
 * One verbose command (a test run, a package install) routinely prints hundreds of
 * rows, and a buffer smaller than that has discarded the start of the very output
 * somebody scrolled up to read. A thousand rows is about forty screenfuls at the
 * default grid, which keeps "scroll up" an answer rather than a stub.
 */
export const SCROLLBACK_MIN = 1_000;

/**
 * The most scrollback the slider offers.
 *
 * The cost is renderer memory, per pane, for the pane's lifetime: xterm stores three
 * 32-bit words per cell, so an 80-column row is just under a kilobyte and a pane that
 * fills this ceiling holds on the order of ninety megabytes, multiplied by every open
 * pane, and Find in terminal walks all of it. Output that matters past this scale is
 * the Block index's job: it is on disk, the same query searches it, and it does not
 * grow the window.
 */
export const SCROLLBACK_MAX = 100_000;

/**
 * The slider moves in whole thousands. Adjacent rows are indistinguishable in use at
 * this scale, and a stop that is always a round number can be read off and remembered.
 */
export const SCROLLBACK_STEP = 1_000;

export function AppearanceSection() {
  const s = useWorkspace();
  const a = s.appearance;
  /** The palette the editor opened on, and whether it is one the user already saved. */
  const [editor, setEditor] = useState<{ base: TerminalPalette; editing: boolean } | null>(
    null,
  );

  // The palette on screen. There is one, not two: sync moves the chrome now, so this
  // does not depend on what the operating system is doing.
  const applied = findPalette(a.themeId);
  const appliedIsCustom = s.customPalettes.some((p) => p.id === applied.id);
  /** Every palette that can be applied. */
  const choices = [...PALETTES, ...s.customPalettes];
  // The well every swatch below is drawn on, which is the one the workspace is showing.
  const chrome = findChrome(activeChromeId(a, s.systemAppearance));

  // In place of the section rather than over it. Settings is already a dialog holding
  // the keyboard, and a second overlay inside the first would need its own answer to
  // what Escape closes.
  if (editor) {
    return (
      <PaletteEditor
        base={editor.base}
        editing={editor.editing}
        onClose={() => setEditor(null)}
      />
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <ChromeChoice />

      <Group
        label={t("settings.label.terminalPalette")}
        hint={`${PALETTES.length} full 16-colour terminal palettes ship, plus any you write. The chrome above does not change them.`}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(196px, 1fr))", gap: "var(--sp-2)" }}>
          {choices.map((p) => {
            // Measured here rather than described. Four of the fifteen were drawn for a
            // light page, and on the well their hues read low, a fact the preview shows
            // and this number sizes: those four land under 1.5:1 and the other eleven
            // over 2.7:1, so the ordering separates them without a threshold. It is the
            // weakest pair under the chrome in force, which is the one the swatch above
            // it is drawn on, and it excludes `ansi black`, a fill that measures near
            // 1:1 in every palette and so ranked all fifteen cards identically while it
            // was in.
            const weakest = weakestPair(p, chrome);
            return (
              <button
                key={p.id}
                onClick={() => s.setAppearance({ themeId: p.id })}
                className="col"
                title={p.note}
                // The applied palette, as state rather than as a border colour. Fifteen
                // cards that differ only in one edge's hue is exactly the case where
                // the eye is the only reader; every other choice in this panel now says
                // which one is current, and this is the largest of them.
                aria-pressed={a.themeId === p.id}
                style={{
                  border: `1px solid ${a.themeId === p.id ? "var(--tervin-accent)" : "var(--tervin-line)"}`,
                  borderRadius: "var(--radius-chip)",
                  overflow: "hidden",
                  textAlign: "left",
                }}
              >
                {/* A real preview, on the real well. The background is the chrome's
                    under both themes, so what this shows is what the terminal will
                    look like rather than what the palette wishes it looked like. */}
                <div style={{ background: chrome.tokens.well, padding: "var(--sp-2)" }}>
                  <div className="row" style={{ gap: "var(--sp-1)", marginBottom: "var(--sp-2)" }}>
                    {[p.ansi.red, p.ansi.green, p.ansi.yellow, p.ansi.blue, p.ansi.magenta, p.ansi.cyan].map(
                      (c) => (
                        <span key={c} className="ansi-swatch" style={{ background: c }} />
                      ),
                    )}
                  </div>
                  <div
                    className="mono"
                    // `--text-chip`, the floor of the scale, because 11 is not a rung on
                    // it and this is a miniature that has to fit the swatch: the rung
                    // above would be the one that clips the prompt, and the same token
                    // draws the measurement in this card's footer.
                    style={{
                      color: p.foreground,
                      fontSize: "var(--text-chip)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                    }}
                  >
                    <span style={{ color: p.ansi.brightCyan }}>~/proj</span>{" "}
                    <span style={{ color: p.ansi.brightGreen }}>main</span>{" "}
                    <span style={{ color: p.cursor }}>❯</span> cargo test
                  </div>
                </div>
                <div className="row" style={{ padding: "var(--sp-1) var(--sp-2)" }}>
                  {/* Truncated, because a palette the user wrote is named by the user
                      and this card is 196px wide. Without it a long name pushed the
                      measurement beside it out of the card, which is the one thing in
                      the footer worth reading. */}
                  <span className="truncate" style={{ fontSize: "var(--text-meta)" }}>
                    {p.name}
                  </span>
                  <div className="grow" />
                  {/* The measurement, not a verdict, and in the position the light/dark
                      tag used to hold. A palette has no light or dark of its own any
                      more, because it is always drawn on a dark well, so the honest thing to
                      put here is the number that says how it fares there. */}
                  <span
                    className="meta tabular"
                    data-testid={`palette-weakest-${p.id}`}
                    style={{ fontSize: "var(--text-chip)" }}
                  >
                    weakest {weakest.ratio.toFixed(1)}:1
                  </span>
                </div>
              </button>
            );
          })}
        </div>
        <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)" }}>
          <Button
            variant="ghost"
            size="inline"
            testId="theme-new"
            onClick={() => setEditor({ base: applied, editing: false })}
          >
            New palette
          </Button>
          {/* Edits the palette in use, and only that one. The editor previews on a panel
              rather than on the workspace, so editing a palette you cannot see beside it
              would be judging colours against the wrong background. Apply a palette to
              edit it. */}
          {appliedIsCustom && (
            <Button
              variant="ghost"
              size="inline"
              testId="theme-edit"
              onClick={() => setEditor({ base: applied, editing: true })}
            >
              Edit {applied.name}
            </Button>
          )}
          {/* One copy of the shared sentence and one condition for the clause that is
              not always true. The two branches this replaces opened with the same
              string written twice, and the second tested `customPalettes.length > 0`
            // inside a branch `appliedIsCustom` had already made redundant, so the
              third output was the shared sentence with a trailing space. */}
          <span className="meta">
            {`Starts from the applied palette; import a palette file from inside the editor.${
              !appliedIsCustom && s.customPalettes.length > 0
                ? " To change a palette you wrote, apply it first."
                : ""
            }`}
          </span>
        </div>
      </Group>

      <Group
        label={t("settings.label.terminalFont")}
        // The second sentence, "that is a missing font, not a broken prompt", is the
        // specimen's job, one control down: it names the four glyphs to look at and what
        // boxes there mean, which is the same diagnosis made checkable instead of stated.
        hint={t("settings.terminalFont.hint")}
      >
        {/* The name is the `<label for>` Glow's `Field` draws, which is what the
            `aria-label` here stood in for: the group's own heading is a `<div>` and
            associates with nothing, so this control was announced as "edit text" with no
            name at all. The field draws its own now, and the group's heading is the
            heading of the group. */}
        <div className="col" style={{ gap: "var(--sp-0)" }}>
          <Field
            label={t("settings.field.terminalFont")}
            kind="text"
            testId="terminal-font-input"
            value={a.fontFamily}
            onChange={(fontFamily) => s.setAppearance({ fontFamily })}
          />
        </div>
        <div className="row" style={{ marginTop: "var(--sp-2)", gap: "var(--sp-2)", flexWrap: "wrap" }}>
          {[
            "MesloLGS NF",
            "JetBrainsMono Nerd Font",
            "Berkeley Mono",
            "JetBrains Mono",
            "Iosevka",
            "Maple Mono",
            "SF Mono",
            "Menlo",
          ].map((font) => (
            <Button
              key={font}
              variant="ghost"
              size="inline"
              onClick={() => s.setAppearance({ fontFamily: `"${font}", ui-monospace, monospace` })}
            >
              {/* The face is on the label rather than on the control, which is the only
                  place it can be now and is the better place anyway: a chip that names a
                  font and is not set in it is a chip a reader cannot judge, and the button
                  around it is chrome and belongs in the chrome's own face. */}
              <span style={{ fontFamily: `"${font}", monospace` }}>{font}</span>
            </Button>
          ))}
        </div>
        <div
          className="mono"
          data-testid="terminal-font-preview"
          style={{
            marginTop: "var(--sp-2)",
            padding: "var(--sp-2)",
            // A specimen of the well sitting inside a chrome panel, so it takes the
            // well's edge and the well's ink rather than the panel's. Without the
            // colour it inherited the chrome's, which under Paper is near-black on the
            // near-black well: a font preview nobody could read, in the one control
            // whose whole job is to show what the face looks like in the terminal.
            //
            // And the well's corner with them. It was written at a button's corner;
            // a slab of well material takes the rung the well
            // itself is drawn at, which is what `.command-echo` already does with the
            // same three declarations. This is not that component: it has to carry the
            // user's own face, size, line height and a pinned ligature setting, which
            // is four overrides on a rule that pins all four, but it is the same
            // material and the corner does not depend on the type.
            border: "1px solid var(--tervin-well-line)",
            borderRadius: "var(--radius-panel)",
            background: "var(--tervin-well)",
            color: "var(--tervin-well-ink)",
            fontFamily: a.fontFamily,
            fontSize: a.fontSize,
            lineHeight: a.lineHeight,
            // Pinned off, overriding the `.mono` rule: the grid is drawn cell by
            // cell by xterm, which does no ligature shaping. A preview showing
            // => as one glyph would promise a terminal that cannot deliver it.
            fontVariantLigatures: "none",
          }}
        >
          {/* The specimen carried a rocket emoji as well, and it is gone. This is
              chrome (a div in Settings, not the terminal grid) so `docs/DESIGN.md`'s
              reject applies to it like anywhere else. It also tested a claim the
              sentence below never makes: the four private-use glyphs are what answer
              "is this a Nerd Font", and a colour emoji answers a different question
              about a face nobody picks a terminal font for. Removed rather than
              relabelled, because the honest version of "your font has no colour
              emoji" is a sentence Tervin has no reason to say. */}
          {"0Oo1lI |=> != >= <= --> ~/proj       日本語"}
        </div>
        <div className="meta" style={{ marginTop: "var(--sp-1)" }}>
          If the four glyphs after the arrows show as boxes, the selected font is
          not a Nerd Font.
        </div>
      </Group>

      <div className="row" style={{ gap: "var(--sp-5)", flexWrap: "wrap", alignItems: "flex-start" }}>
        <Group label={`Size · ${a.fontSize}px`}>
          <input
            type="range"
            min={9}
            max={24}
            value={a.fontSize}
            aria-label={t("settings.field.terminalFontSize")}
            onChange={(e) => s.setAppearance({ fontSize: Number(e.target.value) })}
          />
        </Group>
        <Group label={`Line height · ${a.lineHeight.toFixed(2)}`}>
          <input
            type="range"
            min={1}
            max={2}
            step={0.05}
            value={a.lineHeight}
            aria-label={t("settings.field.terminalLineHeight")}
            onChange={(e) => s.setAppearance({ lineHeight: Number(e.target.value) })}
          />
        </Group>
        <Group label={t("settings.label.cursor")}>
          <Select
            placeholder={t("settings.field.cursorStyle")}
            value={a.cursorStyle}
            onChange={(id) =>
              s.setAppearance({ cursorStyle: id as typeof a.cursorStyle })
            }
            groups={[
              {
                label: "Cursor",
                rows: [
                  { id: "block", label: "Block", initial: "B", colour: "var(--tervin-line)" },
                  {
                    id: "underline",
                    label: "Underline",
                    initial: "U",
                    colour: "var(--tervin-line)",
                  },
                  { id: "bar", label: "Bar", initial: "I", colour: "var(--tervin-line)" },
                ],
              },
            ]}
          />
        </Group>
      </div>

      <Group
        // "Off" rather than "0%": a slider at one end reads as a setting that is doing
        // nothing to a small degree, and this one is doing nothing at all.
        label={`Dim inactive panes · ${
          a.inactivePaneDim > 0 ? `${Math.round(a.inactivePaneDim * 100)}%` : "off"
        }`}
        // Off by default because it earns its place at four panes, and the ceiling is
        // where it is because the fade covers the bell's mark on the pane border too,
        // a bell that rang where you were not looking is the one worth seeing. Both are
        // arguments for the numbers rather than facts a reader of the row has to hold,
        // so the ceiling keeps only its consequence on screen and the default keeps none.
        hint={`Panes without the keyboard fade toward the terminal background, stopping at ${Math.round(
          MAX_INACTIVE_PANE_DIM * 100,
        )}% so a bell's mark on the border stays visible.`}
      >
        <input
          type="range"
          min={0}
          max={MAX_INACTIVE_PANE_DIM}
          step={0.05}
          value={a.inactivePaneDim}
          data-testid="inactive-pane-dim"
          aria-label={t("settings.field.dimInactivePanes")}
          onChange={(e) => s.setAppearance({ inactivePaneDim: Number(e.target.value) })}
        />
      </Group>

      {/* The other two thirds of 05.4, refused where the slider would be.

          Someone comparing Tervin to Warp looks for opacity and blur next to the
          dimming control, and finding nothing there reads as an oversight rather
          than a decision. The row is the whole statement: there is no control,
          because there is nothing to turn on.

          The facts behind it, so this is checkable rather than asserted:
          tauri-utils 2.9.3 documents `windowEffects` as "requires the window to be
          transparent" (config.rs:2097) and warns beside `transparent` itself that
          using private APIs on macOS prevents App Store acceptance
          (config.rs:2020-2023). It is a compile-time gate, and tauri 2.11.5 puts
          `#[cfg(any(not(target_os = "macos"), feature = "macos-private-api"))]` on
          `WindowBuilder::transparent` (window/mod.rs:909) and offers no setter to
          turn it on later. So both settings go through one build-wide switch, and
          `settings.translucency.dom.test.tsx` asserts the build has not quietly
          acquired it: a refusal stated here while the flag was on would be the
          honesty rule broken where it is hardest to see. */}
      {/* The row shape rather than a `Field` with nothing under it, which is what this
          was: a label and a paragraph, and an empty child where every other Field in the
          section has a control. `SettingRow`'s refused arm is that shape stated rather
          than implied, because the sentence sits in the column the controls line up in, so the
          answer is where the answer would have been. The label keeps its verdict, because
          a setting's state belongs beside its name whether or not the column repeats it,
          and `settings.translucency.dom.test.tsx` reads it there. */}
      <SettingRow
        testId="window-translucency"
        label={t("settings.label.translucency")}
        // Three facts, one sentence, and every one of them is the refusal rather than an
        // explanation of it: what is needed, why this build cannot carry it, and why the
        // easy stand-in is not offered instead. The App Store warning and the frosted
        // panel the blur would draw were the two sentences that went, and both are evidence
        // for the verdict, and both are in the comment above where a reader checking the
        // claim will meet them.
        why={t("settings.translucency.why")}
        refused={t("settings.translucency.refused")}
      />

      <div className="col" style={{ gap: "var(--sp-2)" }}>
        <SwitchRow
          on={a.cursorBlink}
          onChange={(cursorBlink) => s.setAppearance({ cursorBlink })}
          label={t("settings.label.blinkingCursor")}
        />
        <SwitchRow
          on={a.copyOnSelect}
          onChange={(copyOnSelect) => s.setAppearance({ copyOnSelect })}
          label={t("settings.label.copyOnSelect")}
        />
        <SwitchRow
          on={a.scrollOnInput}
          onChange={(scrollOnInput) => s.setAppearance({ scrollOnInput })}
          label={t("settings.label.jumpToTheBottom")}
          // The clause that had to survive is the second one: this switch says nothing
          // about output, and a pane you have scrolled up stays where you put it whichever
          // way it is set. What went with the rest is where that is visible: the strip on
          // the pane's bottom edge, which says how far behind the view has fallen and is a
          // fact about the pane rather than about this row.
          hint={t("settings.scrollOnInput.hint")}
        />
        <SwitchRow
          on={a.visualBell}
          onChange={(visualBell) => s.setAppearance({ visualBell })}
          label={t("settings.label.visualBell")}
          hint={t("settings.visualBell.hint")}
        />
        <SwitchRow
          on={a.audibleBell}
          onChange={(audibleBell) => s.setAppearance({ audibleBell })}
          label={t("settings.label.audibleBell")}
          // Off by default because a shell rings on every ambiguous completion, which is
          // the argument for the default rather than something the row has to say.
          hint={t("settings.audibleBell.hint")}
        />
        <SwitchRow
          on={a.keyHints}
          onChange={(keyHints) => s.setAppearance({ keyHints })}
          label={t("settings.label.keyboardHintBar")}
          // "It lists what fits and says how many it left out" is the half that stays: a
          // bar claiming to name the bindings in force, while silently dropping the ones
          // past the edge, would be the honesty rule broken in a row about keyboards. The
          // route back off it, the bar's own Hide control, went, because the switch a
          // reader of this row is looking at is the same one.
          hint={t("settings.keyHints.hint")}
        />
      </div>

      {/* Spec 31.4. The field is older than the control: every pane already reads
          `appearance.scrollback` when its terminal is built and again on every
          appearance change, so this row is the missing way to set what was until now
          only a stored default. It applies to every pane at once, live ones included,
          xterm trims a live buffer the moment the option drops. The bounds carry their
          reasoning at their declarations above. */}
      <Group
        label={`Scrollback · ${a.scrollback.toLocaleString()} lines`}
        // Two facts and no reasoning: what this costs, and the ceiling it does not lift.
        // The second is the one that had to survive a trim: a slider raised to 100,000
        // rows that quietly left search reading 10,000 of them would be a limit nobody
        // was told about. Where the older output does go, and that the same query still
        // searches it, is the Block index's own claim and is made where that is drawn.
        hint={`Rows each pane keeps in memory for its lifetime; search across panes still reads only the most recent ${SCROLLBACK_SEARCH_LINES.toLocaleString()} of each.`}
      >
        <input
          type="range"
          min={SCROLLBACK_MIN}
          max={SCROLLBACK_MAX}
          step={SCROLLBACK_STEP}
          value={a.scrollback}
          data-testid="scrollback-lines"
          aria-label={t("settings.field.scrollbackLinesPerPane")}
          onChange={(e) => s.setAppearance({ scrollback: Number(e.target.value) })}
        />
      </Group>

      <Group
        label={t("settings.label.ligaturesInTheInterface")}
        // The clause that stays is the one about what this switch cannot reach: xterm
        // draws the grid a cell at a time and does no ligature shaping, so a row named
        // "Ligatures" that did not say where it stops would be promising the terminal.
        hint={t("settings.ligatures.hint")}
      >
        <SwitchRow
          on={a.ligatures}
          onChange={(ligatures) => s.setAppearance({ ligatures })}
          label={a.ligatures ? "On for interface text" : "Off"}
          hint={t("settings.ligatures.toggle")}
        />
        <div
          className="mono"
          data-testid="interface-ligature-preview"
          style={{
            padding: "var(--sp-2)",
            // Chrome material, and deliberately not the well's: this previews Tervin's
            // own monospaced text, which is drawn on panels: a Block, a diff, a command
            // line in the Deck. Its neighbour three fields up is the terminal's face and
            // is drawn on the well for the same reason. The corner is the inner-card
            // rung, which is what this is inside the field it sits in.
            border: "1px solid var(--tervin-line)",
            borderRadius: "var(--radius-chip)",
            // Restates what `.mono` already inherits, rather than relying on it:
            // the preview three fields up pins the same property *off*, and two
            // `.mono` boxes disagreeing is only readable if both say which way
            // they go. Bound to the variable itself, never to `a.ligatures`, so a
            // preview cannot come to disagree with the interface it previews.
            fontVariantLigatures: "var(--mono-ligatures)",
          }}
        >
          {"|=> != >= <= --> ~/proj"}
        </div>
      </Group>

      <RendererField />

      <WellFormField />

      {/* What this promises depends on who owns the pseudo-terminals, which is why the
          sentence is chosen rather than written here. A window that owns its own loses
          them on exit; a window whose panes are in a daemon can ask for them back. The
          second wording is only reachable because a daemon answered a handshake, a
          capability upgraded by evidence, never by configuration, and it still refuses
          to say how the restore will go, because that is settled pane by pane at the
          next launch. See `restoreClaim`. */}
      <Group
        label={t("settings.label.reopenLastSession")}
        // Chained through `supervisor` as well as `environment`: this reads a value that
        // crossed IPC, and the weaker claim is the right answer to a shape that did not
        // carry one, the same reason `null` means the window's wording below.
        hint={restoreClaim(s.environment?.supervisor?.kind ?? null)}
      >
        <SwitchRow
          on={a.restoreSession}
          onChange={(restoreSession) => {
            s.setAppearance({ restoreSession });
            // Said now rather than discovered later: switching this off deletes what was
            // saved, and that is not something to find out afterwards.
            if (!restoreSession) {
              s.pushNotice(
                t("settings.notice.sessionDeleted"),
              );
            }
          }}
          label={a.restoreSession ? "Reopening the last session" : "Starting with one empty pane"}
        />
      </Group>

      <Group
        label={t("settings.label.pasteHistory")}
        // Four sentences down to two, and both of the two are claims rather than
        // explanation: where this is kept and when it goes, and the boundary, which is that Tervin
        // cannot read the system clipboard's history, so a row that only said "paste
        // history" would be claiming a reach it has not got. What went is why anyone
        // would switch it off, which is that the list holds whatever was on the
        // clipboard and that routinely includes a password or a token. That is the
        // argument for emptying it on the spot rather than at the next launch, and the
        // sentence that survives is the behaviour it argued for.
        hint={`In memory only, never on disk, capped at ${PASTE_HISTORY_CAP} entries and emptied the moment you switch this off. Not the system clipboard's history: Tervin cannot read that.`}
      >
        <SwitchRow
          on={a.pasteHistory}
          onChange={(pasteHistory) => {
            s.setAppearance({ pasteHistory });
            // Said now rather than discovered later, the same as the session control
            // above: switching this off deletes what was already held, and finding that
            // out afterwards is not the same as being told.
            if (!pasteHistory) {
              s.pushNotice(
                t("settings.notice.pasteHistoryEmptied"),
              );
            }
          }}
          label={a.pasteHistory ? `Keeping the last ${PASTE_HISTORY_CAP}` : "Keeping nothing"}
        />
      </Group>

      {/* Both halves of what a screen-reader user has to know, in one row because they
          are one question: the terminal grid and the workspace around it are read by
          different mechanisms, and a switch that only said "screen reader mode" would
          imply it covers both. The motion line below carries no control on purpose,
          macOS owns that setting, and a second switch here could disagree with it. */}
      <Group
        label={t("settings.label.accessibility")}
        hint={t("settings.accessibility.hint")}
      >
        <SwitchRow
          on={a.screenReaderMode}
          onChange={(screenReaderMode) => s.setAppearance({ screenReaderMode })}
          testId="screen-reader-mode"
          label={
            a.screenReaderMode ? t("settings.label.announcing") : t("settings.label.notAnnouncing")
          }
          // Off by default because the mirror is extra work on every line of output and a
          // build running `cargo` produces thousands, which is the argument for the default, not
          // something a reader deciding to turn it on needs. The scope stays: this covers
          // the grid and nothing else in Tervin depends on it.
          hint={t("settings.screenReader.hint")}
        />
        <div className="meta" data-testid="reduced-motion-note" style={{ maxWidth: "68ch" }}>
          Motion follows System Settings → Accessibility → Display → Reduce motion. A
          program's own animation in the terminal is unaffected: Tervin does not edit its
          output.
        </div>
      </Group>

      <Group
        label={t("settings.label.layout")}
        // All four sides are offered rather than top and bottom because a vertical strip
        // is the only arrangement that stays readable at twenty tabs, the argument for
        // the choices, which the four buttons under this make without needing it said.
        hint={t("settings.layout.hint")}
      >
        <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
          <span className="meta" style={{ width: ROW_LABEL_COLUMN }}>Tabs</span>
          <ChoiceRow
            options={(["top", "bottom", "left", "right"] as const).map((pos) => ({
              id: pos,
              label: pos,
            }))}
            value={a.tabBarPosition}
            onChange={(tabBarPosition) => s.setAppearance({ tabBarPosition })}
          />
        </div>

        <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)", flexWrap: "wrap" }}>
          <span className="meta" style={{ width: ROW_LABEL_COLUMN }}>The + button</span>
          {/* The two sentences that were per-option tooltips are the one under the row
              now, for the option in force: a `title` is unreadable by touch, by keyboard,
              and by anyone who does not hover. */}
          <ChoiceRow
            options={[
              { id: "tab" as const, label: "New tab" },
              { id: "pane" as const, label: "New pane" },
            ]}
            value={a.newButtonAction}
            onChange={(newButtonAction) => s.setAppearance({ newButtonAction })}
            why={
              a.newButtonAction === "tab"
                ? t("settings.title.newTab")
                : t("settings.title.newPane")
            }
          />
        </div>

        <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)", flexWrap: "wrap" }}>
          <span className="meta" style={{ width: ROW_LABEL_COLUMN }}>File explorer</span>
          <SwitchRow
            on={a.explorerVisible}
            onChange={(explorerVisible) => s.setAppearance({ explorerVisible })}
            label={t("settings.label.show")}
          />
          {a.explorerVisible && (
            <ChoiceRow
              options={[
                { id: "left" as const, label: "left" },
                { id: "right" as const, label: "right" },
              ]}
              value={a.explorerSide}
              onChange={(explorerSide) => s.setAppearance({ explorerSide })}
            />
          )}
        </div>
        <div className="meta" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
          {/* Says what a click does, and says the half a reader of a *settings* row
              cannot see from here: that the path is still reachable, from a control the
              row beside the name carries. The safety property travels with that control
              rather than with the click, which is the whole of what changed: a click
              used to type the path, and the promise that nothing ran had to move with the
              behaviour instead of being left standing over a press that stopped keeping
              it. One wording per guarantee is the rule; this is the same guarantee as
              `FileExplorer.tsx`'s footer, said about the same control. */}
          Clicking a file opens it in a panel. <strong>Copy path</strong> beside the name
          types the shell-quoted path into the focused pane and runs nothing.
        </div>
      </Group>

      <Group
        label={t("settings.label.promptEditing")}
        // The scope is the claim: a row offering vim bindings, in a product whose panes
        // run the real vim, has to say which of the two it is setting. Why plain ⏎ is a
        // newline, which is that a prompt is usually several lines, is the argument for
        // the default rather than a fact about what these three buttons do.
        hint={t("settings.promptEditing.hint")}
      >
        <ChoiceRow
          options={[
            { id: "native" as const, label: t("settings.composer.native") },
            { id: "emacs" as const, label: t("settings.composer.emacs") },
            { id: "vim" as const, label: t("settings.composer.vim") },
          ]}
          value={a.composerMode}
          onChange={(composerMode) => s.setAppearance({ composerMode })}
          // What the mode in force actually binds. The three `.why` sentences were
          // per-option tooltips; this is the one that applies, in text.
          why={
            a.composerMode === "vim"
              ? t("settings.composer.vim.why")
              : a.composerMode === "emacs"
                ? t("settings.composer.emacs.why")
                : t("settings.composer.native.why")
          }
        />
        <div className="meta" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
          {/* Default is native on purpose: guessing wrong makes a text box eat
              keystrokes, which is worse than not guessing. */}
          {a.composerMode === "vim"
            ? t("settings.composer.vim.note")
            : a.composerMode === "emacs"
              ? t("settings.composer.emacs.note")
              : t("settings.composer.native.note")}
        </div>
      </Group>
    </div>
  );
}

/**
 * Which of the two glass wells is drawing, while there are two of them.
 *
 * Decision 37 of the v3 specification is *decorations first, measured, with the
 * two-instance variant as the second prototype*, and it does not choose. This is the
 * control that lets the owner run each of them and decide; when the decision is made, one
 * form is deleted and this section goes with it. Settings says that out loud rather than
 * presenting it as a preference, because a setting that is going to be taken away is a
 * different thing from one that is not.
 *
 * **Both segments draw their own form now.** The second one was offered for one task while
 * it still drew form A, with the row saying so, because a control that appeared in one
 * release and grew an option in the next would say nothing about why. Task 4 built it, so
 * what the row says changed with it: the sentence under the control describes what each
 * form does rather than what one of them does not do yet.
 *
 * **Both are measured now, and the row says what each one costs.** The hint names both
 * forms and says whose decision this is, because it is the sentence that is on screen
 * whichever form is in force; the sentence under the segments is about the form that is
 * drawing, and each version of it ends on what that form gives up. Those are not
 * adjectives: the 2,000 rows and the 50 Blocks are the two shipped bounds, both stated in
 * `docs/PERFORMANCE.md`'s two well sections beside the runs that settled them, and the
 * three sentences after each bound are the limits Tasks 3, 4 and 5 named and did not fix.
 * A prototype switch that said only what each form drew would be asking the owner to
 * choose on the drawings.
 */
function WellFormField() {
  const s = useWorkspace();
  const form = s.appearance.wellForm;
  return (
    <Group
      label="Terminal well"
      hint={
        "Two prototypes of the Block card, both measured in docs/PERFORMANCE.md. " +
        "Decorations tints each Block over the live terminal's own rows; One terminal " +
        "each opens a read-only terminal per finished Block above the live shell. " +
        "Neither changes what the terminal shows. Run both and choose: the one you keep " +
        "stays and the other is deleted."
      }
    >
      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <span className="meta" style={{ width: ROW_LABEL_COLUMN }}>
          Draw a Block as
        </span>
        <ChoiceRow
          options={[
            { id: "a", label: "Decorations" },
            { id: "b", label: "One terminal each" },
          ]}
          value={form}
          why={
            form === "a"
              ? "One terminal a pane, each Block tinted over its own rows with its header on the line the prompt was on. What it gives up: the header shares a row with the shell's own text, a collapse draws a curtain rather than taking the rows' height away, the tints stop at 2,000 rows a window, so the oldest cards keep their headers and lose their fill, and a Block whose prompt row was marked while a full-screen program held the grid gets no card at all, because this form's header is drawn on a row and that Block has none of its own."
              : "One read-only terminal per finished Block above the live shell, so a Block gets a header row of its own and a collapse that really takes its height away. What it gives up: the rows are copied rather than moved, so a pane holds each finished Block twice and a short one is on screen twice; each card carries its own renderer, and on one measured run the live terminal lost its own WebGL context to them past about a dozen cards while a later run lost none at any number, so that is a risk rather than a rule; a pane keeps the newest 50 Blocks; a reattached pane replays into the live terminal and the cards do not come back, so the column starts again at your next command; and Option-clicking a path inside a card does not expand it, which the context menu there does."
          }
          onChange={(wellForm) => {
            s.setAppearance({ wellForm });
            s.pushNotice(
              wellForm === "b"
                ? "Panes draw each finished Block in a terminal of its own from now on. The ones already open start at their next command."
                : "Panes opened from now on draw Blocks as decorations. The ones already open keep what they have until their next command.",
            );
          }}
        />
      </div>
    </Group>
  );
}

/**
 * Which renderer is drawing, and the way back up the fallback ladder.
 *
 * The ladder itself has always worked: `chooseRenderer`, `markRendererAttempt` and
 * `clearRendererAttempt` are wired into the pane and into startup. What had no caller
 * anywhere was the other half: `rendererFellBack` to say a step down happened,
 * `resetRendererFallback` to undo it, and `forceRenderer` to pin. So a machine that
 * crashed once stayed on the slow renderer permanently, with nothing on screen saying
 * so and nothing to press. That is the dead-end control DESIGN.md rejects, and this is
 * the one place in the product where the user genuinely cannot tell from the outside:
 * a slow terminal looks the same whichever renderer drew it.
 *
 * Read imperatively on mount rather than held in the store. All of it lives in
 * `localStorage` because it has to survive a process that died, and the panel is a modal
 * that is mounted fresh each time it opens, so "on mount" is "now".
 */
function RendererField() {
  const s = useWorkspace();
  const [pinned, setPinned] = useState<RendererMode | null>(() => pinnedRenderer());
  const [fellBack, setFellBack] = useState(() => rendererFellBack());
  // Measured, not chosen: `chooseRenderer` says what was attempted, and addon
  // construction can still fail underneath it.
  const inUse = attachedRenderers();

  return (
    <Group
      label={t("settings.label.terminalRenderer")}
      // How the ladder works, which is that a GPU driver can take the web content process down
      // without raising anything JavaScript can catch, so the attempt is recorded before
      // the renderer starts and a record still there at the next launch steps Tervin
      // down a rung, is the mechanism this field's own doc comment carries. On screen
      // it is only worth saying once it has happened, which is what the fallback notice
      // below does, with the rung it fell from named.
      hint={t("settings.renderer.hint")}
    >
      <div className="meta" data-testid="renderer-in-use" style={{ textWrap: "pretty" }}>
        {rendererInUse(inUse)}
      </div>

      {fellBack && (
        <div
          className="col"
          data-testid="renderer-fell-back"
          style={{
            gap: "var(--sp-2)",
            padding: "var(--sp-2)",
            border: "1px solid var(--tervin-line)",
            borderRadius: "var(--radius-chip)",
          }}
        >
          <span style={{ textWrap: "pretty" }}>
            {rendererFellBackNote(fellBack.from, fellBack.to)}
          </span>
          <div className="row" style={{ gap: "var(--sp-2)" }}>
            <Button
              variant="ghost"
              size="inline"
              testId="renderer-retry-fast"
              onClick={() => {
                resetRendererFallback();
                setFellBack(rendererFellBack());
                // Said rather than left to be noticed, because nothing on screen changes:
                // the panes already open keep the renderer they attached.
                //
                // And a pin outranks the record it just cleared, so with one in force
                // this button genuinely does not change which renderer the next pane
                // opens with. Saying that is the difference between a control and a
                // control that lies about its own effect.
                s.pushNotice(
                  pinned
                    ? `The fallback record has been cleared, but the renderer is still pinned to ${RENDERER_NAMES[pinned]}. Choose Automatic below to let Tervin try WebGL again.`
                    : t("settings.notice.fallbackCleared"),
                );
              }}
            >
              Try the fast renderer again
            </Button>
          </div>
        </div>
      )}

      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <span className="meta" style={{ width: ROW_LABEL_COLUMN }}>
          Use
        </span>
        {/* `auto` rather than `null` as the id: a segment is addressed by a string, and
            "no pin" is a choice a reader makes exactly like the other two. It is turned
            back into `null` in one place, on the way out, so nothing downstream has to
            know the control spelled it differently.

            Three options rather than four since xterm.js 6.0.0, which published no canvas
            addon. A Canvas segment beside these would be a control for a renderer no
            build can construct, which is the disabled control this product refuses more
            plainly than it refuses a missing one. */}
        <ChoiceRow
          options={[
            { id: "auto", label: t("settings.renderer.auto") },
            { id: "webgl", label: "WebGL" },
            { id: "dom", label: "DOM" },
          ]}
          value={pinned ?? "auto"}
          why={
            pinned === null
              ? t("settings.renderer.auto.why")
              : pinned === "webgl"
                ? t("settings.renderer.webgl.why")
                : t("settings.renderer.dom.why")
          }
          onChange={(id) => {
            const mode = id === "auto" ? null : (id as RendererMode);
            forceRenderer(mode);
            setPinned(mode);
            // `forceRenderer(null)` clears the fallback record too, so the section must
            // re-read it rather than keep showing a step that no longer applies.
            setFellBack(rendererFellBack());
            s.pushNotice(
              mode
                ? `Renderer pinned to ${RENDERER_NAMES[mode]}. Panes opened from now on use it; the ones already open keep the renderer they attached.`
                : t("settings.notice.rendererAutomatic"),
            );
          }}
        />
      </div>
    </Group>
  );
}
