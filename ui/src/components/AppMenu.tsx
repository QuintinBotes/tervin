/**
 * The application menu: the rows that are about Tervin rather than about what is in
 * the window.
 *
 * The reference for this control is Warp's account menu — *Update and relaunch · What's
 * new · Settings · Keyboard shortcuts · Documentation · Feedback · View logs · Join
 * Slack · Upgrade · Invite a friend · Log out*. Four of those eleven are rows this
 * product refuses on purpose, and the first one is the row this file is mostly about.
 *
 * ## The four that are not here
 *
 * **Log out, Upgrade, Invite a friend, Join our Slack.** Tervin has no account, no
 * login, no telemetry and no paid tier, and `COMPETITIVE-SPEC.md` section 5 refuses the
 * hosted half permanently rather than deferring it. A row implying any of them would be
 * the honesty rule broken in the one place a reader goes looking for what the product
 * *is* — and it would be broken by a menu item, which is the cheapest possible way to
 * claim a capability.
 *
 * There is no community row either, and that is an observation rather than a decision:
 * GitHub Discussions is switched off on this repository, so a *Discussions* row would
 * point at a 404. Issues are on, which is why {@link ISSUES_URL} is a row and a
 * discussion link is not. Turning Discussions on is what would earn one.
 *
 * ## The row that matters: Tervin cannot update itself
 *
 * **"Update and relaunch" is a capability claim this product cannot honour.** A Tervin
 * arrives by `brew`, by the `curl` installer, or by dragging a `.dmg`, and nothing in
 * this tree replaces the running binary — `crates/tervin-app/src/update.rs` says so in
 * its first paragraph and is shaped so it cannot drift into it: *there is no code there
 * that writes a file at all*. `UpdateReport.upgrade_commands` exists precisely because
 * the upgrade is a command the user runs for their own route.
 *
 * So this menu shows the comparison the check actually made — the report's own sentence,
 * verbatim, naming both versions — and hands over the command. It draws that block only
 * when `newer` is true, because an update affordance that is always on screen is
 * decoration, and decoration is what teaches an eye to stop reading a row that will one
 * day matter.
 *
 * **A command is offered to the prompt only when the report identified the route.**
 * `upgrade_commands` holds one line when `route_of` recognised the Homebrew Cellar and
 * three when it could not tell — the curl installer, the brew line, and a sentence
 * pointing at the releases page, which is not a command at all. This component does not
 * parse those strings to find out which is which; it reads the *count*, which is the
 * report's own statement about whether it identified the route. One means Tervin knows
 * how this copy got here and the button types that line at your prompt. Three means
 * Tervin has just said in writing that it cannot tell, and a button picking one of them
 * would contradict the sentence directly above it — so they are listed as text and the
 * choice stays with the person who installed it.
 *
 * ## The consent switch is the Rust side's, and off is not "up to date"
 *
 * `update::check` reads the stored answer before any HTTP client exists, so calling
 * `api.updateCheck()` with the switch off comes back as a refusal rather than as a
 * request. This menu still does not call it: the switch being off is a state with its
 * own sentence, and drawing nothing would leave "nobody has asked" looking exactly like
 * "there is nothing newer". Those are different facts and the second one is a claim.
 *
 * When the switch is off the block says so and offers the switch. Turning it on runs no
 * check — consenting to a capability and exercising it are two decisions, which is the
 * arrangement `UpdatesField` in Settings already has — and a *Check now* appears instead.
 *
 * ## Why the card is `position: fixed`
 *
 * The dock sits inside the status rail, and the rail is `overflow: hidden` — it has to
 * be, because every slot beside the dock truncates and a slot added later without
 * `.truncate` would otherwise be painted over the well. A card positioned against the
 * button would be clipped by that at the moment it opened upward, so it is taken out of
 * flow entirely and placed against the viewport off the button's own rectangle, which is
 * `TabMenu`'s arrangement in `App.tsx` for the same reason one zone up. `position: fixed`
 * escapes an ancestor's `overflow` and is only trapped by a transformed ancestor; nothing
 * between here and the document transforms.
 *
 * ## Why this is not in `overlayOpen`
 *
 * It does not take the keyboard. This is a pointer gesture that ends in a press or a
 * dismissal, unhandled keys go on reaching the terminal throughout, and `TabMenu` in
 * `App.tsx` is the same decision made for the same reason. Nothing in here is a text
 * field.
 *
 * ## And why it has no chord
 *
 * Every destination in it already has one — Settings on ⌘,, the keyboard reference on
 * ⌘/, Debug on ⌘7 — and those chords are drawn beside the rows rather than restated
 * here, through `keysFor`, so a rebinding moves them. A chord for the menu itself would
 * be a fourth way to reach three things that have three, and the two rows that have no
 * other route are links into a browser. The button is a `<button>` in the banner, so Tab
 * reaches it; that is the keyboard access this control earns.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { type Keymap } from "../lib/keymap";
import { t } from "../lib/strings";
import { writeToPane } from "./TerminalPane";

/**
 * Where the three outward rows point.
 *
 * Written out rather than composed from a base, because each was checked against the
 * repository as it stands: issues are enabled, the releases page has releases on it, and
 * `docs/` is a directory in the default branch. A row pointing at a feature somebody
 * turned off is the same defect as a capability claimed from configuration, one layer
 * out — see the header on Discussions.
 */
