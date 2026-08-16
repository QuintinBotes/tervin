/**
 * Settings.
 *
 * Everything here previews live. A theme or font change is applied as CSS
 * variables and pushed into the running terminals in place, so you judge a choice
 * by looking at your actual work rather than at a swatch.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import {
  MAX_INACTIVE_PANE_DIM,
  activeThemeId,
  describeError,
  describeHost,
  remoteIntegrationKey,
  useKeymap,
  useWorkspace,
  type RemoteIntegrationAnswer,
} from "../lib/store";
import { ProjectInstructions } from "./ProjectInstructions";
import { Triggers } from "./Triggers";
import { PASTE_HISTORY_CAP } from "../lib/pasteboard";
import {
  DISCLOSURE_LEVELS,
  DISCLOSURE_NAMES,
  DISCLOSURE_READS_TODAY,
  DISCLOSURE_NOTES,
} from "../lib/disclosure";
import { restoreClaim } from "../lib/session";
// The tier vocabulary is shared with the inspector's meta line, which draws the rung
// without the name — one table rather than two that can disagree about which runtime
// sits on which rung.
import { tierLabel } from "../lib/threadstate";
import { attachedRenderers } from "./TerminalPane";
import {
  forceRenderer,
  pinnedRenderer,
  rendererFellBack,
  resetRendererFallback,
  type RendererMode,
} from "../lib/renderer";
import { THEMES, findTheme, themeExists } from "../design/themes";
import type { Theme } from "../design/themes";
import { ThemeEditor } from "./ThemeEditor";
import {
  ACTION_STATUS,
  DEFAULT_BINDINGS,
  KEY_CONTEXTS,
  Keymap,
  chordFromAccelerator,
  chordFromEvent,
  formatChord,
  mergeBindings,
  parseChord,
  refusedAsGlobalHotkey,
  reservedByTerminal,
  sameChord,
  toAccelerator,
  type BindingOverrides,
} from "../lib/keymap";

type Section =
  | "appearance"
  | "keys"
  | "shell"
  | "terminals"
  | "agents"
  | "triggers"
  | "rules"
  | "macos"
  | "about";

const SECTIONS: [Section, string][] = [
  ["appearance", "Appearance"],
  ["keys", "Keyboard"],
  ["shell", "Shell integration"],
  // "Terminal profiles" in full, never "Profiles": the Agents section below has
  // profiles of its own that mean something else entirely, and one word for both is
  // how a user ends up editing the wrong file.
  ["terminals", "Terminal profiles"],
  ["agents", "Agents"],
  // Beside Tervin Rules, and above it, because the two are the same subject read in
  // order: what starts without being typed, and what is allowed to start.
  ["triggers", "Triggers"],
  ["rules", "Tervin Rules"],
  // Below the rules and above About, because it is read the same way About is: a list of
  // what this build does on this machine, not a list of things to change.
  ["macos", "macOS"],
  ["about", "About"],
];

export function SettingsPanel() {
  const s = useWorkspace();
  const [section, setSection] = useState<Section>("appearance");
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Take the keyboard on open. Without this, focus stays in the terminal pane
  // underneath and everything typed here — including Return — goes to the shell.
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      data-testid="settings-dialog"
      tabIndex={-1}
      onClick={() => s.setSettings(false)}
      style={{
        position: "fixed",
        inset: 0,
        background: "color-mix(in srgb, var(--tervin-bg) 70%, transparent)",
        display: "grid",
        placeItems: "center",
        padding: "var(--sp-6)",
        zIndex: 150,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="row"
        style={{
          width: "min(940px, 96vw)",
          height: "min(660px, 88vh)",
          background: "var(--tervin-panel)",
          border: "1px solid var(--tervin-line)",
          borderRadius: "var(--radius-lg)",
          overflow: "hidden",
          alignItems: "stretch",
        }}
      >
        <nav
          className="col"
          style={{
            width: 178,
            borderRight: "1px solid var(--tervin-line)",
            padding: "var(--sp-2)",
            flex: "none",
            gap: 1,
          }}
        >
          {SECTIONS.map(([id, label]) => (
            <button
              key={id}
              className="btn btn-ghost"
              data-testid={`settings-nav-${id}`}
              onClick={() => setSection(id)}
              style={{
                justifyContent: "flex-start",
                background: section === id ? "var(--tervin-raised)" : "transparent",
                color: section === id ? "var(--tervin-ink)" : "var(--tervin-muted)",
              }}
            >
              {label}
            </button>
          ))}
          <div className="grow" />
          <button
            className="btn"
            data-testid="settings-close-button"
            onClick={() => s.setSettings(false)}
          >
            Close
          </button>
        </nav>

        <div className="grow" style={{ overflow: "auto", padding: "var(--sp-4)", minHeight: 0 }}>
          {section === "appearance" && <AppearanceSection />}
          {section === "keys" && <KeysSection />}
          {section === "shell" && <ShellSection />}
          {section === "terminals" && <TerminalProfilesSection />}
          {section === "agents" && <AgentsSection />}
          {section === "triggers" && <Triggers />}
          {section === "rules" && <RulesSection />}
          {/* The one row this section reports as built is configured in Appearance, and
              it must not gain a second control here — two switches for one setting is
              two places to disagree about which one is in force. So the row navigates
              instead, which is why the section needs the panel's own section state. */}
          {section === "macos" && <MacosSection onOpenAppearance={() => setSection("appearance")} />}
          {section === "about" && <AboutSection />}
        </div>
      </div>
    </div>
  );
}

/**
 * Follow the operating system's light/dark setting.
 *
 * Three states, and the third is why this is a component rather than another `Toggle`
 * in the list below. Tervin either has observed the system setting, has not asked yet,
 * or asked and could not be answered — and only the first two are a switch. A host that
 * cannot report its appearance gets a sentence saying so, because a toggle that would
 * never move is the silent dead end this product rejects by name.
 *
 * The observation is shown beside the switch on purpose. "Follow the system" is a
 * promise about something the user cannot see Tervin seeing, and naming what was
 * observed is what makes it checkable rather than trusted.
 */
