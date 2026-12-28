/**
 * Appearance: the terminal palette, the fonts, the renderer, and everything else about how
 * a pane reads while you are working in it. The Theme and Terminal colours rows above it are
 * drawn by `SettingsSurface.tsx`.
 *
 * The design's first section, and the widest: what is here is everything today's
 * Appearance and Terminal sections held, composed on the stock `Select`,
 * `ToggleGroup`, `Switch` and the settings row.
 *
 * Everything previews live. A theme or a font change is applied as CSS variables and
 * pushed into the running terminals in place, so you judge a choice by looking at your
 * actual work rather than at a swatch.
 */

import { useEffect, useState } from "react";
import { MAX_INACTIVE_PANE_DIM, describeError, terminalIsDark, useWorkspace } from "../../lib/store";
import { PASTE_HISTORY_CAP } from "../../lib/pasteboard";
import { restoreClaim } from "../../lib/session";
import { t } from "../../lib/strings";
import { loadTabPulls, setTabPulls, useTabPulls } from "../terminal/tabpulls";
import { attachedRenderers } from "../../components/TerminalPane";
import {
  forceRenderer,
  pinnedRenderer,
  rendererFellBack,
  resetRendererFallback,
  type RendererMode,
} from "../../lib/renderer";
import { EXTENSION_HANDLE, PALETTES, findPalette, terminalSurface } from "../../design/themes";
import type { TerminalPalette } from "../../design/themes";
import { weakestPair } from "../../design/contrast";
import { surfaceFor } from "../../design/ground";
import { PaletteEditor } from "../../components/ThemeEditor";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ChoiceRow,
  Group,
  ROW_LABEL_COLUMN,
  SettingRow,
  SettingsButton,
  SwitchRow,
  TextField,
} from "./controls";
import { NewTabRows, TabStripRows } from "./newtabs";
import { TerminalImage } from "./terminalimage";
import { TerminalLook, TerminalMouse } from "./terminallook";
import { FromGhostty } from "./ghostty";
import { Dictation } from "./dictation";
import { HideSecrets } from "./hidesecrets";
import {
  RENDERER_NAMES,
  rendererFellBackNote,
  rendererInUse,
} from "./useSettings";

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

/** The cursor shapes, id to the word the menu shows. */
const CURSOR_STYLES = { block: "Block", underline: "Underline", bar: "Bar" } as const;

/** A native range, because a slider's drag and arrow-key steps are the platform's. */
const RANGE = "w-full max-w-xs accent-primary";

