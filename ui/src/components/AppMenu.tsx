/**
 * The application menu: the rows that are about Tervin rather than about what is in
 * the window.
 *
 * The reference for this control is Warp's account menu — *Update and relaunch · What's
 * new · Settings · Keyboard shortcuts · Documentation · Feedback · View logs · Join
 * Slack · Upgrade · Invite a friend · Log out*. Four of those eleven are rows this
 * product refuses on purpose. A fifth, *Update and relaunch*, is absent for a different
 * reason, and it is not a refusal: this tree is built from source and ships through no
 * installer, so there is no release channel for a check to read and nothing for such a
 * row to do. The releases page is still a link below, because past release notes are a
 * document rather than a channel.
 *
 * ## The four that are not here
 *
 * **Log out, Upgrade, Invite a friend, Join our Slack.** Tervin has no account, no
 * login, no telemetry and no paid tier, and the hosted half is refused permanently rather
 * than deferred. A row implying any of them would be the honesty rule broken in the one
 * place a reader goes looking for what the product *is* — and it would be broken by a
 * menu item, which is the cheapest possible way to claim a capability.
 *
 * There is no community row either, and that is an observation rather than a decision:
 * GitHub Discussions is switched off on this repository, so a *Discussions* row would
 * point at a 404. Issues are on, which is why {@link ISSUES_URL} is a row and a
 * discussion link is not. Turning Discussions on is what would earn one.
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
import { describeError, useWorkspace } from "../lib/store";
import { type Keymap } from "../lib/keymap";
import { t } from "../lib/strings";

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
 * 320 is inherited rather than measured. It was set against the update block, whose
 * two-hundred-character sentence wrapped to six lines at the profile menu's 300, and
 * that block is gone. The widest thing this card holds now is the refusal drawn when
 * the build has no opener; nobody has measured that sentence at 300, so the width stays
 * where it was rather than being narrowed on a guess. Wider than about 360 and a menu of
 * six short rows starts reading as a panel. 4px is the offset every other popover in this
 * product uses between a control and the card it opens.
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
  const [opener, setOpener] = useState<Opener | null | undefined>(undefined);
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

  const rows: Row[] = [
    {
      key: "settings",
      label: t("menu.settings"),
      chord: keymap.keysFor("settings.open"),
      run: () => {
        setOpen(false);
        s.setSurface("settings");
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
    // `display: contents` so the button is laid out by the cluster it is in: a wrapper box
    // here would be a flex child with a width of its own, and the top bar's floor is
    // measured per control. The card inside is `position: fixed` and out of flow either way.
    <div style={{ display: "contents" }} onClick={(e) => e.stopPropagation()}>
      <button
        ref={buttonRef}
        // `.btn` since the v3 shell. It was `.dock-item`, the footer dock's own class, and
        // the dock went with the rail that replaced it; what this control needed from that
        // class was a 32px row-height button with no fill of its own, which is what `.btn`
        // is. `design/columns.test.ts` measures it in the bar at that box.
        className="btn"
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
            {/* Which build this is. A tree built from source has no installer receipt and
                no About box on the platform to read it out of, so the one place the
                answer is written down is here and in Settings → About. Absent when the
                environment has not arrived, rather than drawn as a blank. */}
            {s.environment?.version && (
              <span className="mono meta" data-testid="app-menu-version">
                {t("menu.version", { version: s.environment.version })}
              </span>
            )}
          </div>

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