const DOCS_URL = "https://github.com/QuintinBotes/tervin/tree/main/docs";
const RELEASES_URL = "https://github.com/QuintinBotes/tervin/releases";
const ISSUES_URL = "https://github.com/QuintinBotes/tervin/issues";

/**
 * The card's width, and the gap it keeps from the control and the window's edge.
 *
 * 320 is the profile menu's 300 plus the room the update block needs: the report's
 * sentence for an unidentified route runs to about two hundred characters and is drawn
 * verbatim, and at 300 it wrapped to six lines. Wider than about 360 and a menu of
 * six short rows starts reading as a panel. 4px is the offset every other popover in
 * this product uses between a control and the card it opens.
 */
const CARD_WIDTH = 320;
const EDGE_GAP = 4;

/** What this component needs of the opener plugin, which is one call. */
interface Opener {
  openUrl(url: string): Promise<void>;
}

/**
 * The opener, or `null` for a build that has none.
 *
 * The same dynamic import `MarkdownView` and `TerminalPane` already use, and for the
 * same reason: it is a Tauri plugin, and a test that mounts this component has no host
 * behind it. What is different here is that the answer is *drawn* — three rows in this
 * menu do nothing else, so a build where the module is absent has three controls with
 * nothing behind them, and the Settings pattern for that is a disabled control with the
 * reason in its `title` rather than a row quietly removed.
 *
 * `undefined` is the third state and is not collapsed into `null`: it means the probe
 * has not answered, which is not evidence of absence.
 */
async function loadOpener(): Promise<Opener | null> {
  const mod = await import("@tauri-apps/plugin-opener").catch(() => null);
  return mod === null ? null : { openUrl: (url: string) => mod.openUrl(url) };
}

/** One row's shape, so the list below reads as the menu rather than as markup. */
interface Row {
  key: string;
  label: string;
  /** The chord, drawn from the keymap so a rebinding moves it. Null draws no cap. */
  chord: string | null;
  /** Null disables the row, and `title` is then the reason rather than the destination. */
  run: (() => void) | null;
  title: string;
}

