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
  describeError,
  describeHost,
  remoteIntegrationKey,
  useKeymap,
  useWorkspace,
  type RemoteIntegrationAnswer,
} from "../lib/store";
import { ProjectInstructions } from "./ProjectInstructions";
import { attachedRenderers } from "./TerminalPane";
import {
  forceRenderer,
  pinnedRenderer,
  rendererFellBack,
  resetRendererFallback,
  type RendererMode,
} from "../lib/renderer";
import { THEMES } from "../design/themes";
import {
  ACTION_STATUS,
  DEFAULT_BINDINGS,
  KEY_CONTEXTS,
  Keymap,
  chordFromEvent,
  formatChord,
  mergeBindings,
  parseChord,
  reservedByTerminal,
  type BindingOverrides,
} from "../lib/keymap";

type Section = "appearance" | "keys" | "shell" | "agents" | "rules" | "about";

const SECTIONS: [Section, string][] = [
  ["appearance", "Appearance"],
  ["keys", "Keyboard"],
  ["shell", "Shell integration"],
  ["agents", "Agents"],
  ["rules", "Tervin Rules"],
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
          {section === "agents" && <AgentsSection />}
          {section === "rules" && <RulesSection />}
          {section === "about" && <AboutSection />}
        </div>
      </div>
    </div>
  );
}

function AppearanceSection() {
  const s = useWorkspace();
  const a = s.appearance;

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <Field label="Theme" hint={`${THEMES.length} themes. Each carries a full 16-colour terminal palette, so prompt frameworks like powerlevel10k and starship render correctly.`}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(196px, 1fr))", gap: "var(--sp-2)" }}>
          {THEMES.map((t) => (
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

      <Field
        label="Reopen last session"
        hint="Tabs, splits, each pane's directory and its recent output come back on launch. The processes do not — they exited with the app — so each pane starts a fresh shell below its old output, and says so. Recent output is held in the same local database as Blocks, ages out on the same retention window, and is deleted as soon as this is switched off."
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
    // Only the buttons below set this, and they read the same table — but a recording
    // with nothing listening for it is a workspace with no keyboard, so an id that is
    // somehow not here ends the recording rather than leaving it open.
    if (!binding) {
      stop();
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
            {status.installed ? (
              <button
                className="btn"
                disabled={busy === status.shell}
                onClick={() =>
                  void api
                    .shellIntegrationUninstall(status.shell)
                    .then(() => s.refreshEnvironment())
                    .catch((e) => s.pushNotice(describeError(e)))
                }
              >
                Remove
              </button>
            ) : (
              <button className="btn btn-primary" disabled={busy === status.shell} onClick={() => void install(status.shell)}>
                Install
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
          : // Registered but not runnable: say so now rather than at launch.
            `Added, but \`${parts[0]}\` was not found on PATH. Threads will fail to start until it is.`,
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

  useEffect(() => {
    void api.rulesList().then(setRules).catch(() => {});
    void api.auditRecent(60).then(setAudit).catch(() => {});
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
          {audit.length === 0 ? (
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
  "rail.toggle",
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
      <Field label="Local-first" hint="Nothing leaves this machine unless you run an agent or integration that needs it.">
        <div className="meta col" style={{ gap: 2 }}>
          <span>Workspace database, Blocks, events, and audit log are stored locally.</span>
          <span>No telemetry. No cloud sync. No account.</span>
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
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="row" style={{ gap: "var(--sp-2)", cursor: "pointer" }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
      {hint && <span className="meta">— {hint}</span>}
    </label>
  );
}

function tierLabel(tier: api.Capabilities["tier"]): string {
  switch (tier) {
    case "structured":
      return "Tier 1 · Structured";
    case "enhanced_cli":
      return "Tier 2 · Enhanced CLI";
    // Not a rung on the same ladder: a model endpoint answers and cannot act, so
    // numbering it would imply it is a worse agent rather than a different thing.
    case "conversational":
      return "Answers · cannot act";
    default:
      return "Tier 3 · Generic terminal";
  }
}
