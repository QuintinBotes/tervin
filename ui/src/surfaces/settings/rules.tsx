/**
 * Policy: what an agent may run, what it may reach, and the record of what was decided.
 *
 * The design's Policy section. Tervin Rules is the body of it; the triggers and the
 * disclosure level are the two settings that answer the same question from the other
 * side, and the surface draws them under this heading rather than in three places.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError, describeHost, useWorkspace } from "../../lib/store";
import {
  DISCLOSURE_LEVELS,
  DISCLOSURE_NAMES,
  DISCLOSURE_NOTES,
  DISCLOSURE_READS_TODAY,
} from "../../lib/disclosure";
import { t } from "../../lib/strings";
import { Button } from "../../design/glow/Button";
import {
  AUDIT_ACTOR_COLUMN,
  AUDIT_DECISION_COLUMN,
  AUDIT_PHASE_COLUMN,
  AUDIT_TIME_COLUMN,
  ChoiceRow,
  Group,
  RULE_COLUMN,
} from "./controls";

/**
 * How much Tervin explains: the disclosure level.
 *
 * It sat in Appearance while Settings was a rail of subsystems, on the argument that
 * Appearance already owned what the workspace looks like. The design files this under
 * Policy instead, and that is the better reading: the level is a decision about how much
 * Tervin says before it acts, which is the same question the rules below answer from the
 * other side.
 *
 * The chosen level's own sentence is under the control, and the sentence naming what
 * actually reads it is under that. Exactly one surface does, and every other surface is
 * identical at all three levels, so a picker that stopped at the hint would be describing
 * behaviour Tervin does not have, on the surface whose whole job is to say what it does.
 */
export function DisclosureField() {
  const s = useWorkspace();
  return (
    <Group
      label={t("settings.label.howMuchTervinExplains")}
      hint={t("settings.disclosure.hint")}
    >
      <ChoiceRow
        options={DISCLOSURE_LEVELS.map((level) => ({
          id: level,
          label: DISCLOSURE_NAMES[level],
        }))}
        value={s.disclosure}
        onChange={(level) => s.setDisclosure(level)}
      />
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
    </Group>
  );
}

export function RulesSection() {
  const s = useWorkspace();
  const [rules, setRules] = useState<api.PolicyRule[]>([]);
  const [audit, setAudit] = useState<api.AuditRecord[]>([]);
  /**
   * Why a list below is empty, when the reason is that it was never read.
   *
   * Both reads used to end in `.catch(() => {})`, and an empty list is not a blank
   * here, it is a sentence. An empty policy list under a heading that says "Tervin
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
      <Group
        label={t("settings.label.clipboardWritesFromPrograms")}
        // Three of these four sentences are things a trim must not touch: the refusal,
        // which is that there is no Allow and why; the narrower answer that replaces it; and the
        // caveat on how the host is identified at all. Only the second was reworded, and
        // it still names what the notice rail shows before anything is written.
        hint={t("settings.clipboard.hint")}
      >
        <ChoiceRow
          options={[
            { id: "ask" as const, label: "Ask each time" },
            { id: "deny" as const, label: "Deny, and say so" },
          ]}
          value={s.appearance.clipboardWrites}
          onChange={(clipboardWrites) => s.setAppearance({ clipboardWrites })}
        />

        {/* The undo for "Always allow from …". Without it the checkbox in the rail is a
            permanent grant with no way back, which is the dead-end control DESIGN.md
            rejects, so the list is here whether or not it has anything in it, and says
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
                <Button variant="ghost" size="band" onClick={() => s.forgetClipboardHost(host)}>
                  Forget
                </Button>
              </div>
            ))
          )}
        </div>
      </Group>

      <Group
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
      </Group>

      <Group label={t("settings.label.auditLog")} hint={t("settings.auditLog.hint")}>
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
                    reader's locale, and no width settles every one of them, so the column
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
      </Group>
    </div>
  );
}