export function AppearanceSection() {
  const s = useWorkspace();
  const a = s.appearance;
  const pulls = useTabPulls((p) => p.on);
  useEffect(() => void loadTabPulls(), []);
  /** The palette the editor opened on, and whether it is one the user already saved. */
  const [editor, setEditor] = useState<{ base: TerminalPalette; editing: boolean } | null>(
    null,
  );

  // The palette on screen. There is one, not two: sync moves the theme now, so this
  // does not depend on what the operating system is doing.
  const applied = findPalette(a.themeId);
  const appliedIsCustom = s.customPalettes.some((p) => p.id === applied.id);
  const refresh = s.refreshExtensions;
  useEffect(() => void refresh(), [refresh]);
  /** Every palette that can be applied. */
  const choices = [...PALETTES, ...s.customPalettes, ...s.extensionPalettes];
  // The terminal surface every swatch below is drawn on, which is the one in force, except where
  // the palette brings its own.
  const terminal = terminalSurface(terminalIsDark(a, s.systemAppearance));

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
    <div className="tv flex min-w-0 flex-col">
      <Group
        label={t("settings.label.terminalPalette")}
        hint={`${PALETTES.length} full 16-colour terminal palettes ship, plus any you write. The theme above does not change them.`}
      >
        <FromGhostty field="themeId" />
        <div className="grid grid-cols-[repeat(auto-fill,minmax(196px,1fr))] gap-2">
          {choices.map((p) => {
            // Measured here rather than described. Four of the fifteen were drawn for a
            // light page, and on the well their hues read low, a fact the preview shows
            // and this number sizes: those four land under 1.5:1 and the other eleven
            // over 2.7:1, so the ordering separates them without a threshold. It is the
            // weakest pair on the surface in force, which is the one the swatch above
            // it is drawn on, and it excludes `ansi black`, a fill that measures near
            // 1:1 in every palette and so ranked all fifteen cards identically while it
            // was in.
            const surface = surfaceFor(p, terminal);
            const weakest = weakestPair(p, surface);
            return (
              <button
                key={p.id}
                onClick={() => s.setAppearance({ themeId: p.id })}
                className="flex min-w-0 flex-col overflow-hidden rounded-md border border-border text-left aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary"
                title={p.note}
                // The applied palette, as state rather than as a border colour. Fifteen
                // cards that differ only in one edge's hue is exactly the case where
                // the eye is the only reader; every other choice in this panel now says
                // which one is current, and this is the largest of them.
                aria-pressed={a.themeId === p.id}
              >
                {/* A real preview, on the terminal's own background, so what this shows is
                    what the terminal will look like rather than what the palette wishes
                    it looked like. */}
                <div className="p-2" style={{ background: surface.background }}>
                  <div className="mb-2 flex min-w-0 items-center gap-1">
                    {[p.ansi.red, p.ansi.green, p.ansi.yellow, p.ansi.blue, p.ansi.magenta, p.ansi.cyan].map(
                      (c) => (
                        <span key={c} className="size-2.5 rounded-sm" style={{ background: c }} />
                      ),
                    )}
                  </div>
                  <div
                    // The 12px floor, because this is a miniature that has to fit the
                    // swatch; the colours are the palette's own, which are data.
                    className="overflow-hidden font-mono text-xs whitespace-nowrap"
                    style={{ color: p.foreground }}
                  >
                    <span style={{ color: p.ansi.brightCyan }}>~/proj</span>{" "}
                    <span style={{ color: p.ansi.brightGreen }}>main</span>{" "}
                    <span style={{ color: p.cursor }}>❯</span> cargo test
                  </div>
                </div>
                <div className="flex min-w-0 items-center gap-2 px-2 py-1">
                  {/* Truncated, because a palette the user wrote is named by the user
                      and this card is 196px wide. Without it a long name pushed the
                      measurement beside it out of the card, which is the one thing in
                      the footer worth reading. */}
                  {/* An extension's wraps instead: its name ends in where it came from. */}
                  <span
                    className={
                      p.id.startsWith(EXTENSION_HANDLE)
                        ? "min-w-0 text-xs break-words"
                        : "min-w-0 overflow-hidden text-xs text-ellipsis whitespace-nowrap"
                    }
                  >
                    {p.name}
                  </span>
                  <div className="min-h-0 min-w-0 flex-1" />
                  {/* The measurement, not a verdict, and in the position the light/dark
                      tag used to hold: the number that says how it fares on the ground it
                      would be drawn on. */}
                  <span
                    className="text-xs text-muted-foreground tabular-nums"
                    data-testid={`palette-weakest-${p.id}`}
                  >
                    weakest {weakest.ratio.toFixed(1)}:1
                  </span>
                </div>
              </button>
            );
          })}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SettingsButton
            variant="ghost"
            size="inline"
            testId="theme-new"
            onClick={() => setEditor({ base: applied, editing: false })}
          >
            New palette
          </SettingsButton>
          {/* Edits the palette in use, and only that one. The editor previews on a panel
              rather than on the workspace, so editing a palette you cannot see beside it
              would be judging colours against the wrong background. Apply a palette to
              edit it. */}
          {appliedIsCustom && (
            <SettingsButton
              variant="ghost"
              size="inline"
              testId="theme-edit"
              onClick={() => setEditor({ base: applied, editing: true })}
            >
              Edit {applied.name}
            </SettingsButton>
          )}
          {/* One copy of the shared sentence and one condition for the clause that is
              not always true. The two branches this replaces opened with the same
              string written twice, and the second tested `customPalettes.length > 0`
            // inside a branch `appliedIsCustom` had already made redundant, so the
              third output was the shared sentence with a trailing space. */}
          <span className="text-xs text-muted-foreground">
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
        {/* The name is the `<label for>` the field draws: the group's own heading is a
            `<div>` and associates with nothing, so without it this control was announced
            as "edit text" with no name at all. */}
        <TextField
          label={t("settings.field.terminalFont")}
          testId="terminal-font-input"
          value={a.fontFamily}
          onChange={(fontFamily) => s.setAppearance({ fontFamily })}
        />
        <FromGhostty field="fontFamily" />
        <div className="flex min-w-0 flex-wrap items-center gap-2">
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
            <SettingsButton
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
            </SettingsButton>
          ))}
        </div>
        <div
          className="rounded-lg border border-terminal-border bg-terminal p-2 font-mono text-terminal-foreground"
          data-testid="terminal-font-preview"
          // A specimen of the well sitting inside a chrome panel, so it takes the well's
          // edge, ink and corner rather than the panel's: a font preview in the panel's ink
          // is unreadable on the well's ground, in the one control whose whole job is to
          // show what the face looks like in the terminal.
          style={{
            fontFamily: a.fontFamily,
            fontSize: a.fontSize,
            lineHeight: a.lineHeight,
            fontWeight: a.fontWeight,
            // The grid's own switch, so the preview shows => as the panes draw it.
            fontVariantLigatures: a.gridLigatures ? "common-ligatures" : "none",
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
        <div className="text-xs text-muted-foreground">
          If the four glyphs after the arrows show as boxes, the selected font is
          not a Nerd Font.
        </div>
      </Group>

      <div className="flex min-w-0 flex-wrap items-start gap-x-6">
        <Group label={`Size · ${a.fontSize}px`}>
          <input
            type="range"
            className={RANGE}
            min={9}
            max={24}
            value={a.fontSize}
            aria-label={t("settings.field.terminalFontSize")}
            onChange={(e) => s.setAppearance({ fontSize: Number(e.target.value) })}
          />
          <FromGhostty field="fontSize" />
        </Group>
        <Group label={`Line height · ${a.lineHeight.toFixed(2)}`}>
          <input
            type="range"
            className={RANGE}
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
            value={a.cursorStyle}
            items={CURSOR_STYLES}
            onValueChange={(id) => {
              if (id) s.setAppearance({ cursorStyle: id as typeof a.cursorStyle });
            }}
          >
            <SelectTrigger aria-label={t("settings.field.cursorStyle")} className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(CURSOR_STYLES).map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FromGhostty field="cursorStyle" />
        </Group>
      </div>

      <TerminalLook />
      <TerminalImage />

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
          className={RANGE}
          min={0}
          max={MAX_INACTIVE_PANE_DIM}
          step={0.05}
          value={a.inactivePaneDim}
          data-testid="inactive-pane-dim"
          aria-label={t("settings.field.dimInactivePanes")}
          onChange={(e) => s.setAppearance({ inactivePaneDim: Number(e.target.value) })}
        />
        <FromGhostty field="inactivePaneDim" />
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

      <div className="flex flex-col gap-3 border-t py-3">
        <SwitchRow
          on={a.cursorBlink}
          onChange={(cursorBlink) => s.setAppearance({ cursorBlink })}
          label={t("settings.label.blinkingCursor")}
        />
        <FromGhostty field="cursorBlink" />
        <SwitchRow
          on={a.copyOnSelect}
          onChange={(copyOnSelect) => s.setAppearance({ copyOnSelect })}
          label={t("settings.label.copyOnSelect")}
        />
        <FromGhostty field="copyOnSelect" />
        <TerminalMouse />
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
          on={a.guessTyping}
          onChange={(guessTyping) => s.setAppearance({ guessTyping })}
          label={t("settings.guessTyping")}
          hint={t("settings.guessTyping.hint")}
          testId="guess-typing"
        />
        <SwitchRow
          on={a.commandField}
          onChange={(commandField) => s.setAppearance({ commandField })}
          label={t("settings.commandField")}
          hint={t("settings.commandField.hint")}
          testId="command-field-switch"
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
        hint="Rows each pane keeps in memory for its lifetime. Find and Search everywhere read all of them."
      >
        <input
          type="range"
          className={RANGE}
          min={SCROLLBACK_MIN}
          max={SCROLLBACK_MAX}
          step={SCROLLBACK_STEP}
          value={a.scrollback}
          data-testid="scrollback-lines"
          aria-label={t("settings.field.scrollbackLinesPerPane")}
          onChange={(e) => s.setAppearance({ scrollback: Number(e.target.value) })}
        />
        <FromGhostty field="scrollback" />
      </Group>

      <Group label={t("settings.label.emojiWidths")} hint={t("settings.graphemes.hint")}>
        <SwitchRow
          on={a.graphemes}
          onChange={(graphemes) => s.setAppearance({ graphemes })}
          label={a.graphemes ? "Measured by grapheme cluster" : "Measured one character at a time"}
          hint="Draws a flag, a skin tone or a ZWJ family as one two-cell character."
          testId="graphemes"
        />
      </Group>

      {/* #971. */}
      <Group label="Command colours">
        <SwitchRow
          on={a.commandColours}
          onChange={(commandColours) => s.setAppearance({ commandColours })}
          label="Colour the command as you type it"
          hint="In zsh and bash, unless your shell already colours the line. In zsh a program that does not exist gets a dotted underline; where Tervin cannot tell, nothing is drawn. Nothing is sent to the shell."
          testId="command-colours"
        />
      </Group>

      <HideSecrets />
      <Dictation />

      <Group
        label={t("settings.label.ligaturesInTheInterface")}
        // Two switches because they reach different text, and the hint says where the
        // grid's stops: only the sequences `lib/ligatures` joins.
        hint={t("settings.ligatures.hint")}
      >
        <SwitchRow
          on={a.ligatures}
          onChange={(ligatures) => s.setAppearance({ ligatures })}
          label={a.ligatures ? "On for interface text" : "Off"}
          hint={t("settings.ligatures.toggle")}
        />
        <SwitchRow
          on={a.gridLigatures}
          onChange={(gridLigatures) => s.setAppearance({ gridLigatures })}
          label={a.gridLigatures ? "On in the terminal grid" : "Off in the terminal grid"}
          hint="Joins => != and the like in panes, where the font draws them as one glyph."
          testId="grid-ligatures"
        />
        <div
          // Chrome material, and deliberately not the well's: this previews Tervin's own
          // monospaced text, which is drawn on panels (a Block, a diff, a command line).
          className="rounded-md border p-2 font-mono"
          data-testid="interface-ligature-preview"
          // Bound to the variable itself, never to `a.ligatures`, so a preview cannot come
          // to disagree with the interface it previews.
          style={{ fontVariantLigatures: "var(--mono-ligatures)" }}
        >
          {"|=> != >= <= --> ~/proj"}
        </div>
      </Group>

      <RendererField />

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
            // Asked for now rather than at the next save, and said once it has answered:
            // switching this off deletes what was saved, and that is not something to find
            // out afterwards.
            if (!restoreSession) void s.forgetSession();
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
        <div className="max-w-[68ch] text-xs text-muted-foreground" data-testid="reduced-motion-note">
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
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground" style={{ width: ROW_LABEL_COLUMN }}>Tabs</span>
          <ChoiceRow
            options={(["top", "bottom", "left", "right"] as const).map((pos) => ({
              id: pos,
              label: pos,
            }))}
            value={a.tabBarPosition}
            onChange={(tabBarPosition) => s.setAppearance({ tabBarPosition })}
          />
        </div>
        <TabStripRows />

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground" style={{ width: ROW_LABEL_COLUMN }}>
            {t("settings.label.sideTabs")}
          </span>
          {(
            [
              ["sideTabFolder", "folder"],
              ["sideTabBranch", "branch"],
              ["sideTabChanges", "changes"],
              ["sideTabAgent", "agent"],
            ] as const
          ).map(([field, name]) => (
            <SwitchRow
              key={field}
              on={a[field]}
              onChange={(on) => s.setAppearance({ [field]: on })}
              label={t(`settings.sideTab.${name}`)}
            />
          ))}
          <SwitchRow
            on={pulls}
            onChange={(on) =>
              void setTabPulls(on).catch((e) => s.pushNotice(t("app.notice.tabPulls", { reason: describeError(e) })))
            }
            label={t("settings.sideTab.pull")}
            hint={t("settings.sideTab.pull.hint")}
            testId="side-tab-pull-requests"
          />
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground" style={{ width: ROW_LABEL_COLUMN }}>
            {t("settings.label.tabCycle")}
          </span>
          <ChoiceRow
            options={[
              { id: "recent" as const, label: t("settings.tabCycle.recent") },
              { id: "position" as const, label: t("settings.tabCycle.position") },
            ]}
            value={a.tabCycle}
            onChange={(tabCycle) => s.setAppearance({ tabCycle })}
            why={t(`settings.tabCycle.${a.tabCycle}.why`)}
          />
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground" style={{ width: ROW_LABEL_COLUMN }}>New terminal</span>
          {/* The two sentences that were per-option tooltips are the one under the row
              now, for the option in force: a `title` is unreadable by touch, by keyboard,
              and by anyone who does not hover. */}
          <ChoiceRow
            options={[
              { id: "tab" as const, label: "New tab" },
              { id: "pane" as const, label: "New pane" },
              { id: "window" as const, label: "New window" },
            ]}
            value={a.newButtonAction}
            onChange={(newButtonAction) => s.setAppearance({ newButtonAction })}
            why={t(`settings.newTerminal.${a.newButtonAction}`)}
          />
        </div>

        <NewTabRows />

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground" style={{ width: ROW_LABEL_COLUMN }}>File explorer</span>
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
        <div className="text-xs text-pretty text-muted-foreground">
          {/* Says what a click does, and says the half a reader of a *settings* row
              cannot see from here: that the path is still reachable, from a control the
              row beside the name carries. The safety property travels with that control
              rather than with the click, which is the whole of what changed: a click
              used to type the path, and the promise of no Return had to move with the
              behaviour instead of being left standing over a press that stopped keeping
              it. One wording per guarantee is the rule; this is the same guarantee as
              `FileExplorer.tsx`'s footer, said about the same control. */}
          Clicking a file opens it in a panel. <strong>Copy path</strong> beside the name
          types the shell-quoted path at the focused pane&rsquo;s prompt with no Return.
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
        <div className="text-xs text-pretty text-muted-foreground">
          {/* Default is native on purpose: guessing wrong makes a text box eat
              keystrokes, which is worse than not guessing. */}
          {a.composerMode === "vim"
            ? t("settings.composer.vim.note")
            : a.composerMode === "emacs"
              ? t("settings.composer.emacs.note")
              : t("settings.composer.native.note")}
        </div>
        <SwitchRow
          on={a.editorVim}
          onChange={(editorVim) => s.setAppearance({ editorVim })}
          label={t("settings.label.editorVim")}
          hint={t("settings.editorVim.hint")}
        />
        <SwitchRow
          on={a.fileAutosave}
          onChange={(fileAutosave) => s.setAppearance({ fileAutosave })}
          label={t("settings.label.fileAutosave")}
          hint={t("settings.fileAutosave.hint")}
        />
        <SwitchRow
          on={a.formatOnSave}
          onChange={(formatOnSave) => s.setAppearance({ formatOnSave })}
          label={t("settings.label.formatOnSave")}
          hint={t("settings.formatOnSave.hint")}
        />
      </Group>
    </div>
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
      <div className="text-xs text-pretty text-muted-foreground" data-testid="renderer-in-use">
        {rendererInUse(inUse)}
      </div>

      {fellBack && (
        <div
          className="flex min-w-0 flex-col gap-2 rounded-md border p-2"
          data-testid="renderer-fell-back"
        >
          <span className="text-pretty">
            {rendererFellBackNote(fellBack.from, fellBack.to)}
          </span>
          <div className="flex min-w-0 items-center gap-2">
            <SettingsButton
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
            </SettingsButton>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground" style={{ width: ROW_LABEL_COLUMN }}>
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
                ? `Renderer pinned to ${RENDERER_NAMES[mode]}. Panes opened from now on use it; the ones already open keep the renderer they attached${mode === "dom" ? " until they have been out of sight for a minute" : ""}.`
                : t("settings.notice.rendererAutomatic"),
            );
          }}
        />
      </div>
    </Group>
  );
}
