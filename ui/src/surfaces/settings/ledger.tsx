/**
 * The Ledger's settings: the retention window it is exempt from, the seal check, and the
 * export that does not exist.
 *
 * Drawn under Advanced. `sealState` is imported from `lib/seal` rather than written again
 * here, because two functions turning one verification into a phrase is two places for
 * "not checked" to become "unbroken" in only one of them. The Ledger surface reads the
 * same module, which is what makes the two phrasings one.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { sealState } from "../../lib/seal";
import { t } from "../../lib/strings";
import { cn } from "@/lib/utils";
import { SettingRow, SettingsButton } from "./controls";

/**
 * The Ledger section: three rows, and not one of them is a setting invented to fill a rail.
 *
 * The rail asked for a Ledger page and the honest content of one is small, because the
 * ledger is deliberately a file with almost nothing to configure. What exists is:
 *
 * 1. **The retention window**, which is the interesting row precisely because of what it
 *    does *not* reach. `history.retention_days` prunes agent transcripts, saved
 *    scrollback and the audit log at launch and zero switches the prune off, and the ledger is exempt, not
 *    by omission but by refusal: `store.rs` puts triggers on the `runs` table that make
 *    `DELETE` and `UPDATE` fail, and `retention_does_not_touch_the_ledger` is the test
 *    that says so. A Ledger page that showed a retention control without saying that
 *    would imply the window shortens the record, which is the opposite of true.
 * 2. **The seal check**, which is `ledger_verify`, a real walk of the whole file.
 * 3. **Export**, which does not exist and is drawn as the refusal it is.
 *
 * **The window is reported here and set on History, and that division is deliberate.**
 * The control belongs beside the transcripts it deletes, which is where `PromptHistory`
 * already draws it; a second set of day buttons here would be two readings of one key,
 * and the one that is not being pressed goes stale on screen the moment the other is. So
 * this row reads the value, says what it reaches, and offers the route: the same answer
 * the macOS section gives about the setting it reports and does not own.
 *
 * The seal check is not the same case and is not a duplicate of the Ledger surface's. It
 * is an *action* over a file, not a stored answer: it re-walks every row each time it is
 * pressed, so two places to press it cannot disagree about what is in force. What they
 * can disagree about is the wording of the result, which is why `sealState` is imported
 * from the surface rather than written again here.
 */
export function LedgerSection() {
  const s = useWorkspace();
  /** The window, as the host reports it. Null until it answers. */
  const [retention, setRetention] = useState<api.RetentionInfo | null>(null);
  /**
   * Why the window is not on screen, when the reason is that it could not be read.
   *
   * `PromptHistory`'s answer one surface over, and for its reason: a row that vanishes is
   * a silent disabled control minus the clue that it exists. Nothing is
   * deleted by a window that cannot be read (#482), and saying that is not drawing a blank.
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
    <div className="tv flex min-w-0 flex-col">
      <SettingRow
        testId="ledger-retention"
        label={t("settings.label.retentionWindow")}
        why={t("settings.retention.hint")}
      >
        <div className="flex min-w-0 flex-col items-end gap-1">
          {/* Nothing at all until the host answers, and a sentence rather than a blank if
              it never does. A window drawn at a guess would be this panel reporting a
              setting nobody read, and a row that quietly lost its value would read as a
              ledger nothing prunes, which happens to be true of the ledger and is not
              what an unread setting is evidence for. */}
          {(unread || retention !== null) && (
            <span
              className="text-right text-xs text-pretty text-muted-foreground"
              data-testid="ledger-retention-window"
            >
              {unread
                ? t("settings.retention.unread")
                : retention!.days === 0
                  ? t("settings.retention.never")
                  : t("settings.retention.days", { n: retention!.days })}
            </span>
          )}
          <SettingsButton
            variant="ghost"
            size="band"
            testId="ledger-open-history"
            title={t("settings.retention.route")}
            onClick={() => {
              s.setSurface("history");
            }}
          >
            {t("settings.retention.open")}
          </SettingsButton>
        </div>
      </SettingRow>

      <SettingRow
        testId="ledger-seal"
        label={t("settings.label.sealCheck")}
        why={t("settings.seal.hint")}
      >
        <div className="flex min-w-0 flex-col items-end gap-1">
          {/* The reading first and the control under it, which is the order the Ledger
              surface uses. The state and its detail are one line here rather than two,
              because the column is 200px beside a two-line clause rather than the surface's
              own band, and the detail is what makes the state checkable, so it is on
              screen rather than in the `title` the tone-carrying state already has. */}
          <span
            className={cn(
              "text-right text-xs text-pretty",
              seal.tone.endsWith("green") ? "text-success" : "text-muted-foreground",
            )}
            data-testid="ledger-seal-state"
            title={seal.why}
          >
            {seal.state} · {seal.detail}
          </span>
          {/* A walk that did not finish is not a broken seal and must never be drawn as
              one: the state above still says `not checked`, which is what is true, and
              this says why nothing changed. */}
          {checkError && (
            <span className="text-right text-xs text-pretty text-muted-foreground" data-testid="ledger-seal-unread">
              {t("settings.seal.unread", { reason: checkError })}
            </span>
          )}
          {/* Two spellings of one control, because the button here will not let a
              disabled one be silent: its type demands the reason, so the branch is the
              rule showing through rather than a duplication. While the walk is running
              the reason is what the reader is waiting for. */}
          {checking ? (
            <SettingsButton
              variant="ghost"
              size="band"
              testId="ledger-check"
              disabled={true}
              disabledReason={t("ledger.seal.checkRunning")}
              onClick={check}
            >
              {t("ledger.seal.checking")}
            </SettingsButton>
          ) : (
            <SettingsButton variant="ghost" size="band" testId="ledger-check" onClick={check}>
              {t("ledger.seal.check")}
            </SettingsButton>
          )}
        </div>
      </SettingRow>

      <SettingRow
        testId="ledger-export"
        label={t("ledger.seal.export")}
        why={t("settings.export.hint")}
      >
        {/* Dim rather than absent, and dim rather than a refusal sentence. The three
            `refused` rows in Settings are decisions, Tervin will not, and this is not
            one: no host route exports the ledger as a whole. Runs can copy one trace,
            so the reason distinguishes that narrower route from this remaining gap.
            A sentence where the control belongs would say the product had ruled it out.
            The Ledger surface draws the same control the same way, with the same
            sentence on it, because it is the same missing route.

            Written as an expression rather than as the bare attribute, which is
            `DebugSurface`'s reasoning and is recorded in `docs/INDICATION.md` §5: that
            document's inventory of dim controls is built by grepping the sources for the
            expression form, and a control written as a bare attribute is one the inventory
            cannot see. Said in words here rather than quoted, because a comment quoting the
            pattern is a line the same grep counts as a control.

            The reason is text beside the control rather than a tooltip on it. It was a
            `title` and the row's own clause carried the same fact, which is two places for
            one sentence and neither of them reachable by touch or by keyboard: a browser
            dispatches no pointer events to a disabled control at all. `SettingsButton` makes
            that the type's problem rather than the author's. */}
        <SettingsButton
          variant="ghost"
          size="band"
          testId="ledger-export-refused"
          disabled={true}
          disabledReason={t("ledger.seal.exportRefused")}
          onClick={() => {}}
        >
          {t("settings.export.control")}
        </SettingsButton>
      </SettingRow>
    </div>
  );
}
