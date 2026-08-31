/**
 * Settings.
 *
 * Everything here previews live. A theme or font change is applied as CSS
 * variables and pushed into the running terminals in place, so you judge a choice
 * by looking at your actual work rather than at a swatch.
 */

import { createContext, useContext, useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import {
  MAX_INACTIVE_PANE_DIM,
  activeChromeId,
  describeError,
  describeHost,
  remoteIntegrationKey,
  useKeymap,
  useWorkspace,
  type RemoteIntegrationAnswer,
} from "../lib/store";
import { ConnectionsPanel } from "./ConnectionsPanel";
// The seal, worded once. The Ledger section below presses the same `ledger_verify` the
// Ledger surface does, and two functions turning one verification into a phrase is two
// places for `not checked` to become `unbroken` in only one of them — which is the exact
// claim the surface's own header says the seal may not make.
import { sealState } from "./LedgerSurface";
import { ProjectInstructions } from "./ProjectInstructions";
// The header every surface in the product opens with. Taken rather than rewritten: a
// second copy of the kicker/title/line stack is how Settings ended up naming its
// sections at 14px while the groups inside them were 16 — the inversion
// `design/overlays.test.ts` records as standing and hands to whoever redesigns this
// panel. Composing the shared component is what makes that one treatment instead of two.
import { SurfaceHeader } from "./Surface";
import { Triggers } from "./Triggers";
import { PASTE_HISTORY_CAP } from "../lib/pasteboard";
import {
  DISCLOSURE_LEVELS,
  DISCLOSURE_NAMES,
  DISCLOSURE_READS_TODAY,
  DISCLOSURE_NOTES,
} from "../lib/disclosure";
import { restoreClaim } from "../lib/session";
// The catalogue. Every clause a settings row says has a key in it; the row keeps the
// prop and the prose lives in one file. `prose.test.ts` resolves a key back to its
// sentence before measuring, so the budget still measures what a reader reads.
import { t } from "../lib/strings";
// The tier vocabulary is shared with the inspector's meta line, which draws the rung
// without the name — one table rather than two that can disagree about which runtime
// sits on which rung.
import { tierLabel, tierRung } from "../lib/threadstate";
import { SCROLLBACK_SEARCH_LINES, attachedRenderers } from "./TerminalPane";
import {
  forceRenderer,
  pinnedRenderer,
  rendererFellBack,
  resetRendererFallback,
  type RendererMode,
} from "../lib/renderer";
import { CHROMES, PALETTES, findChrome, findPalette, paletteExists } from "../design/themes";
import type { TerminalPalette } from "../design/themes";
import { weakestPair } from "../design/contrast";
import { PaletteEditor } from "./ThemeEditor";
// Taken from where the composer's picker and the top bar's menu already get it. Three
// lists are drawn over one array of profiles, and a third copy of the duplicate-id rule
// is how one of them falls behind the other two.
import { profileRows, shadowedProfileNote } from "./ThreadPanel";
import {
  ACTION_STATUS,
  DEFAULT_BINDINGS,
  KEY_CONTEXTS,
  Keymap,
  PARAMETERIZED_ACTIONS,
  PERFORMABLE_ACTIONS,
  chordFromAccelerator,
  chordFromEvent,
  customBindingLabel,
  formatChord,
  mergeBindings,
  parseChord,
  parseSequence,
  refusedAsGlobalHotkey,
  reservedByTerminal,
  sameChord,
  toAccelerator,
  type BindingOverrides,
  type CustomBinding,
  type KeyContext,
} from "../lib/keymap";

type Section =
  | "appearance"
  | "keys"
  | "shell"
  | "terminals"
  | "ledger"
  | "agents"
  | "triggers"
  | "rules"
  | "bridge"
  | "hosts"
  | "macos"
  | "about";

/**
 * The twelve sections and what each is called.
 *
 * **One list.** The rail draws five of these and the other seven are drawn inside the
 * page they belong to, and both readings take their name from here — the same rule
 * `SURFACES` is under in `App.tsx`, for the same reason: two lists cannot disagree if
 * there is one. `PAGE_OF` below says which page each section is read under, and it is a
 * `Record<Section, …>`, so a thirteenth section added without a page does not compile.
 *
 * The order is the order a reader meets them: the four of the Appearance page, then
 * Ledger, then the Agents page, then the Bridge page, then This build. Within a page the
 * first entry is the page's own body — the section it is named after — and the rest are
 * the groups under it.
 *
 * What each name has to be is unchanged. "Terminal profiles" in full, never "Profiles",
 * because the Agents section has profiles of its own that mean something else entirely,
 * and one word for both is how a user ends up editing the wrong file.
 *
 * Ledger is the twelfth and the only one that is new. It is here rather than beside the
 * Ledger surface because what it holds are settings — the window that prunes what a run
 * is read against, and the two things that can be asked of the file — and the surface is
 * where the rows themselves are read.
 */
const SECTIONS: [Section, string][] = [
  ["appearance", "Appearance"],
  ["keys", "Keyboard"],
  ["shell", "Shell integration"],
  ["terminals", "Terminal profiles"],
  ["ledger", "Ledger"],
  ["agents", "Agents"],
  ["triggers", "Triggers"],
  ["rules", "Tervin Rules"],
  ["bridge", "Bridge"],
  ["hosts", "Hosts"],
  ["about", "About"],
  ["macos", "macOS"],
];

/**
 * The five rows of the rail.
 *
 * Eleven flat rows was a list of **subsystems**, which is the shape a settings panel
 * takes when each section is added by whoever built the thing it configures. Read down,
 * it asked the reader to already know that what an agent is allowed to run is under
 * "Tervin Rules", that a machine you ssh to is a "Host", and that the hook turning what
 * you type into Blocks is "Shell integration" — answers you can only look up if you have
 * them. Banding those eleven under five headings named after the question fixed the
 * reading and not the length: the rail was still sixteen rows deep and five of them were
 * furniture nothing could be reached through.
 *
 * So the bands became the rail. Five rows, each of them a real destination and each named
 * after the section it opens on, and the sections that used to be rail rows of their own
 * are groups inside the page they belong to. Nothing left the panel: every one of the
 * twelve keeps its name, its `data-testid`, its header and its content, and the seven
 * that are no longer in the rail open in place from a row that says what they are.
 *
 * A `Page` is a `Section`, deliberately — `Extract` rather than a second union of the
 * same five strings, so the compiler holds the thing the arrangement rests on: a page is
 * named by, and opens on, the section it shares an id with. A page id that stopped being
 * a section would not compile rather than draw a rail row over nothing.
 */
type Page = Extract<Section, "appearance" | "ledger" | "agents" | "bridge" | "about">;

/**
 * Which page each section is read under, and — for the seven that are not pages
 * themselves — where a reader who knew the old rail should now look.
 *
 * A `Record<Section, Page>` and not a list of members per page, for the reason
 * `SECTION_LINES` below is a `Record<Section, string>`: exhaustiveness is the property
 * that matters, and this is the one shape the compiler checks it in. A thirteenth section
 * added without a page does not compile, where a list of members would have let it be
 * declared, given a header, and drawn nowhere — a settings section reachable by nothing.
 *
 * The seven that moved, and why each went where it did:
 *
 * - **Keyboard → Appearance.** The two were already one band. A chord and a chrome are
 *   both what the window does while you are using it, and both are changed mid-task.
 * - **Shell integration → Appearance.** The hook decides whether what you type becomes a
 *   Block at all, which is the shape of every other surface in the product; it is a fact
 *   about this window's terminals rather than about a machine.
 * - **Terminal profiles → Appearance.** Beside the hook that runs in them. This is the
 *   move most likely to surprise, which is why the page draws the full name on its row:
 *   somebody who came for "Terminal profiles" reads it on the Appearance page rather than
 *   having to guess that a saved way to open a shell is filed under how the window looks.
 * - **Triggers → Agents**, and **Tervin Rules → Agents**, in that order and for the
 *   order's own sake: what starts without being typed, then what is allowed to start.
 *   Both are questions about an agent's reach, and the flat rail's answer — a band called
 *   "What may run" — was a heading nobody could press.
 * - **Hosts → Bridge.** Both are Tervin reaching something that is not this window: the
 *   bridge is what crosses to a runtime, a host is the machine a terminal opens on. The
 *   band that used to hold Hosts was about shells, which is true of the profile beside it
 *   and is the weaker half of what a host is.
 * - **macOS → About.** What this build does natively on this machine sits under what this
 *   build is. They were already one band, and About is the half a reader names.
 */
const PAGE_OF: Record<Section, Page> = {
  appearance: "appearance",
  keys: "appearance",
  shell: "appearance",
  terminals: "appearance",
  ledger: "ledger",
  agents: "agents",
  triggers: "agents",
  rules: "agents",
  bridge: "bridge",
  hosts: "bridge",
  about: "about",
  macos: "about",
};

/**
 * The rail, in the order it is drawn.
 *
 * Ordered by how far each is from the work: Appearance is changed while using the
 * product, the Ledger is opened after something ran, what may run is decided once and
 * revisited after a refusal, and the last row is not a list of things to change at all —
 * it is what this build is, read the way About has always been.
 *
 * Ids and no labels, because the label is `SECTIONS`' to give. A second table with the
 * five names written out again is exactly the two-lists defect this file's own header
 * warns about, and the rail is where it would show first.
 */
const PAGES: Page[] = ["appearance", "ledger", "agents", "bridge", "about"];

/**
 * The one line each section opens with, under the title `SECTIONS` already carries.
 *
 * **One sentence, and the type is what holds it there.** `SurfaceHeader` takes a string
 * rather than a node for the same reason: the redesign's rule is that a surface needing
 * two sentences of explanation is a surface that is not clear, and the way a rule like
 * that dies is a call site quietly passing a second paragraph. Everything longer belongs
 * on the row it is about, which is where every sentence this panel already carries lives.
 *
 * A second table rather than a third member on `SECTIONS`'s tuples, which is not the
 * arrangement this codebase would normally pick — one list is the invariant. It is here
 * because `design/columns.test.ts` finds the rail's vocabulary by matching the
 * declaration `const SECTIONS: [Section, string][]` and a widened tuple stops it
 * measuring anything, so the choice was between two tables and a rail nothing checks.
 * They cannot come apart: `Record<Section, string>` is exhaustive, so a section added
 * without a line is a compile error rather than a header with a blank under it.
 *
 * The twelve sentences are in the catalogue and the table is now twelve keys. What it
 * still holds is the exhaustiveness, which is the reason it is a table at all: a `Section`
 * added without a line does not compile, whether the value is a sentence or a key. The
 * `t(…)` calls are here rather than at `SectionHead` so the twelve stay enumerable in one
 * place — `prose.test.ts` reads this block, resolves each key, and measures the sentence.
 *
 * The line does double duty now. On a page it is the sentence under the title, as before;
 * on one of the seven sections that open inside a page it is the clause on the row that
 * opens them — which is what makes that row worth having rather than a name with a button
 * beside it. Nothing was written for the second reading: a section's one line already had
 * to say what the section is for.
 */
const SECTION_LINES: Record<Section, string> = {
  appearance: t("settings.section.appearance"),
  keys: t("settings.section.keys"),
  shell: t("settings.section.shell"),
  terminals: t("settings.section.terminals"),
  ledger: t("settings.section.ledger"),
  agents: t("settings.section.agents"),
  triggers: t("settings.section.triggers"),
  rules: t("settings.section.rules"),
  bridge: t("settings.section.bridge"),
  hosts: t("settings.section.hosts"),
  macos: t("settings.section.macos"),
  about: t("settings.section.about"),
};

/**
 * The name a section is drawn under, wherever it is drawn.
 *
 * `!` because `SECTIONS` covers every member of `Section` and the rail would be missing a
 * row if it did not — a fact the type system cannot state about a tuple array, and one
 * `columns.test.ts` asserts by counting the labels it finds.
 */
function sectionName(id: Section): string {
  return SECTIONS.find(([s]) => s === id)![1];
}

/**
 * Whether the section being drawn is opened *inside* a page rather than being the page.
 *
 * A context and not a prop, because the call sites are the twelve section components
 * themselves and each of them draws its own `<SectionHead>` — see the note there. Threading
 * a boolean through twelve signatures to reach one element in each is the shape of change
 * that gets half done, and the half that is missed draws a second surface header inside a
 * page and looks like a rendering bug rather than a missing argument.
 *
 * It is read by `SectionHead` alone. Nothing else in this panel may branch on it: a
 * section that drew *different content* depending on where it was opened would be two
 * screens sharing a name, which is the thing the one-list rule above exists to prevent.
 */
const InsidePage = createContext(false);

/**
 * The header a section opens with: the kicker, the section's name, and its one line.
 *
 * `settings` on all twelve. The kicker is the *surface's* name in the machine
 * vocabulary and Settings is one surface however many sections it holds, so the section
 * is the title underneath rather than a second kicker.
 *
 * Drawn by each section rather than once above them all, and Appearance is why: it
 * replaces itself with the palette editor in place, and a header stating what the section
 * is for, over an editor that is not it, describes the wrong screen.
 *
 * Nothing at all when the section was opened inside a page. `SectionGroup` has already
 * drawn the name and the line on the row you pressed to get here, and a surface header
 * repeating both — under a kicker saying SETTINGS for the second time on one screen —
 * would read as a second surface rather than as a section of this one.
 */
function SectionHead({ id }: { id: Section }) {
  const insidePage = useContext(InsidePage);
  if (insidePage) return null;
  return (
    <SurfaceHeader kicker="settings" title={sectionName(id)} line={SECTION_LINES[id]} />
  );
}

/* ------------------------------------------------------------------ columns
 *
 * Every fixed width this panel reserves, named so it can be measured.
 *
 * These were nine bare numbers in JSX — `width: 150` at five call sites, `width: 90` at
 * four, and an audit row of four more — and none of them had ever been measured against
 * a typeface. `design/columns.test.ts` measures them all now, and two were wrong: a
 * runtime id and a locale's own timestamp both painted across the column beside them,
 * because a `<span>` with a `width` and no `overflow` does not clip and does not
 * ellipsise. It just draws over its neighbour.
 *
 * A column holding a string Tervin chooses is measured against the whole vocabulary. A
 * column holding a string the *user* chose — a profile name, an ACP agent they
 * registered, an alias — cannot be made safe by any width, so it truncates and carries
 * the whole value in a `title`, which is the answer 20.10.3 gave the Deck's runtime
 * column.
 */

/**
 * The section rail.
 *
 * A ceiling check rather than a derivation: 186 is the width the redesign pins for this
 * rail, and the label's box inside it is 160 — the rail less its own `--sp-2` inset on
 * each side, the item's `--sp-2` on each side, and the 2px selection edge. "Terminal
 * profiles" is 91.32px of that at `--text-secondary`, which is deliberate slack: a rail
 * sized to its longest string moves the whole dialog's content column every time a
 * section is renamed.
 *
 * It was 178 for the same reason it is 186 — the number the design of the day named —
 * and `design/columns.test.ts` measures the box either way, so widening it cannot clip a
 * section name and does not need re-measuring by hand.
 */
const NAV_COLUMN = 186;

/**
 * Where a settings row's control sits, at the row's trailing edge.
 *
 * 200 is the redesign's, and what it buys is that every control in a section lines up on
 * one edge however long the label and the clause beside it run. It is a column rather
 * than a `flex-end`, which would leave each row's control wherever its own text stopped.
 *
 * Wide enough for the two longest things that go in it: the refusal sentences, which wrap
 * to three lines here and would wrap to five in half the width, and a `.btn` whose label
 * is a state word — "Can be stopped" is 88.4px at `--text-control` plus the button's 11px
 * inset on each side.
 */
const SETTING_CONTROL_COLUMN = 200;

/**
 * The name column in a list row: a terminal profile, an agent profile, a discovered
 * runtime, a runtime with unclassified messages, an alias. Five lists, one column, so
 * the rows of all five start their second column on the same edge.
 *
 * Sized for the vocabulary Tervin ships — the widest is "Gemini CLI (own UI)" at
 * 117.77px — and every call site truncates anyway, because four of the five hold a
 * string somebody else wrote.
 */
const NAME_COLUMN = 150;

/**
 * The React key for one discovered-runtime row, in the two lists that draw them.
 *
 * `runtime_id` looks like the identifier here and is the one thing this may not be.
 * The list arrives from `agents_discovery` as an array, and an array cannot promise
 * that a value inside it appears once: the walk probes every adapter and then every
 * generic agent, and for a release both passes answered to `codex`. React reported it
 * before anyone else did — *"Encountered two children with the same key, `codex`"* —
 * and the visible half of that is worse than the console line. **React reconciles by
 * key, so of two rows sharing one it draws one and drops the other with nothing said**,
 * which is the silent-drop this codebase refuses everywhere else.
 *
 * So: the id with its position appended, unique whatever the array holds. Nothing else
 * may use this as an identifier — `data-runtime-id` below stays the bare id, because
 * that one *is* the runtime's name and tests and the ledger read it as such.
 *
 * The walk is where the duplicate was actually fixed, and
 * `no_runtime_is_discovered_twice` in `agent-runtime` holds it there. This is what
 * decides how a regression looks if that ever fails: an extra row a reader can see and
 * report, rather than a row that quietly is not drawn.
 */
function discoveryKey(d: api.Discovery, index: number): string {
  return `${d.runtime_id}#${index}`;
}

/** The leading label on a settings row: "Tabs", "File explorer", "Use". */
const ROW_LABEL_COLUMN = 90;

/**
 * Where a line written *about* a row starts, when the row is led by a native radio.
 *
 * The two rows led by a `.dot` use `--field-detail-indent`, which is a sum of the terms
 * that produce it — and writing it as a sum found that both had been eight pixels out.
 * These two cannot be: a radio's box is the user agent's, drawn by the platform, and no
 * declaration in the stylesheet and no constant here can read its width. So this is the
 * one indent in the panel that is a number rather than an argument, and it is written
 * down as such rather than left looking like the others.
 */
const RADIO_DETAIL_INDENT = 22;

/** The shell's name, and the two supervisor words that line up under it. */
const SHELL_COLUMN = 96;

/** An action's name in the keybinding editor, beside the chord it is bound to. */
const ACTION_COLUMN = 190;

/** A policy rule's name, beside the reason it gives. */
const RULE_COLUMN = 170;

/**
 * The audit log's four columns.
 *
 * Two were too narrow and both had been measured against nothing.
 *
 * The timestamp is `toLocaleString()`, so its width is the *reader's* locale rather than
 * anything this file decides: 132 held the 24-hour form and not the 12-hour one, which
 * is what a US machine draws — 136.99px, painting the seconds across the actor beside
 * it. 140 holds both forms Tervin can measure, and the column truncates for the locales
 * it cannot.
 *
 * The actor is a runtime id, and `claude-code-acp` — an id this product ships — is
 * 87.55px in an 80px column. It is also whatever id a user gave an ACP agent they
 * registered, so the width is a floor under the shipped vocabulary and the ellipsis is
 * what handles the rest.
 */
const AUDIT_TIME_COLUMN = 140;
const AUDIT_ACTOR_COLUMN = 94;
const AUDIT_PHASE_COLUMN = 68;
const AUDIT_DECISION_COLUMN = 62;

/**
 * One option in a row of alternatives, where exactly one is current.
 *
 * Nine rows in this panel choose between two and four fixed labels — the chrome, the
 * disclosure level, tab position, what `+` does, which side the explorer takes, the
 * composer's bindings, the renderer, and how a program's clipboard write is answered —
 * and all nine wrote the same six-line inline style. Seven of the nine carried no
 * `aria-pressed` at all, so the current option was a border colour and nothing a screen
 * reader could reach.
 *
 * **Deliberately a component here and not a rule in the stylesheet.** A
 * `.btn[aria-pressed="true"]` rule would be shorter and would be wrong: ten `.btn` in
 * the product carry `aria-pressed`, and two of them — the inspector's pin and the
 * status rail's inspector toggle — are toggles whose *label* changes between states
 * ("Pin"/"Unpin", "show inspector"/"hide inspector"). Spec 20.9's rule is that a state
 * reads as a word; giving those two an accent outline as well would be a second mark
 * for a state the label already carries. A choice among fixed labels has no such word,
 * which is why it is the one that gets the outline. The eight sites outside this file
 * that draw the same pair are recorded in `design/components.test.ts`.
 *
 * The outline is spec 20.8's accent discipline entry "a 1px control outline", and the
 * label takes the same colour so the mark is not carried by one edge alone. The eight
 * call sites in seven other files that write the same pair by hand are enumerated in
 * `design/components.test.ts`, beside this one, so the next sweep finds them.
 */
function Choice({
  chosen,
  onClick,
  title,
  testId,
  disabled,
  children,
}: {
  chosen: boolean;
  onClick: () => void;
  title?: string;
  testId?: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      className="btn"
      aria-pressed={chosen}
      data-testid={testId}
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={{
        borderColor: chosen ? "var(--tervin-accent)" : undefined,
        color: chosen ? "var(--tervin-accent)" : undefined,
      }}
    >
      {children}
    </button>
  );
}

export function SettingsPanel() {
  const s = useWorkspace();
  const [page, setPage] = useState<Page>("appearance");
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Take the keyboard on open. Without this, focus stays in the terminal pane
  // underneath and everything typed here — including Return — goes to the shell.
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  return (
    <div
      ref={dialogRef}
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label={t("settings.field.settings")}
      data-testid="settings-dialog"
      tabIndex={-1}
      onClick={() => s.setSettings(false)}
      style={{ display: "grid", placeItems: "center", padding: "var(--sp-6)", zIndex: 150 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="overlay-surface row"
        // `--sp-7` is the 16px the redesign puts between the rail and the section, in
        // place of `.row`'s own 8. The rule that used to stand there is gone with it: the
        // reference draws no divider at all, and it does not need one, because the
        // selected row of the rail is a filled shape rather than an edge. Until that fill
        // lands the selection is still marked — `.nav-col > .nav-item[aria-selected]`
        // reserves a 2px accent edge on the leading side — so removing the divider takes
        // nothing away that says where you are.
        style={{
          width: "min(940px, 96vw)",
          height: "min(660px, 88vh)",
          alignItems: "stretch",
          gap: "var(--sp-7)",
        }}
      >
        <nav
          className="col nav-col"
          // `--sp-2` on all four sides, and `design/columns.test.ts` reads that number out
          // of here when it works out how much of `NAV_COLUMN` a section name has to fit
          // in. Changing it widens or narrows the box a label is measured against.
          style={{
            width: NAV_COLUMN,
            padding: "var(--sp-2)",
            flex: "none",
            // Five rows and a Close no longer overflow the card at any window height, and
            // the scroll stays anyway: a rail that clips loses the last thing in it, which
            // is the control that shuts the dialog. Costing nothing while it is not needed
            // is the whole argument for leaving it.
            overflow: "auto",
            minHeight: 0,
          }}
        >
          {PAGES.map((id) => (
            <button
              key={id}
              className="nav-item"
              // Both, and neither is redundant — the same pair the top bar's navigation
              // carries. `aria-selected` is what the accent fill is drawn from and what
              // this panel's own tests read, but it is not supported on a button's role
              // and assistive technology drops it. Only that half was written here once,
              // so the rail announced identical buttons and the current page was a
              // background colour and nothing else. `aria-current="page"` is the half that
              // is announced, and "page" is the right token twice over now: these sit
              // inside a nav landmark, and what they select really is a page.
              aria-selected={page === id}
              aria-current={page === id ? "page" : undefined}
              data-testid={`settings-nav-${id}`}
              onClick={() => setPage(id)}
            >
              {sectionName(id)}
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

        {/* No leading inset: the 16px gap on the card is the whole of the space between
            the rail and the section, which is the reference's arrangement, and a padding
            here as well would put the section title 26px off a rail whose own items start
            at 6. The trailing `--sp-4` is the scrollbar's lane.

            Keyed on the page so switching rails unmounts what was open. Every section here
            reads on mount, and a page that kept a closed group's state would answer a
            second visit with the first visit's data — the thing this panel is least
            allowed to do, since half of what it reports is what a machine said. */}
        <div
          className="grow"
          key={page}
          style={{
            overflow: "auto",
            padding: "var(--sp-2) var(--sp-4) var(--sp-4) 0",
            minHeight: 0,
          }}
        >
          <PageContent page={page} onOpenPage={setPage} />
        </div>
      </div>
    </div>
  );
}

/**
 * One page: the section it is named after, and the sections filed under it.
 *
 * The body is drawn open and the groups are drawn shut, which is the arrangement the
 * whole rearrangement turns on. A page that stacked four sections' worth of controls would
 * have moved the reading problem rather than fixed it — Appearance is the busiest section
 * in the panel and Keyboard is a table of every action Tervin has — and a page that hid
 * all four behind rows would answer the commonest visit with a list of things to press
 * before anything is on screen.
 *
 * A group's content is not rendered until it is opened, and that is a claim about cost
 * rather than about tidiness: each of these sections reads from the host on mount, and a
 * page that mounted its four members would make opening Appearance ask the machine about
 * shells, profiles and keybindings nobody asked to see. What a page costs to open is what
 * its body costs, which is what the eleven-row rail cost.
 *
 * Only one group opens at a time. Two open groups put two headers and two scroll depths on
 * one page, and the second one you press is then somewhere below the first one's table.
 */
function PageContent({ page, onOpenPage }: { page: Page; onOpenPage: (page: Page) => void }) {
  /** The group standing open, or none. Reset with the page, which is keyed above. */
  const [open, setOpen] = useState<Section | null>(null);

  const grouped = SECTIONS.map(([id]) => id).filter(
    (id) => PAGE_OF[id] === page && id !== page,
  );

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <SectionContent id={page} onOpenPage={onOpenPage} />
      {grouped.length > 0 && (
        <div className="col">
          {grouped.map((id) => (
            <SectionGroup
              key={id}
              id={id}
              open={open === id}
              onToggle={() => setOpen((was) => (was === id ? null : id))}
              onOpenPage={onOpenPage}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A section filed under a page: the row that names it, and its content once it is opened.
 *
 * The row is the panel's own `SettingRow` and not a shape of its own — a bold name, one
 * muted clause under it, one quiet control on the trailing edge — because that is exactly
 * what this is. The clause is the section's own line from `SECTION_LINES`, so a reader
 * deciding whether to open "Terminal profiles" reads the same sentence they would have
 * read under its title on the old rail, before rather than after the press.
 *
 * **The control is named for the section and not for the state.** "Show" on seven rows is
 * seven controls with one accessible name between them, which is what a rotor reads out;
 * the visible word stays "Show" because that is what the button does, and the accessible
 * name carries the row's own name after it. Visible text first, so what somebody says to a
 * voice-control system is the word they can see.
 */
function SectionGroup({
  id,
  open,
  onToggle,
  onOpenPage,
}: {
  id: Section;
  open: boolean;
  onToggle: () => void;
  onOpenPage: (page: Page) => void;
}) {
  const name = sectionName(id);
  // The panel is one dialog, so a section id is unique in the document and needs no
  // generated suffix. `useId` would give one, and would give a *different* one to the same
  // section drawn twice — which `components.dom.test.tsx` reads as a component branching
  // on the theme. `Toggle` below derives its hint id from a label for the same reason.
  const bodyId = `settings-group-body-${id}`;
  return (
    <>
      <SettingRow label={name} why={SECTION_LINES[id]} testId={`settings-group-${id}`}>
        <button
          className="btn"
          data-testid={`settings-nav-${id}`}
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={t(open ? "settings.group.hide" : "settings.group.show", { name })}
          onClick={onToggle}
        >
          {open ? t("settings.group.hideLabel") : t("settings.group.showLabel")}
        </button>
      </SettingRow>
      {open && (
        <div
          id={bodyId}
          className="col"
          // The section's own content, inset from the row that opened it so the page reads
          // as a section inside a page rather than as two sections stacked. `--sp-5` is the
          // gap every section in this panel already puts between its fields, and the
          // leading `--sp-4` is the one indent: enough to sit under the row's label, small
          // enough that a table inside it is not squeezed against the scrollbar.
          style={{
            gap: "var(--sp-5)",
            padding: "var(--sp-5) 0 var(--sp-6) var(--sp-4)",
          }}
        >
          <InsidePage.Provider value={true}>
            <SectionContent id={id} onOpenPage={onOpenPage} />
          </InsidePage.Provider>
        </div>
      )}
    </>
  );
}

/**
 * What a section draws. One place, whether the section is a page or a group inside one.
 *
 * A `switch` over an exhaustive union rather than a table of components, because three of
 * the twelve are not a bare component: two draw a header over something the product also
 * renders elsewhere, and one needs the panel's own page state.
 */
function SectionContent({
  id,
  onOpenPage,
}: {
  id: Section;
  onOpenPage: (page: Page) => void;
}) {
  switch (id) {
    case "appearance":
      return <AppearanceSection />;
    case "keys":
      return <KeysSection />;
    case "shell":
      return <ShellSection />;
    case "terminals":
      return <TerminalProfilesSection />;
    case "ledger":
      return <LedgerSection />;
    case "agents":
      return <AgentsSection />;
    case "triggers":
      // The header is drawn here rather than inside `Triggers`, and the same for
      // `ConnectionsPanel` below: both components are drawn on their own surfaces
      // elsewhere in the product, where a header naming a *settings section* would be
      // wrong. Which section a component is standing in is this panel's fact.
      return (
        <>
          <SectionHead id="triggers" />
          <Triggers />
        </>
      );
    case "rules":
      return <RulesSection />;
    case "bridge":
      return <BridgeSection />;
    case "hosts":
      // **The overlay is the switcher and the tab is the editor** — the same sentence
      // `ConnectionsPanel.tsx` opens with, because that is the whole of the division and
      // two wordings of it would be two designs. The same component draws both, with
      // `editing` on here: a second panel over one list is how one of them ends up stale,
      // and there is nothing in a host list a second rendering would say differently.
      return (
        <>
          <SectionHead id="hosts" />
          <ConnectionsPanel editing />
        </>
      );
    case "macos":
      // The one row this section reports as built is configured in Appearance, and it must
      // not gain a second control here — two switches for one setting is two places to
      // disagree about which one is in force. So the row navigates instead, which is why
      // the section needs the panel's own page state. It reaches Appearance's *page*, and
      // the row it wants is that page's body, so nothing has to be expanded on arrival.
      return <MacosSection onOpenAppearance={() => onOpenPage("appearance")} />;
    case "about":
      return <AboutSection />;
  }
}

/**
 * The chrome: Paper or Graphite, chosen or followed from the operating system.
 *
 * **Two, and the list is not going to grow.** Before spec 20.4 this control chose
 * between fifteen full themes twice over — one for when the system was light and one for
 * when it was dark — because a theme carried the terminal's sixteen colours as well as
 * the workspace's furniture. It does not any more, so following the system moves the
 * furniture and leaves the prompt alone, and a pair of pickers has nothing left to
 * express: there is one light chrome and one dark one.
 *
 * Three states for the switch, and the third is why this is a component rather than
 * another `Toggle`. Tervin either has observed the system setting, has not asked yet, or
 * asked and could not be answered — and only the first two are a switch. A host that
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

  return (
    <Field
      label={t("settings.label.chrome")}
      hint={t("settings.chrome.hint")}
    >
      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        {CHROMES.map((c) => (
          <Choice
            key={c.id}
            testId={`chrome-${c.id}`}
            chosen={inForce === c.id}
            title={c.note}
            // Disabled while sync is on, with the reason in the sentence under the row
            // rather than in a tooltip: a control that silently does nothing is the
            // instant reject, and this one has a real reason it cannot act.
            disabled={a.themeSync && followable}
            onClick={() => s.setAppearance({ chromeId: c.id })}
          >
            {/* Both halves of the chrome at once: its furniture and the well inside it.
                Read off the chrome object rather than written as two literals, so a
                token change moves the chip with it — and so this can show the chrome
                you are *not* in, which is the whole reason the chip exists.

                **The one colour in this panel that is not a `var()`, and it is the
                sanctioned one.** Everything else Tervin draws reads a token off the
                running document; a document carries one chrome's tokens, so the chrome
                you are not in has no token to read and this control's whole job is to
                draw it. The stops are still not a hardcode — they come off the
                `ChromeTheme` object, so the chip moves when the chrome does.
                `design/components.test.ts` asserts this is the only such site in
                `ui/src/components`, and `design/accent.test.ts` asserts the stops stay
                coincident so it is a division rather than a blend.

                **Three bands rather than two, and the middle one is why.** The chip was
                `bg` against `well` alone, and under Paper that reads as a near-white
                half beside a near-black one while under Graphite it reads as a solid
                dark square: its `bg` and its `well` are six values apart per channel,
                a seam of 1.05:1 that no screen resolves. Neither chip was wrong —
                Graphite really is a near-black well inside near-black furniture and the
                chip was saying so. What made the pair read as broken is that only one
                of them showed a division at all, so the honest drawing of one chrome
                looked like a placeholder beside the other. `panel` in place of `bg`
                does not fix it: Graphite's `panel` is thirteen values from the same
                well, still invisible. So the fix is to make the division legible
                without changing what either half encodes — a hairline in the drawn
                chrome's own `line`, the token that separates furniture from well
                everywhere else in the product, which under Graphite puts a visible rule
                between two near-blacks and turns the chip into two panels.

                3%, because a `135deg` gradient across the 26px square runs about 37px
                corner to corner and 3% of that is 1.1px — one hairline, the weight
                `line` carries wherever else it is drawn. Centred on 55.5% so the two
                panels keep the proportion the two-stop version had.

                `.theme-swatch` owns the geometry. Spec 20.9 pins it so a second picker
                cannot arrive at a different size. */}
            <span
              aria-hidden
              className="theme-swatch"
              style={{
                background: `linear-gradient(135deg, ${c.tokens.bg} 0 54%, ${c.tokens.line} 54% 57%, ${c.tokens.well} 57% 100%)`,
              }}
            />
            {c.name}
          </Choice>
        ))}
      </div>

      {followable ? (
        <>
          <Toggle
            checked={a.themeSync}
            onChange={(themeSync) => s.setAppearance({ themeSync })}
            label={t("settings.label.followTheSystemLight")}
            testId="theme-sync"
            // What was actually observed, named. `null` is startup and nothing else: the
            // system is read once before the first paint, so this settles immediately.
            hint={
              system === null
                ? "The system setting has not been read yet."
                : `The system is currently ${system}.`
            }
          />
          {a.themeSync && (
            // The DEC mode 2031 clause is a comment now rather than a third line here.
            // Nothing on this row claims a program is told when the chrome changes, so
            // dropping the sentence cannot make Tervin look more capable than it is —
            // and the fact behind it is that there would be nothing to tell: a program
            // that set 2031 asked to hear about the *well* it draws in, and the well is
            // dark under both chromes, so this control moves nothing it can see.
            <div className="meta" data-testid="chrome-followed">
              Paper while the system is light, Graphite while it is dark. The system is
              choosing, so the buttons above are disabled.
            </div>
          )}
        </>
      ) : (
        // Both halves an empty state owes a reader — what is absent and the way out —
        // in one sentence each. What went is the mechanism: the window theme is a macOS
        // 10.14 feature and a host that cannot report it cannot be followed, which is
        // why this arm exists and is not something the reader has to be told to act.
        <div className="meta" data-testid="theme-sync-unavailable">
          Following the system is not available here: this machine did not answer when
          Tervin asked. The chrome stays the one chosen above.
        </div>
      )}
    </Field>
  );
}

/**
 * The least scrollback the slider offers.
 *
 * One verbose command — a test run, a package install — routinely prints hundreds of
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
 * fills this ceiling holds on the order of ninety megabytes — multiplied by every open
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

function AppearanceSection() {
  const s = useWorkspace();
  const a = s.appearance;
  /** The palette the editor opened on, and whether it is one the user already saved. */
  const [editor, setEditor] = useState<{ base: TerminalPalette; editing: boolean } | null>(
    null,
  );

  // The palette on screen. There is one, not two — sync moves the chrome now, so this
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
      <SectionHead id="appearance" />
      {/* Spec 19.4, and the row onboarding's third step sets. First in the section
          because it is the coarsest thing here — it decides how much of everything else
          Tervin says — and because a user who arrives looking for it arrives from the
          status rail, which names the level and nothing else about where to change it.

          No new section: Appearance already owns what the workspace looks like, and a
          section of one row would make the level look like a subsystem rather than a
          preference.

          The hint keeps the safety claim and has lost the cross-reference that followed
          it — "that is the Rules section, and it is a separate question" restated the
          clause before it for a reader who can see Tervin Rules two rows down the rail. */}
      <Field
        label={t("settings.label.howMuchTervinExplains")}
        hint={t("settings.disclosure.hint")}
      >
        <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
          {DISCLOSURE_LEVELS.map((level) => (
            <Choice
              key={level}
              testId={`disclosure-${level}`}
              chosen={s.disclosure === level}
              title={DISCLOSURE_NOTES[level]}
              onClick={() => s.setDisclosure(level)}
            >
              {DISCLOSURE_NAMES[level]}
            </Choice>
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

      {/* Here rather than in About, beside the level the dialog's closing line points
          at: this is one of the two routes back into the flow once it has been left —
          the command palette carries the other — and somebody looking for it is looking
          for the setting they remember reading about.

          Settings closes with it, because the flow is an overlay and two of them at
          once would need a second answer to what Escape closes. Nothing is asked about
          the stored row first — "Run setup again" is a request, and a button that
          quietly declined because the profile had already been through it would be the
          silent dead control `DESIGN.md` rejects outright. */}
      {/* The hint said "it reads and reports; nothing on this machine is changed by
          running it", which was true of the flow when only the reading half existed and
          stopped being true when applying landed. A route back into a flow that can now
          write `agents.toml` must not open with a promise that it cannot. What it says
          instead is which control writes, because that is the fact somebody pressing
          this button needs.

          Four rows and not three steps since spec 21.7: the wizard implied an order
          these four do not have — the shell hook, the project, the agents on this
          machine, and what of your setup to bring across — and the level is not among
          them. That enumeration used to open the hint and is a comment now: the four
          rows are the first thing the dialog itself shows, and the fact a reader needs
          before pressing this is which control writes. */}
      <Field
        label={t("settings.label.firstRunSetup")}
        hint={t("settings.onboarding.hint")}
      >
        <div>
          <button
            className="btn"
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

      <ChromeChoice />

      <Field
        label={t("settings.label.terminalPalette")}
        hint={`${PALETTES.length} full 16-colour terminal palettes ship, plus any you write. The chrome above does not change them.`}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(196px, 1fr))", gap: "var(--sp-2)" }}>
          {choices.map((p) => {
            // Measured here rather than described. Four of the fifteen were drawn for a
            // light page, and on the well their hues read low — a fact the preview shows
            // and this number sizes: those four land under 1.5:1 and the other eleven
            // over 2.7:1, so the ordering separates them without a threshold. It is the
            // weakest pair under the chrome in force, which is the one the swatch above
            // it is drawn on, and it excludes `ansi black` — a fill that measures near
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
                  borderRadius: "var(--radius-md)",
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
                      more — it is always drawn on a dark well — so the honest thing to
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
          <button
            className="btn"
            data-testid="theme-new"
            onClick={() => setEditor({ base: applied, editing: false })}
          >
            New palette
          </button>
          {/* Edits the palette in use, and only that one. The editor previews on a panel
              rather than on the workspace, so editing a palette you cannot see beside it
              would be judging colours against the wrong background. Apply a palette to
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
          {/* One copy of the shared sentence and one condition for the clause that is
              not always true. The two branches this replaces opened with the same
              string written twice, and the second tested `customPalettes.length > 0`
              inside a branch `appliedIsCustom` had already made redundant — so the
              third output was the shared sentence with a trailing space. */}
          <span className="meta">
            {`Starts from the applied palette; import a palette file from inside the editor.${
              !appliedIsCustom && s.customPalettes.length > 0
                ? " To change a palette you wrote, apply it first."
                : ""
            }`}
          </span>
        </div>
      </Field>

      <Field
        label={t("settings.label.terminalFont")}
        // The second sentence — "that is a missing font, not a broken prompt" — is the
        // specimen's job, one control down: it names the four glyphs to look at and what
        // boxes there mean, which is the same diagnosis made checkable instead of stated.
        hint={t("settings.terminalFont.hint")}
      >
        <input
          value={a.fontFamily}
          data-testid="terminal-font-input"
          // `Field` draws its label as a `<div class="title">`, not a `<label for>`, so
          // nothing associates the words above with the control below them. Four
          // controls in this panel were announced as "edit text", "slider", "slider"
          // and "combobox" with no name at all. Each now carries the visible word plus
          // the noun it belongs to, which is WCAG 2.5.3 satisfied and a rotor entry a
          // person can act on.
          aria-label={t("settings.field.terminalFont")}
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
            // A specimen of the well sitting inside a chrome panel, so it takes the
            // well's edge and the well's ink rather than the panel's. Without the
            // colour it inherited the chrome's, which under Paper is near-black on the
            // near-black well: a font preview nobody could read, in the one control
            // whose whole job is to show what the face looks like in the terminal.
            //
            // And the well's corner with them. `--radius-sm` is `--radius-control`,
            // which is a button's; a slab of well material takes the rung the well
            // itself is drawn at, which is what `.command-echo` already does with the
            // same three declarations. This is not that component — it has to carry the
            // user's own face, size, line height and a pinned ligature setting, which
            // is four overrides on a rule that pins all four — but it is the same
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
              chrome — a div in Settings, not the terminal grid — so `docs/DESIGN.md`'s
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
      </Field>

      <div className="row" style={{ gap: "var(--sp-5)", flexWrap: "wrap", alignItems: "flex-start" }}>
        <Field label={`Size · ${a.fontSize}px`}>
          <input
            type="range"
            min={9}
            max={24}
            value={a.fontSize}
            aria-label={t("settings.field.terminalFontSize")}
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
            aria-label={t("settings.field.terminalLineHeight")}
            onChange={(e) => s.setAppearance({ lineHeight: Number(e.target.value) })}
          />
        </Field>
        <Field label={t("settings.label.cursor")}>
          <select
            value={a.cursorStyle}
            aria-label={t("settings.field.cursorStyle")}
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
        // Off by default because it earns its place at four panes, and the ceiling is
        // where it is because the fade covers the bell's mark on the pane border too —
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
      {/* The row shape rather than a `Field` with nothing under it, which is what this
          was: a label and a paragraph, and an empty child where every other Field in the
          section has a control. `SettingRow`'s refused arm is that shape stated rather
          than implied — the sentence sits in the column the controls line up in, so the
          answer is where the answer would have been. The label keeps its verdict, because
          a setting's state belongs beside its name whether or not the column repeats it,
          and `settings.translucency.dom.test.tsx` reads it there. */}
      <SettingRow
        testId="window-translucency"
        label={t("settings.label.translucency")}
        // Three facts, one sentence, and every one of them is the refusal rather than an
        // explanation of it: what is needed, why this build cannot carry it, and why the
        // easy stand-in is not offered instead. The App Store warning and the frosted
        // panel the blur would draw were the two sentences that went — both are evidence
        // for the verdict, and both are in the comment above where a reader checking the
        // claim will meet them.
        why={t("settings.translucency.why")}
        refused={t("settings.translucency.refused")}
      />

      <div className="col" style={{ gap: "var(--sp-2)" }}>
        <Toggle
          checked={a.cursorBlink}
          onChange={(cursorBlink) => s.setAppearance({ cursorBlink })}
          label={t("settings.label.blinkingCursor")}
        />
        <Toggle
          checked={a.copyOnSelect}
          onChange={(copyOnSelect) => s.setAppearance({ copyOnSelect })}
          label={t("settings.label.copyOnSelect")}
        />
        <Toggle
          checked={a.scrollOnInput}
          onChange={(scrollOnInput) => s.setAppearance({ scrollOnInput })}
          label={t("settings.label.jumpToTheBottom")}
          // The clause that had to survive is the second one: this switch says nothing
          // about output, and a pane you have scrolled up stays where you put it whichever
          // way it is set. What went with the rest is where that is visible — the strip on
          // the pane's bottom edge, which says how far behind the view has fallen and is a
          // fact about the pane rather than about this row.
          hint={t("settings.scrollOnInput.hint")}
        />
        <Toggle
          checked={a.visualBell}
          onChange={(visualBell) => s.setAppearance({ visualBell })}
          label={t("settings.label.visualBell")}
          hint={t("settings.visualBell.hint")}
        />
        <Toggle
          checked={a.audibleBell}
          onChange={(audibleBell) => s.setAppearance({ audibleBell })}
          label={t("settings.label.audibleBell")}
          // Off by default because a shell rings on every ambiguous completion, which is
          // the argument for the default rather than something the row has to say.
          hint={t("settings.audibleBell.hint")}
        />
        <Toggle
          checked={a.keyHints}
          onChange={(keyHints) => s.setAppearance({ keyHints })}
          label={t("settings.label.keyboardHintBar")}
          // "It lists what fits and says how many it left out" is the half that stays: a
          // bar claiming to name the bindings in force, while silently dropping the ones
          // past the edge, would be the honesty rule broken in a row about keyboards. The
          // route back off it — the bar's own Hide control — went, because the switch a
          // reader of this row is looking at is the same one.
          hint={t("settings.keyHints.hint")}
        />
      </div>

      {/* Spec 31.4. The field is older than the control: every pane already reads
          `appearance.scrollback` when its terminal is built and again on every
          appearance change, so this row is the missing way to set what was until now
          only a stored default. It applies to every pane at once, live ones included —
          xterm trims a live buffer the moment the option drops. The bounds carry their
          reasoning at their declarations above. */}
      <Field
        label={`Scrollback · ${a.scrollback.toLocaleString()} lines`}
        // Two facts and no reasoning: what this costs, and the ceiling it does not lift.
        // The second is the one that had to survive a trim — a slider raised to 100,000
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
      </Field>

      <Field
        label={t("settings.label.ligaturesInTheInterface")}
        // The clause that stays is the one about what this switch cannot reach: xterm
        // draws the grid a cell at a time and does no ligature shaping, so a row named
        // "Ligatures" that did not say where it stops would be promising the terminal.
        hint={t("settings.ligatures.hint")}
      >
        <Toggle
          checked={a.ligatures}
          onChange={(ligatures) => s.setAppearance({ ligatures })}
          label={a.ligatures ? "On for interface text" : "Off"}
          hint={t("settings.ligatures.toggle")}
        />
        <div
          className="mono"
          data-testid="interface-ligature-preview"
          style={{
            padding: "var(--sp-2)",
            // Chrome material, and deliberately not the well's — this previews Tervin's
            // own monospaced text, which is drawn on panels: a Block, a diff, a command
            // line in the Deck. Its neighbour three fields up is the terminal's face and
            // is drawn on the well for the same reason. The corner is the inner-card
            // rung, which is what this is inside the field it sits in.
            border: "1px solid var(--tervin-line)",
            borderRadius: "var(--radius-md)",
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
        label={t("settings.label.reopenLastSession")}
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
                t("settings.notice.sessionDeleted"),
              );
            }
          }}
          label={a.restoreSession ? "Reopening the last session" : "Starting with one empty pane"}
        />
      </Field>

      <Field
        label={t("settings.label.pasteHistory")}
        // Four sentences down to two, and both of the two are claims rather than
        // explanation: where this is kept and when it goes, and the boundary — Tervin
        // cannot read the system clipboard's history, so a row that only said "paste
        // history" would be claiming a reach it has not got. What went is why anyone
        // would switch it off, which is that the list holds whatever was on the
        // clipboard and that routinely includes a password or a token. That is the
        // argument for emptying it on the spot rather than at the next launch, and the
        // sentence that survives is the behaviour it argued for.
        hint={`In memory only, never on disk, capped at ${PASTE_HISTORY_CAP} entries and emptied the moment you switch this off. Not the system clipboard's history: Tervin cannot read that.`}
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
                t("settings.notice.pasteHistoryEmptied"),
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
        label={t("settings.label.accessibility")}
        hint={t("settings.accessibility.hint")}
      >
        <Toggle
          checked={a.screenReaderMode}
          onChange={(screenReaderMode) => s.setAppearance({ screenReaderMode })}
          testId="screen-reader-mode"
          label={
            a.screenReaderMode ? t("settings.label.announcing") : t("settings.label.notAnnouncing")
          }
          // Off by default because the mirror is extra work on every line of output and a
          // build running `cargo` produces thousands — the argument for the default, not
          // something a reader deciding to turn it on needs. The scope stays: this covers
          // the grid and nothing else in Tervin depends on it.
          hint={t("settings.screenReader.hint")}
        />
        <div className="meta" data-testid="reduced-motion-note" style={{ maxWidth: "68ch" }}>
          Motion follows System Settings → Accessibility → Display → Reduce motion. A
          program's own animation in the terminal is unaffected: Tervin does not edit its
          output.
        </div>
      </Field>

      <Field
        label={t("settings.label.layout")}
        // All four sides are offered rather than top and bottom because a vertical strip
        // is the only arrangement that stays readable at twenty tabs — the argument for
        // the choices, which the four buttons under this make without needing it said.
        hint={t("settings.layout.hint")}
      >
        <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
          <span className="meta" style={{ width: ROW_LABEL_COLUMN }}>Tabs</span>
          {(["top", "bottom", "left", "right"] as const).map((pos) => (
            <Choice
              key={pos}
              chosen={a.tabBarPosition === pos}
              onClick={() => s.setAppearance({ tabBarPosition: pos })}
            >
              {pos}
            </Choice>
          ))}
        </div>

        <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)", flexWrap: "wrap" }}>
          <span className="meta" style={{ width: ROW_LABEL_COLUMN }}>The + button</span>
          {(
            [
              ["tab", "New tab"],
              ["pane", "New pane"],
            ] as const
          ).map(([action, label]) => (
            <Choice
              key={action}
              chosen={a.newButtonAction === action}
              onClick={() => s.setAppearance({ newButtonAction: action })}
              title={
                action === "tab"
                  ? t("settings.title.newTab")
                  : t("settings.title.newPane")
              }
            >
              {label}
            </Choice>
          ))}
        </div>

        <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)", flexWrap: "wrap" }}>
          <span className="meta" style={{ width: ROW_LABEL_COLUMN }}>File explorer</span>
          <Toggle
            checked={a.explorerVisible}
            onChange={(explorerVisible) => s.setAppearance({ explorerVisible })}
            label={t("settings.label.show")}
          />
          {a.explorerVisible &&
            (["left", "right"] as const).map((side) => (
              <Choice
                key={side}
                chosen={a.explorerSide === side}
                onClick={() => s.setAppearance({ explorerSide: side })}
              >
                {side}
              </Choice>
            ))}
        </div>
        <div className="meta" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
          {/* Says what a click does, and says the half a reader of a *settings* row
              cannot see from here: that the path is still reachable, from a control the
              row beside the name carries. The safety property travels with that control
              rather than with the click, which is the whole of what changed — a click
              used to type the path, and the promise that nothing ran had to move with the
              behaviour instead of being left standing over a press that stopped keeping
              it. One wording per guarantee is the rule; this is the same guarantee as
              `FileExplorer.tsx`'s footer, said about the same control. */}
          Clicking a file opens it in a panel. <strong>Copy path</strong> beside the name
          types the shell-quoted path into the focused pane and runs nothing.
        </div>
      </Field>

      <Field
        label={t("settings.label.promptEditing")}
        // The scope is the claim: a row offering vim bindings, in a product whose panes
        // run the real vim, has to say which of the two it is setting. Why plain ⏎ is a
        // newline — a prompt is usually several lines — is the argument for the default
        // rather than a fact about what these three buttons do.
        hint={t("settings.promptEditing.hint")}
      >
        <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
          {(
            [
              ["native", t("settings.composer.native"), t("settings.composer.native.why")],
              ["emacs", t("settings.composer.emacs"), t("settings.composer.emacs.why")],
              ["vim", t("settings.composer.vim"), t("settings.composer.vim.why")],
            ] as const
          ).map(([mode, label, hint]) => (
            <Choice
              key={mode}
              title={hint}
              chosen={a.composerMode === mode}
              onClick={() => s.setAppearance({ composerMode: mode })}
            >
              {label}
            </Choice>
          ))}
        </div>
        <div className="meta" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
          {/* Default is native on purpose: guessing wrong makes a text box eat
              keystrokes, which is worse than not guessing. */}
          {a.composerMode === "vim"
            ? t("settings.composer.vim.note")
            : a.composerMode === "emacs"
              ? t("settings.composer.emacs.note")
              : t("settings.composer.native.note")}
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
      label={t("settings.label.terminalRenderer")}
      // How the ladder works — a GPU driver can take the web content process down
      // without raising anything JavaScript can catch, so the attempt is recorded before
      // the renderer starts and a record still there at the next launch steps Tervin
      // down a rung — is the mechanism this field's own doc comment carries. On screen
      // it is only worth saying once it has happened, which is what the fallback notice
      // below does, with the rung it fell from named.
      hint={t("settings.renderer.hint")}
    >
      <div className="meta" data-testid="renderer-in-use" style={{ textWrap: "pretty" }}>
        {inUse.length === 0
          ? t("settings.renderer.none")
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
            borderRadius: "var(--radius-md)",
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
                    : t("settings.notice.fallbackCleared"),
                );
              }}
            >
              Try the fast renderer again
            </button>
          </div>
        </div>
      )}

      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <span className="meta" style={{ width: ROW_LABEL_COLUMN }}>
          Use
        </span>
        {(
          [
            [null, t("settings.renderer.auto"), t("settings.renderer.auto.why")],
            ["webgl", "WebGL", t("settings.renderer.webgl.why")],
            ["canvas", t("settings.renderer.canvas"), t("settings.renderer.canvas.why")],
            ["dom", "DOM", t("settings.renderer.dom.why")],
          ] as const
        ).map(([mode, label, hint]) => (
          <Choice
            key={label}
            title={hint}
            testId={`renderer-pin-${mode ?? "auto"}`}
            chosen={pinned === mode}
            onClick={() => {
              forceRenderer(mode);
              setPinned(mode);
              // `forceRenderer(null)` clears the fallback record too, so the panel must
              // re-read it rather than keep showing a step that no longer applies.
              setFellBack(rendererFellBack());
              s.pushNotice(
                mode
                  ? `Renderer pinned to ${RENDERER_NAMES[mode]}. Panes opened from now on use it; the ones already open keep the renderer they attached.`
                  : t("settings.notice.rendererAutomatic"),
              );
            }}
          >
            {label}
          </Choice>
        ))}
      </div>
    </Field>
  );
}

/** The action that would collide with `keys`, or nothing. */
function collidingWith(
  id: string,
  keys: string,
  overrides: BindingOverrides,
  custom: CustomBinding[],
): string[] {
  const next: BindingOverrides = { ...overrides, [id]: keys };
  // The whole map audited, rather than a lookup written here. `Keymap.conflicts()`
  // already knows that a collision is per context and per *parsed* chord — that
  // `mod+k` and `cmd+K` are one chord, and that a lone chord equal to a sequence's
  // first chord starves the sequence — and a second answer to that question would be
  // free to disagree with the one `resolve` actually uses.
  //
  // Built directly rather than through `keymapFor`, whose one-entry cache holds the
  // keymap the application is running on; a prospective set is not that.
  const groups = new Keymap(mergeBindings(next, custom).bindings)
    .conflicts()
    .filter((conflict) => conflict.ids.includes(id));
  return [...new Set(groups.flatMap((group) => group.ids.filter((other) => other !== id)))];
}

/** An action's label, for a sentence about a binding the user did not go looking for. */
function labelFor(id: string): string {
  const stock = DEFAULT_BINDINGS.find((b) => b.id === id)?.label;
  if (stock) return stock;
  // A rival can be user-authored now, and its generated id says nothing to anyone.
  const custom = useWorkspace.getState().customKeybindings.find((b) => b.id === id);
  return custom ? customBindingLabel(custom) : id;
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
      const shadowed = shadowedByGlobalHotkey(
        chord,
        useWorkspace.getState().keybindings,
        useWorkspace.getState().customKeybindings,
      );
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
      label={t("settings.label.globalHotkey")}
      // Unset until you set one, and the reason is a comment now: a hotkey chosen on
      // your behalf takes the chord from whatever already had it without asking, which
      // argues for the default rather than telling a reader anything about pressing
      // Record. "Not set" is drawn in the control's own column either way.
      hint={t("settings.hotkey.hint")}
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
          {/* The caveat and the way to settle it. What went between them is the
              mechanism — a combination the system keeps for itself can be accepted and
              then swallowed before any application sees it, and Tervin cannot observe
              that. It is why the second half of this is a sentence telling the reader to
              go and press the thing, and the reader does not need it to press it. */}
          Registered means the system took the registration; it is not proof the chord
          arrives. Press it from another application once to know.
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
function shadowedByGlobalHotkey(
  chord: string,
  overrides: BindingOverrides,
  custom: CustomBinding[],
): string[] {
  const parsed = parseChord(chord);
  if (!parsed) return [];
  return mergeBindings(overrides, custom)
    .bindings.filter((binding) => {
      // The first chord is the one the operating system would swallow. For a sequence
      // that is its prefix — and a sequence whose prefix never arrives is dead whole,
      // so it belongs in this list as much as a plain chord does.
      const bound = parseSequence(binding.keys);
      return bound !== null && sameChord(bound[0]!, parsed);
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
 * What `recordingBinding` holds while the user-authored composer is recording. Not an
 * action id, for the reason `HOTKEY_RECORDING` is not one: the row being recorded for
 * does not exist yet. The same field, because `App`'s handler has one switch.
 */
const CUSTOM_RECORDING = "custom.keybinding";

/**
 * The stock actions a user-authored binding may dispatch. Filtered on `ACTION_STATUS`
 * for the reason the hint bar filters on it: offering `search.next` here would store a
 * binding to nothing and call it a control.
 */
const AUTHORABLE_STOCK = DEFAULT_BINDINGS.filter(
  (binding) => ACTION_STATUS[binding.id]?.where === "window",
);

/**
 * Bindings the user authors whole: an action — parameterized or stock — on a chord or
 * a two-chord sequence, optionally falling through when nothing happened.
 *
 * Three decisions worth writing down.
 *
 * **The sequence recorder is explicit, not inferred.** A recorder that waited after
 * the first chord to see whether a second was coming would be a silent timeout, and
 * the stock rows commit on the first chord by contract — so whether one or two chords
 * are recorded is a checkbox read before recording starts, and the pending first chord
 * is printed while the second is awaited.
 *
 * **The first chord answers to `reservedByTerminal`; the second may be bare.** The
 * first is consumed from the terminal like any binding's chord. The second is read
 * only while the prefix is pending, so it takes nothing from anything — except bare
 * Escape, which is the cancel here exactly as it is in the window handler, so a
 * sequence ending in it could never fire and cannot be recorded.
 *
 * **A conflict refuses rather than offering to take.** The stock recorder's "Take it"
 * unbinds the loser, a decision between two rows that both exist. Here the row does
 * not exist yet, and both honest resolutions — pick other keys, or go rebind the
 * rival — are a sentence away rather than a button.
 */
function CustomBindingsField() {
  const s = useWorkspace();
  const [action, setAction] = useState(PARAMETERIZED_ACTIONS[0]!.id);
  const [arg, setArg] = useState("");
  const [when, setWhen] = useState<KeyContext>("global");
  const [twoChord, setTwoChord] = useState(false);
  const [keys, setKeys] = useState<string | null>(null);
  const [firstChord, setFirstChord] = useState<string | null>(null);
  const [performable, setPerformable] = useState(false);
  const [note, setNote] = useState<{ tone: "refused" | "taken"; text: string } | null>(null);

  const recording = s.recordingBinding === CUSTOM_RECORDING;
  const parameterized = PARAMETERIZED_ACTIONS.find((a) => a.id === action) ?? null;
  const canFallThrough = PERFORMABLE_ACTIONS.has(action);

  // The composer's own capture, mounted only while its recording is on — the same
  // arrangement as the stock rows' recorder, `stopImmediatePropagation` included; the
  // argument lives on that capture and holds unchanged here.
  useEffect(() => {
    if (!recording) return;
    const stop = () => useWorkspace.getState().setRecordingBinding(null);

    const capture = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();

      const chord = chordFromEvent(event);
      // A modifier held on its own is the start of a chord and not one yet.
      if (chord === null) return;
      // Bare Escape leaves, whichever half was being recorded.
      if (chord === "escape") {
        setFirstChord(null);
        stop();
        return;
      }
      const parsed = parseChord(chord);
      // `chordFromEvent` writes chords `parseChord` reads, so this does not happen;
      // waiting for another key is the harmless answer if it ever does.
      if (!parsed) return;

      if (firstChord === null) {
        const reserved = reservedByTerminal(parsed, when);
        if (reserved && "refused" in reserved) {
          setNote({ tone: "refused", text: reserved.refused });
          stop();
          return;
        }
        setNote(reserved ? { tone: "taken", text: reserved.warning } : null);
        if (!twoChord) {
          setKeys(chord);
          stop();
          return;
        }
        setFirstChord(chord);
        return;
      }

      setKeys(`${firstChord} ${chord}`);
      setFirstChord(null);
      stop();
    };

    window.addEventListener("keydown", capture, { capture: true });
    return () => window.removeEventListener("keydown", capture, { capture: true });
  }, [recording, twoChord, firstChord, when]);

  const add = () => {
    const store = useWorkspace.getState();
    if (parameterized) {
      const refusedArg = parameterized.refuseArg(arg);
      if (refusedArg) {
        setNote({ tone: "refused", text: refusedArg });
        return;
      }
    }
    if (keys === null) {
      setNote({
        tone: "refused",
        text: t("settings.binding.noChord"),
      });
      return;
    }
    // Re-judged with the scope as it stands now: the chord was judged when it was
    // recorded, and the scope select may have moved since.
    const first = parseSequence(keys)?.[0];
    const reserved = first ? reservedByTerminal(first, when) : null;
    if (reserved && "refused" in reserved) {
      setNote({ tone: "refused", text: reserved.refused });
      setKeys(null);
      return;
    }

    const candidate: CustomBinding = {
      id: crypto.randomUUID(),
      action,
      keys,
      when,
      ...(parameterized ? { arg: arg.trim() } : {}),
      ...(performable && canFallThrough ? { performable: true } : {}),
    };
    // The same audit the stock recorder runs, including the prefix kind: a lone chord
    // that equals a sequence's first chord starves the sequence, whichever of the two
    // this row is.
    const conflicts = new Keymap(
      mergeBindings(store.keybindings, [...store.customKeybindings, candidate]).bindings,
    )
      .conflicts()
      .filter((group) => group.ids.includes(candidate.id));
    if (conflicts.length > 0) {
      const rivals = [
        ...new Set(conflicts.flatMap((g) => g.ids.filter((other) => other !== candidate.id))),
      ].map(labelFor);
      const prefixKind = conflicts.some((g) => g.kind === "prefix");
      setNote({
        tone: "refused",
        text: prefixKind
          ? `${formatChord(keys)} collides with ${rivals.join(" and ")}: a lone chord answers ` +
            `before a sequence starting with it can begin, so one of the two would never ` +
            `fire. Nothing was stored. Record different keys, or rebind the other action first.`
          : `${formatChord(keys)} is already ${rivals.join(" and ")}. Two bindings on the ` +
            `same keys in one scope resolve by list order, which is not something you can ` +
            `see, so nothing was stored. Record different keys, or rebind that action first.`,
      });
      return;
    }

    store.addCustomKeybinding(candidate);
    setKeys(null);
    setArg("");
    setPerformable(false);
    setNote(null);
  };

  return (
    <Field
      label={t("settings.label.yourBindings")}
      // What a sequence does while it is half-pressed — the first chord held and shown
      // on the status rail, Escape letting go of it, a second key that completes nothing
      // going to the program — is behaviour the status rail states as it happens, which
      // is the only moment it means anything. The clause that stays is the capability
      // one: fall-through is not offered for every action, and a reader has to know that
      // before looking for the checkbox on a row that does not have it.
      hint={t("settings.customBindings.hint")}
    >
      <div className="field-list">
        {s.customKeybindings.map((binding) => (
          <div
            key={binding.id}
            className="row"
            data-testid={`keybinding-custom-${binding.id}`}
            style={{ padding: "var(--sp-2)", gap: "var(--sp-2)", alignItems: "flex-start" }}
          >
            <div className="col grow" style={{ gap: "var(--sp-0)", minWidth: 0 }}>
              <div className="row" style={{ gap: "var(--sp-2)" }}>
                <span style={{ width: ACTION_COLUMN, flex: "none" }}>
                  {customBindingLabel(binding)}
                </span>
                <kbd data-testid={`keybinding-custom-chord-${binding.id}`}>
                  {formatChord(binding.keys)}
                </kbd>
                <span className="meta">
                  {KEY_CONTEXTS.find(([id]) => id === binding.when)?.[1] ?? binding.when}
                </span>
              </div>
              {binding.performable && (
                <div className="meta">
                  Falls through to the program when there is nothing for it to do.
                </div>
              )}
              {ACTION_STATUS[binding.action]?.where !== "window" && (
                <div className="meta tone-amber" style={{ textWrap: "pretty" }}>
                  {binding.action} is not an action this build dispatches, so these keys do
                  nothing. Removing the row changes only what is stored.
                </div>
              )}
            </div>
            <button
              className="btn"
              data-testid={`keybinding-custom-remove-${binding.id}`}
              onClick={() => useWorkspace.getState().removeCustomKeybinding(binding.id)}
            >
              Remove
            </button>
          </div>
        ))}

        <div
          className="col"
          data-testid="keybinding-custom-composer"
          style={{ padding: "var(--sp-2)", gap: "var(--sp-2)" }}
        >
          <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap", alignItems: "center" }}>
            <select
              data-testid="keybinding-custom-action"
              aria-label={t("settings.field.action")}
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                // The flag belongs to the action that was showing when it was ticked;
                // carrying it to one that cannot answer it would store a decoration.
                setPerformable(false);
                setNote(null);
              }}
            >
              {PARAMETERIZED_ACTIONS.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
              {AUTHORABLE_STOCK.map((binding) => (
                <option key={binding.id} value={binding.id}>
                  {binding.label}
                </option>
              ))}
            </select>
            {parameterized && (
              <input
                data-testid="keybinding-custom-arg"
                aria-label={t("settings.field.argument")}
                value={arg}
                onChange={(e) => setArg(e.target.value)}
                spellCheck={false}
                style={{ width: "8ch" }}
              />
            )}
            <select
              data-testid="keybinding-custom-when"
              aria-label={t("settings.field.scope")}
              value={when}
              onChange={(e) => {
                setWhen(e.target.value as KeyContext);
                setNote(null);
              }}
            >
              {KEY_CONTEXTS.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          {parameterized && <div className="meta">{parameterized.argHint}</div>}

          <div className="row" style={{ gap: "var(--sp-3)", flexWrap: "wrap", alignItems: "center" }}>
            <label className="row" style={{ gap: "var(--sp-1)", alignItems: "center" }}>
              <input
                type="checkbox"
                data-testid="keybinding-custom-two"
                checked={twoChord}
                onChange={(e) => {
                  setTwoChord(e.target.checked);
                  // Recorded keys are one shape or the other; a chord kept across the
                  // switch would be stored as the sequence it is not.
                  setKeys(null);
                  setFirstChord(null);
                }}
              />
              Two-chord sequence
            </label>
            {canFallThrough && (
              <label className="row" style={{ gap: "var(--sp-1)", alignItems: "center" }}>
                <input
                  type="checkbox"
                  data-testid="keybinding-custom-performable"
                  checked={performable}
                  onChange={(e) => setPerformable(e.target.checked)}
                />
                Fall through when there is nothing to do
              </label>
            )}
            <button
              className="btn"
              data-testid="keybinding-custom-record"
              onClick={() => {
                const store = useWorkspace.getState();
                if (recording) {
                  setFirstChord(null);
                  store.setRecordingBinding(null);
                  return;
                }
                setNote(null);
                setKeys(null);
                setFirstChord(null);
                store.setRecordingBinding(CUSTOM_RECORDING);
              }}
            >
              {recording ? "Cancel" : twoChord ? "Record sequence" : "Record chord"}
            </button>
            {keys !== null && <kbd data-testid="keybinding-custom-keys">{formatChord(keys)}</kbd>}
            <button className="btn btn-primary" data-testid="keybinding-custom-add" onClick={add}>
              Add binding
            </button>
          </div>

          {recording && (
            <div className="meta" data-testid="keybinding-custom-recording">
              {firstChord === null
                ? twoChord
                  ? t("settings.binding.pressFirst")
                  : t("settings.binding.pressChord")
                : `${formatChord(firstChord)} pending. Press the second chord: it may be a ` +
                  `bare key, read only while the first is held. Escape cancels.`}
            </div>
          )}

          {note && (
            <div
              className={`meta ${note.tone === "refused" ? "tone-red" : "tone-amber"}`}
              data-testid="keybinding-custom-note"
              style={{ textWrap: "pretty" }}
            >
              {note.text}
            </div>
          )}
        </div>
      </div>
    </Field>
  );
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
    // hotkey field and the user-authored composer share this field — `App`'s handler
    // has one switch and all three recorders need it off — and each answers its own
    // value, so those two are left alone here.
    if (!binding) {
      if (recording !== HOTKEY_RECORDING && recording !== CUSTOM_RECORDING) stop();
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

      const rivals = collidingWith(
        binding.id,
        chord,
        useWorkspace.getState().keybindings,
        useWorkspace.getState().customKeybindings,
      );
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
      <SectionHead id="keys" />
      {/* First, because it is the only chord here that works when Tervin does not have
          the keyboard — and the only one whose absence is the shipped default. */}
      <GlobalHotkeyField />

      {KEY_CONTEXTS.map(([context, label, hint]) => (
        <Field key={context} label={label} hint={hint}>
          <div className="field-list">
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
                    gap: "var(--sp-2)",
                    alignItems: "flex-start",
                  }}
                >
                  <div className="col grow" style={{ gap: "var(--sp-0)", minWidth: 0 }}>
                    <div className="row" style={{ gap: "var(--sp-2)" }}>
                      <span style={{ width: ACTION_COLUMN, flex: "none" }}>{binding.label}</span>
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

      <CustomBindingsField />

      {orphans.length > 0 && (
        <Field
          label={t("settings.label.orphanBindings")}
          // They are here rather than discarded on upgrade because a chord you chose
          // disappearing without a word is a decision made for you — the reason this
          // field exists at all, which the field's own presence is the evidence for.
          hint={t("settings.orphanBindings.hint")}
        >
          <div className="field-list">
            {orphans.map((id) => {
              const keys = s.keybindings[id];
              return (
                <div
                  key={id}
                  className="row"
                  data-testid={`keybinding-orphan-${id}`}
                  style={{
                    padding: "var(--sp-2)",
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

      {/* Two claims out of four sentences. What went was the pair explaining the Reset
          button's own absence — a row you have not changed has nothing to undo, and
          resetting removes the stored change rather than writing the default into it —
          which describes the buttons above rather than telling a reader anything they
          could act on. What stays is what is stored and what happens to a chord Tervin
          does not answer, the second of which is the invariant that keeps vim, emacs and
          readline usable and is not something the table itself shows. */}
      <div className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        Only the rows you change are stored; the rest follow Tervin's defaults. A chord
        Tervin does not answer reaches the program in the pane untouched.
      </div>

      {stored.length > 0 &&
        (confirmingResetAll ? (
          <div className="col" style={{ gap: "var(--sp-2)", maxWidth: "68ch" }}>
            <span style={{ textWrap: "pretty" }}>
              Remove all {stored.length} stored{" "}
              {stored.length === 1 ? "change" : "changes"} and go back to Tervin's
              defaults? There is no undo.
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
  // Separate from `busy`, which names the shell an install or a remove is running for.
  // Rereading the aliases is not per shell — it asks the login shell, whichever that is.
  const [reloading, setReloading] = useState(false);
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
      <SectionHead id="shell" />
      <Field
        label={t("settings.label.shellIntegration")}
        // The write claim stays whole — one fenced line, backed up first — because it is
        // the fact somebody is deciding on. The nushell exception left it: that shell
        // loads whole files from its own autoload directory, so nothing the user owns is
        // edited, and the row for it already says exactly that in the tooltip on the path
        // it proposes. Stating it twice is two wordings of one guarantee.
        hint={t("settings.shellIntegration.hint")}
      >
        {/* One list, not a run of rows: the completion row below reads down the same two
            columns as the shells above it — a dot, a name, a sentence — and is the same
            table's last row rather than a paragraph after it.

            Drawn only once the environment has been read. A framed list with nothing in
            it is a 2px box, which on first paint would be a frame around an absence
            rather than an empty state saying what would go in it. */}
        {env && (
          <div className="field-list">
            {(env?.integration ?? []).map((status) => (
              <div
                key={status.shell}
                className="row"
                style={{
                  padding: "var(--sp-2)",
                  gap: "var(--sp-2)",
                }}
              >
                {/* Whether the hook is in that shell's rc file. The button at the end
                    of the row says Install or Remove and so implies it, but a listener
                    reaching the end of a row to learn what its first column meant is
                    the arrangement this is against — and the path beside the dot is a
                    file either way. */}
                <span
                  className={`dot ${status.installed ? "dot-green" : "dot-muted"}`}
                  role="img"
                  aria-label={status.installed ? "installed" : "not installed"}
                />
                <span style={{ width: SHELL_COLUMN }}>{status.shell}</span>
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
            {/* The completion degradation is NOT here. It moved to Bridge, which is where
                spec 21.8 puts a capability shortfall, and it moved rather than being copied:
                two sections stating the same degradation is how one of them goes stale.
                `settings.bridge.dom.test.tsx` renders both sections and counts the sentence,
                so a well-meant second row here fails a test rather than shipping. */}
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
        label={t("settings.label.paneSupervisor")}
        // Five sentences down to two, and everything kept is an invariant rather than a
        // description of one. What a restore replays, the line each pane draws above it,
        // and `tervin daemon status` are all things the panes and the CLI say for
        // themselves at the moment they mean something. What could not go: that a daemon
        // is what keeps panes alive past a window that crashes, that Tervin never starts
        // one, that the restore is decided per pane on that pane's own evidence, and that
        // a pane whose supervisor went is never reported as exited. The last is the one a
        // trim takes first and the one a pane saying a build ended when it did not is the
        // cost of losing.
        //
        // The 2026-08 sweep tried to take the first of those and put it back: what a
        // daemon *buys* is the half a reader weighs against starting one by hand, and
        // `states_both_what_a_daemon_survives_and_what_it_does_not` names it as one of
        // two halves that travel together. Fewer characters is not a reason to leave a
        // row saying only what Tervin will not do.
        hint={t("settings.supervisor.hint")}
      >
        {/* A list of one, and framed like the rest: this row draws the same dot and the
            same name column as the shell rows one field up, deliberately, and a frame on
            one of the two would put their columns a pixel and an inset apart. */}
        {env?.supervisor && (
          <div className="field-list">
            <div
              className="row"
              data-testid="pane-supervisor"
              style={{ padding: "var(--sp-2)", gap: "var(--sp-2)", alignItems: "baseline" }}
            >
              {/* Three tones and each has its word in the two columns beside it: the
                  name column separates "Daemon" from "This window", and a supervisor
                  that went says `unreachable:` in the line after the socket. The dot is
                  the colour on those rather than the only place they are said. */}
              <span
                className={`dot ${
                  env.supervisor.kind === "daemon" && !env.supervisor.lost
                    ? "dot-green"
                    : env.supervisor.lost
                      ? "dot-amber"
                      : "dot-muted"
                }`}
                aria-hidden="true"
              />
              <span style={{ width: SHELL_COLUMN, flex: "none" }}>
                {env.supervisor.kind === "daemon" ? "Daemon" : "This window"}
              </span>
              <span className="meta grow selectable">
                {env.supervisor.kind !== "daemon"
                  ? env.supervisor.reason
                  : env.supervisor.lost
                    ? `${env.supervisor.socket}, unreachable: ${env.supervisor.lost}`
                    : env.supervisor.socket}
              </span>
            </div>
          </div>
        )}
      </Field>

      <RemoteHostsField />

      <Field
        label={t("settings.label.aliasesAndFunctions")}
        // The worked example — `deploy='kubectl apply --context prod'` is harmless until
        // it is expanded — is the argument for reading them at all, and the table under
        // this row is that argument made concrete in the reader's own aliases. What has
        // to stay on screen is the order: expanded first, classified after.
        hint={t("settings.aliases.hint")}
      >
        <div className="row" style={{ gap: "var(--sp-2)", marginBottom: "var(--sp-2)" }}>
          <span className="meta tabular">
            {Object.keys(env?.aliases.aliases ?? {}).length} aliases ·{" "}
            {(env?.aliases.functions ?? []).length} functions
          </span>
          <div className="grow" />
          <button
            className="btn"
            disabled={reloading}
            // A subprocess and two round trips — the same cost the Install and Remove
            // buttons above carry a changing label for. And no `.catch` at all until now:
            // a refused `aliases_reload` became an unhandled rejection, the counts line
            // beside it did not move, and the button read as dead.
            onClick={() => {
              setReloading(true);
              void api
                .aliasesReload()
                .then(() => s.refreshEnvironment())
                .catch((e) => s.pushNotice(describeError(e)))
                .finally(() => setReloading(false));
            }}
          >
            {reloading ? "Reading your shell…" : "Reload from shell"}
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
        <div className="field-log" style={{ maxHeight: 220 }}>
          {Object.entries(env?.aliases.aliases ?? {}).map(([name, expansion]) => (
            <div key={name} className="row" style={{ gap: "var(--sp-2)" }}>
              {/* Truncated, because an alias is named by the user: a 40-character name
                  used to draw straight across the expansion beside it, which is the
                  column this table exists to show. */}
              <code
                className="mono truncate"
                title={name}
                style={{ width: NAME_COLUMN, flex: "none", fontSize: "var(--text-meta)" }}
              >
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
        label={t("settings.label.flagCompletionFromHelp")}
        // The third sentence — "Tervin does not do that unless you turn it on" — restated
        // the second in the other direction. One statement of the cost is the row's whole
        // job; the bounds under the switch are what the cost is bounded by.
        hint={t("settings.helpCompletion.hint")}
      >
        <Toggle
          checked={helpParsing}
          onChange={(on) => void setHelpParsingTo(on)}
          label={t("settings.label.runHelp")}
        />
        <div className="meta" style={{ maxWidth: "68ch", marginTop: "var(--sp-1)" }}>
          {/* Every clause here is a bound on what turning the switch on lets Tervin run,
              so a trim may take words and never one of the six: the first word only,
              `--help` alone, shell-first, no paths, the timeout and byte cap, and the
              attribution. Dropping any of them narrows what was promised. */}
          When it is on: only the first word of the line, only with --help and no other
          argument, only when your shell had nothing to offer, never for a path like
          ./configure. It gets one second and 128 KB each from stdout and stderr, then
          stops. An answer from a program says so, and names it.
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
  const [planProblem, setPlanProblem] = useState<string | null>(null);

  function show(answer: RemoteIntegrationAnswer) {
    const key = remoteIntegrationKey(answer.kind, answer.target);
    if (showing === key) {
      setShowing(null);
      return;
    }
    setShowing(key);
    setPlan(null);
    setPlanProblem(null);
    if (!answer.shell) return;
    api
      .remoteIntegrationPlan(answer.shell)
      .then(setPlan)
      // Local state, not only the notice rail: the rail is behind this dialog, and a
      // catch that sets nothing here leaves the expanded row saying "Reading the
      // uninstall text…" for as long as it is open. `UnclassifiedRow` and
      // `TerminalProfilesSection` in this same file both keep a problem for this reason.
      .catch((e) => setPlanProblem(describeError(e)));
  }

  return (
    <Field
      label={t("settings.label.remoteHosts")}
      // The two claims out of four sentences: what the offer shows before it sends, and
      // where this list came from. The provenance one is the honesty rule in a row —
      // every entry looks like a report about a machine and is a record of an answer —
      // so it survives whole. What went is that the answer is remembered per destination
      // (which is what the list itself is) and that a second shell can only ever record
      // a refusal, an edge case the row's own comment below carries.
      hint={t("settings.remoteHosts.hint")}
    >
      <div className="field-list">
        {s.remoteIntegrationHosts.length === 0 ? (
          // Both halves an empty state owes: what is absent, and where the first entry
          // comes from. The mechanism that triggers the offer — bytes back from inside a
          // command with no prompt marks attached — is the pane's business at the moment
          // it happens, not a thing to read here.
          <div className="empty-row" data-testid="remote-answers-empty">
            Nothing answered yet. Answering the offer in a pane once records the host
            here.
          </div>
        ) : (
          s.remoteIntegrationHosts.map((answer) => {
            const key = remoteIntegrationKey(answer.kind, answer.target);
            return (
              <div key={key} className="col" style={{ padding: "var(--sp-2)", gap: "var(--sp-1)" }}>
                <div className="row" style={{ gap: "var(--sp-2)" }}>
                  <span
                    className={`dot ${answer.answer === "installed" ? "dot-green" : "dot-muted"}`}
                    aria-hidden="true"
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
                      : "declined, not offered again"}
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
                    title={t("settings.title.askAgain")}
                    onClick={() => s.forgetRemoteIntegrationHost(answer.kind, answer.target)}
                  >
                    Forget
                  </button>
                </div>

                {showing === key && (
                  <div className="col" style={{ gap: "var(--sp-1)" }}>
                    {/* Why Tervin opens no connection — the install went in through a
                        pane that was already open on that host — is in this field's own
                        doc comment. The claim is what stays: nothing here reaches out. */}
                    <span className="meta">
                      Run this on {answer.target}. Tervin opens no connection of its own.
                    </span>
                    {plan ? (
                      <>
                        {/* `.command-echo`: the product's named slab for a command shown
                            back to the reader, drawn in the well's material so it looks
                            the same under either chrome. This one had painted
                            `--tervin-bg` — the *page* colour — inside a dialog card that
                            is a step lighter than the page under Graphite and a step
                            darker under Paper, so the script sank into the sheet under
                            one chrome and floated on it under the other.

                            `white-space: pre` overrides the component's `pre-wrap`, and
                            only here: this is a shell script, and a wrapped line of one
                            reads as two commands. The box scrolls sideways instead,
                            which is why it also keeps its own bound. */}
                        <pre
                          className="command-echo selectable"
                          data-testid="remote-uninstall-script"
                          style={{
                            margin: 0,
                            maxHeight: 200,
                            overflow: "auto",
                            whiteSpace: "pre",
                          }}
                        >
                          {plan.uninstall_script}
                        </pre>
                        <div className="row" style={{ gap: "var(--sp-2)" }}>
                          {/* "Exactly that script" is the whole of it: the button hands
                              over the block above, in one-line form, and does not
                              compose something else. That any shell's prompt takes the
                              encoding in one paste is why the form is what it is. */}
                          <span className="meta grow">
                            Copy takes the one-line form of exactly that script.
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
                    ) : planProblem ? (
                      <span
                        className="meta tone-red selectable"
                        data-testid="remote-uninstall-failed"
                      >
                        The uninstall text could not be produced, so there is nothing to
                        show and nothing to copy: {planProblem}
                      </span>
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
  if (!name) return { problem: t("settings.profile.needsName") };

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
    : t("settings.profile.loginShell");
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
  const choices = [...PALETTES, ...s.customPalettes];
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
      <SectionHead id="terminals" />
      <Field
        label={t("settings.label.terminalProfiles")}
        // The middle sentence — that these are not the agent profiles two sections down,
        // which decide which account runs — is why the rail says "Terminal profiles" in
        // full and never "Profiles". The name is the disambiguation; saying it again
        // under the name is the row explaining its own label. The scope clause stays,
        // because a picker that painted the whole window would be a different setting.
        hint={t("settings.terminalProfiles.hint")}
      >
        {config === null && (
          <div className="meta" style={{ padding: "var(--sp-2)" }}>
            {unreadable
              ? t("settings.profile.unreadable")
              : "Reading terminals.toml…"}
          </div>
        )}

        {config !== null && (
          <div className="field-list">
            <label
              className="row"
              style={{ gap: "var(--sp-2)", padding: "var(--sp-2)" }}
            >
              <input
                type="radio"
                name="default-terminal-profile"
                data-testid="terminal-default-none"
                checked={!config.default_profile}
                onChange={() => void write(profiles, null)}
              />
              <span className="meta">
                No default: new panes open your login shell.
              </span>
            </label>

            {profiles.map((p) => (
              <div
                key={p.id}
                data-testid={`terminal-profile-${p.id}`}
                style={{ padding: "var(--sp-2)" }}
              >
                <div className="row" style={{ gap: "var(--sp-2)" }}>
                  <input
                    type="radio"
                    name="default-terminal-profile"
                    aria-label={`Use ${p.name} for new panes`}
                    checked={config?.default_profile === p.id}
                    onChange={() => void write(profiles, p.id)}
                  />
                  <span style={{ width: NAME_COLUMN }} className="truncate">{p.name}</span>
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
                {/* The one indent in this panel that is not a sum, and the reason is that
                    nothing here can compute it: this row is led by a native radio, whose box
                    the user agent draws. `--field-detail-indent` is the derived form and it
                    is used on the two rows led by a `.dot`, where the terms exist. A tester
                    answers this one — `docs/MANUAL-TEST.md` §10m. */}
                {(p.theme_id || p.font_family || p.font_size) && (
                  <div className="meta" style={{ paddingLeft: RADIO_DETAIL_INDENT, marginTop: "var(--sp-0)" }}>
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
                {p.theme_id && !paletteExists(p.theme_id) && (
                  <div className="meta" style={{ paddingLeft: RADIO_DETAIL_INDENT, marginTop: "var(--sp-0)" }}>
                    Palette <code className="mono">{p.theme_id}</code> is not installed here,
                    so panes from this profile use the workspace palette.
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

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
          // Why arguments need a program — Tervin gives the login shell its own, so
          // anything typed here would reach nothing — is the mechanism behind the limit.
          // The limit is the half worth having on screen.
          hint={t("settings.terminalProfileForm.hint")}
        >
          <div className="col" style={{ gap: "var(--sp-3)", maxWidth: "68ch" }}>
            <label className="col" style={{ gap: "var(--sp-0)" }}>
              <span className="meta">Name</span>
              <input
                value={draft.name}
                data-testid="terminal-profile-name"
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                spellCheck={false}
              />
            </label>
            <label className="col" style={{ gap: "var(--sp-0)" }}>
              <span className="meta">Program</span>
              <input
                value={draft.program}
                data-testid="terminal-profile-program"
                placeholder={t("settings.placeholder.yourLoginShell")}
                onChange={(e) => setDraft({ ...draft, program: e.target.value })}
                spellCheck={false}
                className="mono"
              />
            </label>
            <label className="col" style={{ gap: "var(--sp-0)" }}>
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
            <label className="col" style={{ gap: "var(--sp-0)" }}>
              <span className="meta">Directory · where the pane starts, unless it was opened from somewhere</span>
              <input
                value={draft.cwd}
                data-testid="terminal-profile-cwd"
                placeholder={t("settings.placeholder.work")}
                onChange={(e) => setDraft({ ...draft, cwd: e.target.value })}
                spellCheck={false}
                className="mono"
              />
            </label>
            <label className="col" style={{ gap: "var(--sp-0)" }}>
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
              <label className="col" style={{ gap: "var(--sp-0)" }}>
                <span className="meta">Terminal palette</span>
                <select
                  value={draft.themeId}
                  data-testid="terminal-profile-theme"
                  onChange={(e) => setDraft({ ...draft, themeId: e.target.value })}
                >
                  <option value="">Workspace palette</option>
                  {choices.map((p) => (
                    // The background each was drawn for, in the label rather than the
                    // list being filtered by it. A palette inked for a light page is a
                    // legitimate thing to want on the well — quiet output is somebody's
                    // preference — and a filter would make that impossible while a tag
                    // only makes it visible.
                    <option key={p.id} value={p.id}>
                      {p.name} · drawn for {p.drawnFor}
                    </option>
                  ))}
                </select>
              </label>
              <label className="col" style={{ gap: "var(--sp-0)" }}>
                <span className="meta">Font</span>
                <input
                  value={draft.fontFamily}
                  data-testid="terminal-profile-font"
                  placeholder={t("settings.placeholder.workspaceFont")}
                  onChange={(e) => setDraft({ ...draft, fontFamily: e.target.value })}
                  spellCheck={false}
                />
              </label>
              <label className="col" style={{ gap: "var(--sp-0)" }}>
                <span className="meta">Size</span>
                <input
                  type="number"
                  min={9}
                  max={24}
                  value={draft.fontSize}
                  data-testid="terminal-profile-size"
                  placeholder={t("settings.placeholder.workspace")}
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
                <span className="dot dot-amber" aria-hidden="true" />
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

/**
 * Run discovery again, and say what changed.
 *
 * The notice names counts rather than a bare "done", because the useful fact is whether
 * the answer moved: pressing this and being told nothing is a worse outcome than pressing
 * it and being told the same three endpoints still do not answer. `found` counts the
 * endpoints that replied; `total` is every endpoint and binary the walk considered.
 */
function LookAgain() {
  const s = useWorkspace();
  const [busy, setBusy] = useState(false);

  return (
    <SettingRow label={t("settings.label.lookAgain")} why={t("settings.lookAgain.why")}>
      <button
        className="btn btn-xs"
        data-testid="agents-look-again"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void s
            .refreshAgents()
            .then(() => {
              // Read after the refresh rather than from the closure: `discovery` in this
              // component's scope is the value from the render that queued the press.
              const found = useWorkspace.getState().agentsDiscovery?.discovered ?? [];
              const answered = found.filter((d) => d.available);
              s.pushNotice(
                answered.length === 0
                  ? t("settings.lookAgain.foundNone", { total: String(found.length) })
                  : t("settings.lookAgain.found", {
                      found: String(answered.length),
                      total: String(found.length),
                      names: answered.map((d) => d.runtime_id).join(", "),
                    }),
              );
            })
            .finally(() => setBusy(false));
        }}
      >
        {busy ? t("settings.lookAgain.busy") : t("settings.label.lookAgain")}
      </button>
    </SettingRow>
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
      <SectionHead id="agents" />
      <Field
        label={t("settings.label.projectInstructions")}
        // The worked case for the right-hand column — the same CLAUDE.md is in force for
        // Claude Code and ignored by Codex, so an undifferentiated list would let a
        // reader believe a file is governing an agent that has never seen it — is why
        // that column exists. The column itself is the argument, per file and per
        // runtime, and it is on screen beside every row.
        hint={t("settings.projectInstructions.hint")}
      >
        <ProjectInstructions />
      </Field>

      <Field
        label={t("settings.label.agentProfiles")}
        // Why aliases cannot be used — Tervin launches agents as direct child processes,
        // so their environment is set explicitly rather than inherited from a shell — is
        // the mechanism the two facts after it follow from. Both facts stay: the limit,
        // and that an ambient CLAUDE_CONFIG_DIR is cleared, which is what makes "fully
        // determines" true rather than a hope.
        hint={t("settings.agentProfiles.hint")}
      >
        {(agents?.profiles ?? []).length > 0 && (
          <div className="field-list">
            {/* `profileRows` and not the list itself, for the reason written where it is
                defined: `agents.toml` is hand-editable and watched, so it can arrive with
                `[[profile]]` twice under one id, and a key that is only the id makes React
                draw one of the two rows and silently drop the other. This is the panel
                that names the file and says an edit that does not parse is reported — the
                one place a user comes to when their profiles are wrong — so it is the
                last place that may hide a row.

                The radio is the half that is this panel's alone. Two of them under one
                `name` with the same `checked` is a group with two selected members, and
                pressing the second would save a default that resolves back to the first:
                the setting would read as applied and nothing would have changed. */}
            {profileRows(agents!.profiles).map(({ profile: p, key, shadowed }) => (
              <div
                key={key}
                className="row"
                style={{ padding: "var(--sp-2)", gap: "var(--sp-2)" }}
              >
                <input
                  type="radio"
                  name="default-profile"
                  disabled={shadowed}
                  // Never the checked one: the default resolves to the first profile under
                  // this id, which is the row above.
                  checked={!shadowed && agents?.default_profile === p.id}
                  onChange={() =>
                    void api
                      .agentsSaveProfiles(agents?.profiles ?? [], p.id)
                      .then(() => s.refreshAgents())
                      .catch((e) => s.pushNotice(describeError(e)))
                  }
                  title={
                    shadowed
                      ? shadowedProfileNote(p.id, agents?.profiles_path)
                      : t("settings.title.useAsDefault")
                  }
                />
                {/* Truncated with the whole name in a `title`, because a profile is
                    named by whoever wrote `agents.toml`: no width is safe, and without
                    this a long name drew across the environment beside it. */}
                <span className="truncate" title={p.name} style={{ width: NAME_COLUMN, flex: "none" }}>
                  {p.name}
                </span>
                <code className="mono meta truncate grow">
                  {[
                    ...Object.entries(p.env).map(([k, v]) => `${k}=${v}`),
                    // Named, never valued. There is no value to print: it is read from
                    // the environment at launch and is not written to agents.toml.
                    ...(p.secrets_from_env ?? []).map((k) => `${k}=<from environment>`),
                    // An endpoint profile launches no process, so it has neither of the
                    // two above and its `binary` is empty. The address is what it has,
                    // and a row that read only the other two drew a blank line.
                  ].join(" ") || p.binary || p.endpoint || ""}
                </code>
                {agents?.tiers?.[p.runtime_id] && (
                  <span className="chip" title={tierLabel(agents.tiers[p.runtime_id]!)}>
                    {tierRung(agents.tiers[p.runtime_id]!)}
                  </span>
                )}
                {/* The word, because the `title` on the refused radio is the weakest of
                    the three indications `docs/INDICATION.md` §5 allows and on a disabled
                    control may be none at all: a browser does not dispatch pointer events
                    to one, so the reader who needs the sentence is the reader who cannot
                    open it. Two words in the quiet ink and not a chip — a config problem
                    is not a state colour, and this is the same treatment the top bar's
                    menu gives the same row. */}
                {shadowed && <span className="meta">duplicate id</span>}
                {p.sensitive && <span className="chip tone-amber">shared account</span>}
              </div>
            ))}
          </div>
        )}
        {(agents?.profiles ?? []).some((p) => (p.secrets_from_env ?? []).length > 0) && (
          <div className="meta" style={{ marginTop: "var(--sp-2)" }}>
            A variable shown as <code className="mono">&lt;from environment&gt;</code> is read
            from the environment Tervin was launched in; Tervin does not store its value.
            If it is not set there, the Thread does not start and says which is missing.
          </div>
        )}
        <div className="meta" style={{ marginTop: "var(--sp-2)" }}>
          {/* The real path, from the backend: it differs by platform, and naming the
              wrong one sends the user looking somewhere that does not exist. */}
          Profiles live in <code className="mono">{agents?.profiles_path ?? "the Tervin config directory"}</code>,
          and an edit that does not parse is reported with the loaded profiles left in use.
          {" "}
          {/* Said separately because the two files reload differently, and one sentence
              covering both would claim for `mcp.json` something only `agents.toml` does.
              Nothing holds `mcp.json` in memory — every ACP session reads it itself. */}
          MCP servers for ACP agents live in{" "}
          <code className="mono">{agents?.mcp_path ?? "mcp.json"}</code>, read by each
          session as it starts.
        </div>
      </Field>

      {(discovery?.import_candidates.length ?? 0) > 0 && (
        <Field
          label={t("settings.label.foundOnThisMachine")}
          // "Nothing is adopted automatically" is the claim; what adopting one then
          // decides is what the Add profile button beside each row does.
          hint={t("settings.foundAgents.hint")}
        >
          <div className="field-list">
            {discovery!.import_candidates.map((c) => (
              <div
                key={c.profile.id}
                className="row"
                style={{ padding: "var(--sp-2)", gap: "var(--sp-2)" }}
              >
                <span className="truncate" title={c.profile.name} style={{ width: NAME_COLUMN, flex: "none" }}>
                  {c.profile.name}
                </span>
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
          </div>
        </Field>
      )}

      <AddAcpAgent />

      <AddLocalModel />

      {/* **Discovery runs once, when the window opens.** `App.tsx` fires `refreshAgents`
          during startup and nothing re-runs it, so a local endpoint started afterwards is
          reported as "Nothing is answering" for the life of the window — which was true
          when it was measured and stops being true without anything noticing. That is the
          honesty rule's harder half: a stale observation reads exactly like a current one.
          Observed with LM Studio, whose server answers `GET /v1/models` with two models
          while this list still said nothing was there.

          A control rather than a poll. Probing nine loopback ports on a timer is a
          background network request the user did not ask for, repeated forever; this is
          the same request, made when somebody wants the answer. */}
      <LookAgain />

      <Field label={t("settings.label.discoveredRuntimes")} hint={t("settings.discoveredRuntimes.hint")}>
        {/* Said rather than shown as an empty list: "nothing installed" and "not
            finished looking" are different answers, and only one of them is news. */}
        {discovery === null && (
          <div className="meta" style={{ padding: "var(--sp-2)" }}>
            Looking for installed agents…
          </div>
        )}
        {(discovery?.discovered ?? []).length > 0 && (
          <div className="field-list">
            {discovery!.discovered.map((d, index) => (
              <div key={discoveryKey(d, index)} style={{ padding: "var(--sp-2)" }}>
                <div className="row" style={{ gap: "var(--sp-2)" }}>
                  {/* A bare coloured dot claims whatever the reader takes it to mean,
                      and what this one knows is narrower than "this agent works":
                      `available` is `path.is_some()` — the binary resolved somewhere
                      Tervin can run it. Discovery is not evidence that the agent
                      functions, which is the honesty rule's own distinction between a
                      thing being configured and a thing being observed working, so the
                      dot says what it observed rather than leaving it to the colour.
                      The row's notes below carry `Located`'s wording for the other
                      three answers — not installed, installed where Tervin cannot see
                      it, and could not check — which are three different asks. */}
                  <span
                    className={`dot ${d.available ? "dot-green" : "dot-muted"}`}
                    role="img"
                    aria-label={
                      d.available
                        ? t("settings.field.binaryResolves")
                        : t("settings.field.noBinary")
                    }
                    title={
                      d.available
                        ? `Tervin found ${d.display_name}'s binary where it can run it. Nothing has run it, so that is not proof it works.`
                        : `Tervin did not resolve a binary for ${d.display_name}. The note below says which of the reasons it is.`
                    }
                  />
                  {/* Truncated as well, though the shipped vocabulary fits: the list
                      also holds an ACP agent registered from the form below, whose
                      display name is whatever the user typed. */}
                  <span
                    className="truncate"
                    title={d.display_name}
                    style={{ width: NAME_COLUMN, flex: "none" }}
                  >
                    {d.display_name}
                  </span>
                  <span className="meta tabular">{d.version ?? ""}</span>
                  <div className="grow" />
                  {/* The one capability worth calling out in a list: whether a "Deny"
                      here actually stops anything. */}
                  {d.capabilities.native_permission_bridge.level === "supported" && (
                    <span className="chip tone-green" title={t("settings.title.tervinGates")}>
                      Tervin gates
                    </span>
                  )}
                  <span className="chip">{tierLabel(d.capabilities.tier)}</span>
                </div>
                {d.notes.map((note) => (
                  <div
                    key={note}
                    className="meta"
                    style={{ paddingLeft: "var(--field-detail-indent)", marginTop: "var(--sp-0)" }}
                  >
                    {note}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </Field>
      {/* What a runtime sent that no adapter could read is counted in Bridge, not here.
          It is a fact about the wire rather than about which agent to run, and 21.8 asked
          for it there — moved rather than copied, because two places counting one query
          is how the one nobody looks at goes stale. */}

      {/* Last in the section, and written down rather than left as an absence.
          `bypassPermissions` is the one setting a reader arrives here already looking for
          — it is Claude Code's own mode name — and finding no row for it reads as a
          version that has not caught up rather than as a decision. The refusal is the
          product's and not one adapter's: `SessionMode::is_bypass` lives beside the type
          in `agent-runtime`, so an agent that reports the mode over ACP gets the same
          answer as the CLI that ships with one.

          Not a control, and never a disabled one. A greyed switch here would say the
          capability exists and is out of reach, which is the opposite of what is true. */}
      <SettingRow
        testId="bypass-permissions-refused"
        label={t("settings.label.bypasspermissions")}
        // Three enforcement facts and no reasoning: what Tervin takes out, that it says
        // so, and that setting it another way is refused. "Under every spelling" keeps
        // `bypass-permissions` and `bypass_all` on screen, because a refusal naming one
        // spelling reads as a refusal a rename gets around. Why they are the same offer
        // is self-evident once both are printed.
        why={t("settings.bypass.why")}
        refused={t("settings.bypass.refused")}
      />
    </div>
  );
}

/**
 * Bridge: what crosses between Tervin and a runtime, and what does not.
 *
 * Paper Chrome §5.8 puts this in Settings rather than on the rail, and the v3 palette
 * categorises *"Bridge — adapters and MCP tools"* under Settings alongside Rules. Three
 * specs had been writing exit criteria against a "Bridge panel" that was never built
 * (`03-completion.md`, `11-agent-ux.md`, and the previous spec 15's rail); this tab is
 * what satisfies them, and both facts they were waiting for **moved** here from the
 * sections that were holding them rather than being stated twice.
 *
 * Everything drawn is a count of something that happened. The adapter rows report what
 * each adapter says it can carry — which is a claim by the adapter, so the field says
 * so — and the two lists below are observations: a server a running session named, and
 * a message an adapter could not read. A runtime with none of either shows none, on the
 * rule both moved fields already carried: "0" would claim Tervin has looked at
 * everything that runtime can send, and it only knows that about what it has been sent.
 */
function BridgeSection() {
  const s = useWorkspace();
  // Arrives after startup and may never arrive at all, so everything read off it has to
  // render sensibly while it is still null — the same contract the Agents section has.
  const discovery = s.agentsDiscovery;
  const env = s.environment;
  const mcpPath = s.agents?.mcp_path ?? null;

  /**
   * MCP servers as sessions reported them, in the order the store holds the Threads.
   *
   * Read off `SessionMetadata` rather than off `mcp.json`, and that is the whole
   * difference between this list and a list of configuration: a server in the file that
   * never started is not on the bridge, and one an ACP agent brought with it is, whether
   * or not Tervin has ever seen the file that names it. `docs/INDICATION.md` records
   * `SessionMetadata.mcp_servers` as arriving and being shown nowhere; this is where it
   * lands.
   */
  const sessions = Object.values(s.threads)
    .map((t) => ({
      threadId: t.id,
      title: t.title,
      runtimeId: t.runtimeId,
      servers: t.info?.metadata.mcp_servers ?? [],
      tools: t.info?.metadata.tools.length ?? 0,
      // Whether the session that reported these is still there. A finished session's
      // servers are a record of what was on the bridge, not of what is, and the row has
      // to be able to say which — the same distinction the Deck draws.
      running: t.info?.running === true,
    }))
    .filter((t) => t.servers.length > 0);

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <SectionHead id="bridge" />
      <Field label={t("settings.label.whatThisTabReports")}>
        {/* The pinned two-column list from spec 20.9, at the one width the component
            declares. Two standing statements rather than counts, because a count of
            something absent is exactly what the rest of this tab refuses to draw. */}
        <dl className="fact-list">
          <div>
            <dt>Observed</dt>
            <dd>
              The lists below are things that happened, and a runtime with none of either
              is absent rather than shown as zero.
            </dd>
          </div>
          <div>
            <dt>MCP</dt>
            <dd>
              Supported where a runtime supports it, and required nowhere: Tervin's own
              permission gate, plan and tool events do not travel over MCP.
            </dd>
          </div>
        </dl>
      </Field>

      <ExternalControl />
      <McpServer />

      <Field
        label={t("settings.label.adapters")}
        // Which lists hold the observations is answered by the lists themselves, two
        // rows down and labelled. What this row cannot lose is the word "declares" made
        // explicit: every other number on this tab is something that happened, and this
        // one is a runtime's own account of itself.
        hint={t("settings.adapters.hint")}
      >
        {/* Said rather than shown as an empty list, in the Agents section's own words:
            "nothing installed" and "not finished looking" are different answers. */}
        {discovery === null && (
          <div className="meta" style={{ padding: "var(--sp-2)" }}>
            Looking for installed agents…
          </div>
        )}
        {(discovery?.discovered ?? []).length > 0 && (
          <div className="field-list">
            {discovery!.discovered.map((d, index) => (
              <div
                key={discoveryKey(d, index)}
                className="row"
                data-testid="bridge-adapter"
                data-runtime-id={d.runtime_id}
                style={{ padding: "var(--sp-2)", gap: "var(--sp-2)", alignItems: "baseline" }}
              >
                {/* The same dot and the same two answers the Agents section's list
                    carries, and the same reason for naming it: `available` is
                    `path.is_some()`, which nothing else on this row says. The row's chip
                    reports the adapter's MCP level, which is a different fact — an
                    adapter can declare `supported` and have no binary resolved. */}
                <span
                  className={`dot ${d.available ? "dot-green" : "dot-muted"}`}
                  role="img"
                  aria-label={
                    d.available ? t("settings.field.binaryResolves") : t("settings.field.noBinary")
                  }
                />
                {/* Truncated for the reason every name column in this panel is: the list
                    holds an ACP agent registered from the Agents section, whose display
                    name is whatever the user typed. */}
                <span
                  className="truncate"
                  title={d.display_name}
                  style={{ width: NAME_COLUMN, flex: "none" }}
                >
                  {d.display_name}
                </span>
                <span className="chip" style={{ flex: "none" }}>
                  MCP {d.capabilities.mcp.level}
                </span>
                {/* The adapter's own sentence, never one composed here. `partial` carries
                    a note and `unsupported` a reason — the type will not let either exist
                    without one — and `supported` and `unknown` carry neither, so the
                    column is empty rather than filled with a sentence Tervin invented. */}
                <span className="meta grow selectable">{capabilityNote(d.capabilities.mcp)}</span>
              </div>
            ))}
          </div>
        )}
      </Field>

      <Field
        label={t("settings.label.mcpServers")}
        // That a session reporting none is absent rather than drawn as zero is one of
        // the two standing statements at the head of this tab, which is where it covers
        // every list below it rather than only this one.
        hint={t("settings.mcpSessions.hint")}
      >
        {sessions.length > 0 && (
          <div className="field-list">
            {sessions.map((session) => (
              <div key={session.threadId} data-testid="bridge-mcp-session" style={{ padding: "var(--sp-2)" }}>
                <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
                  {/* The dot the other lists in this panel lead with, carrying the one
                      thing that is observable about the session from here: whether it is
                      still running. It is also what makes the indent under this row the
                      panel's own `--field-detail-indent` rather than a second number. */}
                  <span
                    className={`dot ${session.running ? "dot-green" : "dot-muted"}`}
                    role="img"
                    // The one observable thing about the session from here, and the rest
                    // of the row is counts and a runtime id — none of which says whether
                    // it is still going.
                    aria-label={session.running ? "running" : "ended"}
                  />
                  <span
                    className="truncate"
                    title={session.title}
                    style={{ width: NAME_COLUMN, flex: "none" }}
                  >
                    {session.title}
                  </span>
                  <span className="meta tabular" style={{ flex: "none" }}>
                    {session.servers.length === 1 ? "1 server" : `${session.servers.length} servers`}
                    {" · "}
                    {/* The session's whole tool list, and named as such. A session does
                        not say which server provided which tool, so splitting the count
                        per server would be Tervin inventing an attribution. */}
                    {session.tools === 1 ? "1 tool in the session" : `${session.tools} tools in the session`}
                  </span>
                  <span className="meta grow truncate" title={session.runtimeId}>
                    {session.runtimeId}
                  </span>
                </div>
                {session.servers.map((server) => (
                  <div
                    key={server.name}
                    className="row"
                    data-testid="bridge-mcp-server"
                    style={{
                      gap: "var(--sp-2)",
                      alignItems: "baseline",
                      paddingLeft: "var(--field-detail-indent)",
                      marginTop: "var(--sp-0)",
                    }}
                  >
                    {/* Named by whoever wrote the config the session read, so it clips. */}
                    <span
                      className="mono meta truncate"
                      title={server.name}
                      style={{ width: NAME_COLUMN, flex: "none" }}
                    >
                      {server.name}
                    </span>
                    {/* Verbatim, and a word rather than a colour: Tervin has no table of
                        which statuses a runtime can report, so mapping one to green would
                        be a claim about a vocabulary it has not seen. */}
                    <span className="chip">{server.status}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        <div className="meta" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
          {/* Drawn whether or not the list above has anything in it: it is what this tab
              is for, not an apology for an empty list. The path is the backend's, because
              it differs by platform and naming the wrong one sends someone looking in a
              directory that does not exist. */}
          MCP servers for ACP agents are configured in{" "}
          <code className="mono">{mcpPath ?? "mcp.json"}</code>, which each session reads
          as it starts; a server appears above once a session has reported it.
        </div>
      </Field>

      {/* The completion degradation, moved here from Shell integration by spec 21.8 and
          not copied. The comment it travelled with is worth keeping: a shell Tervin has
          no driver for is a standing fact about this machine, so it belongs on a surface
          rather than in a message that appears while typing — the backend records the
          same sentence in the notice rail, de-duplicated, and this is the version a user
          who never opens the completion menu can still read. There is no control, because
          there is nothing to do.

          Only the shortfall is drawn. zsh, bash and fish render no field at all: saying
          "supported" because a driver exists would be a capability claimed from
          configuration, and whether a shell has anything registered is only known after
          one has been asked. */}
      {env?.completion && (
        <Field
          label={t("settings.label.completion")}
          // That this is said once here rather than each time the completion menu opens
          // is the argument for the field's existence, which the field's existence makes.
          hint={t("settings.completion.hint")}
        >
          <div className="field-list">
            <div
              className="row"
              data-testid="completion-support"
              style={{ padding: "var(--sp-2)", gap: "var(--sp-2)", alignItems: "baseline" }}
            >
              <span className="dot dot-muted" aria-hidden="true" />
              {/* The same column the shell-integration rows put a shell name in, which is
                  what `UndrivableShell` in `api.ts` says this half is drawn in: the two
                  halves arrive apart because they are drawn apart. */}
              <span style={{ width: SHELL_COLUMN, flex: "none" }}>{env.completion.shell}</span>
              <span className="meta grow selectable">{env.completion.reason}</span>
            </div>
          </div>
        </Field>
      )}

      <UnclassifiedRuntimes />
    </div>
  );
}

/**
 * External control: the one control on the Bridge tab, and one switch for two routes.
 *
 * Off by default, and off means no socket rather than a socket that says no. The gate
 * is the point of this surface, so the copy leads with what turning it on exposes and
 * what stands between an outside command and the pane — not with what the feature can
 * do for you.
 *
 * Since slice 34.1d the copy names both ways in. The AppleScript dictionary's two verbs
 * read the same `ctl.enabled` this toggle writes — `ctl::SWITCHED_OFF` is what a script
 * gets back while it is off — and until then this row said "tervin ctl" while `new tab`
 * went through ungated. The three read-only properties are named too, and named as the
 * exception: they answer either way, which is a decision `macos::scripting`'s module doc
 * argues and this sentence is the user's half of.
 *
 * The checkbox is drawn from [`api.CtlStatus.enabled`] — the switch itself, which is
 * the row both routes are gated on — and not from `listening`, which is an observation
 * about one of them. Until the dictionary read the same row those two answered the same
 * thing everywhere; now a bind that failed at launch is a state where the switch is on
 * and no socket is bound, and a box drawn from the socket read *off* there while `new
 * tab` still opened a tab. So the tick is the switch, the socket is a line under it, and
 * on-with-no-socket is written out rather than being the absence of a tick.
 */
/** Where the MCP server's switch lives. The host reads the same key. */
export const MCP_SERVER_KEY = "mcp.server_enabled";

/**
 * Tervin as an MCP server: the Ledger, handed to an agent that asks.
 *
 * **Its own switch, deliberately not External control's.** Turning on a socket that can
 * type at your prompt and turning on the handing of your command history to an agent are
 * two different decisions, and somebody who made the first must not discover they had
 * made the second. Two rows on one tab rather than one row with two meanings.
 *
 * Off until the host answers, and no control drawn from a guess — the same contract
 * `ExternalControl` above keeps, and for the same reason: a toggle over an unread state
 * claims one.
 */
function McpServer() {
  const [on, setOn] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    api
      .settingsGet(MCP_SERVER_KEY)
      .then((stored) => setOn(stored === "on"))
      .catch((e) => setProblem(describeError(e)));
  }, []);

  async function set(next: boolean) {
    setOn(next);
    try {
      await api.settingsSet(MCP_SERVER_KEY, next ? "on" : "off");
    } catch (e) {
      // Put back rather than left showing the new state, the reason Touch ID's switch
      // does: the host reads the stored value on every connection, so a switch that
      // stayed on after the write failed would claim a server that is not there.
      setOn(!next);
      useWorkspace.getState().pushNotice(describeError(e));
    }
  }

  return (
    <Field
      label={t("settings.label.mcpServer")}
      // A consent surface, so it is trimmed by wording and never by fact. Two sentences
      // went and neither was one: the breakdown of what an agent can ask for — the
      // command or the refusal, who asked, how it ended, what was stopping it — which
      // "what has run on this machine" already covers, and why this is a separate switch
      // from External control, which is the argument in this component's doc comment for
      // why there are two rows. Everything left is a bound on what turning it on gives
      // away, and `settings.mcpserver.dom.test.tsx` reads four of them back.
      hint={t("settings.mcpServer.hint")}
    >
      {problem !== null ? (
        <div className="meta tone-red selectable" data-testid="mcp-server-problem">
          {problem}
        </div>
      ) : on === null ? (
        <div className="meta">Asking the host whether the MCP server is on…</div>
      ) : (
        <div className="col" style={{ gap: "var(--sp-1)" }}>
          <Toggle
            checked={on}
            onChange={(next) => void set(next)}
            label={t("settings.label.serveTheLedgerOver")}
            testId="mcp-server-toggle"
          />
          {on && (
            <div className="meta selectable" data-testid="mcp-server-how">
              Add <code>tervin mcp</code> as an MCP server in your agent's configuration.
              Nothing listens until an agent starts it: no socket and no port, only that
              process's stdin and stdout.
            </div>
          )}
        </div>
      )}
    </Field>
  );
}

function ExternalControl() {
  /** Null until the host answers; no control is drawn from a guess. */
  const [status, setStatus] = useState<api.CtlStatus | null>(null);
  /** Why there is no control, when the status read itself failed. */
  const [problem, setProblem] = useState<string | null>(null);
  // Guarded by a ref rather than by state for StrictMode, the same shape as
  // `UnclassifiedRuntimes` above.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    // A failed read is said where the control would be, not on the rail: the rail is
    // for things that happened, and what happened here is that this field has no
    // answer to draw — a toggle over an unread state would claim one.
    api
      .ctlStatus()
      .then(setStatus)
      .catch((e) => setProblem(describeError(e)));
  }, []);

  async function setEnabled(enabled: boolean) {
    try {
      setStatus(await api.ctlSet(enabled));
    } catch (e) {
      useWorkspace.getState().pushNotice(describeError(e));
    }
  }

  return (
    <Field
      label={t("settings.label.externalControl")}
      // The longest string in this panel and it stays long, because every clause in it is
      // a disclosure rather than an explanation: this is the sentence somebody reads
      // before ticking a box that opens a socket. What a trim could take was the wording
      // — "one switch for both ways in" describes the row's own shape, and the properties
      // no longer need "what a process running as you can already read" spelled out
      // beside "cannot act". Nothing about what the switch exposes has gone, and
      // `settings.bridge.dom.test.tsx` reads the verbs and the properties out of
      // `macos.rs` to make sure a new one cannot leave this copy a member behind.
      hint={t("settings.externalControl.hint")}
    >
      {problem !== null ? (
        // Written out rather than drawn as a toggle that sets nothing — the silent
        // disabled control this product refuses.
        <div className="meta tone-red selectable" data-testid="ctl-problem">
          {problem}
        </div>
      ) : status === null ? (
        // No control yet: a checkbox drawn before the answer would claim a state
        // nobody has observed.
        <div className="meta">Asking the host whether external control is on…</div>
      ) : (
        <div className="col" style={{ gap: "var(--sp-1)" }}>
          <Toggle
            checked={status.enabled}
            onChange={(v) => void setEnabled(v)}
            label={t("settings.label.allowExternalControl")}
            testId="ctl-toggle"
          />
          {status.listening && status.socket && (
            <div className="meta mono selectable" data-testid="ctl-socket">
              {status.socket}
            </div>
          )}
          {status.enabled && !status.listening && (
            // The switch is on and one of its two routes is missing. Said in full,
            // because the reader's next question is what still answers: the verbs do,
            // and a line that named only the absent socket would read as "nothing can
            // reach Tervin" while a script opens tabs.
            <div className="meta tone-red" data-testid="ctl-no-socket">
              No socket is bound, so tervin ctl has nothing to connect to. The two
              AppleScript verbs still answer. Switch this off to close them, or off and
              on again to retry the socket.
            </div>
          )}
        </div>
      )}
    </Field>
  );
}

/**
 * The sentence an adapter attached to a capability, or nothing.
 *
 * `partial` carries a note and `unsupported` a reason — `CONTRIBUTING.md` requires both
 * and the type enforces it — while `supported` and `unknown` carry neither. Returning
 * an empty string for those two is deliberate: a column filled with "no note" would be
 * this file writing a sentence the adapter did not.
 */
function capabilityNote(level: api.CapabilityLevel): string {
  if (level.level === "partial") return level.note;
  if (level.level === "unsupported") return level.reason;
  return "";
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
 * Drawn in Bridge, which is where `21-new-surfaces.md` 21.8 puts a runtime diagnostic.
 * It moved there from the Agents section rather than being added a second time — two
 * places counting the same thing is how one of them goes stale — and `11-agent-ux.md`'s
 * exit criterion, written against a "Bridge panel" that was never built, is met by the
 * tab.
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
      label={t("settings.label.unclassified")}
      // What a growing number usually means — that runtime changed its output format —
      // is a diagnosis, and the Show message button hands over the evidence to make it
      // with. The two facts that stay are the ones the honesty rule turns on: nothing was
      // dropped, and what is stored is what arrived rather than Tervin's reading of it.
      hint={t("settings.unclassified.hint")}
    >
      <div className="field-list">
        {rows.map((row) => (
          <UnclassifiedRow key={row.runtime_id} row={row} />
        ))}
      </div>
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
      style={{ padding: "var(--sp-2)", gap: "var(--sp-1)" }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
        <span className="dot dot-muted" aria-hidden="true" />
        <span className="truncate" title={row.runtime_name} style={{ width: NAME_COLUMN, flex: "none" }}>
          {row.runtime_name}
        </span>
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
        <div className="col" style={{ gap: "var(--sp-1)", paddingLeft: "var(--field-detail-indent)" }}>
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
          {/* `.command-echo`, the same slab the uninstall script takes: machine text
              shown back verbatim, drawn in the well's material so it reads the same
              under either chrome. It had painted `--tervin-bg` — the page colour —
              inside a dialog card, which is a step lighter than the page under Graphite
              and a step darker under Paper.

              The component already wraps rather than clips (`pre-wrap` and
              `overflow-wrap: anywhere`), which is what this needs: one long line of
              JSON must not push the panel sideways. The bound is what is left at the
              call site, because it is about this box rather than about the material. */}
          {typeof body === "string" && (
            <pre
              className="command-echo selectable"
              data-testid="unclassified-raw"
              style={{
                margin: 0,
                lineHeight: 1.5,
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
  const [keyEnv, setKeyEnv] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const canAdd = name.trim().length > 0 && url.trim().length > 0 && !busy;

  async function add() {
    setBusy(true);
    setResult(null);
    try {
      // No key is passed from here: this form collects a variable name, and the
      // value is resolved from Tervin's own environment at the far end. A session-
      // only key is still accepted by the command, and nothing in Settings sends one.
      const discovery = await api.agentsAddLocalModel(
        name.trim(),
        url.trim(),
        null,
        keyEnv.trim() || null,
      );
      // The notes already say what was found or why nothing answered, so they are
      // shown verbatim rather than reworded into something vaguer.
      setResult(discovery.notes.join(" "));
      if (discovery.available) {
        setName("");
        setUrl("");
        setKeyEnv("");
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
      label={t("settings.label.addAModelEndpoint")}
      // The capability boundary is the clause that cannot go: a row headed "model" in a
      // product full of agents that run things has to say that this one does not. What
      // an address Tervin does not look at might be — a different port, another machine,
      // a proxy — is the reader's own situation rather than something to be told. The
      // `/v1` clause moved to the paragraph under the form, beside the other two facts
      // about what these three fields do with what is typed in them; it is behaviour of
      // the address field rather than a bound on what an endpoint can do, and keeping it
      // here is what put this row on the exemption list.
      hint={t("settings.modelEndpoint.hint")}
    >
      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <input
          style={{ width: NAME_COLUMN }}
          placeholder={t("settings.placeholder.name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="mono grow"
          style={{ minWidth: 200 }}
          placeholder={t("settings.placeholder.endpointUrl")}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          spellCheck={false}
        />
        {/* Not a password field. This asks for the name of an environment variable,
            and a masked box would say the opposite — that a secret is being typed and
            kept somewhere. Nothing typed here is a credential, so it is shown. */}
        <input
          className="mono"
          style={{ width: 180 }}
          placeholder={t("settings.placeholder.keyVariable")}
          aria-label={t("settings.field.keyVariable")}
          value={keyEnv}
          onChange={(e) => setKeyEnv(e.target.value)}
          spellCheck={false}
        />
        <button className="btn btn-primary" disabled={!canAdd} onClick={() => void add()}>
          {busy ? "Checking…" : "Add"}
        </button>
      </div>
      {/* The name and address are configuration and are written down; the key is a
          credential and is not. Saying which of the three fields reaches disk is what
          keeps the form from reading either as "nothing is saved" — it was, before
          `[[endpoint]]` existed — or as "your key is saved here", which it never is.

          The clause that went explained why a variable can be unset from Tervin's side
          when the shell exported it: an app opened from Finder is given none of a login
          shell's environment. That is the whole subject of `tervin_core::binaries` and it
          is why the row under Discovered runtimes names the variable rather than leaving
          the reader to guess — which is what this now says instead of explaining. */}
      <div className="meta" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
        The name and address are written to agents.toml, with <code>/v1</code> added if
        you leave it off, so the endpoint survives a restart. The third field is the name
        of an environment variable, not a key: its value is read from the environment
        Tervin was launched in and is never written to disk. If it is not set, the
        endpoint&rsquo;s row under Discovered runtimes says so and names it.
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
            `Added. ${discovery.notes[0] ?? t("settings.acp.unconfirmed")}`,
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
      label={t("settings.label.addAnAcpAgent")}
      // The gate is the claim and it is the strong kind — the agent asks Tervin before it
      // acts, so a refusal here can be stopped rather than only observed. The examples
      // went because the command field's own placeholder is one, and the sentence about
      // the list above went because this form's existence beneath it says the same thing.
      hint={t("settings.acpAgent.hint")}
    >
      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <input
          style={{ width: NAME_COLUMN }}
          data-testid="add-acp-name"
          placeholder={t("settings.placeholder.name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="mono grow"
          data-testid="add-acp-command"
          style={{ minWidth: 220 }}
          placeholder={t("settings.placeholder.acpCommand")}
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
      <SectionHead id="rules" />
      <Field
        label={t("settings.label.clipboardWritesFromPrograms")}
        // Three of these four sentences are things a trim must not touch: the refusal —
        // there is no Allow, and why — the narrower answer that replaces it, and the
        // caveat on how the host is identified at all. Only the second was reworded, and
        // it still names what the notice rail shows before anything is written.
        hint={t("settings.clipboard.hint")}
      >
        <div className="row" style={{ gap: "var(--sp-2)" }}>
          {(
            [
              ["ask", "Ask each time"],
              ["deny", "Deny, and say so"],
            ] as const
          ).map(([value, label]) => (
            <Choice
              key={value}
              chosen={s.appearance.clipboardWrites === value}
              onClick={() => s.setAppearance({ clipboardWrites: value })}
            >
              {label}
            </Choice>
          ))}
        </div>

        {/* The undo for "Always allow from …". Without it the checkbox in the rail is a
            permanent grant with no way back, which is the dead-end control DESIGN.md
            rejects — so the list is here whether or not it has anything in it, and says
            what it would hold. */}
        <div className="field-list" style={{ marginTop: "var(--sp-2)" }}>
          {s.clipboardAllowedHosts.length === 0 ? (
            <div className="empty-row" data-testid="clipboard-hosts-empty">
              No host is allowed without asking. Ticking <strong>Always allow</strong> on a
              request adds one here.
            </div>
          ) : (
            s.clipboardAllowedHosts.map((host) => (
              <div
                key={host}
                className="row"
                style={{ padding: "var(--sp-2)", gap: "var(--sp-2)" }}
              >
                <span className="dot dot-amber" aria-hidden="true" />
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
        label={t("settings.label.policyRules")}
        hint={t("settings.policyRules.hint")}
      >
        {unread.rules && (
          <div className="meta tone-amber" data-testid="rules-unread">
            Tervin could not read its policy rules, so none are listed. This says nothing
            about which rules are in force: the engine has its own copy.{" "}
            {unread.rules}
          </div>
        )}
        {rules.length > 0 && (
          <div className="field-list">
            {rules.map((r) => (
              <div key={r.id} className="row" style={{ padding: "var(--sp-2)", gap: "var(--sp-2)" }}>
                <span className={`chip tone-${r.effect === "deny" ? "red" : r.effect === "allow" ? "green" : "amber"}`}>
                  {r.effect.replace(/_/g, " ")}
                </span>
                <span className="truncate" title={r.name} style={{ width: RULE_COLUMN, flex: "none" }}>
                  {r.name}
                </span>
                <span className="meta truncate grow">{r.reason}</span>
              </div>
            ))}
          </div>
        )}
      </Field>

      <Field label={t("settings.label.auditLog")} hint={t("settings.auditLog.hint")}>
        <div className="field-log" style={{ maxHeight: 260 }}>
          {unread.audit ? (
            // Deliberately not the empty state. "Nothing recorded yet" is a claim about
            // an append-only log, and a read that failed is no evidence for it.
            <div className="empty-row tone-amber" data-testid="audit-unread">
              Tervin could not read the audit log, so this shows none of it. Entries are
              written by the rules engine and are not lost by a failed read. {unread.audit}
            </div>
          ) : audit.length === 0 ? (
            <div className="empty-row" data-testid="audit-empty">
              Nothing recorded yet. An entry is written when a Thread asks to run
              something and when a rule decides about it.
            </div>
          ) : (
            audit.map((r) => (
              <div key={r.id} className="row meta" style={{ gap: "var(--sp-2)" }}>
                {/* Truncated with the whole stamp in a `title`. `toLocaleString` is the
                    reader's locale, and no width settles every one of them — the column
                    is sized for the two forms this repository can measure, 24-hour and
                    12-hour, and the ellipsis answers the rest. */}
                <span
                  className="tabular truncate"
                  title={new Date(r.ts).toLocaleString()}
                  style={{ width: AUDIT_TIME_COLUMN, flex: "none" }}
                >
                  {new Date(r.ts).toLocaleString()}
                </span>
                {/* The actor is a runtime id, which is `claude-code-acp` for one Tervin
                    ships and whatever a user typed for an agent they registered. */}
                <span className="truncate" title={r.actor} style={{ width: AUDIT_ACTOR_COLUMN, flex: "none" }}>
                  {r.actor}
                </span>
                <span style={{ width: AUDIT_PHASE_COLUMN, flex: "none" }}>{r.phase}</span>
                <span
                  style={{ width: AUDIT_DECISION_COLUMN, flex: "none" }}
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

/**
 * The Ledger section: three rows, and not one of them is a setting invented to fill a rail.
 *
 * The rail asked for a Ledger page and the honest content of one is small, because the
 * ledger is deliberately a file with almost nothing to configure. What exists is:
 *
 * 1. **The retention window**, which is the interesting row precisely because of what it
 *    does *not* reach. `history.retention_days` prunes agent transcripts and saved
 *    scrollback at launch and zero switches the prune off — and the ledger is exempt, not
 *    by omission but by refusal: `store.rs` puts triggers on the `runs` table that make
 *    `DELETE` and `UPDATE` fail, and `retention_does_not_touch_the_ledger` is the test
 *    that says so. A Ledger page that showed a retention control without saying that
 *    would imply the window shortens the record, which is the opposite of true.
 * 2. **The seal check**, which is `ledger_verify` — a real walk of the whole file.
 * 3. **Export**, which does not exist and is drawn as the refusal it is.
 *
 * **The window is reported here and set on History, and that division is deliberate.**
 * The control belongs beside the transcripts it deletes, which is where `PromptHistory`
 * already draws it; a second set of day buttons here would be two readings of one key,
 * and the one that is not being pressed goes stale on screen the moment the other is. So
 * this row reads the value, says what it reaches, and offers the route — the same answer
 * the macOS section gives about the setting it reports and does not own.
 *
 * The seal check is not the same case and is not a duplicate of the Ledger surface's. It
 * is an *action* over a file, not a stored answer: it re-walks every row each time it is
 * pressed, so two places to press it cannot disagree about what is in force. What they
 * can disagree about is the wording of the result, which is why `sealState` is imported
 * from the surface rather than written again here.
 */
function LedgerSection() {
  const s = useWorkspace();
  /** The window, as the host reports it. Null until it answers. */
  const [retention, setRetention] = useState<api.RetentionInfo | null>(null);
  /**
   * Why the window is not on screen, when the reason is that it could not be read.
   *
   * `PromptHistory`'s answer one surface over, and for its reason: a row that vanishes is
   * a silent disabled control minus the clue that it exists. A window that could not be
   * read is still in force, and saying nothing would read as "nothing is pruned".
   */
  const [unread, setUnread] = useState<string | null>(null);
  /** What the last walk found in this window, or null if nothing has walked it. */
  const [checked, setChecked] = useState<api.LedgerVerification | null>(null);
  /** Why the walk did not finish, which is not the same as a broken seal. */
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    void api.historyRetention().then(setRetention, (e) => setUnread(describeError(e)));
  }, []);

  function check() {
    setChecking(true);
    setCheckError(null);
    void api
      .ledgerVerify()
      .then(setChecked, (e) => setCheckError(describeError(e)))
      .finally(() => setChecking(false));
  }

  const seal = sealState(checked, checking);

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <SectionHead id="ledger" />

      <SettingRow
        testId="ledger-retention"
        label={t("settings.label.retentionWindow")}
        why={t("settings.retention.hint")}
      >
        <div className="col" style={{ gap: "var(--sp-1)", alignItems: "flex-end", minWidth: 0 }}>
          {/* Nothing at all until the host answers, and a sentence rather than a blank if
              it never does. A window drawn at a guess would be this panel reporting a
              setting nobody read, and a row that quietly lost its value would read as a
              ledger nothing prunes — which happens to be true of the ledger and is not
              what an unread setting is evidence for. */}
          {(unread || retention !== null) && (
            <span
              className="meta"
              data-testid="ledger-retention-window"
              style={{ textAlign: "right", textWrap: "pretty" }}
            >
              {unread
                ? t("settings.retention.unread")
                : retention!.days === 0
                  ? t("settings.retention.never")
                  : t("settings.retention.days", { n: retention!.days })}
            </span>
          )}
          <button
            className="btn"
            data-testid="ledger-open-history"
            title={t("settings.retention.route")}
            onClick={() => {
              s.setSettings(false);
              s.setSurface("history");
            }}
          >
            {t("settings.retention.open")}
          </button>
        </div>
      </SettingRow>

      <SettingRow
        testId="ledger-seal"
        label={t("settings.label.sealCheck")}
        why={t("settings.seal.hint")}
      >
        <div className="col" style={{ gap: "var(--sp-1)", alignItems: "flex-end", minWidth: 0 }}>
          {/* The reading first and the control under it, which is the order the Ledger
              surface uses. The state and its detail are one line here rather than two,
              because the column is 200px beside a two-line clause rather than the surface's
              own band — and the detail is what makes the state checkable, so it is on
              screen rather than in the `title` the tone-carrying state already has. */}
          <span
            className={seal.tone ? `meta ${seal.tone}` : "meta"}
            data-testid="ledger-seal-state"
            title={seal.why}
            style={{ textAlign: "right", textWrap: "pretty" }}
          >
            {seal.state} · {seal.detail}
          </span>
          {/* A walk that did not finish is not a broken seal and must never be drawn as
              one: the state above still says `not checked`, which is what is true, and
              this says why nothing changed. */}
          {checkError && (
            <span className="meta" data-testid="ledger-seal-unread" style={{ textAlign: "right", textWrap: "pretty" }}>
              {t("settings.seal.unread", { reason: checkError })}
            </span>
          )}
          <button
            className="btn"
            data-testid="ledger-check"
            disabled={checking}
            onClick={check}
          >
            {checking ? t("ledger.seal.checking") : t("ledger.seal.check")}
          </button>
        </div>
      </SettingRow>

      <SettingRow
        testId="ledger-export"
        label={t("ledger.seal.export")}
        why={t("settings.export.hint")}
      >
        {/* Dim rather than absent, and dim rather than a refusal sentence. The three
            `refused` rows in this panel are decisions — Tervin will not — and this is not
            one: there is simply no host route that writes the ledger out, which is a gap
            somebody may close, and a sentence where the control belongs would say the
            product had ruled it out. The Ledger surface draws the same control the same
            way, with the same sentence on it, because it is the same missing route.

            Written as an expression rather than as the bare attribute, which is
            `DebugSurface`'s reasoning and is recorded in `docs/INDICATION.md` §5: that
            document's inventory of dim controls is built by grepping the sources for the
            expression form, and a control written as a bare attribute is one the inventory
            cannot see. Said in words here rather than quoted, because a comment quoting the
            pattern is a line the same grep counts as a control. */}
        <button
          className="btn"
          data-testid="ledger-export-refused"
          disabled={true}
          title={t("ledger.seal.exportRefused")}
        >
          {t("settings.export.control")}
        </button>
      </SettingRow>
    </div>
  );
}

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
  /**
   * Which notifications the user wants, and whether macOS intends to deliver any.
   *
   * Null until the host answers, and the three switches are not drawn until it does —
   * the opposite of `touchId`'s "off until told otherwise". The directions differ
   * because the wrong guesses differ: guessing Touch ID off costs a prompt nobody sees,
   * and guessing a notification switch off would draw three controls in the position
   * that means "you turned these off" when nobody has.
   */
  const [notifications, setNotifications] = useState<api.NotificationSettings | null>(null);

  useEffect(() => {
    void api
      .macosStatus()
      .then(setStatus)
      .catch((e) => setUnread(describeError(e)));
    void api
      .settingsGet(TOUCH_ID_KEY)
      .then((stored) => setTouchId(stored === "true"))
      .catch(() => setTouchId(false));
    // A failed read leaves the switches undrawn rather than drawn at a guess. The rows
    // themselves still list what Tervin posts, which is the part that is true either way.
    void api.notificationSettings().then(setNotifications, () => setNotifications(null));
  }, []);

  /**
   * Which notification each row's switch belongs to.
   *
   * Keyed on the row id rather than on its label, for the reason the id exists at all:
   * `macos.rs` calls the id stable across releases and the label not, so a reworded row
   * must not silently lose its control.
   */
  function notifyKey(rowId: string): keyof api.NotificationPrefs | null {
    switch (rowId) {
      case "notify_long_command":
        return "longCommand";
      case "notify_approval":
        return "approval";
      case "notify_thread_end":
        return "threadEnd";
      // Every other row, including the two notification rows that are stated absences.
      default:
        return null;
    }
  }

  async function setNotifyTo(key: keyof api.NotificationPrefs, on: boolean) {
    if (!notifications) return;
    const wanted = { ...notifications.prefs, [key]: on };
    // Optimistic, then replaced by what the host says it stored — never by what was
    // sent. The two differ if a write half-succeeds, and the switch has to show the
    // state that will actually be consulted the next time something wants to interrupt.
    setNotifications({ ...notifications, prefs: wanted });
    try {
      setNotifications(await api.notificationSettingsSave(wanted));
    } catch (e) {
      setNotifications(notifications);
      s.pushNotice(describeError(e));
    }
  }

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

  // Both waiting states keep the header. This section is the only one in the panel that
  // draws nothing until the host answers, and without it the rail said "macOS" while the
  // content column said one sentence with no name on it — a reader who clicked and got a
  // line about reading cannot tell whether it is the section they asked for.
  if (unread) {
    return (
      <div className="col" style={{ gap: "var(--sp-5)" }}>
        <SectionHead id="macos" />
        <div className="meta tone-amber" data-testid="macos-unread">
          Tervin could not read what its macOS integration is, so nothing is listed here.
          This says nothing about which parts work. {unread}
        </div>
      </div>
    );
  }
  if (!status) {
    return (
      <div className="col" style={{ gap: "var(--sp-5)" }}>
        <SectionHead id="macos" />
        <div className="meta" data-testid="macos-reading">
          Reading what this build does on macOS…
        </div>
      </div>
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      {/* One heading, and it is the surface header every other section now draws. This
          was `.section-title` at 18/600 with a paragraph under it — an arrangement whose
          own comment argued it up from 14 because the `Field` labels *inside* it were 16,
          and which `design/overlays.test.ts` records as the inversion left standing for
          whoever redesigned this panel. 23/500 over 16/600 is the hierarchy that was
          being described; two treatments of one heading in one dialog was the defect. */}
      <SectionHead id="macos" />
      {/* The second line under this header is gone, and what it said is in the comment on
          `MacosCapabilityRow` below. It stated the rule the rows are drawn by — every row
          carries the level it has earned, a control appears only once the thing behind it
          exists, an absence is written out rather than drawn as a toggle that would never
          move — and each of those rows then demonstrates it, with its own level and its
          own reason beside it. A convention every row on screen is an instance of is not
          a claim the surface has to make in advance; it is the surface describing itself
          to a reader who can already see it. The header's one line stands alone now,
          which is the rule this panel is being held to everywhere else. */}
      {status.not_applicable && (
        <div className="meta tone-amber" data-testid="macos-not-applicable">
          {status.not_applicable}
        </div>
      )}

      {/* Said once, above every row it bears on, rather than repeated under each switch.
          Three copies of one sentence reads as three problems. */}
      {notifications?.systemNotice && (
        <div className="meta tone-amber" data-testid="macos-notification-notice">
          {notifications.systemNotice}
        </div>
      )}

      {status.groups.map((group) => (
        <Field key={group.title} label={group.title}>
          <div className="field-list">
            {group.rows.map((row) => (
              <MacosCapabilityRow
                key={row.id}
                row={row}
                onOpenAppearance={row.id === "system_appearance" ? onOpenAppearance : null}
                touchId={
                  row.id === "touch_id" ? { on: touchId, set: setTouchIdTo } : null
                }
                notify={
                  notifications && notifyKey(row.id)
                    ? {
                        on: notifications.prefs[notifyKey(row.id)!],
                        set: (on: boolean) => void setNotifyTo(notifyKey(row.id)!, on),
                        // Drawn but unchecked-looking is not the claim. The switch still
                        // records what you want; it is the system that is not delivering,
                        // and the notice above the section says so once rather than three
                        // times.
                        honoured: notifications.authorisation !== "refused",
                      }
                    : null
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
  notify,
}: {
  row: api.MacosRow;
  /** Set on the one row Appearance owns the setting for; null on every other row. */
  onOpenAppearance: (() => void) | null;
  /** Set on the one row that has a setting of its own; null on every other row. */
  touchId: { on: boolean; set: (on: boolean) => void } | null;
  /**
   * Set on the three rows that describe a notification Tervin actually posts.
   *
   * Null on `notify_time_sensitive` and `notify_focus_filter`, which are stated
   * absences: a switch on a row that says "Tervin does not do this" is the silent dead
   * end this panel refuses, and it is the same rule the Dock progress row obeys.
   */
  notify: { on: boolean; set: (on: boolean) => void; honoured: boolean } | null;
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
      style={{ gap: "var(--sp-0)", padding: "var(--sp-2)" }}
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
        {/* Never disabled, even where macOS has refused delivery. The switch records what
            the user wants and the host honours it the moment the system does — disabling
            it would throw away an answer the product can still keep, and would leave the
            control looking like Tervin's refusal rather than the system's. What says the
            banner is not arriving is the notice above the section. */}
        {notify && (
          <label className="row" style={{ gap: "var(--sp-2)", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={notify.on}
              data-testid={`macos-notify-${row.id}`}
              onChange={(e) => notify.set(e.target.checked)}
            />
            <span className={notify.honoured ? "meta" : "meta tone-amber"}>Notify me</span>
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
          This is on and this Mac cannot ask, so every High and Critical approval is
          refused, not confirmed. Nothing ran and no request was lost. Turn this off to
          answer them in the approval sheet again.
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
      {/* The section is "About" and the block under it is "Tervin", which is a hierarchy
          rather than the same name twice — `.surface-title` at 23, `.section-title` at 18,
          `Field`'s `.title` at 16. The heading kept its rung: what it was missing was
          something above it. macOS drew the same pair and lost its `.section-title`
          instead, because there the two words were identical and one of them had to go. */}
      <SectionHead id="about" />
      <div>
        <div className="section-title">Tervin</div>
        <div className="meta">The agent-native terminal workspace.</div>
        {/* The version, which until spec 30.1 nothing on any screen showed. It is half
            of what the update check below compares, and it has to be visible without
            that check being turned on — a user deciding whether to consent deserves to
            know what they are running first. */}
        {s.environment?.version && (
          <div className="meta" data-testid="about-version">
            Version {s.environment.version}
          </div>
        )}
      </div>
      {/* The same claim onboarding closes on, at the same strength, because two screens
          describing the network differently is how one of them ends up out of date.
          `crates/tervin-app/tests/nothing_leaves_this_machine.rs` is what holds it: it
          enumerates every outbound call in the Rust crates and asserts a real turn's body
          is exactly the prompt and its attachments. */}
      <Field label={t("settings.label.localFirst")} hint={t("settings.localFirst.hint")}>
        <div className="meta col" style={{ gap: "var(--sp-0)" }}>
          <span>Workspace database, Blocks, events, and audit log are stored locally.</span>
          <span>No telemetry. No cloud sync. No account.</span>
          {/* The count and the record, not the list. `onboarding.privacyEnumerated` in
              `strings.ts` is the long form and names all four; two copies of one
              enumeration is how the pair ends up disagreeing, which it already had. The
              Rust test above is what fails when a fifth appears. */}
          <span>
            Tervin itself reaches the network in four places, all listed in SECURITY.md,
            and the update check below is off until you turn it on. An agent you run is a
            separate program and talks to its own provider.
          </span>
          <span className="mono selectable">{s.environment?.home}/.local/share/tervin</span>
        </div>
      </Field>
      <UpdatesField />
      {/* Beside the version and the update check, which is where the question is asked:
          a reader who has just been told what build this is asks next what vouches for
          it. macOS, two sections up, already turns two capability rows down for this
          reason — but it says so about *those* rows, and this is the fact itself.

          `SECURITY.md` is the record and this is one sentence of it, not a summary: the
          checksum defends the wire and the mirror and does not defend against this
          repository being compromised, which is a distinction a settings row cannot
          carry and the document must not lose. */}
      <SettingRow
        testId="signature-refused"
        label={t("settings.label.signature")}
        // A refusal's reason, so what it loses is words and not facts: what is published
        // instead, that the install routes enforce it, and the pointer to where the limit
        // of that is written down. The caveat in the last clause is the load-bearing half
        // — a checksum defends the wire and the mirror and nothing else — and a row that
        // stated the substitute without it would be selling a checksum as a signature.
        // "on an open-source project" went and the cost stayed: the $99 is the fact, and
        // who is paying it is an argument the row does not have to make.
        why={t("settings.signature.why")}
        refused={t("settings.signature.refused")}
      />
      <Field label={t("settings.label.keyboard")} hint={t("settings.aboutKeyboard.hint")}>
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

/**
 * The update check of spec 30.1: a switch, a button, and a sentence.
 *
 * The switch is consent and the button is the action, and they are separate on
 * purpose: turning the check on does not run one, so agreeing to a capability and
 * exercising it stay two decisions. Nothing here schedules anything — the only
 * request this feature ever makes is the one the button press makes.
 *
 * The gate this switch feeds is on the Rust side: `update::check` reads the stored
 * answer before any socket opens, so this component being wrong — or gone — cannot
 * send anything. What it must still get right is the direction of a failed write:
 * the box goes back rather than showing a state the database does not hold, the
 * same repair `MacosSection`'s Touch ID switch makes and for the same reason.
 */
function UpdatesField() {
  const s = useWorkspace();
  const [consented, setConsented] = useState(false);
  const [checking, setChecking] = useState(false);
  const [report, setReport] = useState<api.UpdateReport | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    void api
      .settingsGet(api.UPDATE_CHECK_KEY)
      .then((stored) => setConsented(stored === "true"))
      // A failed read is never evidence a setting was chosen, and the wrong guess
      // here is the one that offers to open a socket.
      .catch(() => setConsented(false));
  }, []);

  async function setConsentTo(on: boolean) {
    setConsented(on);
    try {
      await api.settingsSet(api.UPDATE_CHECK_KEY, on ? "true" : "false");
    } catch (e) {
      setConsented(!on);
      s.pushNotice(describeError(e));
    }
  }

  async function checkNow() {
    setChecking(true);
    setFailed(null);
    try {
      setReport(await api.updateCheck());
    } catch (e) {
      // The Rust side's sentence, verbatim: it says what is unknown and why, which
      // is the whole difference between a failed check and "you are up to date".
      setReport(null);
      setFailed(describeError(e));
    } finally {
      setChecking(false);
    }
  }

  return (
    <Field
      label={t("settings.label.updates")}
      hint={t("settings.updates.hint")}
    >
      <Toggle
        checked={consented}
        onChange={(on) => void setConsentTo(on)}
        label={t("settings.label.allowUpdateChecks")}
        hint={t("settings.updateConsent.hint")}
        testId="about-updates-consent"
      />
      <div className="row" style={{ gap: "var(--sp-3)" }}>
        <button
          className="btn btn-xs"
          data-testid="about-check-now"
          // Disabled with the reason beside it rather than silently: the switch above
          // is the reason, and the row's copy says so. Running the press anyway would
          // only surface the Rust refusal, which is a worse way to say the same thing.
          disabled={!consented || checking}
          title={
            consented
              ? t("settings.title.checkNow")
              : t("settings.title.checkNowOff")
          }
          onClick={() => void checkNow()}
        >
          Check now
        </button>
        {checking && <span className="meta">Asking GitHub for the latest release…</span>}
      </div>
      {report && (
        <div className="col" style={{ gap: "var(--sp-1)" }}>
          <div className="meta" style={{ maxWidth: "76ch" }} data-testid="about-update-result">
            {report.sentence}
          </div>
          {report.upgrade_commands.map((line) => (
            <div key={line} className="mono selectable" data-testid="about-update-route">
              {line}
            </div>
          ))}
        </div>
      )}
      {failed && (
        <div className="meta tone-amber" style={{ maxWidth: "76ch" }} data-testid="about-update-failed">
          {failed}
        </div>
      )}
    </Field>
  );
}

// ------------------------------------------------------------------ helpers

/**
 * One settings row: a label, one clause saying why, and one control on the trailing edge.
 *
 * The redesign's row shape. `Field` below is the same row unfolded — label, explanation,
 * and the control under both — and stays, because most of what this panel holds cannot
 * sit in a 200px column: the palette grid, the keybinding recorder, a list of hosts, an
 * audit log. What comes here is the row whose whole answer is one word, one button, or a
 * sentence saying there will not be one.
 *
 * **Refused is a state, and it is a sentence rather than a greyed control.** Three rows in
 * this panel are decisions rather than gaps — window opacity, `bypassPermissions`, and the
 * signature — and a dim button beside any of them would read as "not yet". A disabled
 * control says Tervin could not; these say Tervin will not, which is a different fact and
 * the one the honesty rule is about. The row is the whole statement, so `refused` and a
 * control are mutually exclusive and the type says so.
 *
 * The third state — a control with nothing behind it, drawn dim with the reason in a
 * `title` rather than hidden — already has an implementation in this panel and is not
 * duplicated here: `MacosCapabilityRow` is it, and it draws a control beside a row only
 * once the thing behind it exists.
 *
 * The type, and one departure, written down because this file treats a comment as the
 * design record.
 *
 * **The label is the body rung and carries no weight of its own**, which is what the
 * reference draws — 13.5/400 against a 12.5px clause under it — and it is not `.title`,
 * the 16/600 the forty `Field` labels around it wear. That was the arrangement here and
 * it was the wrong reading of the inconsistency: `Field` is a *group*, whose label names
 * everything stacked under it, and this is a *row*, whose label names one control sitting
 * beside it at 12.5px. A group heading set larger than its contents is a hierarchy; a row
 * label set four pixels and two hundred weights above the control it introduces is a row
 * shouting its own name. What separates the label from its clause here is ink and half a
 * pixel, exactly as the reference has it, and that is enough because the two sit on
 * separate lines.
 *
 * The vertical padding is `--sp-6` (13px) and the gap `--sp-7` (16px) where the reference
 * draws 14 and 18; neither is on this product's spacing scale, and rounding to the nearest
 * rung is what a scale is for.
 *
 * **The hairline under the row is not drawn yet, and the class is here waiting for it.**
 * The reference draws a rule under every one of these rows, the last included, and what
 * it reads as there is not a separator between two rows but the baseline of the statement
 * the row makes: the label, the clause and the answer sit on it together — which is why a
 * row alone in its section gets one too. It cannot be written here. `.field-list` owns the
 * rule between two rows in this dialog because a border written per row inside a *frame*
 * cannot say "not the last", and `design/components.test.ts` enforces that by banning
 * `borderBottom` outright across the four files the dialog is built from. There is no
 * frame around these rows and the ban still catches them, so the declaration belongs in
 * `base.css` on `.setting-row`, beside the rule it is an exception to. Until it lands the
 * rows draw without it, which is a missing line rather than a wrong one.
 */
function SettingRow({
  label,
  why,
  refused,
  testId,
  children,
}: {
  label: string;
  /** One clause. The row's own long-form evidence, where it has some, goes in `why` too. */
  why?: string;
  testId?: string;
} & (
  | { refused: string; children?: never }
  | { refused?: never; children?: React.ReactNode }
)) {
  return (
    <div
      className="row setting-row"
      data-testid={testId}
      style={{
        gap: "var(--sp-7)",
        alignItems: "flex-start",
        padding: "var(--sp-6) 0",
      }}
    >
      <div className="col grow" style={{ gap: "var(--sp-0)", minWidth: 0 }}>
        {/* No class and no weight: the body rung is the element's own, and the ink is
            `--tervin-ink` by inheritance. See the header. */}
        <span style={{ fontSize: "var(--text-body)" }}>{label}</span>
        {why && (
          <span className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
            {why}
          </span>
        )}
      </div>
      <div
        className="row"
        style={{
          width: SETTING_CONTROL_COLUMN,
          flex: "none",
          justifyContent: "flex-end",
          gap: "var(--sp-2)",
        }}
      >
        {refused ? (
          <span className="meta" style={{ textAlign: "right", textWrap: "pretty" }}>
            {refused}
          </span>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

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
        <div className="title">{label}</div>
        {hint && (
          <div className="meta" style={{ maxWidth: "68ch", marginTop: "var(--sp-0)" }}>
            {hint}
          </div>
        )}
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
  // Derived from the label rather than taken from `useId`, which is this codebase's
  // idiom for an `aria-describedby` target — `approval-reason`, `rail-inspector-refusal`
  // — and which `useId` cannot match: React numbers those off a counter that walks the
  // whole render, so the same toggle drawn twice in one document gets two different ids
  // and `components.dom.test.tsx`'s chrome comparison reads that as a component
  // branching on theme. A label is what a person reads to tell two toggles apart, so it
  // is unique in a panel by the same argument the panel is laid out on.
  const hintId = `toggle-hint-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    // The hint is a sibling of the `<label>`, not inside it, and that boundary is the
    // whole point of the wrapper. A label's entire text content becomes its control's
    // accessible name, so "Jump to the bottom when you type" was announced as its
    // fifty-word explanation — the name a rotor lists and the name a voice-control user
    // has to say. `aria-describedby` is where an explanation belongs: it is read after
    // the name, and it is skippable. Same fix, same reason, as the terminal font input
    // above, which had to say its own name because `Field` never associated one.
    //
    // Nothing about the drawing moves: the gap, the order and the two spans are what
    // they were, one flex container deeper.
    <div className="row" style={{ gap: "var(--sp-2)" }}>
      <label className="row" style={{ gap: "var(--sp-2)", cursor: "pointer" }}>
        <input
          type="checkbox"
          checked={checked}
          data-testid={testId}
          aria-describedby={hint ? hintId : undefined}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{label}</span>
      </label>
      {/* The hint stands as its own sentence. The `--sp-2` gap on the wrapper is what
          separates it from the label, so nothing has to be punctuated in front of it. */}
      {hint && (
        <span className="meta" id={hintId}>
          {hint}
        </span>
      )}
    </div>
  );
}