export function AppMenu({ keymap }: { keymap: Keymap }) {
  const s = useWorkspace();
  const [open, setOpen] = useState(false);
  // Null until the stored answer has been read. Drawn as off — a failed or pending read
  // is never evidence that a user consented — but kept apart from it so the block does
  // not flash the off sentence before the database has answered.
  const [consented, setConsented] = useState<boolean | null>(null);
  const [report, setReport] = useState<api.UpdateReport | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [opener, setOpener] = useState<Opener | null | undefined>(undefined);
  // One check per window, not one per press. The menu is opened to find Settings far
  // more often than to find out about a release, and the releases page does not change
  // between two presses a second apart. *Check now* is what asks again.
  const asked = useRef(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  // Where the card is drawn, taken from the button when the menu opens rather than kept
  // in step with it: nothing moves the dock while the menu is up, and a rectangle read on
  // every render would be a layout measurement inside a paint.
  const [anchor, setAnchor] = useState<{ left: number; bottom: number } | null>(null);

  // Probed on mount rather than on first open, so the three link rows are already
  // settled by the time anybody is looking at them.
  useEffect(() => {
    let live = true;
    void loadOpener().then((mod) => {
      if (live) setOpener(mod);
    });
    return () => {
      live = false;
    };
  }, []);

  // Any click outside closes it, which is the profile menu's arrangement one control
  // along and is why the wrapper below stops its own clicks.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [open]);

  async function runCheck() {
    asked.current = true;
    setChecking(true);
    setFailed(null);
    try {
      setReport(await api.updateCheck());
    } catch (e) {
      // The Rust side's sentence, verbatim. It says what is unknown and why, which is
      // the whole difference between a failed check and a claim of being current — so
      // the report is cleared rather than left standing beside the failure.
      setReport(null);
      setFailed(describeError(e));
    } finally {
      setChecking(false);
    }
  }

  function openMenu() {
    const box = buttonRef.current?.getBoundingClientRect();
    setAnchor(
      box
        ? {
            // Nudged inside the viewport so the card cannot be drawn off the right edge
            // at the narrowest window the config permits. The same arithmetic `TabMenu`
            // does, against this card's own width.
            left: Math.max(0, Math.min(box.left, window.innerWidth - CARD_WIDTH - EDGE_GAP)),
            // Upward: this control is in the footer, so the card grows towards the space
            // there is rather than off the bottom of the window.
            bottom: Math.max(0, window.innerHeight - box.top + EDGE_GAP),
          }
        : null,
    );
    setOpen(true);
    void api
      .settingsGet(api.UPDATE_CHECK_KEY)
      .then((stored) => {
        const on = stored === "true";
        setConsented(on);
        // Only when the answer was already stored. A switch turned on inside this menu
        // does not start a request: that is the second decision, and it is the button.
        if (on && !asked.current) void runCheck();
      })
      .catch(() => setConsented(false));
  }

  async function allowChecks() {
    setConsented(true);
    try {
      await api.settingsSet(api.UPDATE_CHECK_KEY, "true");
    } catch (e) {
      // Back to what the database holds. A switch showing a state that was never stored
      // is the one direction that matters here, because the state it would be showing is
      // consent to open a socket.
      setConsented(false);
      s.pushNotice(describeError(e));
    }
  }

  async function openExternal(url: string) {
    const mod = opener ?? (await loadOpener());
    if (mod === null) {
      s.pushNotice(t("menu.external.none"));
      return;
    }
    try {
      await mod.openUrl(url);
    } catch (e) {
      // Said rather than swallowed: a row that was pressed and did nothing is
      // indistinguishable from one that is merely slow.
      s.pushNotice(describeError(e));
    }
    setOpen(false);
  }

  /** The pane the upgrade command would be typed at, or null when there is none. */
  const paneId = s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId ?? null;

  function typeUpgrade(command: string) {
    // The same single door every picker in the product writes through, and it appends no
    // carriage return: the command is typed at the prompt and it does not run it.
    if (!paneId || !writeToPane(paneId, command)) {
      s.pushNotice(paneId ? t("app.notice.noShellForText") : t("menu.update.noPane"));
      return;
    }
    setOpen(false);
  }

  const rows: Row[] = [
    {
      key: "settings",
      label: t("menu.settings"),
      chord: keymap.keysFor("settings.open"),
      run: () => {
        setOpen(false);
        s.setSettings(true);
      },
      title: t("menu.settings.title"),
    },
    {
      key: "keyboard",
      label: t("menu.keyboard"),
      chord: keymap.keysFor("keybindings.reference"),
      run: () => {
        setOpen(false);
        s.setReference(true);
      },
      title: t("menu.keyboard.title"),
    },
    {
      key: "log",
      label: t("menu.log"),
      chord: keymap.keysFor("surface.debug"),
      run: () => {
        setOpen(false);
        s.setSurface("debug");
      },
      title: t("menu.log.title"),
    },
  ];

  /** The three that leave the window, disabled together when this build cannot. */
  const links: Row[] = (
    [
      ["docs", t("menu.docs"), DOCS_URL],
      ["releases", t("menu.releases"), RELEASES_URL],
      ["issues", t("menu.issues"), ISSUES_URL],
    ] as const
  ).map(([key, label, url]) => ({
    key,
    label,
    chord: null,
    run: opener === null ? null : () => void openExternal(url),
    title: opener === null ? t("menu.external.none") : t("menu.external.title", { url }),
  }));

  return (
    // `display: contents` so the button is laid out by the dock itself: a wrapper box
    // here would be a tenth flex child with its own width, and the dock's floor is
    // measured per item. The card inside is `position: fixed` and out of flow either way.
    <div style={{ display: "contents" }} onClick={(e) => e.stopPropagation()}>
      <button
        ref={buttonRef}
        className="dock-item"
        data-testid="app-menu-button"
        aria-expanded={open}
        // The product's own name, which is what a menu of things about the application
        // is called on the platform this ships on. `aria-label` is not needed: the label
        // is the accessible name already, and the `title` says what it opens.
        title={t("menu.title")}
        onClick={() => (open ? setOpen(false) : openMenu())}
        style={{
          // The same mark Settings takes when it is open, and for the same reason: this
          // is not a surface, so it may not join the selected set that `aria-selected`
          // draws — but a control with a card hanging off it has to look pressed.
          borderColor: open ? "var(--tervin-accent)" : undefined,
          color: open ? "var(--tervin-accent)" : undefined,
        }}
      >
        {t("menu.heading")}
      </button>

      {open && (
        <div
          data-testid="app-menu"
          className="overlay-surface col"
          // A group rather than a `menu`, which is the profile menu's decision and the
          // same reason: the ARIA menu pattern promises arrow-key navigation and a roving
          // tabindex, and this list is walked with Tab. A role claiming keys nothing
          // implements is a capability claimed from markup.
          role="group"
          aria-label={t("menu.label")}
          // Escape closes it, and it does not bubble: `overlay.close` answers Escape on
          // `window` in capture and there is no overlay for it to close here.
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            setOpen(false);
          }}
          style={{
            position: "fixed",
            left: anchor?.left ?? EDGE_GAP,
            bottom: anchor?.bottom ?? EDGE_GAP,
            width: CARD_WIDTH,
            zIndex: 200,
          }}
        >
          <div
            className="row"
            style={{
              padding: "var(--sp-2) var(--sp-6)",
              borderBottom: "1px solid var(--tervin-line)",
            }}
          >
            <span className="label grow">{t("menu.label")}</span>
            {/* The version, which is half of what a check compares and is drawn whether
                or not one has been allowed: somebody deciding whether to let Tervin ask
                GitHub deserves to know what they are running first. Absent when the
                environment has not arrived, rather than drawn as a blank. */}
            {s.environment?.version && (
              <span className="mono meta" data-testid="app-menu-version">
                {t("menu.version", { version: s.environment.version })}
              </span>
            )}
          </div>

          <UpdateBlock
            consented={consented}
            checking={checking}
            report={report}
            failed={failed}
            hasPane={paneId !== null}
            onAllow={() => void allowChecks()}
            onCheck={() => void runCheck()}
            onType={typeUpgrade}
          />

          {/* The reason the three rows below are dim, on screen rather than only in their
              titles. `docs/INDICATION.md` §5 states the caveat this is answering: a
              browser dispatches no pointer events to a disabled control, so a `title` is
              the one indication the reader who needs it cannot reach. One line for three
              rows, because it is one fact about the build rather than three about the
              links. */}
          {opener === null && (
            <div
              className="meta"
              data-testid="app-menu-no-opener"
              style={{ padding: "var(--sp-5) var(--sp-6) 0" }}
            >
              {t("menu.external.none")}
            </div>
          )}

          {[...rows, ...links].map((row, index) => (
            <button
              key={row.key}
              className="list-row"
              data-testid={`app-menu-${row.key}`}
              // Disabled with the reason beside it, never omitted: a row that is not there
              // says nothing about why, and these three are the only rows in this menu
              // that leave the window.
              disabled={row.run === null}
              title={row.title}
              // The hairline `.list-row` draws is a separator, and the last row in a menu
              // has nothing under it to be separated from.
              style={index === rows.length + links.length - 1 ? { borderBottom: "none" } : undefined}
              onClick={row.run ?? undefined}
            >
              <span className="grow truncate">{row.label}</span>
              {row.chord && <kbd>{row.chord}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * What the menu says about updates, in the six states a check can be in.
 *
 * Every one of them draws a sentence, and the reason is that five of them would otherwise
 * be indistinguishable from the sixth. **Nothing on screen is the honest rendering of
 * exactly one state** — a check that ran and found nothing newer — and it is the
 * rendering the other five get by default: the switch never turned on, a check in flight,
 * a check that failed, a check nobody has made yet, and a release that is ahead of this
 * build. Four of those five are "Tervin does not know", which is a different fact from
 * "there is nothing newer" and the one this whole block exists to keep separate.
 *
 * The seventh branch draws nothing, and it is not one of the states: the stored answer
 * has not come back yet, and the off sentence is a claim about what the user chose.
 *
 * A separate component so the states read as one ladder rather than as five conditions
 * inside a menu. Not exported — every claim about it is made through the menu, which is
 * where a person meets it.
 */
function UpdateBlock({
  consented,
  checking,
  report,
  failed,
  hasPane,
  onAllow,
  onCheck,
  onType,
}: {
  consented: boolean | null;
  checking: boolean;
  report: api.UpdateReport | null;
  failed: string | null;
  hasPane: boolean;
  onAllow: () => void;
  onCheck: () => void;
  onType: (command: string) => void;
}) {
  // The rule under the block, in every state rather than only under the one with a
  // command in it. `.list-row` carries its hairline below itself, so the first row of the
  // menu has no edge of its own to be separated by — and a block that was ruled off in
  // one state and not in the others would read as five different arrangements of the
  // same menu.
  const pad = {
    padding: "var(--sp-5) var(--sp-6)",
    gap: "var(--sp-2)",
    borderBottom: "1px solid var(--tervin-line)",
  };

  // Nothing at all until the stored answer has been read. The off sentence is a claim
  // about what the user chose, and a render before the database answered would be making
  // it on no evidence — for one frame, in the row whose whole subject is what Tervin has
  // and has not asked.
  if (consented === null) return null;

  if (!consented) {
    return (
      <div className="col" style={pad} data-testid="app-menu-update-off">
        <span className="meta">{t("menu.update.off")}</span>
        <div className="row">
          <button className="btn btn-xs" data-testid="app-menu-allow" onClick={onAllow}>
            {t("menu.update.allow")}
          </button>
        </div>
      </div>
    );
  }

  if (checking) {
    return (
      <div className="col" style={pad} data-testid="app-menu-update-checking">
        <span className="meta">{t("menu.update.checking")}</span>
      </div>
    );
  }

  if (failed) {
    return (
      <div className="col" style={pad} data-testid="app-menu-update-failed">
        {/* The Rust sentence verbatim. It names what is unknown, which is the entire
            difference between a check that failed and a claim of being current. */}
        <span className="meta tone-amber">{failed}</span>
        <div className="row">
          <button className="btn btn-xs" data-testid="app-menu-check" onClick={onCheck}>
            {t("menu.update.check")}
          </button>
        </div>
      </div>
    );
  }

  if (report === null) {
    // Consented, and nothing has been asked yet — the state a switch turned on inside
    // this menu leaves behind, because consent and exercise are two decisions.
    return (
      <div className="col" style={pad} data-testid="app-menu-update-unasked">
        <span className="meta">{t("menu.update.unasked")}</span>
        <div className="row">
          <button className="btn btn-xs" data-testid="app-menu-check" onClick={onCheck}>
            {t("menu.update.check")}
          </button>
        </div>
      </div>
    );
  }

  if (!report.newer) {
    // The comparison, and no affordance under it. This is the state the whole "draw it
    // only when there is something to draw" rule is protecting: a permanent Update row
    // lives here, greyed or not, and teaches the eye to skip the block that will one day
    // carry a version number.
    return (
      <div className="col" style={pad} data-testid="app-menu-update-current">
        <span className="meta">{report.sentence}</span>
      </div>
    );
  }

  // A release is ahead of this build, so the block is drawn — and what it draws is the
  // comparison and a command, never a button that claims to perform the upgrade.
  const single = report.upgrade_commands.length === 1 ? report.upgrade_commands[0]! : null;
  return (
    <div className="col" style={pad} data-testid="app-menu-update">
      <span className="meta" data-testid="app-menu-update-sentence">
        {report.sentence}
      </span>
      {single === null ? (
        // Every route, as text. The sentence above has just said Tervin cannot tell
        // which one this copy came through; a button that picked one would contradict it.
        report.upgrade_commands.map((line) => (
          <div key={line} className="mono meta selectable" data-testid="app-menu-update-route">
            {line}
          </div>
        ))
      ) : (
        <button
          className="btn btn-xs mono"
          data-testid="app-menu-update-type"
          // The disabled-with-a-reason case that is real rather than hypothetical: with
          // no pane focused there is no prompt for the command to be typed at.
          disabled={!hasPane}
          title={hasPane ? t("menu.update.typed") : t("menu.update.noPane")}
          onClick={() => onType(single)}
          style={{ alignSelf: "flex-start", maxWidth: "100%" }}
        >
          <span className="truncate">{single}</span>
        </button>
      )}
      {/* The sentence this whole block exists for. Warp's row says *Update and relaunch*;
          Tervin does not update itself, and the control above types a command rather than
          performing one. Drawn under the command so it reads as what the press does. */}
      <span className="meta">{t("menu.update.notSelfUpdating")}</span>
    </div>
  );
}
