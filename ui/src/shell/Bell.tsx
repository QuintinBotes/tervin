/**
 * What is waiting, as a badge and a list.
 *
 * **The list is derived on every open and stored nowhere.** `bellItems` is the derivation
 * and its docblock carries the four sources; what matters here is the consequence: a
 * decision answered in the approval sheet, an error surface opened, a pane looked at, and
 * the row is gone the next time this is drawn. A stored notification list is a second copy
 * of facts the store already holds, and the copy is the one that goes on claiming an agent
 * is waiting after somebody answered it.
 *
 * **The badge glows only while something is actually waiting on a person.** `[data-live]`
 * is one of `design/live.ts`'s eight, and the glow is `.glow-chip-badge`'s own: the same
 * badge the Glow chip wears, reused rather than redrawn, because a second amber disc with a
 * number in it would be a second answer to "what does a count look like". A row for a
 * command that has already finished is a record and does not make it live; a decision with
 * a deadline on it does.
 *
 * **This is where the two live regions get a visible form.** The top bar has announced
 * "two agents are waiting on you" and "the build finished in a pane you are not looking at"
 * to a screen reader since long before the v3 shell, and a sighted reader had a chip for the
 * first and nothing at all for the second. Both regions stay where they are: this is not a
 * replacement for them, because a popover nobody has opened announces nothing.
 *
 * The panel takes no keyboard trap and is not in `overlayOpen`. That was the application
 * menu's decision, and the application menu is now the identity's, two controls along in
 * the same cluster; the reason is unchanged and is written here rather than pointed at,
 * because the file that used to hold it is gone. This is a pointer gesture that ends in a
 * press or a dismissal, nothing in it is a text field, and unhandled keys go on reaching
 * the terminal throughout, which is what keeps `vim` usable while the panel is up.
 */

import { useEffect, useState } from "react";
import { Button, Empty, IconBell } from "../design/glow";
import { bellItems, useWorkspace, type BellItem } from "../lib/store";

/** The design's own width for the sheet, which is wider than the menu and narrower than a panel. */
const PANEL_WIDTH = 340;

/** The tone class for a row's dot, from the row's own tone. */
const DOT: Record<BellItem["tone"], string> = {
  amber: "dot-amber",
  red: "dot-red",
  green: "dot-green",
};

export function Bell() {
  const s = useWorkspace();
  const [open, setOpen] = useState(false);

  // Read at render rather than ticked. The only thing the clock decides here is which of
  // two sentences a waiting decision carries, and both are true for the whole of the time
  // this panel is open: a timer would redraw the bar once a second to change nothing, and
  // `docs/INDICATION.md` §7 is where every timer in this product has to justify itself.
  const items = bellItems(s, Date.now());
  // A record of something that has already happened cannot be live. What can is a decision
  // or an agent that has stopped and is waiting for a person, which is what the amber rows
  // are and what the glow is for.
  const live = items.some((item) => item.tone === "amber");

  // Any click outside closes it, which is the profile menu's arrangement and is why the
  // wrapper below stops its own clicks.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [open]);

  return (
    <div
      style={{ position: "relative", display: "inline-flex" }}
      onClick={(e) => e.stopPropagation()}
      // Escape closes it, and it does not bubble: `overlay.close` answers Escape on
      // `window` in capture and there is no overlay for it to close here.
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        setOpen(false);
      }}
    >
      <Button
        variant="ghost"
        size="band"
        testId="bell"
        // The count is in the name as well as in the badge: a screen reader gets "3
        // waiting, notifications" rather than a button called "notifications" beside a
        // number it has no reason to read out.
        label={items.length > 0 ? `Notifications, ${items.length} waiting` : "Notifications"}
        title="What is waiting on you, what failed, and what finished out of sight."
        pressed={open}
        onClick={() => setOpen(!open)}
      >
        <IconBell size={16} />
      </Button>

      {items.length > 0 && (
        <span
          className="glow-chip-badge"
          data-testid="bell-badge"
          data-live={live ? "" : undefined}
          // Out of the button's flow so the button stays a 28px square. `aria-hidden`
          // because the count is already in the button's accessible name above, and a
          // reader announcing it twice would be reading a number with no noun.
          aria-hidden="true"
          style={{ position: "absolute", top: -3, right: -4, pointerEvents: "none" }}
        >
          {items.length}
        </span>
      )}

      {open && (
        <div
          className="overlay-surface col"
          data-testid="bell-panel"
          // A group rather than a `menu`, and the reason is the one the Glow `Kebab` had
          // to answer for the identity beside this: the ARIA menu pattern promises
          // arrow-key navigation and a roving tabindex, so a `menu` role is a claim about
          // the keyboard. `Kebab` keeps that promise now; this list is still walked with
          // Tab and says so with its role rather than claiming keys nothing implements.
          role="group"
          aria-label="Notifications"
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            right: 0,
            width: PANEL_WIDTH,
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
            <span className="label grow">Notifications</span>
          </div>

          {items.length === 0 ? (
            <Empty
              absent="Nothing is waiting on you."
              route={{
                kind: "chord",
                action: "surface.ledger",
                otherwise: "the Ledger",
                does: "opens the Ledger, which holds every answer you have already given",
              }}
            />
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                className="list-row"
                data-testid="bell-row"
                onClick={() => {
                  setOpen(false);
                  s.setSurface(item.surface);
                }}
                title={item.detail}
              >
                <span className={`dot ${DOT[item.tone]}`} aria-hidden="true" />
                <span className="col grow" style={{ gap: "var(--sp-0)", minWidth: 0 }}>
                  <span className="truncate" style={{ fontSize: "var(--text-control)" }}>
                    {item.text}
                  </span>
                  {/* The second line, and on screen rather than only in the `title`: which
                      deadline a decision is under is the one thing about a waiting row
                      that a person cannot work out from the row. */}
                  <span className="meta truncate">{item.detail}</span>
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
