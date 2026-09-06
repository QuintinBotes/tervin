/**
 * What Tervin does natively on macOS, and, mostly, what it does not.
 *
 * The notification preferences here are what the design's Notifications section holds
 * today; the rest of the rows are capabilities of this build on this machine, which is a
 * fact about the bundle rather than a setting, so they are drawn under Advanced.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { Group } from "./controls";

/**
 * How a capability level reads in this section.
 *
 * Three words rather than the type's own names, and "Absent" rather than "Not built" for
 * the third: two of these rows cannot be built at all while Tervin ships unsigned, and
 * "not built" would read as a to-do on a decision SECURITY.md records as permanent. The
 * reason under the row is what distinguishes them; the chip only says how much is here.
 *
 * `unknown` has no entry because the host never sends one: every row in this section is
 * a question that has been answered, and a level this table cannot name falls through to
 * the level's own word rather than being drawn as one of the three.
 */
const MACOS_LEVELS: Record<string, { word: string; chip: string }> = {
  supported: { word: "Built", chip: "chip chip-teal" },
  partial: { word: "Partly", chip: "chip chip-amber" },
  absent: { word: "Absent", chip: "chip" },
};

/**
 * What Tervin does natively on macOS, and, mostly, what it does not.
 *
 * Spec 18's mockup draws this tab as nineteen switches. Almost none of them exist, and
 * drawing them anyway would be the fake feature parity `docs/DESIGN.md` rejects by name,
 * so every row here carries the level it has earned. Two rows carry a control, and each
 * one had to be built first: "Follow system appearance" navigates to Appearance and sets
 * nothing, and "Touch ID for high-risk approvals" is a real switch over a real gate,
 * which is exactly the rule this section follows, one row at a time.
 *
 * The rows come from the host rather than living here, because the reason a row is absent
 * is a fact about the Rust build (which plugins are dependencies, what the bundle
 * declares) and a copy of it in TypeScript would be the copy that goes stale.
 */
/**
 * Where the answer about Touch ID on high-risk approvals is stored.
 *
 * Spelled the same way in `crates/tervin-app/src/macos.rs`, as `touch_id::SETTING_KEY`,
 * which is the only other place that reads it. There is no shared source for a settings
 * key across the two languages, and `api.HELP_PARSING_KEY` has the same arrangement, so the
 * pair is pinned to one literal on each side and held there by a test on each side. A
 * rename on one side alone leaves a switch writing a row nothing reads, which behaves
 * exactly like a gate that was never turned on.
 *
 * Absent means off. Nothing writes a default row, so "off" and "never asked" behave
 * identically while staying distinguishable in the database.
 */
export const TOUCH_ID_KEY = "security.touch_id_high_risk";
/**
 * Which half of the macOS table this drawing is.
 *
 * The host groups its rows already, and Notification Center is one of those groups. The
 * design gives notifications a section of their own and leaves the rest under Advanced,
 * so the split is a filter over the host's own grouping rather than a second table: a row
 * appears in exactly one of the two, and neither can gain a row the host stopped sending.
 *
 * Filtered on the row id and not on the group's title, for the reason `notifyKey` below
 * gives about the same choice: `macos.rs` calls the id stable across releases and the
 * title not, so a reworded heading must not move five rows into the wrong section.
 */
export type MacosRows = "notifications" | "capabilities";

/** Whether a row belongs to the notifications half. */
function isNotification(row: api.MacosRow): boolean {
  return row.id.startsWith("notify_");
}

export function MacosSection({
  onOpenAppearance,
  only,
}: {
  onOpenAppearance: () => void;
  only: MacosRows;
}) {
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
   * Off until the database says otherwise, and off if it cannot be read at all: the same
   * direction `helpParsing` guesses in, for the opposite reason. There, guessing "on"
   * would start running programs; here it would put a biometric prompt in front of
   * somebody who never asked for one. Both wrong answers are the ones that surprise, and
   * a failed read is never evidence that a setting was chosen.
   */
  const [touchId, setTouchId] = useState(false);
  /**
   * Which notifications the user wants, and whether macOS intends to deliver any.
   *
   * Null until the host answers, and the three switches are not drawn until it does,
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
    // Optimistic, then replaced by what the host says it stored, never by what was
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
      // claiming a gate that is not there, which is the one direction this setting must
      // never be wrong in.
      setTouchId(!on);
      s.pushNotice(describeError(e));
    }
  }

  // Both waiting states keep the header. This section is the only one in the panel that
  // draws nothing until the host answers, and without it the rail said "macOS" while the
  // content column said one sentence with no name on it, and a reader who clicked and got a
  // line about reading cannot tell whether it is the section they asked for.
  if (unread) {
    return (
      <div className="col" style={{ gap: "var(--sp-5)" }}>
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
        <div className="meta" data-testid="macos-reading">
          Reading what this build does on macOS…
        </div>
      </div>
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      {/* One heading, and it is the surface header every other section now draws. This
          was `.section-title` at 18/600 with a paragraph under it, an arrangement whose
          own comment argued it up from 14 because the `Field` labels *inside* it were 16,
          and which `design/overlays.test.ts` records as the inversion left standing for
          whoever redesigned this panel. 23/500 over 16/600 is the hierarchy that was
          being described; two treatments of one heading in one dialog was the defect. */}
      {/* The second line under this header is gone, and what it said is in the comment on
          `MacosCapabilityRow` below. It stated the rule the rows are drawn by: every row
          carries the level it has earned, a control appears only once the thing behind it
          exists, an absence is written out rather than drawn as a toggle that would never
          move; and each of those rows then demonstrates it, with its own level and its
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
      {only === "notifications" && notifications?.systemNotice && (
        <div className="meta tone-amber" data-testid="macos-notification-notice">
          {notifications.systemNotice}
        </div>
      )}

      {status.groups
        .map((group) => ({
          ...group,
          rows: group.rows.filter((row) =>
            only === "notifications" ? isNotification(row) : !isNotification(row),
          ),
        }))
        // A group with nothing left in it is not drawn. The alternative is a heading over
        // no rows, which reads as a section that failed to load rather than as one whose
        // rows are somewhere else.
        .filter((group) => group.rows.length > 0)
        .map((group) => (
        <Group key={group.title} label={group.title}>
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
        </Group>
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
   * and turning the gate on then would not gate a High or Critical approval: it would
   * refuse every one of them, because nothing can confirm. The reason is on screen
   * underneath either way, which is what keeps this from being the silent disabled
   * control `docs/DESIGN.md` rejects.
   *
   * The switch is never disabled while it is *on*, whatever the row says. A machine whose
   * biometrics stop working (locked out after too many attempts, a sensor that fails)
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
            all ask. Off by default, because a biometric prompt nobody asked for is hostile. */}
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
            the user wants and the host honours it the moment the system does: disabling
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