function SystemThemeSync({ choices }: { choices: Theme[] }) {
  const s = useWorkspace();
  const a = s.appearance;
  const system = s.systemAppearance;

  if (system === "unreadable") {
    return (
      <div data-testid="theme-sync-unavailable">
        <Field
          label="Follow the system light/dark setting · not available"
          hint="This machine did not answer when Tervin asked which way round it is set — the window theme is a macOS 10.14 feature, and a host that cannot report it cannot be followed. The theme stays the one you chose below."
        >
          {null}
        </Field>
      </div>
    );
  }

  return (
    <Field
      label="Follow the system light/dark setting"
      hint="Switches between the two themes below when the operating system changes appearance. A program that asked to be told — anything that set DEC mode 2031 — is sent the change as well, so a TUI restyles itself instead of drawing dark text on a light background."
    >
      <Toggle
        checked={a.themeSync}
        onChange={(themeSync) => s.setAppearance({ themeSync })}
        label="Follow the system"
        testId="theme-sync"
        // What was actually observed, named. `null` is startup and nothing else: the
        // system is read once before the first paint, so this settles immediately.
        hint={
          system === null
            ? "the system setting has not been read yet"
            : `the system is currently ${system}`
        }
      />

      {a.themeSync && (
        <div className="row" style={{ gap: "var(--sp-4)", flexWrap: "wrap" }}>
          <label className="row" style={{ gap: "var(--sp-2)" }}>
            <span className="meta">Light</span>
            <select
              data-testid="theme-sync-light"
              aria-label="Theme while the system is light"
              value={a.lightThemeId}
              onChange={(e) => s.setAppearance({ lightThemeId: e.target.value })}
            >
              {choices.map((t) => (
                // The theme's own light/dark tag is in the label rather than the list
                // being filtered by it. Pairing two dark themes is a legitimate thing
                // to want — a dimmer one at night — and a filter would make that
                // impossible while a tag only makes it visible.
                <option key={t.id} value={t.id}>
                  {t.name} · {t.appearance}
                </option>
              ))}
            </select>
          </label>
          <label className="row" style={{ gap: "var(--sp-2)" }}>
            <span className="meta">Dark</span>
            <select
              data-testid="theme-sync-dark"
              aria-label="Theme while the system is dark"
              value={a.darkThemeId}
              onChange={(e) => s.setAppearance({ darkThemeId: e.target.value })}
            >
              {choices.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {t.appearance}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </Field>
  );
}

function AppearanceSection() {
  const s = useWorkspace();
  const a = s.appearance;
  /** The theme the editor opened on, and whether it is one the user already saved. */
  const [editor, setEditor] = useState<{ base: Theme; editing: boolean } | null>(null);

  // The theme actually on screen, which is the manual one only while sync is off. The
  // editor opens on it for the reason stated beside the Edit button: you cannot judge
  // colours against a background you are not looking at.
  const applied = findTheme(activeThemeId(a, s.systemAppearance));
  const appliedIsCustom = s.customThemes.some((t) => t.id === applied.id);
  /** Every theme that can be put on either half of the sync pair. */
  const choices = [...THEMES, ...s.customThemes];

  // In place of the section rather than over it. Settings is already a dialog holding
  // the keyboard, and a second overlay inside the first would need its own answer to
  // what Escape closes.
  if (editor) {
    return (
      <ThemeEditor
        base={editor.base}
        editing={editor.editing}
        onClose={() => setEditor(null)}
      />
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      {/* Spec 19.4, and the row onboarding's third step sets. First in the section
          because it is the coarsest thing here — it decides how much of everything else
          Tervin says — and because a user who arrives looking for it arrives from the
          status rail, which names the level and nothing else about where to change it.

          No new section: Appearance already owns what the workspace looks like, and a
          section of one row would make the level look like a subsystem rather than a
          preference. */}
      <Field
        label="How much Tervin explains"
        hint="It only affects explanation. No level removes a safety confirmation and none of them changes what an agent is allowed to do — that is the Rules section, and it is a separate question."
      >
        <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
          {DISCLOSURE_LEVELS.map((level) => (
            <button
              key={level}
              className="btn"
              data-testid={`disclosure-${level}`}
              // Pressed as well as coloured. The rows below this one mark their choice
              // with a border alone, which is a fact only available to someone who can
              // see the border; this row is the one a screen-reader user is most likely
              // to be looking for, since it is what decides how much they are read.
              aria-pressed={s.disclosure === level}
              title={DISCLOSURE_NOTES[level]}
              onClick={() => s.setDisclosure(level)}
              style={{
                borderColor: s.disclosure === level ? "var(--tervin-accent)" : undefined,
                color: s.disclosure === level ? "var(--tervin-accent)" : undefined,
              }}
            >
              {DISCLOSURE_NAMES[level]}
            </button>
          ))}
        </div>
        {/* The chosen level's own sentence, under the row rather than only in a
            tooltip: a title attribute is not readable by touch, by keyboard, or by
            anyone who does not hover, and this is the one setting whose whole subject
            is how much gets said out loud.

            Followed by what actually reads it. Exactly one surface does, and every other
            surface is identical at all three levels — so a picker that stopped at the
            sentence above would be describing behaviour Tervin does not have, in the
            panel whose whole job is to say what it does. */}
        <div className="meta" style={{ marginTop: "var(--sp-2)", maxWidth: "68ch", textWrap: "pretty" }}>
          {DISCLOSURE_NOTES[s.disclosure]}
        </div>
        <div
          className="meta"
          data-testid="disclosure-reads-today"
          style={{ maxWidth: "68ch", textWrap: "pretty" }}
        >
          {DISCLOSURE_READS_TODAY}
        </div>
      </Field>

      {/* Here rather than in About, beside the level first run's third step sets: this
          is the only route back into the flow once it has been left, and somebody
          looking for it is looking for the setting they remember answering.

          Settings closes with it, because the flow is an overlay and two of them at
          once would need a second answer to what Escape closes. Nothing is asked about
          the stored row first — "Run setup again" is a request, and a button that
          quietly declined because the profile had already been through it would be the
          silent dead control `DESIGN.md` rejects outright. */}
      {/* The hint said "it reads and reports; nothing on this machine is changed by
          running it", which was true of the flow when only the reading half existed and
          stopped being true when applying landed. A route back into a flow that can now
          write `agents.toml` must not open with a promise that it cannot. What it says
          instead is which step writes and which control does it, because that is the
          fact somebody pressing this button needs. */}
      <Field
        label="First-run setup"
        hint="Three steps: what Tervin can see on this machine, what of that to bring across, and how much it explains. Step 2 writes nothing until you press Apply and continue, and then only what you left ticked; step 3 sets the level above."
      >
        <div>
          <button
            className="btn btn-sm"
            data-testid="run-onboarding-again"
            onClick={() => {
              s.beginOnboarding();
              s.setSettings(false);
            }}
          >
            Run setup again
          </button>
        </div>
      </Field>

      <SystemThemeSync choices={choices} />

      <Field
        label="Theme"
        hint={
          a.themeSync
            ? `${THEMES.length} themes ship, plus any you write. Sync is on, so the theme in use comes from the pair above — this is the one that applies when sync is off.`
            : `${THEMES.length} themes ship, plus any you write. Each carries a full 16-colour terminal palette, so prompt frameworks like powerlevel10k and starship render correctly.`
        }
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(196px, 1fr))", gap: "var(--sp-2)" }}>
          {choices.map((t) => (
            <button
              key={t.id}
              onClick={() => s.setAppearance({ themeId: t.id })}
              className="col"
              title={t.note}
              style={{
                border: `1px solid ${a.themeId === t.id ? "var(--tervin-accent)" : "var(--tervin-line)"}`,
                borderRadius: "var(--radius-md)",
                overflow: "hidden",
                textAlign: "left",
              }}
            >
              {/* A real preview: the theme's own surfaces and ANSI colours. */}
              <div style={{ background: t.surface.terminalBg, padding: "var(--sp-2)" }}>
                <div className="row" style={{ gap: 3, marginBottom: 6 }}>
                  {[t.ansi.red, t.ansi.green, t.ansi.yellow, t.ansi.blue, t.ansi.magenta, t.ansi.cyan].map(
                    (c) => (
                      <span key={c} style={{ width: 10, height: 10, borderRadius: 2, background: c }} />
                    ),
                  )}
                </div>
                <div
                  className="mono"
                  // A literal rather than a --text-* rung, and clear of the 10.5px
                  // floor either way: this is a miniature of the terminal, sized so
                  // the prompt fits the swatch. Pointing it at a rung would couple
                  // the sample's size to a chrome role it has nothing to do with.
                  style={{ color: t.surface.terminalFg, fontSize: 11, whiteSpace: "nowrap", overflow: "hidden" }}
                >
                  <span style={{ color: t.ansi.brightCyan }}>~/proj</span>{" "}
                  <span style={{ color: t.ansi.brightGreen }}>main</span>{" "}
                  <span style={{ color: t.surface.accent }}>❯</span> cargo test
                </div>
              </div>
              <div className="row" style={{ padding: "var(--sp-1) var(--sp-2)", background: t.surface.panel }}>
                <span style={{ color: t.surface.ink, fontSize: "var(--text-meta)" }}>{t.name}</span>
                <div className="grow" />
                <span style={{ color: t.surface.muted, fontSize: "var(--text-chip)" }}>
                  {t.appearance}
                </span>
              </div>
            </button>
          ))}
        </div>
        <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)" }}>
          <button
            className="btn"
            data-testid="theme-new"
            onClick={() => setEditor({ base: applied, editing: false })}
          >
            New theme
          </button>
          {/* Edits the theme in use, and only that one. The editor previews on a panel
              rather than on the workspace, so editing a theme you cannot see beside it
              would be judging colours against the wrong background. Apply a theme to
              edit it. */}
          {appliedIsCustom && (
            <button
              className="btn"
              data-testid="theme-edit"
              onClick={() => setEditor({ base: applied, editing: true })}
            >
              Edit {applied.name}
            </button>
          )}
          <span className="meta">
            {appliedIsCustom
              ? "Starts from the applied theme. Import a theme file from inside the editor."
              : `Starts from the applied theme. Import a theme file from inside the editor. ${
                  s.customThemes.length > 0
                    ? "To change a theme you wrote, apply it first."
                    : ""
                }`}
          </span>
        </div>
      </Field>

      <Field
        label="Terminal font"
        hint="A Nerd Font is needed for powerlevel10k and starship glyphs. Without one, prompts show replacement boxes — that is a missing font, not a broken prompt."
      >
        <input
          value={a.fontFamily}
          data-testid="terminal-font-input"
          onChange={(e) => s.setAppearance({ fontFamily: e.target.value })}
          style={{ width: "100%" }}
          spellCheck={false}
        />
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
            <button
              key={font}
              className="btn"
              onClick={() => s.setAppearance({ fontFamily: `"${font}", ui-monospace, monospace` })}
              style={{ fontFamily: `"${font}", monospace` }}
            >
              {font}
            </button>
          ))}
        </div>
        <div
          className="mono"
          data-testid="terminal-font-preview"
          style={{
            marginTop: "var(--sp-2)",
            padding: "var(--sp-2)",
            border: "1px solid var(--tervin-line)",
            borderRadius: "var(--radius-sm)",
            background: "var(--tervin-terminal-bg)",
            fontFamily: a.fontFamily,
            fontSize: a.fontSize,
            lineHeight: a.lineHeight,
            // Pinned off, overriding the `.mono` rule: the grid is drawn cell by
            // cell by xterm, which does no ligature shaping. A preview showing
            // => as one glyph would promise a terminal that cannot deliver it.
            fontVariantLigatures: "none",
          }}
        >
          {"0Oo1lI |=> != >= <= --> ~/proj       日本語 🚀"}
        </div>
        <div className="meta" style={{ marginTop: "var(--sp-1)" }}>
          If the four glyphs after the arrows show as boxes, the selected font is
          not a Nerd Font.
        </div>
      </Field>

      <div className="row" style={{ gap: "var(--sp-5)", flexWrap: "wrap", alignItems: "flex-start" }}>
        <Field label={`Size · ${a.fontSize}px`}>
          <input
            type="range"
            min={9}
            max={24}
            value={a.fontSize}
            onChange={(e) => s.setAppearance({ fontSize: Number(e.target.value) })}
          />
        </Field>
        <Field label={`Line height · ${a.lineHeight.toFixed(2)}`}>
          <input
            type="range"
            min={1}
            max={2}
            step={0.05}
            value={a.lineHeight}
            onChange={(e) => s.setAppearance({ lineHeight: Number(e.target.value) })}
          />
        </Field>
        <Field label="Cursor">
          <select
            value={a.cursorStyle}
            onChange={(e) => s.setAppearance({ cursorStyle: e.target.value as typeof a.cursorStyle })}
          >
            <option value="block">Block</option>
            <option value="underline">Underline</option>
            <option value="bar">Bar</option>
          </select>
        </Field>
      </div>

      <Field
        // "Off" rather than "0%": a slider at one end reads as a setting that is doing
        // nothing to a small degree, and this one is doing nothing at all.
        label={`Dim inactive panes · ${
          a.inactivePaneDim > 0 ? `${Math.round(a.inactivePaneDim * 100)}%` : "off"
        }`}
        hint={`Panes without the keyboard fade toward the terminal background. Off by default; it earns its place at four panes. It stops at ${Math.round(
          MAX_INACTIVE_PANE_DIM * 100,
        )}% because the fade covers the bell's mark on the pane border too, and a bell that rang where you were not looking is the one worth seeing.`}
      >
        <input
          type="range"
          min={0}
          max={MAX_INACTIVE_PANE_DIM}
          step={0.05}
          value={a.inactivePaneDim}
          data-testid="inactive-pane-dim"
          aria-label="Dim inactive panes"
          onChange={(e) => s.setAppearance({ inactivePaneDim: Number(e.target.value) })}
        />
      </Field>

      {/* The other two thirds of 05.4, refused where the slider would be.

          Someone comparing Tervin to Warp looks for opacity and blur next to the
          dimming control, and finding nothing there reads as an oversight rather
          than a decision. The row is the whole statement — there is no control,
          because there is nothing to turn on.

          The facts behind it, so this is checkable rather than asserted:
          tauri-utils 2.9.3 documents `windowEffects` as "requires the window to be
          transparent" (config.rs:2097) and warns beside `transparent` itself that
          using private APIs on macOS prevents App Store acceptance
          (config.rs:2020-2023). It is a compile-time gate — tauri 2.11.5 puts
          `#[cfg(any(not(target_os = "macos"), feature = "macos-private-api"))]` on
          `WindowBuilder::transparent` (window/mod.rs:909) and offers no setter to
          turn it on later. So both settings go through one build-wide switch, and
          `settings.translucency.dom.test.tsx` asserts the build has not quietly
          acquired it — a refusal stated here while the flag was on would be the
          honesty rule broken where it is hardest to see. */}
      <div data-testid="window-translucency">
        <Field
          label="Window opacity and background blur · not offered"
          hint="Both need a transparent window, which on macOS is a private API: Tauri compiles it in build-wide behind macOSPrivateApi and warns that an app carrying it cannot be accepted to the App Store. The blur it buys is a frosted panel behind the webview, a surface Tervin draws nowhere. Fading the terminal inside an opaque window needs no flag and is worse: it would show Tervin's own background rather than the desktop, so that stand-in is not offered either."
        >
          {null}
        </Field>
      </div>

      <div className="col" style={{ gap: "var(--sp-2)" }}>
        <Toggle
          checked={a.cursorBlink}
          onChange={(cursorBlink) => s.setAppearance({ cursorBlink })}
          label="Blinking cursor"
        />
        <Toggle
          checked={a.copyOnSelect}
          onChange={(copyOnSelect) => s.setAppearance({ copyOnSelect })}
          label="Copy on select"
        />
        <Toggle
          checked={a.scrollOnInput}
          onChange={(scrollOnInput) => s.setAppearance({ scrollOnInput })}
          label="Jump to the bottom when you type"
          hint="xterm's own behaviour, on by default: a keystroke returns the viewport to the live end. It says nothing about output. A pane you have scrolled up stays where you put it either way — output never drags the view along — and the strip on the pane's bottom edge says how far behind it has fallen."
        />
        <Toggle
          checked={a.visualBell}
          onChange={(visualBell) => s.setAppearance({ visualBell })}
          label="Visual bell"
          hint="A program's bell marks the pane border for a moment, and marks the tab when it rang somewhere other than the pane you are in."
        />
        <Toggle
          checked={a.audibleBell}
          onChange={(audibleBell) => s.setAppearance({ audibleBell })}
          label="Audible bell"
          hint="Plays a short tone at your system output volume. Off by default because a shell rings on every ambiguous completion."
        />
        <Toggle
          checked={a.keyHints}
          onChange={(keyHints) => s.setAppearance({ keyHints })}
          label="Keyboard hint bar"
          hint="A row above the status rail naming the bindings that apply where the keyboard is: the pane's while a pane has it, the overlay's while one is open. It lists what fits and says how many it left out. The bar's own Hide control switches this back off."
        />
      </div>

      <Field
        label="Ligatures in the interface"
        hint="Applies to Tervin's own monospaced text — Blocks, diffs, command lines in the Deck and the palette. It does not reach the terminal grid, which xterm draws one cell at a time with no ligature shaping; that stays unligated whatever this says."
      >
        <Toggle
          checked={a.ligatures}
          onChange={(ligatures) => s.setAppearance({ ligatures })}
          label={a.ligatures ? "On for interface text" : "Off"}
          hint="Renders => and != as single glyphs, where the font provides them."
        />
        <div
          className="mono"
          data-testid="interface-ligature-preview"
          style={{
            padding: "var(--sp-2)",
            border: "1px solid var(--tervin-line)",
            borderRadius: "var(--radius-sm)",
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
      </Field>

      <RendererField />

      {/* What this promises depends on who owns the pseudo-terminals, which is why the
          sentence is chosen rather than written here. A window that owns its own loses
          them on exit; a window whose panes are in a daemon can ask for them back. The
          second wording is only reachable because a daemon answered a handshake — a
          capability upgraded by evidence, never by configuration — and it still refuses
          to say how the restore will go, because that is settled pane by pane at the
          next launch. See `restoreClaim`. */}
      <Field
        label="Reopen last session"
        // Chained through `supervisor` as well as `environment`: this reads a value that
        // crossed IPC, and the weaker claim is the right answer to a shape that did not
        // carry one — the same reason `null` means the window's wording below.
        hint={restoreClaim(s.environment?.supervisor?.kind ?? null)}
      >
        <Toggle
          checked={a.restoreSession}
          onChange={(restoreSession) => {
            s.setAppearance({ restoreSession });
            // Said now rather than discovered later: switching this off deletes what was
            // saved, and that is not something to find out afterwards.
            if (!restoreSession) {
              s.pushNotice(
                "Saved layout and terminal output have been deleted. New sessions will not be saved.",
              );
            }
          }}
          label={a.restoreSession ? "Reopening the last session" : "Starting with one empty pane"}
        />
      </Field>

      <Field
        label="Paste history"
        hint={`What you copy or paste inside Tervin is kept, so the paste-history picker can put it back — the palette and the keyboard reference name its chord, which is why this row does not. It is not the system clipboard's history: Tervin cannot read that and does not watch it, so anything copied in another application is absent. The list is held in memory only — never in the database, never on disk — is capped at ${PASTE_HISTORY_CAP} entries, and is gone when Tervin quits. It holds whatever was on the clipboard, which routinely includes a password or a token, so switching this off empties it immediately rather than at the next launch.`}
      >
        <Toggle
          checked={a.pasteHistory}
          onChange={(pasteHistory) => {
            s.setAppearance({ pasteHistory });
            // Said now rather than discovered later, the same as the session control
            // above: switching this off deletes what was already held, and finding that
            // out afterwards is not the same as being told.
            if (!pasteHistory) {
              s.pushNotice(
                "Paste history has been emptied. Nothing further will be kept.",
              );
            }
          }}
          label={a.pasteHistory ? `Keeping the last ${PASTE_HISTORY_CAP}` : "Keeping nothing"}
        />
      </Field>

      {/* Both halves of what a screen-reader user has to know, in one row because they
          are one question: the terminal grid and the workspace around it are read by
          different mechanisms, and a switch that only said "screen reader mode" would
          imply it covers both. The motion line below carries no control on purpose —
          macOS owns that setting, and a second switch here could disagree with it. */}
      <Field
        label="Accessibility"
        hint="The workspace chrome — the command bar, the Deck, a Thread's timeline, the status rail and the approval sheet — carries roles and names, and the waiting count is a live region, so an agent stopping to ask something is announced rather than only drawn. The terminal grid is read a different way, which is the switch below."
      >
        <Toggle
          checked={a.screenReaderMode}
          onChange={(screenReaderMode) => s.setAppearance({ screenReaderMode })}
          testId="screen-reader-mode"
          label={
            a.screenReaderMode ? "Announcing terminal output" : "Terminal output is not announced"
          }
          hint="xterm's own accessibility buffer: the lines the terminal draws are mirrored into a live region a screen reader can read. Off by default because the mirror is extra work on every line of output, and a build running `cargo` produces thousands. It covers the grid only; nothing else in Tervin depends on it."
        />
        <div className="meta" data-testid="reduced-motion-note" style={{ maxWidth: "68ch" }}>
          Motion follows System Settings → Accessibility → Display → Reduce motion. With
          it on, Tervin declares no transition or animation of its own — a pane's bell
          still marks its border for the same moment, it simply does not fade. A program
          drawing its own animation inside the terminal is unaffected: that is the
          program's output, and Tervin does not edit it.
        </div>
      </Field>

      <Field
        label="Layout"
        hint="Where the tab strip and the file explorer live. A vertical tab strip is the only arrangement that stays readable with twenty tabs open, which is why all four sides are offered rather than just top and bottom."
      >
        <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
          <span className="meta" style={{ width: 90 }}>Tabs</span>
          {(["top", "bottom", "left", "right"] as const).map((pos) => (
            <button
              key={pos}
              className="btn"
              onClick={() => s.setAppearance({ tabBarPosition: pos })}
              style={{
                borderColor: a.tabBarPosition === pos ? "var(--tervin-accent)" : undefined,
                color: a.tabBarPosition === pos ? "var(--tervin-accent)" : undefined,
              }}
            >
              {pos}
            </button>
          ))}
        </div>

        <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)", flexWrap: "wrap" }}>
          <span className="meta" style={{ width: 90 }}>The + button</span>
          {(
            [
              ["tab", "New tab"],
              ["pane", "New pane"],
            ] as const
          ).map(([action, label]) => (
            <button
              key={action}
              className="btn"
              onClick={() => s.setAppearance({ newButtonAction: action })}
              title={
                action === "tab"
                  ? "A new tab, with a shell in it"
                  : "Split the focused pane instead of opening a tab"
              }
              style={{
                borderColor:
                  a.newButtonAction === action ? "var(--tervin-accent)" : undefined,
                color: a.newButtonAction === action ? "var(--tervin-accent)" : undefined,
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)", flexWrap: "wrap" }}>
          <span className="meta" style={{ width: 90 }}>File explorer</span>
          <Toggle
            checked={a.explorerVisible}
            onChange={(explorerVisible) => s.setAppearance({ explorerVisible })}
            label="Show"
          />
          {a.explorerVisible &&
            (["left", "right"] as const).map((side) => (
              <button
                key={side}
                className="btn"
                onClick={() => s.setAppearance({ explorerSide: side })}
                style={{
                  borderColor: a.explorerSide === side ? "var(--tervin-accent)" : undefined,
                  color: a.explorerSide === side ? "var(--tervin-accent)" : undefined,
                }}
              >
                {side}
              </button>
            ))}
        </div>
        <div className="meta" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
          {/* Says what a click does, because "inserts the path" is not the guess most
              people would make of a file tree. */}
          Clicking a file in the explorer types its path into the focused pane rather
          than opening an editor — this is a terminal, and a path is usually wanted
          inside a command.
        </div>
      </Field>

      <Field
        label="Prompt editing"
        hint="How the agent prompt box behaves. This affects the composer only — vim, emacs, and everything else in a terminal pane always get every keystroke untouched. ⌘⏎ sends in every mode; plain ⏎ is a newline, because a prompt is usually several lines."
      >
        <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
          {(
            [
              ["native", "Native", "Exactly what every other text field on this system does."],
              ["emacs", "Emacs / readline", "C-a, C-e, C-k, C-u, C-w, C-y, M-b, M-f — what your shell already does."],
              ["vim", "Vim", "Normal and insert modes, with the motions and operators that carry the weight."],
            ] as const
          ).map(([mode, label, hint]) => (
            <button
              key={mode}
              className="btn"
              title={hint}
              onClick={() => s.setAppearance({ composerMode: mode })}
              style={{
                borderColor:
                  a.composerMode === mode ? "var(--tervin-accent)" : undefined,
                color: a.composerMode === mode ? "var(--tervin-accent)" : undefined,
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="meta" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
          {/* Default is native on purpose: guessing wrong makes a text box eat
              keystrokes, which is worse than not guessing. */}
          {a.composerMode === "vim"
            ? "Escape leaves insert mode. The composer shows NORMAL or INSERT, because an invisible modal state is worse than no modal editing."
            : a.composerMode === "emacs"
              ? "Unrecognised keys still reach the platform, so dead keys and IME input keep working."
              : "No bindings are claimed. Pick a mode if your hands expect one."}
        </div>
      </Field>
    </div>
  );
}

/** How a renderer mode is written in prose, since "webgl" is a key and not a name. */
const RENDERER_NAMES: Record<RendererMode, string> = {
  webgl: "WebGL",
  canvas: "canvas",
  dom: "DOM",
};

/**
 * Which renderer is drawing, and the way back up the fallback ladder.
 *
 * The ladder itself has always worked — `chooseRenderer`, `markRendererAttempt` and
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
 * that is mounted fresh each time it opens — so "on mount" is "now".
 */
function RendererField() {
  const s = useWorkspace();
  const [pinned, setPinned] = useState<RendererMode | null>(() => pinnedRenderer());
  const [fellBack, setFellBack] = useState(() => rendererFellBack());
  // Measured, not chosen: `chooseRenderer` says what was attempted, and addon
  // construction can still fail underneath it.
  const inUse = attachedRenderers();

  return (
    <Field
      label="Terminal renderer"
      hint="xterm draws the grid through WebGL, a 2D canvas, or the DOM. WebGL is what holds a streaming build log at frame rate; the other two are slower and equally correct. A GPU driver can take the whole web content process down without raising anything JavaScript can catch, so Tervin records which renderer it is attempting before it starts one — a record still there at the next launch means the previous run did not survive it, and Tervin steps down a rung."
    >
      <div className="meta" data-testid="renderer-in-use" style={{ textWrap: "pretty" }}>
        {inUse.length === 0
          ? "No pane has attached a renderer yet, so there is nothing to report."
          : inUse.length === 1
            ? `Drawing with ${RENDERER_NAMES[inUse[0]!]}.`
            : // Not a defensive branch: a pane whose WebGL context is lost drops to the
              // DOM renderer on its own while its siblings carry on.
              `Panes are drawing with ${inUse.map((m) => RENDERER_NAMES[m]).join(" and ")}. A pane falls to the DOM renderer on its own when its WebGL context is lost.`}
      </div>

      {fellBack && (
        <div
          className="col"
          data-testid="renderer-fell-back"
          style={{
            gap: "var(--sp-2)",
            padding: "var(--sp-2)",
            border: "1px solid var(--tervin-line)",
            borderRadius: "var(--radius-sm)",
          }}
        >
          <span style={{ textWrap: "pretty" }}>
            {fellBack.from
              ? `A previous run stopped responding while using ${RENDERER_NAMES[fellBack.from]}, so Tervin stepped down to ${RENDERER_NAMES[fellBack.to]} and has stayed there since.`
              : // No origin recorded: an install carried across an update, before the
                // step's starting rung was written down. Naming a guess would be worse.
                `A previous run stopped responding, so Tervin stepped down to ${RENDERER_NAMES[fellBack.to]} and has stayed there since. Which renderer it stepped down from was not recorded.`}
          </span>
          <div className="row" style={{ gap: "var(--sp-2)" }}>
            <button
              className="btn"
              data-testid="renderer-retry-fast"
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
                    : "The fallback record has been cleared. Panes opened from now on try WebGL again; the ones already open keep the renderer they attached.",
                );
              }}
            >
              Try the fast renderer again
            </button>
          </div>
        </div>
      )}

      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <span className="meta" style={{ width: 90 }}>
          Use
        </span>
        {(
          [
            [null, "Automatic", "WebGL, stepping down on its own if a run does not survive it."],
            ["webgl", "WebGL", "The fastest, and the one that can take the window down with it."],
            ["canvas", "Canvas", "A 2D canvas. Slower than WebGL, faster than the DOM."],
            ["dom", "DOM", "xterm's built-in renderer. The slowest and the one with no GPU in the path."],
          ] as const
        ).map(([mode, label, hint]) => (
          <button
            key={label}
            className="btn"
            title={hint}
            data-testid={`renderer-pin-${mode ?? "auto"}`}
            onClick={() => {
              forceRenderer(mode);
              setPinned(mode);
              // `forceRenderer(null)` clears the fallback record too, so the panel must
              // re-read it rather than keep showing a step that no longer applies.
              setFellBack(rendererFellBack());
              s.pushNotice(
                mode
                  ? `Renderer pinned to ${RENDERER_NAMES[mode]}. Panes opened from now on use it; the ones already open keep the renderer they attached.`
                  : "Renderer choice returned to automatic, and any record of an earlier step down has been cleared.",
              );
            }}
            style={{
              borderColor: pinned === mode ? "var(--tervin-accent)" : undefined,
              color: pinned === mode ? "var(--tervin-accent)" : undefined,
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </Field>
  );
}

/** The action that would collide with `keys`, or nothing. */
function collidingWith(id: string, keys: string, overrides: BindingOverrides): string[] {
  const next: BindingOverrides = { ...overrides, [id]: keys };
  // The whole map audited, rather than a lookup written here. `Keymap.conflicts()`
  // already knows that a collision is per context and per *parsed* chord — that
  // `mod+k` and `cmd+K` are one chord — and a second answer to that question would be
  // free to disagree with the one `resolve` actually uses.
  //
  // Built directly rather than through `keymapFor`, whose one-entry cache holds the
  // keymap the application is running on; a prospective set is not that.
  const group = new Keymap(mergeBindings(next).bindings)
    .conflicts()
    .find((conflict) => conflict.ids.includes(id));
  return group ? group.ids.filter((other) => other !== id) : [];
}

/** An action's label, for a sentence about a binding the user did not go looking for. */
function labelFor(id: string): string {
  return DEFAULT_BINDINGS.find((b) => b.id === id)?.label ?? id;
}

/**
 * What `recordingBinding` holds while the global hotkey is being recorded.
 *
 * Not an action id — there is no binding with this id and `mergeBindings` would call it
 * an orphan — but the same field, because the reader that matters is `App`'s window
 * handler and it has one switch. Both recorders are mounted together in this section,
 * and each answers only its own value.
 */
const HOTKEY_RECORDING = "hotkey.summon";

/**
 * The system-wide chord that summons the window.
 *
 * Three things here are deliberate.
 *
 * **The host owns this setting, so this component reads it from the host.** Everything
 * else in Settings is workspace state held in the store; this one is a registration held
 * by the operating system, and the only honest source for "is it in force" is the side
 * that registered it. `hotkeyStatus` is asked on mount and every write answers with the
 * status that resulted, so nothing here infers a state it did not observe.
 *
 * **Registered is not the same as working, and the copy says so.** The system accepting
 * a registration does not prove the chord will arrive — a combination the window server
 * keeps for itself can be accepted and then swallowed before any application sees it,
 * and nothing on this side can see that happen. So the line under a registered chord
 * says what was observed and names the one check that settles it.
 *
 * **A chord that is also a binding is a warning, not a refusal.** Same doctrine as
 * `reservedByTerminal`: the user is told what they are taking, and takes it if they
 * want it.
 */
function GlobalHotkeyField() {
  const s = useWorkspace();
  const recording = s.recordingBinding === HOTKEY_RECORDING;
  const [status, setStatus] = useState<api.HotkeyStatus | null>(null);
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: "refused" | "taken"; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    void api
      .hotkeyStatus()
      .then((next) => {
        if (live) setStatus(next);
      })
      .catch((e: unknown) => {
        if (live) setUnreadable(describeError(e));
      });
    return () => {
      live = false;
    };
  }, []);

  // Only ours. `KeysSection` clears its own on unmount for the same reason — a
  // recording left set is a workspace whose keyboard answers nothing — and clearing
  // unconditionally here would cancel a binding recording that had just started.
  useEffect(
    () => () => {
      if (useWorkspace.getState().recordingBinding === HOTKEY_RECORDING) {
        useWorkspace.getState().setRecordingBinding(null);
      }
    },
    [],
  );

  useEffect(() => {
    if (!recording) return;
    const stop = () => useWorkspace.getState().setRecordingBinding(null);

    const capture = (event: KeyboardEvent) => {
      event.preventDefault();
      // `stopImmediatePropagation` for the reason the binding recorder gives: `App`'s
      // handler is on this same node, and `stopPropagation` does not reach a sibling.
      event.stopImmediatePropagation();

      const chord = chordFromEvent(event);
      if (chord === null) return;
      if (chord === "escape") {
        stop();
        return;
      }

      const refused = refusedAsGlobalHotkey(chord);
      if (refused) {
        setNote({ tone: "refused", text: refused });
        stop();
        return;
      }

      const accelerator = toAccelerator(chord);
      // `refusedAsGlobalHotkey` has already asked this question, so this does not
      // happen; waiting for another key is the harmless answer if it ever does.
      if (accelerator === null) return;

      stop();
      const shadowed = shadowedByGlobalHotkey(chord, useWorkspace.getState().keybindings);
      void api
        .hotkeySet(accelerator)
        .then((next) => {
          setStatus(next);
          setNote(
            shadowed.length === 0
              ? null
              : {
                  tone: "taken",
                  text:
                    `${formatChord(chord)} is also ${shadowed.map(labelFor).join(" and ")} ` +
                    `here. A chord the operating system holds is delivered to Tervin as the ` +
                    `hotkey wherever it is pressed, so that binding stops answering it.`,
                },
          );
        })
        .catch((e: unknown) => {
          // The chord that was already registered is untouched by a refusal — the host
          // registers before it releases — so this is a note beside a field that still
          // says what is in force, not a state change.
          setNote({ tone: "refused", text: describeError(e) });
        });
    };

    window.addEventListener("keydown", capture, { capture: true });
    return () => window.removeEventListener("keydown", capture, { capture: true });
  }, [recording]);

  const accelerator = status?.accelerator ?? null;
  const chord = accelerator === null ? null : chordFromAccelerator(accelerator);

  return (
    <Field
      label="Global hotkey"
      hint="One chord, held by the operating system, that brings Tervin forward from whatever you are in — and puts it away again when Tervin is already the window in front. Unset until you set one: a hotkey chosen on your behalf takes the chord from whatever already had it, without asking."
    >
      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <span data-testid="hotkey-chord" className="row" style={{ gap: "var(--sp-2)" }}>
          {unreadable !== null ? (
            <span className="meta tone-red">The host could not be asked: {unreadable}</span>
          ) : status === null ? (
            <span className="meta">Reading the setting…</span>
          ) : accelerator === null ? (
            <span className="meta">Not set</span>
          ) : chord === null ? (
            // A stored value this build cannot read. Named rather than drawn as a
            // blank: it is a chord somebody chose, and clearing it is a decision.
            <span className="meta tone-red">
              {accelerator} is stored and this build cannot read it. Clear it, or record
              another chord.
            </span>
          ) : (
            <>
              <kbd>{formatChord(chord)}</kbd>
              {status.registered ? (
                <span className="meta">registered with the system</span>
              ) : (
                <span className="meta tone-red">
                  not registered{status.problem ? `: ${status.problem}` : ""}
                </span>
              )}
            </>
          )}
        </span>

        {unreadable === null && (
          <button
            className="btn"
            data-testid="hotkey-record"
            onClick={() => {
              const store = useWorkspace.getState();
              if (recording) {
                store.setRecordingBinding(null);
                return;
              }
              setNote(null);
              store.setRecordingBinding(HOTKEY_RECORDING);
            }}
          >
            {recording ? "Cancel" : "Record"}
          </button>
        )}

        {/* Only when there is something to clear. A greyed button beside "Not set"
            would be an invitation to press something that cannot do anything. */}
        {accelerator !== null && (
          <button
            className="btn"
            data-testid="hotkey-clear"
            onClick={() => {
              setNote(null);
              void api
                .hotkeySet(null)
                .then(setStatus)
                .catch((e: unknown) => setNote({ tone: "refused", text: describeError(e) }));
            }}
          >
            Clear
          </button>
        )}
      </div>

      {recording && (
        <div className="meta" data-testid="hotkey-recording">
          Press the chord for the global hotkey. Escape cancels.
        </div>
      )}

      {note && (
        <div
          className={`meta ${note.tone === "refused" ? "tone-red" : "tone-amber"}`}
          data-testid="hotkey-note"
          style={{ textWrap: "pretty" }}
        >
          {note.text}
        </div>
      )}

      {status?.registered && (
        <div className="meta" data-testid="hotkey-caveat" style={{ textWrap: "pretty" }}>
          Registered means the operating system took the registration. It is not proof the
          chord arrives: a combination the system keeps for itself can be accepted and then
          swallowed before any application sees it, which Tervin cannot observe. Press it
          from another application once to know.
        </div>
      )}
    </Field>
  );
}

/**
 * The bindings a system-wide chord would take the chord away from.
 *
 * Not `collidingWith` above: that answers a question about two *bindings*, through
 * `mergeBindings`, which only knows action ids — and the global hotkey is not an action.
 * The comparison is still `keymap.ts`'s own, through `sameChord`, so this cannot decide
 * two chords are different when `resolve` would treat them as one.
 */
function shadowedByGlobalHotkey(chord: string, overrides: BindingOverrides): string[] {
  const parsed = parseChord(chord);
  if (!parsed) return [];
  return mergeBindings(overrides)
    .bindings.filter((binding) => {
      const bound = parseChord(binding.keys);
      return bound !== null && sameChord(bound, parsed);
    })
    .map((binding) => binding.id);
}

/** What a row is currently saying about the last chord that was pressed at it. */
interface RecorderNote {
  id: string;
  tone: "refused" | "taken";
  text: string;
}

/** A chord captured but not stored, because something else already answers it. */
interface PendingConflict {
  id: string;
  keys: string;
  /** Every action holding the chord. Normally one; the defaults collide with nothing. */
  rivals: string[];
  /** `reservedByTerminal`'s warning, carried through so taking the chord still shows it. */
  warning: string | null;
}

/**
 * The keybinding editor.
 *
 * Three things here are not obvious from the markup.
 *
 * **Recording has to silence the window handler.** This panel is an overlay, and
 * `Keymap.resolve` falls back to the global bindings from any context — so ⌘T pressed
 * to *name* ⌘T would open a pane. `recordingBinding` lives in the store for exactly
 * that reason: `App`'s handler reads it and declines every key while it is set,
 * Escape included, so Escape cancels the recording instead of closing this panel.
 *
 * **A conflict is an audit, not a lookup.** `collidingWith` above says why.
 *
 * **A warning is not a refusal.** `reservedByTerminal` refuses a chord that would
 * swallow ordinary typing and merely warns about a Control chord readline owns. The
 * warning still commits, because `ARCHITECTURE.md`'s constraint is that a user be told
 * what they are taking from the terminal, not that they be stopped from taking it.
 *
 * **Reset deletes rather than writes.** A row reset to a literal `mod+k` would look
 * exactly the same here and would pin that user to today's chord for good, because a
 * stored chord cannot say it meant "whatever the default is". `resetKeybinding` removes
 * the entry, which is the state the merge reads as "follow the default".
 *
 * Only changes are stored, so an action left alone here keeps following the default —
 * including a default that changes in a later release.
 */
function KeysSection() {
  const s = useWorkspace();
  const recording = s.recordingBinding;
  const [pending, setPending] = useState<PendingConflict | null>(null);
  const [note, setNote] = useState<RecorderNote | null>(null);
  const [confirmingResetAll, setConfirmingResetAll] = useState(false);

  const stored = Object.keys(s.keybindings);
  // Overrides naming an action that is no longer in the defaults. `mergeBindings`
  // hands them back rather than dropping them, and this is where they surface: a
  // chord someone chose that quietly vanished on upgrade is a decision made on their
  // behalf, and one still sitting in the settings database with nothing on screen
  // about it is worse again.
  const orphans = mergeBindings(s.keybindings).orphans;

  // A confirmation left standing over a set that has since emptied — the last row reset
  // on its own while the question was up — would come back unanswered the next time
  // something was stored, asking about a click nobody made.
  useEffect(() => {
    if (stored.length === 0) setConfirmingResetAll(false);
  }, [stored.length]);

  // `App`'s handler stays deaf while `recordingBinding` is set, and this component is
  // the only thing that can answer the key. Leaving the panel — or switching to
  // another section — mid-recording would otherwise strand the whole application with
  // no keyboard and nothing on screen saying why.
  useEffect(() => () => useWorkspace.getState().setRecordingBinding(null), []);

  useEffect(() => {
    if (recording === null) return;
    const stop = () => useWorkspace.getState().setRecordingBinding(null);

    const binding = DEFAULT_BINDINGS.find((b) => b.id === recording);
    // A recording with nothing listening for it is a workspace with no keyboard, so an
    // id nothing answers ends the recording rather than leaving it open. The global
    // hotkey field shares this field — `App`'s handler has one switch and both recorders
    // need it off — and answers its own value, so that one is left alone here.
    if (!binding) {
      if (recording !== HOTKEY_RECORDING) stop();
      return;
    }

    const capture = (event: KeyboardEvent) => {
      event.preventDefault();
      // `stopImmediatePropagation` rather than `stopPropagation`, because `App`'s
      // handler is on this same node and `stopPropagation` does not reach a sibling
      // listener. Which of the two runs first is registration order, and `App`
      // re-registers whenever the bindings change; it declines the key by reading
      // `recordingBinding`, which the lines below clear on commit, so running second
      // would leave it resolving the chord that had just been recorded. This does not
      // depend on the order either way.
      event.stopImmediatePropagation();

      const chord = chordFromEvent(event);
      // A modifier held on its own is the start of a chord and not one yet.
      if (chord === null) return;

      // Bare Escape leaves, which is the one chord this editor cannot record. That is
      // the trade: a recorder with no keyboard way out is worse, and every Escape
      // chord carrying a modifier still records normally.
      if (chord === "escape") {
        stop();
        return;
      }

      const parsed = parseChord(chord);
      // `chordFromEvent` writes chords `parseChord` reads, so this does not happen;
      // waiting for another key is the harmless answer if it ever does.
      if (!parsed) return;

      const reserved = reservedByTerminal(parsed, binding.when);
      if (reserved && "refused" in reserved) {
        setNote({ id: binding.id, tone: "refused", text: reserved.refused });
        stop();
        return;
      }
      const warning = reserved?.warning ?? null;

      const rivals = collidingWith(binding.id, chord, useWorkspace.getState().keybindings);
      if (rivals.length > 0) {
        setNote(null);
        setPending({ id: binding.id, keys: chord, rivals, warning });
        stop();
        return;
      }

      useWorkspace.getState().setKeybinding(binding.id, chord);
      setNote(warning ? { id: binding.id, tone: "taken", text: warning } : null);
      stop();
    };

    window.addEventListener("keydown", capture, { capture: true });
    return () => window.removeEventListener("keydown", capture, { capture: true });
  }, [recording]);

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      {/* First, because it is the only chord here that works when Tervin does not have
          the keyboard — and the only one whose absence is the shipped default. */}
      <GlobalHotkeyField />

      {KEY_CONTEXTS.map(([context, label, hint]) => (
        <Field key={context} label={label} hint={hint}>
          <div style={{ border: "1px solid var(--tervin-line)", borderRadius: "var(--radius-sm)" }}>
            {DEFAULT_BINDINGS.filter((b) => b.when === context).map((binding) => {
              const override = s.keybindings[binding.id];
              const keys = override === undefined ? binding.keys : override;
              const status = ACTION_STATUS[binding.id];
              const elsewhere =
                status === undefined || status.where === "window"
                  ? null
                  : status.where === "component"
                    ? status.note
                    : status.reason;

              return (
                <div
                  key={binding.id}
                  className="row"
                  style={{
                    padding: "var(--sp-2)",
                    borderBottom: "1px solid var(--tervin-line)",
                    gap: "var(--sp-2)",
                    alignItems: "flex-start",
                  }}
                >
                  <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
                    <div className="row" style={{ gap: "var(--sp-2)" }}>
                      <span style={{ width: 190, flex: "none" }}>{binding.label}</span>
                      {keys === null ? (
                        <span className="meta" data-testid={`keybinding-chord-${binding.id}`}>
                          Not bound
                        </span>
                      ) : (
                        <kbd data-testid={`keybinding-chord-${binding.id}`}>
                          {formatChord(keys)}
                        </kbd>
                      )}
                      {/* What Reset returns the row to, printed rather than left for
                          the user to find out by pressing the button. A changed row is
                          the only place the default is otherwise unreadable. */}
                      {keys !== binding.keys && (
                        <span className="meta">Default {formatChord(binding.keys)}</span>
                      )}
                    </div>

                    {elsewhere && (
                      <div className="meta" style={{ textWrap: "pretty" }}>
                        {elsewhere}
                      </div>
                    )}

                    {recording === binding.id && (
                      <div className="meta" data-testid="keybinding-recording">
                        Press the chord for {binding.label}. Escape cancels.
                      </div>
                    )}

                    {note?.id === binding.id && (
                      <div
                        className={`meta ${note.tone === "refused" ? "tone-red" : "tone-amber"}`}
                        data-testid="keybinding-note"
                        style={{ textWrap: "pretty" }}
                      >
                        {note.text}
                      </div>
                    )}

                    {pending?.id === binding.id && (
                      <div
                        className="col"
                        data-testid="keybinding-conflict"
                        style={{ gap: "var(--sp-2)", marginTop: "var(--sp-1)" }}
                      >
                        <span style={{ textWrap: "pretty" }}>
                          {formatChord(pending.keys)} is{" "}
                          {pending.rivals.map(labelFor).join(" and ")}. Two actions on one
                          chord in the same scope resolve by list order, which is not
                          something you can see, so this is not stored until you answer.
                        </span>
                        <div className="row" style={{ gap: "var(--sp-2)" }}>
                          <button
                            className="btn"
                            data-testid="keybinding-conflict-retry"
                            onClick={() => {
                              setPending(null);
                              useWorkspace.getState().setRecordingBinding(binding.id);
                            }}
                          >
                            Record a different chord
                          </button>
                          <button
                            className="btn btn-primary"
                            data-testid="keybinding-conflict-take"
                            onClick={() => {
                              // The loser is unbound rather than left alone, so the
                              // collision is resolved instead of stored: with both
                              // bindings in the map, which one answered would depend on
                              // list order.
                              //
                              // One patch rather than a call per row. Two writes issued
                              // in the same tick reach the settings database in the
                              // order a thread pool decides, and the earlier one still
                              // has the rival bound — so a race lands the exact state
                              // the sentence above says is not stored until you answer.
                              const patch: BindingOverrides = { [pending.id]: pending.keys };
                              for (const rival of pending.rivals) patch[rival] = null;
                              useWorkspace.getState().setKeybindings(patch);
                              const names = pending.rivals.map(labelFor).join(" and ");
                              const lost = `${names} ${pending.rivals.length === 1 ? "is" : "are"} now unbound.`;
                              setNote({
                                id: pending.id,
                                tone: "taken",
                                text: pending.warning ? `${lost} ${pending.warning}` : lost,
                              });
                              setPending(null);
                            }}
                          >
                            Take it
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Only on a row that has something to undo. Not a disabled control
                      on the rest: a row nobody has changed has no stored entry to
                      remove, and a greyed button on forty rows would be forty
                      invitations to press something that could not do anything. What
                      keeps its absence from being silent is the sentence at the foot
                      of the section, which says once what the missing button means. */}
                  {binding.id in s.keybindings && (
                    <button
                      className="btn"
                      data-testid={`keybinding-reset-${binding.id}`}
                      onClick={() => {
                        // The row's own note describes a chord that is about to stop
                        // being in force; a neighbour's is left alone.
                        if (note?.id === binding.id) setNote(null);
                        if (pending?.id === binding.id) setPending(null);
                        useWorkspace.getState().resetKeybinding(binding.id);
                      }}
                    >
                      Reset
                    </button>
                  )}

                  <button
                    className="btn"
                    data-testid={`keybinding-record-${binding.id}`}
                    onClick={() => {
                      const store = useWorkspace.getState();
                      if (recording === binding.id) {
                        store.setRecordingBinding(null);
                        return;
                      }
                      setNote(null);
                      setPending(null);
                      store.setRecordingBinding(binding.id);
                    }}
                  >
                    {recording === binding.id ? "Cancel" : "Record"}
                  </button>
                </div>
              );
            })}
          </div>
        </Field>
      ))}

      {orphans.length > 0 && (
        <Field
          label="Changes to actions that are gone"
          hint="These name actions this version of Tervin does not have. They were kept rather than discarded on upgrade, because a chord you chose disappearing without a word is a decision made for you. None of them binds anything now; removing one changes only what is stored."
        >
          <div style={{ border: "1px solid var(--tervin-line)", borderRadius: "var(--radius-sm)" }}>
            {orphans.map((id) => {
              const keys = s.keybindings[id];
              return (
                <div
                  key={id}
                  className="row"
                  data-testid={`keybinding-orphan-${id}`}
                  style={{
                    padding: "var(--sp-2)",
                    borderBottom: "1px solid var(--tervin-line)",
                    gap: "var(--sp-2)",
                    alignItems: "center",
                  }}
                >
                  {/* The stored id, because there is no label to show: the table that
                      held one is the table this id has fallen out of. */}
                  <span className="mono grow" style={{ minWidth: 0 }}>
                    {id}
                  </span>
                  {keys ? <kbd>{formatChord(keys)}</kbd> : <span className="meta">Not bound</span>}
                  <button
                    className="btn"
                    data-testid={`keybinding-orphan-remove-${id}`}
                    onClick={() => useWorkspace.getState().resetKeybinding(id)}
                  >
                    Remove
                  </button>
                </div>
              );
            })}
          </div>
        </Field>
      )}

      <div className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        Only the rows you change are stored, so an action left alone keeps following
        Tervin's default — including a default that changes in a later release. A row you
        have changed carries a Reset and a row you have not has nothing to undo, which is
        why most rows show no such button. Resetting removes the stored change rather than
        writing the current default into it, so the action goes on following the default
        afterwards. A chord Tervin does not answer reaches the program in the pane
        untouched, which is what keeps vim, emacs and readline usable.
      </div>

      {stored.length > 0 &&
        (confirmingResetAll ? (
          <div className="col" style={{ gap: "var(--sp-2)", maxWidth: "68ch" }}>
            <span style={{ textWrap: "pretty" }}>
              Remove all {stored.length} stored{" "}
              {stored.length === 1 ? "change" : "changes"} and go back to Tervin's
              defaults? There is no undo, and a chord you recorded would have to be
              recorded again.
            </span>
            <div className="row" style={{ gap: "var(--sp-2)" }}>
              <button
                className="btn"
                data-testid="keybindings-reset-all-confirm"
                onClick={() => {
                  setNote(null);
                  setPending(null);
                  setConfirmingResetAll(false);
                  useWorkspace.getState().resetAllKeybindings();
                }}
              >
                Reset everything
              </button>
              <button
                className="btn"
                data-testid="keybindings-reset-all-cancel"
                onClick={() => setConfirmingResetAll(false)}
              >
                Keep them
              </button>
            </div>
          </div>
        ) : (
          <div className="row" style={{ gap: "var(--sp-2)", alignItems: "center" }}>
            {/* Secondary, and asked twice. `DESIGN.md` allows one primary per view and
                this is not it: the frequent thing here is recording a chord, not
                discarding every chord at once. The confirmation is for the same reason
                — a row can be recorded again in seconds, a whole table cannot. */}
            <button
              className="btn"
              data-testid="keybindings-reset-all"
              onClick={() => setConfirmingResetAll(true)}
            >
              Reset all keybindings
            </button>
            <span className="meta">
              {stored.length} stored {stored.length === 1 ? "change" : "changes"}.
            </span>
          </div>
        ))}
    </div>
  );
}

function ShellSection() {
  const s = useWorkspace();
  const env = s.environment;
  const [busy, setBusy] = useState<string | null>(null);
  // Off until the database says otherwise, and off if it cannot be read at all. This
  // decides whether Tervin executes programs, so every path that does not end in a
  // stored "true" has to end here.
  const [helpParsing, setHelpParsing] = useState(false);

  useEffect(() => {
    void api
      .settingsGet(api.HELP_PARSING_KEY)
      .then((stored) => setHelpParsing(stored === "true"))
      .catch(() => setHelpParsing(false));
  }, []);

  async function setHelpParsingTo(on: boolean) {
    setHelpParsing(on);
    try {
      await api.settingsSet(api.HELP_PARSING_KEY, on ? "true" : "false");
    } catch (e) {
      // Put back rather than left showing the new state. The backend reads the stored
      // value on every completion, so a switch that stayed on after the write failed
      // would be describing a permission that was never granted.
      setHelpParsing(!on);
      s.pushNotice(describeError(e));
    }
  }

  async function install(shell: string) {
    setBusy(shell);
    try {
      await api.shellIntegrationInstall(shell);
      await s.refreshEnvironment();
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <Field
        label="Shell integration"
        hint="Optional. Tervin works without it, but with it every command becomes a Block carrying its exact text, exit status, duration, and working directory. Tervin appends one fenced line and backs the file up first — except for nushell, which loads whole files from its own autoload directory, so nothing you own is edited at all."
      >
        {(env?.integration ?? []).map((status) => (
          <div
            key={status.shell}
            className="row"
            style={{
              padding: "var(--sp-2)",
              borderBottom: "1px solid var(--tervin-line)",
              gap: "var(--sp-2)",
            }}
          >
            <span className={`dot ${status.installed ? "dot-green" : "dot-muted"}`} />
            <span style={{ width: 96 }}>{status.shell}</span>
            <code
              className="mono meta truncate grow selectable"
              // For nushell the proposed string is a destination, not a line, so
              // the tooltip has to say which — a path shown where a line belongs
              // reads as a line the user is about to have added to a file.
              title={
                status.mechanism === "vendor_autoload"
                  ? `Tervin writes this file. Nothing you own is edited: ${status.proposed_line}`
                  : status.proposed_line
              }
            >
              {status.installed ? status.rc_path : status.proposed_line}
            </code>
            {/* Both buttons say what they are doing while they are doing it. Each
                writes to a file the user owns and then re-reads the whole environment,
                which is a subprocess and two round trips — long enough that a button
                that only went dim read as a click that had not registered, and long
                enough for a second click at a half-written rc file. */}
            {status.installed ? (
              <button
                className="btn"
                data-testid={`shell-remove-${status.shell}`}
                disabled={busy === status.shell}
                onClick={() => {
                  setBusy(status.shell);
                  void api
                    .shellIntegrationUninstall(status.shell)
                    .then(() => s.refreshEnvironment())
                    .catch((e) => s.pushNotice(describeError(e)))
                    .finally(() => setBusy(null));
                }}
              >
                {busy === status.shell ? "Removing…" : "Remove"}
              </button>
            ) : (
              <button
                className="btn btn-primary"
                data-testid={`shell-install-${status.shell}`}
                disabled={busy === status.shell}
                onClick={() => void install(status.shell)}
              >
                {busy === status.shell ? "Installing…" : "Install"}
              </button>
            )}
          </div>
        ))}
        {/* The completion degradation, stated once and stated here.

            A shell Tervin has no driver for is a standing fact about this machine, so it
            belongs on a surface rather than in a message that appears while typing: the
            backend records the same sentence in the notice rail, de-duplicated, and this
            is the version a user who never opens the completion menu can still read.
            There is no control, because there is nothing to do — the row is the whole
            statement, and the reason ends by naming what still completes.

            Only the shortfall is drawn. zsh, bash and fish render no row at all: saying
            "supported" because a driver exists would be a capability claimed from
            configuration, and whether a shell has anything registered is only known
            after one has been asked.

            `21-new-surfaces.md` 21.8 builds Bridge as a Settings tab and puts capability
            degradations in it. That slice should MOVE this row rather than add its own —
            two places stating the same degradation is how one of them goes stale — and
            the fact it needs is already here: `environment().completion`. */}
        {env?.completion && (
          <div
            className="row"
            data-testid="completion-support"
            style={{ padding: "var(--sp-2)", gap: "var(--sp-2)", alignItems: "baseline" }}
          >
            <span className="dot dot-muted" />
            <span style={{ width: 96, flex: "none" }}>Completion</span>
            <span className="meta grow selectable">
              {env.completion.shell} — {env.completion.reason}
            </span>
          </div>
        )}
      </Field>

      {/* Who owns the pseudo-terminals, stated because the answer changes what closing
          this window costs. A row rather than a control: nothing here is settable from
          Settings — a daemon is started with `tervin daemon start`, and the app uses one
          if it is listening when Tervin launches.

          Both halves are drawn from what the backend observed. The daemon line names the
          socket a handshake actually completed on; the window line carries the backend's
          own reason, because "this window" alone cannot tell a Tervin that never looked
          for a daemon from one that found a daemon it could not speak to.

          A third state, and it is the one this row must not round off: a daemon that was
          reached and has since gone. The kind is still `daemon` — a daemon owns those
          panes and this window does not — so showing the socket alone would be claiming
          a connection that has ended. The reason replaces it and the dot stops being
          green. */}
      <Field
        label="Pane supervisor"
        hint="Which process owns the pseudo-terminals behind your panes. This window owns them unless a daemon is already listening when Tervin starts; Tervin never starts one itself. A daemon keeps panes running past a window that crashes or reloads, and the next window takes them back: what the daemon still held is replayed above a line saying the session is live, and a pane it could not hand back carries the old line saying nothing above it is running. Each pane says which of the two it is, so a restore where some came back and some did not is not one claim about all of them. If a daemon stops while Tervin is open, each pane it held says the connection went and offers to look for the session again; Tervin does not report those panes as exited, because nothing observed them exit. `tervin daemon status` lists what one is holding."
      >
        {env?.supervisor && (
          <div
            className="row"
            data-testid="pane-supervisor"
            style={{ padding: "var(--sp-2)", gap: "var(--sp-2)", alignItems: "baseline" }}
          >
            <span
              className={`dot ${
                env.supervisor.kind === "daemon" && !env.supervisor.lost
                  ? "dot-green"
                  : env.supervisor.lost
                    ? "dot-amber"
                    : "dot-muted"
              }`}
            />
            <span style={{ width: 96, flex: "none" }}>
              {env.supervisor.kind === "daemon" ? "Daemon" : "This window"}
            </span>
            <span className="meta grow selectable">
              {env.supervisor.kind !== "daemon"
                ? env.supervisor.reason
                : env.supervisor.lost
                  ? `${env.supervisor.socket} — unreachable: ${env.supervisor.lost}`
                  : env.supervisor.socket}
            </span>
          </div>
        )}
      </Field>

      <RemoteHostsField />

      <Field
        label="Aliases and functions"
        hint="Read from your shell so Tervin can expand an alias before classifying its risk. An alias like deploy='kubectl apply --context prod' is only dangerous once expanded, so Tervin expands first and shows you what will actually run."
      >
        <div className="row" style={{ gap: "var(--sp-2)", marginBottom: "var(--sp-2)" }}>
          <span className="meta tabular">
            {Object.keys(env?.aliases.aliases ?? {}).length} aliases ·{" "}
            {(env?.aliases.functions ?? []).length} functions
          </span>
          <div className="grow" />
          <button
            className="btn"
            onClick={() => void api.aliasesReload().then(() => s.refreshEnvironment())}
          >
            Reload from shell
          </button>
        </div>
        {(env?.aliases.notes ?? []).map((note) => (
          <div key={note} className="meta tone-amber" style={{ marginBottom: "var(--sp-1)" }}>
            {note}
          </div>
        ))}
        {/* "No aliases" and "could not check" are the same empty list otherwise — and
            they are not the same thing, because this is how a second agent account gets
            discovered. */}
        {env?.aliases && !env.aliases.enumerated && (
          <div className="meta tone-amber" style={{ marginBottom: "var(--sp-1)" }}>
            Tervin could not read your aliases, so any agent accounts defined by one were
            not offered. This is not the same as having none.
          </div>
        )}
        {env?.aliases?.enumerated &&
          Object.keys(env.aliases.aliases).length === 0 && (
            <div className="meta" style={{ marginBottom: "var(--sp-1)" }}>
              Your shell reported no aliases.
            </div>
          )}
        <div style={{ maxHeight: 220, overflow: "auto", border: "1px solid var(--tervin-line)", borderRadius: "var(--radius-sm)" }}>
          {Object.entries(env?.aliases.aliases ?? {}).map(([name, expansion]) => (
            <div key={name} className="row" style={{ padding: "2px var(--sp-2)", gap: "var(--sp-2)" }}>
              <code className="mono" style={{ width: 150, flex: "none", fontSize: "var(--text-meta)" }}>
                {name}
              </code>
              <code className="mono meta truncate grow selectable">{expansion}</code>
            </div>
          ))}
        </div>
      </Field>

      {/* The hint states the cost rather than the feature, which is the whole reason
          this row exists as a row: completion normally asks the user's shell, and this
          is the one thing in it that runs their programs. */}
      <Field
        label="Flag completion from --help"
        hint="Parse --help for commands your shell has no completions for. Off by default: this runs the program to read its flags. Tervin does not do that unless you turn it on."
      >
        <Toggle
          checked={helpParsing}
          onChange={(on) => void setHelpParsingTo(on)}
          label="Run the command with --help when the shell offers nothing"
        />
        <div className="meta" style={{ maxWidth: "68ch", marginTop: "var(--sp-1)" }}>
          When it is on: only the first word of the line, only with --help and no other
          argument, only when your shell had nothing to offer, and never for a path like
          ./configure — only a name found on your search path. It is given one second and
          128 KB of output from each of stdout and stderr, then stopped. An answer that
          came from a program says so, and names the program.
        </div>
      </Field>
    </div>
  );
}

/**
 * What was answered about installing the hook on a host or in a container.
 *
 * The undo for both answers, and it has to exist for the same reason the clipboard host
 * list does: "Never for this host" and "Install" are both permanent otherwise, and a
 * permanent answer with no way back is the dead-end control DESIGN.md rejects. Drawn
 * whether or not it has anything in it, so it says what it would hold.
 *
 * The uninstall is shown rather than performed, and that is not a shortcut. Tervin opens
 * no connection of its own — the install went in through a pane that was already open on
 * that host, which is what keeps `SECURITY.md`'s "no passphrase beyond what your own ssh
 * asked for" true — and there may well be no such pane now. So this hands over the exact
 * text and says where to run it.
 */
function RemoteHostsField() {
  const s = useWorkspace();
  const [showing, setShowing] = useState<string | null>(null);
  const [plan, setPlan] = useState<api.RemoteIntegrationPlan | null>(null);

  function show(answer: RemoteIntegrationAnswer) {
    const key = remoteIntegrationKey(answer.kind, answer.target);
    if (showing === key) {
      setShowing(null);
      return;
    }
    setShowing(key);
    setPlan(null);
    if (!answer.shell) return;
    api
      .remoteIntegrationPlan(answer.shell)
      .then(setPlan)
      .catch((e) => s.pushNotice(describeError(e)));
  }

  return (
    <Field
      label="Destinations you have answered about"
      hint="When a pane's prompt goes somewhere Tervin's hook does not reach — an ssh session, a container shell, a second shell started at the prompt — the pane offers to fix that and shows the exact text first. The answer is remembered per destination so the question is asked once. Nothing here was contacted to build this list: it is what you answered, not what those machines report. A second shell records only a refusal, because loading the hook into one writes nothing to undo."
    >
      <div
        style={{
          border: "1px solid var(--tervin-line)",
          borderRadius: "var(--radius-sm)",
        }}
      >
        {s.remoteIntegrationHosts.length === 0 ? (
          <div className="empty">
            Nothing answered yet. The offer appears in the pane, once bytes have come back
            from inside a command with no prompt marks attached.
          </div>
        ) : (
          s.remoteIntegrationHosts.map((answer) => {
            const key = remoteIntegrationKey(answer.kind, answer.target);
            return (
              <div key={key} className="col" style={{ padding: "var(--sp-2)", gap: "var(--sp-1)" }}>
                <div className="row" style={{ gap: "var(--sp-2)" }}>
                  <span
                    className={`dot ${answer.answer === "installed" ? "dot-green" : "dot-muted"}`}
                  />
                  <code className="mono truncate selectable" style={{ width: 180 }}>
                    {answer.target}
                  </code>
                  <span className="chip">
                    {answer.kind === "ssh"
                      ? "host"
                      : answer.kind === "container"
                        ? "container"
                        : "shell"}
                  </span>
                  {/* What Tervin did, never what the far side ended up in: the script was
                      sent, and whether it worked is settled by a prompt mark arriving.
                      A `subshell` row is only ever a decline — loading the hook into a
                      second shell installs nothing, so it records nothing. */}
                  <span className="meta grow">
                    {answer.answer === "installed"
                      ? `install script sent${answer.shell ? ` for ${answer.shell}` : ""}`
                      : "declined — not offered again"}
                  </span>
                  {answer.answer === "installed" && answer.shell && (
                    <button
                      className="btn btn-xs"
                      data-testid={`remote-host-uninstall-${answer.target}`}
                      onClick={() => show(answer)}
                    >
                      {showing === key ? "Hide uninstall" : "Uninstall"}
                    </button>
                  )}
                  <button
                    className="btn btn-xs"
                    data-testid={`remote-host-forget-${answer.target}`}
                    title="Ask again the next time a pane's prompt goes there"
                    onClick={() => s.forgetRemoteIntegrationHost(answer.kind, answer.target)}
                  >
                    Forget
                  </button>
                </div>

                {showing === key && (
                  <div className="col" style={{ gap: "var(--sp-1)" }}>
                    <span className="meta">
                      Run this on {answer.target}. Tervin opens no connection of its own —
                      the install went in through a pane that was already open there.
                    </span>
                    {plan ? (
                      <>
                        <pre
                          className="mono selectable"
                          data-testid="remote-uninstall-script"
                          style={{
                            margin: 0,
                            padding: "var(--sp-2)",
                            maxHeight: 200,
                            overflow: "auto",
                            background: "var(--tervin-bg)",
                            border: "1px solid var(--tervin-line)",
                            borderRadius: "var(--radius-sm)",
                            whiteSpace: "pre",
                            fontSize: "var(--text-meta)",
                          }}
                        >
                          {plan.uninstall_script}
                        </pre>
                        <div className="row" style={{ gap: "var(--sp-2)" }}>
                          <span className="meta grow">
                            Copy takes the one-line form of exactly that script, encoded so
                            a prompt of any shell can be given it in one paste.
                          </span>
                          <button
                            className="btn btn-xs"
                            onClick={() =>
                              void navigator.clipboard
                                .writeText(plan.uninstall_text)
                                .catch((e) => s.pushNotice(describeError(e)))
                            }
                          >
                            Copy the line
                          </button>
                        </div>
                      </>
                    ) : (
                      <span className="meta">Reading the uninstall text…</span>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </Field>
  );
}

/** A draft of one terminal profile, as the form holds it: every field a string. */
interface ProfileDraft {
  /** The id being edited, or null while adding a new one. */
  editing: string | null;
  name: string;
  program: string;
  /** One per line, so nothing here has to guess at shell quoting. */
  args: string;
  cwd: string;
  /** `KEY=value` per line. */
  env: string;
  themeId: string;
  fontFamily: string;
  /** Empty means "the workspace size"; a number is the override. */
  fontSize: string;
}

const EMPTY_DRAFT: ProfileDraft = {
  editing: null,
  name: "",
  program: "",
  args: "",
  cwd: "",
  env: "",
  themeId: "",
  fontFamily: "",
  fontSize: "",
};

/** A stored profile as the form shows it. */
function draftOf(profile: api.TerminalProfile): ProfileDraft {
  return {
    editing: profile.id,
    name: profile.name,
    program: profile.program ?? "",
    args: (profile.args ?? []).join("\n"),
    cwd: profile.cwd ?? "",
    env: Object.entries(profile.env ?? {})
      .map(([k, v]) => `${k}=${v}`)
      .join("\n"),
    themeId: profile.theme_id ?? "",
    fontFamily: profile.font_family ?? "",
    fontSize: profile.font_size ? String(profile.font_size) : "",
  };
}

/**
 * An id from a name: `Work · zsh` becomes `work-zsh`.
 *
 * Generated once, when a profile is first saved, and never again — the id is what a
 * saved session and the config file refer to a profile by, so a rename that changed it
 * would orphan every pane opened from it. A name with nothing id-shaped in it (all
 * punctuation, or another script) falls back to a timestamp rather than to an empty
 * string, which the host would refuse.
 */
function idFromName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `profile-${Date.now()}`;
}

/**
 * The form's fields as a profile, or the reason it is not one yet.
 *
 * Only what the form itself can see is checked here — an empty name, an environment
 * line with no `=`. Everything else is the host's call, because the host is what
 * writes the file and what a hand-edited file is checked against; duplicating those
 * rules here would leave two answers to disagree.
 */
function profileFromDraft(draft: ProfileDraft): { profile: api.TerminalProfile } | { problem: string } {
  const name = draft.name.trim();
  if (!name) return { problem: "A terminal profile needs a name. It is what the picker shows." };

  const env: Record<string, string> = {};
  for (const line of draft.env.split("\n")) {
    const text = line.trim();
    if (!text || text.startsWith("#")) continue;
    const at = text.indexOf("=");
    if (at <= 0) {
      return {
        problem: `\`${text}\` is not an environment variable. Each line is NAME=value.`,
      };
    }
    env[text.slice(0, at).trim()] = text.slice(at + 1);
  }

  const size = draft.fontSize.trim() ? Number(draft.fontSize) : null;
  return {
    profile: {
      id: draft.editing ?? idFromName(name),
      name,
      program: draft.program.trim() || null,
      args: draft.args
        .split("\n")
        .map((a) => a.trim())
        .filter(Boolean),
      cwd: draft.cwd.trim() || null,
      env,
      theme_id: draft.themeId || null,
      font_family: draft.fontFamily.trim() || null,
      font_size: size,
    },
  };
}

/** What a profile opens, in one line, for a row that has no room for a form. */
function describeProfile(profile: api.TerminalProfile): string {
  const command = profile.program
    ? [profile.program, ...(profile.args ?? [])].join(" ")
    : "your login shell";
  const parts = [command];
  if (profile.cwd) parts.push(`in ${profile.cwd}`);
  const vars = Object.keys(profile.env ?? {});
  if (vars.length > 0) parts.push(vars.join(" "));
  return parts.join(" · ");
}

/**
 * Terminal profiles: named terminals, distinct from the agent profiles below.
 *
 * The section says what a profile can and cannot reach in as many words. The appearance
 * fields colour the terminal grid, which is what a profile is for; they do not restyle
 * the window around it, because the chrome is drawn from CSS custom properties on the
 * document root and there is one of those per window rather than one per pane. Saying
 * so here is cheaper than a user discovering it by setting a light theme on one profile
 * and finding the tab strip unchanged.
 */
function TerminalProfilesSection() {
  const s = useWorkspace();
  const config = s.terminalProfiles;
  const profiles = config?.profiles ?? [];
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const choices = [...THEMES, ...s.customThemes];
  /** Set when the read below came back with nothing, so "loading" cannot be shown for ever. */
  const [unreadable, setUnreadable] = useState(false);
  const asked = useRef(false);

  // Startup already reads this; the retry is for the run where that read failed. Guarded
  // by a ref rather than by state because StrictMode runs effect → cleanup → effect
  // inside one commit, and a state flag still reads its old value there.
  useEffect(() => {
    if (config !== null || asked.current) return;
    asked.current = true;
    void useWorkspace
      .getState()
      .refreshTerminalProfiles()
      .then((ok) => setUnreadable(!ok));
  }, [config]);

  async function write(next: api.TerminalProfile[], defaultProfile: string | null) {
    setProblem(null);
    const path = await s.saveTerminalProfiles(next, defaultProfile);
    return path !== null;
  }

  async function save() {
    if (!draft) return;
    const result = profileFromDraft(draft);
    if ("problem" in result) {
      setProblem(result.problem);
      return;
    }
    const profile = result.profile;
    // A *new* profile whose name slugs to an id something already holds. Falling through
    // would take the replace branch below: the existing profile's program, directory and
    // environment overwritten, the row count unchanged, and nothing said. The host
    // refuses two profiles with one id for the reason it gives — an id is what a pane and
    // a saved session refer to a profile by — and this is that rule reaching the form
    // before anything is written, since the file being sent holds only one of the two.
    const taken = draft.editing ? undefined : profiles.find((p) => p.id === profile.id);
    if (taken) {
      setProblem(
        `“${taken.name}” already uses the id \`${profile.id}\`, which is what a pane and a ` +
          `saved session refer to a profile by. Give this one a different name.`,
      );
      return;
    }
    const next = profiles.some((p) => p.id === profile.id)
      ? profiles.map((p) => (p.id === profile.id ? profile : p))
      : [...profiles, profile];
    if (await write(next, config?.default_profile ?? null)) setDraft(null);
  }

  async function remove(id: string) {
    await write(
      profiles.filter((p) => p.id !== id),
      // A default that named this profile goes with it, rather than being written back
      // and refused by the host for naming a profile that is no longer there.
      config?.default_profile === id ? null : (config?.default_profile ?? null),
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <Field
        label="Terminal profiles"
        hint="One profile per named terminal: a program, its arguments, where it starts, what it adds to the environment, and what it looks like. These are not the agent profiles in the Agents section — those decide which agent account runs. A theme or font set here paints that pane's terminal; the window's own chrome keeps the workspace theme, because there is one set of chrome for the whole window."
      >
        {config === null && (
          <div className="meta" style={{ padding: "var(--sp-2)" }}>
            {unreadable
              ? "Tervin could not read your terminal profiles. The reason is in the notice rail; nothing here has been changed."
              : "Reading terminals.toml…"}
          </div>
        )}

        {config !== null && (
          <label
            className="row"
            style={{ gap: "var(--sp-2)", padding: "var(--sp-2)", borderBottom: "1px solid var(--tervin-line)" }}
          >
            <input
              type="radio"
              name="default-terminal-profile"
              data-testid="terminal-default-none"
              checked={!config.default_profile}
              onChange={() => void write(profiles, null)}
            />
            <span className="meta">
              No default — new panes open your login shell.
            </span>
          </label>
        )}

        {profiles.map((p) => (
          <div
            key={p.id}
            data-testid={`terminal-profile-${p.id}`}
            style={{ padding: "var(--sp-2)", borderBottom: "1px solid var(--tervin-line)" }}
          >
            <div className="row" style={{ gap: "var(--sp-2)" }}>
              <input
                type="radio"
                name="default-terminal-profile"
                aria-label={`Use ${p.name} for new panes`}
                checked={config?.default_profile === p.id}
                onChange={() => void write(profiles, p.id)}
              />
              <span style={{ width: 150 }} className="truncate">{p.name}</span>
              <code className="mono meta truncate grow">{describeProfile(p)}</code>
              <button
                className="btn btn-xs"
                data-testid={`terminal-profile-open-${p.id}`}
                onClick={() => {
                  // Settings closes, because the pane it just opened is behind it.
                  void s.launchTerminalProfile(p.id);
                  s.setSettings(false);
                }}
              >
                Open
              </button>
              <button className="btn btn-xs" onClick={() => setDraft(draftOf(p))}>
                Edit
              </button>
              <button className="btn btn-xs" onClick={() => void remove(p.id)}>
                Delete
              </button>
            </div>
            {(p.theme_id || p.font_family || p.font_size) && (
              <div className="meta" style={{ paddingLeft: 22, marginTop: 2 }}>
                {[
                  p.theme_id ? `theme ${p.theme_id}` : null,
                  p.font_family,
                  p.font_size ? `${p.font_size}px` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            )}
            {/* A theme this machine does not have — written elsewhere, or deleted since.
                Said rather than silently substituted: the pane will look like every
                other pane, and without this the profile would appear to be doing
                something it is not. */}
            {p.theme_id && !themeExists(p.theme_id) && (
              <div className="meta" style={{ paddingLeft: 22, marginTop: 2 }}>
                Theme <code className="mono">{p.theme_id}</code> is not installed here, so
                panes from this profile use the workspace theme.
              </div>
            )}
          </div>
        ))}

        <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)" }}>
          <button
            className="btn"
            data-testid="terminal-profile-new"
            onClick={() => {
              setProblem(null);
              setDraft({ ...EMPTY_DRAFT });
            }}
          >
            New profile
          </button>
          <span className="meta">
            Kept in <code className="mono">{config?.path ?? "terminals.toml"}</code>. Edits to
            that file are picked up while Tervin runs; one that does not parse is reported and
            the profiles already loaded stay in use.
          </span>
        </div>
      </Field>

      {draft && (
        <Field
          label={draft.editing ? `Editing ${draft.name || draft.editing}` : "New terminal profile"}
          hint="Leave the program empty to use your login shell. Arguments need a program to pass them to — Tervin gives the login shell its own, so they would reach nothing."
        >
          <div className="col" style={{ gap: "var(--sp-3)", maxWidth: "68ch" }}>
            <label className="col" style={{ gap: 2 }}>
              <span className="meta">Name</span>
              <input
                value={draft.name}
                data-testid="terminal-profile-name"
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                spellCheck={false}
              />
            </label>
            <label className="col" style={{ gap: 2 }}>
              <span className="meta">Program</span>
              <input
                value={draft.program}
                data-testid="terminal-profile-program"
                placeholder="your login shell"
                onChange={(e) => setDraft({ ...draft, program: e.target.value })}
                spellCheck={false}
                className="mono"
              />
            </label>
            <label className="col" style={{ gap: 2 }}>
              <span className="meta">Arguments · one per line, so quoting never comes into it</span>
              <textarea
                value={draft.args}
                data-testid="terminal-profile-args"
                rows={2}
                onChange={(e) => setDraft({ ...draft, args: e.target.value })}
                spellCheck={false}
                className="mono"
              />
            </label>
            <label className="col" style={{ gap: 2 }}>
              <span className="meta">Directory · where the pane starts, unless it was opened from somewhere</span>
              <input
                value={draft.cwd}
                data-testid="terminal-profile-cwd"
                placeholder="~/work"
                onChange={(e) => setDraft({ ...draft, cwd: e.target.value })}
                spellCheck={false}
                className="mono"
              />
            </label>
            <label className="col" style={{ gap: 2 }}>
              <span className="meta">
                Environment · NAME=value per line, added to what Tervin inherited. Nothing here
                removes a variable, and an empty value sets an empty one.
              </span>
              <textarea
                value={draft.env}
                data-testid="terminal-profile-env"
                rows={3}
                onChange={(e) => setDraft({ ...draft, env: e.target.value })}
                spellCheck={false}
                className="mono"
              />
            </label>
            <div className="row" style={{ gap: "var(--sp-4)", flexWrap: "wrap", alignItems: "flex-end" }}>
              <label className="col" style={{ gap: 2 }}>
                <span className="meta">Terminal theme</span>
                <select
                  value={draft.themeId}
                  data-testid="terminal-profile-theme"
                  onChange={(e) => setDraft({ ...draft, themeId: e.target.value })}
                >
                  <option value="">Workspace theme</option>
                  {choices.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {t.appearance}
                    </option>
                  ))}
                </select>
              </label>
              <label className="col" style={{ gap: 2 }}>
                <span className="meta">Font</span>
                <input
                  value={draft.fontFamily}
                  data-testid="terminal-profile-font"
                  placeholder="workspace font"
                  onChange={(e) => setDraft({ ...draft, fontFamily: e.target.value })}
                  spellCheck={false}
                />
              </label>
              <label className="col" style={{ gap: 2 }}>
                <span className="meta">Size</span>
                <input
                  type="number"
                  min={9}
                  max={24}
                  value={draft.fontSize}
                  data-testid="terminal-profile-size"
                  placeholder="workspace"
                  style={{ width: 96 }}
                  onChange={(e) => setDraft({ ...draft, fontSize: e.target.value })}
                />
              </label>
            </div>
            {/* The form's own refusal and the host's arrive in the same place: one is
                about a line that is not NAME=value, the other about arguments with
                nothing to pass them to, and a user does not care which side said it. */}
            {problem && (
              <div className="row" data-testid="terminal-profile-problem" style={{ gap: "var(--sp-2)" }}>
                <span className="dot dot-amber" />
                <span className="grow selectable">{problem}</span>
              </div>
            )}
            <div className="row" style={{ gap: "var(--sp-2)" }}>
              <button className="btn btn-primary" data-testid="terminal-profile-save" onClick={() => void save()}>
                Save profile
              </button>
              <button className="btn" onClick={() => setDraft(null)}>
                Cancel
              </button>
            </div>
          </div>
        </Field>
      )}
    </div>
  );
}

function AgentsSection() {
  const s = useWorkspace();
  const agents = s.agents;
  // Arrives after the profiles above, and may never arrive at all. Everything read
  // from it therefore has to render sensibly while it is still null.
  const discovery = s.agentsDiscovery;

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <Field
        label="What this project already tells agents"
        hint="Other tools write instructions into a repository, and Tervin reads them rather than asking you to repeat yourself. The useful part is the right-hand column: whether the runtime you pick will actually obey each file. The same CLAUDE.md is in force for Claude Code and ignored by Codex, so one undifferentiated list would let you believe a file is governing an agent that has never seen it."
      >
        <ProjectInstructions />
      </Field>

      <Field
        label="Agent profiles"
        hint="One profile per install or account. Shell aliases cannot be used here: Tervin launches agents as direct child processes, so their environment is set explicitly. A profile fully determines which account runs — an ambient CLAUDE_CONFIG_DIR is cleared, never inherited."
      >
        {(agents?.profiles ?? []).map((p) => (
          <div
            key={p.id}
            className="row"
            style={{ padding: "var(--sp-2)", borderBottom: "1px solid var(--tervin-line)", gap: "var(--sp-2)" }}
          >
            <input
              type="radio"
              name="default-profile"
              checked={agents?.default_profile === p.id}
              onChange={() =>
                void api
                  .agentsSaveProfiles(agents?.profiles ?? [], p.id)
                  .then(() => s.refreshAgents())
                  .catch((e) => s.pushNotice(describeError(e)))
              }
              title="Use as the default"
            />
            <span style={{ width: 150 }}>{p.name}</span>
            <code className="mono meta truncate grow">
              {[
                ...Object.entries(p.env).map(([k, v]) => `${k}=${v}`),
                // Named, never valued. There is no value to print: it is read from
                // the environment at launch and is not written to agents.toml.
                ...(p.secrets_from_env ?? []).map((k) => `${k}=<from environment>`),
              ].join(" ") || p.binary}
            </code>
            {p.sensitive && <span className="chip tone-amber">shared account</span>}
          </div>
        ))}
        {(agents?.profiles ?? []).some((p) => (p.secrets_from_env ?? []).length > 0) && (
          <div className="meta" style={{ marginTop: "var(--sp-2)" }}>
            A variable shown as <code className="mono">&lt;from environment&gt;</code> is read
            from the environment Tervin was launched in, each time a Thread starts. Tervin does
            not store its value. If it is not set there, the Thread does not start and says
            which variable is missing.
          </div>
        )}
        <div className="meta" style={{ marginTop: "var(--sp-2)" }}>
          {/* The real path, from the backend: it differs by platform, and naming the
              wrong one sends the user looking somewhere that does not exist. */}
          Profiles live in <code className="mono">{agents?.profiles_path ?? "the Tervin config directory"}</code>.
          Edits to that file are picked up while Tervin runs; one that does not parse is
          reported and the profiles already loaded stay in use.
          {" "}
          {/* Said separately because the two files reload differently, and one sentence
              covering both would claim for `mcp.json` something only `agents.toml` does.
              Nothing holds `mcp.json` in memory — every ACP session reads it itself. */}
          MCP servers for ACP agents live in{" "}
          <code className="mono">{agents?.mcp_path ?? "mcp.json"}</code>. Each agent
          session reads that file as it starts, so an edit reaches the next session.
        </div>
      </Field>

      {(discovery?.import_candidates.length ?? 0) > 0 && (
        <Field
          label="Found on this machine"
          hint="Tervin read these from your shell aliases and config directories. Nothing is adopted automatically — adopting a profile decides which account an agent runs as."
        >
          {discovery!.import_candidates.map((c) => (
            <div
              key={c.profile.id}
              className="row"
              style={{ padding: "var(--sp-2)", borderBottom: "1px solid var(--tervin-line)", gap: "var(--sp-2)" }}
            >
              <span style={{ width: 150 }}>{c.profile.name}</span>
              <span className="meta truncate grow">{c.source}</span>
              <button
                className="btn btn-primary"
                onClick={() =>
                  void api
                    .agentsSaveProfiles(
                      [...(agents?.profiles ?? []), c.profile],
                      agents?.default_profile ?? null,
                    )
                    .then(() => s.refreshAgents())
                    .catch((e) => s.pushNotice(describeError(e)))
                }
              >
                Add profile
              </button>
            </div>
          ))}
        </Field>
      )}

      <AddAcpAgent />

      <AddLocalModel />

      <Field label="Discovered runtimes" hint="Every agent Tervin recognises, whether or not it has a deep adapter.">
        {/* Said rather than shown as an empty list: "nothing installed" and "not
            finished looking" are different answers, and only one of them is news. */}
        {discovery === null && (
          <div className="meta" style={{ padding: "var(--sp-2)" }}>
            Looking for installed agents…
          </div>
        )}
        {(discovery?.discovered ?? []).map((d) => (
          <div key={d.runtime_id} style={{ padding: "var(--sp-2)", borderBottom: "1px solid var(--tervin-line)" }}>
            <div className="row" style={{ gap: "var(--sp-2)" }}>
              <span className={`dot ${d.available ? "dot-green" : "dot-muted"}`} />
              <span style={{ width: 150 }}>{d.display_name}</span>
              <span className="meta tabular">{d.version ?? ""}</span>
              <div className="grow" />
              {/* The one capability worth calling out in a list: whether a "Deny"
                  here actually stops anything. */}
              {d.capabilities.native_permission_bridge.level === "supported" && (
                <span className="chip tone-green" title="This runtime asks Tervin before acting, so Tervin Rules decide.">
                  Tervin gates
                </span>
              )}
              <span className="chip">{tierLabel(d.capabilities.tier)}</span>
            </div>
            {d.notes.map((note) => (
              <div key={note} className="meta" style={{ paddingLeft: 22, marginTop: 2 }}>
                {note}
              </div>
            ))}
          </div>
        ))}
      </Field>

      <UnclassifiedRuntimes />
    </div>
  );
}

/**
 * What each runtime has sent that no adapter could read, counted.
 *
 * `CONTRIBUTING.md` requires an adapter to keep what it cannot classify rather than
 * dropping it, and every adapter does — but a kept event nobody counts is only a
 * slower kind of silence. Subagent `task_progress` sat in that bucket for months:
 * *"the data was never missing, it was in the discard bucket."* This is the number
 * that makes the next one a glance instead of a bug report.
 *
 * Only the shortfall is drawn, for the reason the completion row gives: a runtime with
 * nothing unclassified renders no row, because "0 unclassified" would claim Tervin has
 * looked at everything that runtime sends, and it only knows that about one that has
 * sent something.
 *
 * `21-new-surfaces.md` 21.8 builds Bridge as a Settings tab and puts runtime
 * diagnostics in it. That slice should MOVE this field rather than add its own — two
 * places counting the same thing is how one of them goes stale — and the fact it needs
 * is already here: `agentsUnclassified()`.
 */
function UnclassifiedRuntimes() {
  const rows = useWorkspace((s) => s.agentsUnclassified);
  // Asked on mount rather than at startup: this number changes while the app runs, and
  // startup's copy would be however many events old the session is. Guarded by a ref
  // rather than by state because StrictMode runs effect → cleanup → effect inside one
  // commit, and a state flag still reads its old value there.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void useWorkspace.getState().refreshAgentsUnclassified();
  }, []);

  // Null is "not counted yet" and empty is "nothing was dropped". Neither is worth a
  // row, and the second is worth no sentence either — it is the ordinary case.
  if (!rows || rows.length === 0) return null;

  return (
    <Field
      label="Messages Tervin could not classify"
      hint="Anything a runtime sent that no adapter could model is kept rather than dropped, and counted here. A number that grows usually means that runtime changed its output format — the stored message is the evidence, and it is what Tervin saw, not what it made of it."
    >
      {rows.map((row) => (
        <UnclassifiedRow key={row.runtime_id} row={row} />
      ))}
    </Field>
  );
}

/** One runtime's count, with the newest message it sent readable underneath. */
function UnclassifiedRow({ row }: { row: api.UnclassifiedRuntime }) {
  const [shown, setShown] = useState(false);
  /** Undefined until asked; null when the store holds nothing under the pointer. */
  const [body, setBody] = useState<string | null | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);

  async function toggle() {
    if (shown) {
      setShown(false);
      return;
    }
    setShown(true);
    // Fetched once. The stored body cannot change — `raw_payloads` is keyed on a
    // pointer that belongs to a single event — so a second read would only be a
    // second chance to fail.
    if (body !== undefined || !row.raw_pointer) return;
    try {
      setBody(await api.eventRawPayload(row.raw_pointer));
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  return (
    <div
      className="col"
      data-testid="unclassified-runtime"
      data-runtime-id={row.runtime_id}
      style={{ padding: "var(--sp-2)", borderBottom: "1px solid var(--tervin-line)", gap: "var(--sp-1)" }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
        <span className="dot dot-muted" />
        <span style={{ width: 150, flex: "none" }}>{row.runtime_name}</span>
        <span className="meta tabular" style={{ flex: "none" }}>
          {row.count === 1 ? "1 message" : `${row.count} messages`}
        </span>
        <span
          className="meta grow truncate"
          title={`Most recent, ${new Date(row.newest_ts).toLocaleString()}`}
        >
          {row.newest_summary}
        </span>
        {row.raw_pointer ? (
          <button className="btn btn-xs" onClick={() => void toggle()}>
            {shown ? "Hide message" : "Show message"}
          </button>
        ) : (
          // No control, because there is nothing behind one. A disabled button here
          // would be the silent dead end DESIGN.md rejects.
          <span className="meta" style={{ flex: "none" }}>
            No message body was kept
          </span>
        )}
      </div>

      {shown && (
        <div className="col" style={{ gap: "var(--sp-1)", paddingLeft: 22 }}>
          {/* Stated above the text rather than beside it. The field exists so an export
              can say what it stripped, and a payload shown without the mark is claiming
              to be the runtime's message verbatim. */}
          {row.raw_redacted === true && (
            <div className="meta tone-amber" data-testid="unclassified-redacted">
              Parts of this message were removed before it was stored. What follows is
              not what the runtime sent, in full.
            </div>
          )}
          {problem && <div className="meta tone-red selectable">{problem}</div>}
          {!problem && body === undefined && <div className="meta">Reading…</div>}
          {!problem && body === null && (
            <div className="meta">
              Nothing is stored under this event's pointer. Either the adapter kept no
              body with it, or retention has already removed it.
            </div>
          )}
          {typeof body === "string" && (
            <pre
              className="mono selectable"
              data-testid="unclassified-raw"
              style={{
                margin: 0,
                padding: "var(--sp-3)",
                background: "var(--tervin-bg)",
                border: "1px solid var(--tervin-line)",
                borderRadius: "var(--radius-md)",
                fontSize: "var(--text-meta)",
                lineHeight: 1.5,
                // Wrapped rather than clipped, and bounded: this is a message nobody
                // designed for reading, and one long line of JSON must neither push the
                // panel sideways nor take the whole section over.
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                maxHeight: 240,
                overflow: "auto",
              }}
            >
              {body}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Register a model endpoint.
 *
 * Separate from adding an agent because it is a different kind of thing: a model
 * answers questions about the workspace and can carry context between agents, but it
 * cannot run a command or change a file. Presenting the two in one form would invite
 * the assumption that they are interchangeable.
 */
function AddLocalModel() {
  const s = useWorkspace();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const canAdd = name.trim().length > 0 && url.trim().length > 0 && !busy;

  async function add() {
    setBusy(true);
    setResult(null);
    try {
      const discovery = await api.agentsAddLocalModel(
        name.trim(),
        url.trim(),
        key.trim() || null,
      );
      // The notes already say what was found or why nothing answered, so they are
      // shown verbatim rather than reworded into something vaguer.
      setResult(discovery.notes.join(" "));
      if (discovery.available) {
        setName("");
        setUrl("");
        setKey("");
      }
      await s.refreshAgents();
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Field
      label="Add a model endpoint"
      hint="Anything speaking the OpenAI dialect: LM Studio, Ollama, vLLM, llama.cpp, or a remote server. A model answers questions about your work and carries context between agents — it cannot run commands or edit files. `/v1` is added if you leave it off."
    >
      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <input
          style={{ width: 150 }}
          placeholder="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="mono grow"
          style={{ minWidth: 200 }}
          placeholder="http://127.0.0.1:1234"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          spellCheck={false}
        />
        <input
          type="password"
          style={{ width: 140 }}
          placeholder="API key (optional)"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          spellCheck={false}
        />
        <button className="btn btn-primary" disabled={!canAdd} onClick={() => void add()}>
          {busy ? "Checking…" : "Add"}
        </button>
      </div>
      {/* A password field implies somewhere to keep the password. There is nowhere:
          `agents_add_local_model` registers the endpoint in the running app and
          creates no profile, so nothing here survives a restart. Saying so is the
          honest half of a decision made on purpose — storing it would mean writing a
          credential to disk, which is the thing agents.toml stopped doing. */}
      <div className="meta" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
        The address and key are held for this session only. Tervin writes neither to
        disk, so both have to be entered again after a restart.
      </div>
      {result && (
        <div className="meta" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
          {result}
        </div>
      )}
    </Field>
  );
}

/**
 * Register an agent Tervin has never heard of.
 *
 * This exists because Tervin integrates with a protocol rather than with vendors:
 * anything that speaks ACP gets plans, tool events, and a real permission gate from
 * a command line typed here. No release required, no adapter written.
 */
function AddAcpAgent() {
  const s = useWorkspace();
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  // The command is typed as one line, the way it would be run in a shell.
  const parts = command.trim().split(/\s+/).filter(Boolean);
  const canAdd = name.trim().length > 0 && parts.length > 0 && !busy;

  async function add() {
    setBusy(true);
    setResult(null);
    try {
      const discovery = await api.agentsAddAcp(name.trim(), parts[0]!, parts.slice(1));
      setResult(
        discovery.available
          ? `Added ${discovery.display_name}${discovery.version ? ` (${discovery.version})` : ""}.`
          : // Registered, and Tervin could not run it. Discovery already knows which of
            // the two reasons applies — the binary is absent, or the login shell would
            // not say — and only one of those is the user's to fix. Repeating a flat
            // "not found on PATH" here would state an absence Tervin has not
            // established, which is the case `Located::Unproven` exists to keep open.
            `Added. ${discovery.notes[0] ?? "Tervin could not confirm the command runs."}`,
      );
      setName("");
      setCommand("");
      await s.refreshAgents();
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Field
      label="Add an ACP agent"
      hint="Any agent that speaks the Agent Client Protocol works here as a full structured integration — including a real permission gate, because the agent asks Tervin before it acts. Give the command that starts it in ACP mode; over 25 agents support it, and the list above will always lag behind. Examples: `gemini --experimental-acp`, `copilot --acp`, `claude-code-acp`."
    >
      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <input
          style={{ width: 150 }}
          data-testid="add-acp-name"
          placeholder="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="mono grow"
          data-testid="add-acp-command"
          style={{ minWidth: 220 }}
          placeholder="gemini --experimental-acp"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && canAdd) void add();
          }}
        />
        <button
          className="btn btn-primary"
          data-testid="add-acp-submit"
          disabled={!canAdd}
          onClick={() => void add()}
        >
          {busy ? "Adding…" : "Add"}
        </button>
      </div>
      {result && (
        <div
          className="meta"
          data-testid="add-acp-result"
          style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}
        >
          {result}
        </div>
      )}
    </Field>
  );
}

function RulesSection() {
  const s = useWorkspace();
  const [rules, setRules] = useState<api.PolicyRule[]>([]);
  const [audit, setAudit] = useState<api.AuditRecord[]>([]);
  /**
   * Why a list below is empty, when the reason is that it was never read.
   *
   * Both reads used to end in `.catch(() => {})`, and an empty list is not a blank
   * here — it is a sentence. An empty policy list under a heading that says "Tervin
   * owns approvals" claims there are no rules; the audit log's own empty state says
   * "Nothing recorded yet", which is a claim about an append-only record that a failed
   * read is no evidence for. Kept per list, because one can fail while the other
   * answers.
   */
  const [unread, setUnread] = useState<{ rules: string | null; audit: string | null }>({
    rules: null,
    audit: null,
  });

  useEffect(() => {
    void api
      .rulesList()
      .then(setRules)
      .catch((e) => setUnread((u) => ({ ...u, rules: describeError(e) })));
    void api
      .auditRecent(60)
      .then(setAudit)
      .catch((e) => setUnread((u) => ({ ...u, audit: describeError(e) })));
  }, []);

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <Field
        label="Clipboard writes from programs"
        hint="A program in a pane can ask for the system clipboard with OSC 52, and over SSH that program is on another machine. Ask puts the request in the notice rail with the host named and the first line of what it wants to write. There is deliberately no Allow here: a blanket answer would cover every pane and every host at once, which is the situation the question exists for. An always-allow is answered about one named machine, below. The host is whatever the shell reported through OSC 7, so an ssh session with no shell integration on the far side is remembered as this machine rather than as itself."
      >
        <div className="row" style={{ gap: "var(--sp-2)" }}>
          {(
            [
              ["ask", "Ask each time"],
              ["deny", "Deny, and say so"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              className="btn"
              onClick={() => s.setAppearance({ clipboardWrites: value })}
              style={{
                borderColor:
                  s.appearance.clipboardWrites === value ? "var(--tervin-accent)" : undefined,
                color: s.appearance.clipboardWrites === value ? "var(--tervin-accent)" : undefined,
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* The undo for "Always allow from …". Without it the checkbox in the rail is a
            permanent grant with no way back, which is the dead-end control DESIGN.md
            rejects — so the list is here whether or not it has anything in it, and says
            what it would hold. */}
        <div
          style={{
            border: "1px solid var(--tervin-line)",
            borderRadius: "var(--radius-sm)",
            marginTop: "var(--sp-2)",
          }}
        >
          {s.clipboardAllowedHosts.length === 0 ? (
            <div className="empty">
              No host is allowed without asking. Ticking “Always allow” on a request adds one here.
            </div>
          ) : (
            s.clipboardAllowedHosts.map((host) => (
              <div
                key={host}
                className="row"
                style={{ padding: "var(--sp-2)", gap: "var(--sp-2)" }}
              >
                <span className="dot dot-amber" />
                <code className="mono grow truncate selectable">{describeHost(host)}</code>
                <span className="meta">writes without asking</span>
                <button className="btn btn-xs" onClick={() => s.forgetClipboardHost(host)}>
                  Forget
                </button>
              </div>
            ))
          )}
        </div>
      </Field>

      <Field
        label="Policy rules"
        hint="Tervin owns approvals, whichever agent is acting. An approval is keyed to the exact action: approving `rm -rf build` never approves `rm -rf /`."
      >
        {unread.rules && (
          <div className="meta tone-amber" data-testid="rules-unread">
            Tervin could not read its policy rules, so none are listed here. This says
            nothing about which rules are in force — the engine has its own copy.{" "}
            {unread.rules}
          </div>
        )}
        {rules.map((r) => (
          <div key={r.id} className="row" style={{ padding: "var(--sp-2)", borderBottom: "1px solid var(--tervin-line)", gap: "var(--sp-2)" }}>
            <span className={`chip tone-${r.effect === "deny" ? "red" : r.effect === "allow" ? "green" : "amber"}`}>
              {r.effect.replace(/_/g, " ")}
            </span>
            <span style={{ width: 170 }}>{r.name}</span>
            <span className="meta truncate grow">{r.reason}</span>
          </div>
        ))}
      </Field>

      <Field label="Audit log" hint="Append-only. Records what was requested, what was decided, by whom, and what ran.">
        <div style={{ maxHeight: 260, overflow: "auto", border: "1px solid var(--tervin-line)", borderRadius: "var(--radius-sm)" }}>
          {unread.audit ? (
            // Deliberately not the empty state. "Nothing recorded yet" is a claim about
            // an append-only log, and a read that failed is no evidence for it.
            <div className="empty tone-amber" data-testid="audit-unread">
              Tervin could not read the audit log, so this shows none of it. Entries are
              written by the rules engine and are not lost by a failed read. {unread.audit}
            </div>
          ) : audit.length === 0 ? (
            <div className="empty">Nothing recorded yet.</div>
          ) : (
            audit.map((r) => (
              <div key={r.id} className="row meta" style={{ padding: "2px var(--sp-2)", gap: "var(--sp-2)" }}>
                <span className="tabular" style={{ width: 132, flex: "none" }}>
                  {new Date(r.ts).toLocaleString()}
                </span>
                <span style={{ width: 80, flex: "none" }}>{r.actor}</span>
                <span style={{ width: 68, flex: "none" }}>{r.phase}</span>
                <span
                  style={{ width: 62, flex: "none" }}
                  className={r.decision === "denied" ? "tone-red" : r.decision === "allowed" ? "tone-green" : ""}
                >
                  {r.decision ?? ""}
                </span>
                <code className="mono truncate grow selectable">{r.action}</code>
              </div>
            ))
          )}
        </div>
      </Field>
    </div>
  );
}

/**
 * How a capability level reads in this section.
 *
 * Three words rather than the type's own names, and "Absent" rather than "Not built" for
 * the third: two of these rows cannot be built at all while Tervin ships unsigned, and
 * "not built" would read as a to-do on a decision SECURITY.md records as permanent. The
 * reason under the row is what distinguishes them; the chip only says how much is here.
 *
 * `unknown` has no entry because the host never sends one — every row in this section is
 * a question that has been answered — and a level this table cannot name falls through to
 * the level's own word rather than being drawn as one of the three.
 */
const MACOS_LEVELS: Record<string, { word: string; chip: string }> = {
  supported: { word: "Built", chip: "chip chip-teal" },
  partial: { word: "Partly", chip: "chip chip-amber" },
  absent: { word: "Absent", chip: "chip" },
};

/**
 * What Tervin does natively on macOS, and — mostly — what it does not.
 *
 * Spec 18's mockup draws this tab as nineteen switches. Almost none of them exist, and
 * drawing them anyway would be the fake feature parity `docs/DESIGN.md` rejects by name,
 * so every row here carries the level it has earned. Two rows carry a control, and each
 * one had to be built first: "Follow system appearance" navigates to Appearance and sets
 * nothing, and "Touch ID for high-risk approvals" is a real switch over a real gate —
 * which is exactly the rule this section follows, one row at a time.
 *
 * The rows come from the host rather than living here, because the reason a row is absent
 * is a fact about the Rust build — which plugins are dependencies, what the bundle
 * declares — and a copy of it in TypeScript would be the copy that goes stale.
 */
/**
 * Where the answer about Touch ID on high-risk approvals is stored.
 *
 * Spelled the same way in `crates/tervin-app/src/macos.rs`, as `touch_id::SETTING_KEY`,
 * which is the only other place that reads it. There is no shared source for a settings
 * key across the two languages — `api.HELP_PARSING_KEY` has the same arrangement — so the
 * pair is pinned to one literal on each side and held there by a test on each side. A
 * rename on one side alone leaves a switch writing a row nothing reads, which behaves
 * exactly like a gate that was never turned on.
 *
 * Absent means off. Nothing writes a default row, so "off" and "never asked" behave
 * identically while staying distinguishable in the database.
 */
export const TOUCH_ID_KEY = "security.touch_id_high_risk";

function MacosSection({ onOpenAppearance }: { onOpenAppearance: () => void }) {
  const s = useWorkspace();
  const [status, setStatus] = useState<api.MacosStatus | null>(null);
  /**
   * Why the section is empty, when the reason is that it was never read.
   *
   * An empty macOS section is not a blank: it would read as "Tervin does none of this",
   * which happens to be nearly true and is still not what a failed read is evidence for.
   */
  const [unread, setUnread] = useState<string | null>(null);
  /**
   * Whether a fingerprint is required before a High or Critical approval goes through.
   *
   * Off until the database says otherwise, and off if it cannot be read at all — the same
   * direction `helpParsing` guesses in, for the opposite reason. There, guessing "on"
   * would start running programs; here it would put a biometric prompt in front of
   * somebody who never asked for one. Both wrong answers are the ones that surprise, and
   * a failed read is never evidence that a setting was chosen.
   */
  const [touchId, setTouchId] = useState(false);

  useEffect(() => {
    void api
      .macosStatus()
      .then(setStatus)
      .catch((e) => setUnread(describeError(e)));
    void api
      .settingsGet(TOUCH_ID_KEY)
      .then((stored) => setTouchId(stored === "true"))
      .catch(() => setTouchId(false));
  }, []);

  async function setTouchIdTo(on: boolean) {
    setTouchId(on);
    try {
      await api.settingsSet(TOUCH_ID_KEY, on ? "true" : "false");
    } catch (e) {
      // Put back rather than left showing the new state. The host reads the stored value
      // on every decision, so a switch that stayed on after the write failed would be
      // claiming a gate that is not there — which is the one direction this setting must
      // never be wrong in.
      setTouchId(!on);
      s.pushNotice(describeError(e));
    }
  }

  if (unread) {
    return (
      <div className="meta tone-amber" data-testid="macos-unread">
        Tervin could not read what its macOS integration is, so nothing is listed here.
        This says nothing about which parts work. {unread}
      </div>
    );
  }
  if (!status) {
    return (
      <div className="meta" data-testid="macos-reading">
        Reading what this build does on macOS…
      </div>
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <div>
        <div style={{ fontSize: "var(--text-heading)", fontWeight: 600 }}>macOS</div>
        <div className="meta" style={{ maxWidth: "68ch", marginTop: 2 }}>
          What Tervin does natively on this machine, and what it does not. Every row carries
          the level it has earned, and a control appears beside one only once the thing
          behind it exists — so an absence is written out rather than drawn as a toggle that
          would never move.
        </div>
      </div>

      {status.not_applicable && (
        <div className="meta tone-amber" data-testid="macos-not-applicable">
          {status.not_applicable}
        </div>
      )}

      {status.groups.map((group) => (
        <Field key={group.title} label={group.title}>
          <div style={{ border: "1px solid var(--tervin-line)", borderRadius: "var(--radius-sm)" }}>
            {group.rows.map((row) => (
              <MacosCapabilityRow
                key={row.id}
                row={row}
                onOpenAppearance={row.id === "system_appearance" ? onOpenAppearance : null}
                touchId={
                  row.id === "touch_id" ? { on: touchId, set: setTouchIdTo } : null
                }
              />
            ))}
          </div>
        </Field>
      ))}
    </div>
  );
}

function MacosCapabilityRow({
  row,
  onOpenAppearance,
  touchId,
}: {
  row: api.MacosRow;
  /** Set on the one row Appearance owns the setting for; null on every other row. */
  onOpenAppearance: (() => void) | null;
  /** Set on the one row that has a setting of its own; null on every other row. */
  touchId: { on: boolean; set: (on: boolean) => void } | null;
}) {
  const level = row.level;
  const usable = level.level === "supported" || level.level === "partial";
  const reason = "reason" in level ? level.reason : null;
  const note = "note" in level ? level.note : null;
  const shown = MACOS_LEVELS[level.level === "unsupported" ? "absent" : level.level];

  /**
   * When the switch cannot be turned on.
   *
   * The row goes to `unsupported` when this Mac reports it cannot ask for a fingerprint,
   * and turning the gate on then would not gate a High or Critical approval — it would
   * refuse every one of them, because nothing can confirm. The reason is on screen
   * underneath either way, which is what keeps this from being the silent disabled
   * control `docs/DESIGN.md` rejects.
   *
   * The switch is never disabled while it is *on*, whatever the row says. A machine whose
   * biometrics stop working — locked out after too many attempts, a sensor that fails —
   * would otherwise take away the only control that turns the refusals off, leaving
   * somebody unable to approve anything high-risk and unable to do anything about it.
   */
  const cannotTurnOn = touchId !== null && !usable && !touchId.on;

  return (
    <div
      data-testid={`macos-row-${row.id}`}
      className="col"
      style={{
        gap: 2,
        padding: "var(--sp-2)",
        borderBottom: "1px solid var(--tervin-line)",
      }}
    >
      <div className="row" style={{ gap: "var(--sp-2)" }}>
        <span style={{ fontWeight: 600 }}>{row.label}</span>
        <span className={shown?.chip ?? "chip"} data-testid={`macos-level-${row.id}`}>
          {shown?.word ?? level.level}
        </span>
        <div className="grow" />
        {/* A control that sets nothing: the switch and the pair of themes live in
            Appearance, and a second one here would be a second answer to one question.
            Absent on a row that reports an absence, because a control on a row that says
            "not here" is the silent dead end this product refuses. */}
        {onOpenAppearance && usable && (
          <button className="btn btn-xs" data-testid="macos-open-appearance" onClick={onOpenAppearance}>
            Open Appearance
          </button>
        )}
        {/* The one row in the section with a setting of its own, and it only has one
            because the thing behind it is built: the gate runs inside the host's single
            decision path, so the sheet, the notification banner and the menu bar extra
            all ask. Off by default — a biometric prompt nobody asked for is hostile. */}
        {touchId && (
          <label className="row" style={{ gap: "var(--sp-2)", cursor: cannotTurnOn ? "default" : "pointer" }}>
            <input
              type="checkbox"
              checked={touchId.on}
              disabled={cannotTurnOn}
              data-testid="macos-touch-id"
              onChange={(e) => touchId.set(e.target.checked)}
            />
            <span className="meta">Require a fingerprint</span>
          </label>
        )}
      </div>
      <div className="meta" style={{ maxWidth: "76ch" }}>
        {row.detail}
      </div>
      {/* Turned on, on a machine that has stopped being able to ask. Said here rather than
          left to the row's own reason, because the reason describes the machine and this
          describes what is happening to approvals right now: they are being refused, not
          gated, and the switch beside this is how that stops. */}
      {touchId?.on && !usable && (
        <div className="meta tone-amber" style={{ maxWidth: "76ch" }} data-testid="macos-touch-id-stranded">
          This is on, and this Mac cannot ask — so every High and Critical approval is
          being refused rather than confirmed. Nothing has run and no request has been
          lost; turn this off to answer them in the approval sheet again.
        </div>
      )}
      {/* Verbatim, both of them. A note is the caveat on a claim and a reason is the whole
          of what an absent row has to offer; summarising either is how a limit becomes a
          shrug. */}
      {note && (
        <div className="meta tone-amber" style={{ maxWidth: "76ch" }} data-testid={`macos-note-${row.id}`}>
          {note}
        </div>
      )}
      {reason && (
        <div className="meta" style={{ maxWidth: "76ch" }} data-testid={`macos-reason-${row.id}`}>
          {reason}
        </div>
      )}
    </div>
  );
}

/**
 * The handful of chords About names, by action id rather than by chord.
 *
 * The ids are the list; the keys and the labels come out of the keymap in force, so
 * this cannot disagree with the editor one section above it — and a binding renamed or
 * removed leaves a row out rather than printing a key that no longer does anything.
 */
const ABOUT_SHORTCUTS = [
  "palette.open",
  "pane.new",
  "pane.split.right",
  "pane.split.down",
  "inspector.toggle",
  "search.open",
  "settings.open",
];

function AboutSection() {
  const s = useWorkspace();
  const keymap = useKeymap();
  return (
    <div className="col" style={{ gap: "var(--sp-4)" }}>
      <div>
        <div style={{ fontSize: "var(--text-heading)", fontWeight: 600 }}>Tervin</div>
        <div className="meta">The agent-native terminal workspace.</div>
      </div>
      {/* The same claim onboarding closes on, at the same strength, because two screens
          describing the network differently is how one of them ends up out of date.
          `crates/tervin-app/tests/nothing_leaves_this_machine.rs` is what holds it: it
          enumerates every outbound call in the Rust crates and asserts a real turn's body
          is exactly the prompt and its attachments. */}
      <Field label="Local-first" hint="Tervin sends nothing you did not attach: a turn carries the prompt you typed and what you chose to put with it.">
        <div className="meta col" style={{ gap: 2 }}>
          <span>Workspace database, Blocks, events, and audit log are stored locally.</span>
          <span>No telemetry. No cloud sync. No account.</span>
          {/* The exceptions, named rather than implied. Three, and the Rust test above
              fails when a fourth appears. */}
          <span>
            Tervin itself reaches the network in three places, all listed in SECURITY.md: a
            model endpoint you configured, an SSH host when you open a saved connection, and
            that host again when you ask whether it is reachable. An agent you run is a
            separate program and talks to its own provider.
          </span>
          <span className="mono selectable">{s.environment?.home}/.local/share/tervin</span>
        </div>
      </Field>
      <Field label="Keyboard" hint="The chords in force. Keyboard, above, has every action and is where they are changed.">
        <div className="meta" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "2px var(--sp-3)" }}>
          {ABOUT_SHORTCUTS.map((id) => {
            const binding = keymap.all().find((b) => b.id === id);
            // Absent when the action has been unbound, and the row goes with it. This
            // list was seven literals until the editor landed, and three of them were
            // already wrong: ⌘I for the inspector, which is ⌘B, ⌘B for the activity
            // rail, which is ⇧⌘B, and ⇧⌘F for search, which is ⌘F. A short list of
            // shortcuts is worth having and is not worth maintaining twice.
            if (!binding) return null;
            return (
              <div key={id} style={{ display: "contents" }}>
                <kbd>{formatChord(binding.keys)}</kbd>
                <span>{binding.label}</span>
              </div>
            );
          })}
        </div>
      </Field>
    </div>
  );
}

// ------------------------------------------------------------------ helpers

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="col" style={{ gap: "var(--sp-2)" }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: "var(--text-title)" }}>{label}</div>
        {hint && <div className="meta" style={{ maxWidth: "68ch", marginTop: 2 }}>{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
  testId,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
  /** Optional, because most toggles here are found by their label. */
  testId?: string;
}) {
  return (
    <label className="row" style={{ gap: "var(--sp-2)", cursor: "pointer" }}>
      <input
        type="checkbox"
        checked={checked}
        data-testid={testId}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
      {hint && <span className="meta">— {hint}</span>}
    </label>
  );
}

