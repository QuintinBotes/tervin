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
import { formatDuration } from "../../lib/time";
import { Badge } from "@/components/ui/badge";
import {
  AUDIT_ACTOR_COLUMN,
  AUDIT_DECISION_COLUMN,
  AUDIT_PHASE_COLUMN,
  AUDIT_TIME_COLUMN,
  ChoiceRow,
  Group,
  RULE_COLUMN,
  SettingsButton,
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
      <div className="max-w-[68ch] text-xs text-pretty text-muted-foreground">
        {DISCLOSURE_NOTES[s.disclosure]}
      </div>
      <div
        className="max-w-[68ch] text-xs text-pretty text-muted-foreground"
        data-testid="disclosure-reads-today"
      >
        {DISCLOSURE_READS_TODAY}
      </div>
    </Group>
  );
}

/** One row of the audit log. */
function AuditRow({ row: r, answeredIn = null }: { row: api.AuditRecord; answeredIn?: number | null }) {
  return (
    <div className="flex min-w-0 items-center gap-2 px-2 py-1 text-xs text-muted-foreground">
      {/* Truncated with the whole stamp in a `title`. `toLocaleString` is the
          reader's locale, and no width settles every one of them, so the column
          is sized for the two forms this repository can measure, 24-hour and
          12-hour, and the ellipsis answers the rest. */}
      <span
        className="flex-none overflow-hidden text-ellipsis whitespace-nowrap tabular-nums"
        title={new Date(r.ts).toLocaleString()}
        style={{ width: AUDIT_TIME_COLUMN }}
      >
        {new Date(r.ts).toLocaleString()}
      </span>
      {/* The actor is a runtime id, which is `claude-code-acp` for one Tervin
          ships and whatever a user typed for an agent they registered. */}
      <span
        className="flex-none overflow-hidden text-ellipsis whitespace-nowrap"
        title={r.actor}
        style={{ width: AUDIT_ACTOR_COLUMN }}
      >
        {r.actor}
      </span>
      <span className="flex-none" style={{ width: AUDIT_PHASE_COLUMN }}>
        {r.phase}
      </span>
      <span
        style={{ width: AUDIT_DECISION_COLUMN }}
        className={r.decision === "denied" ? "flex-none text-destructive" : r.decision === "allowed" ? "flex-none text-success" : "flex-none"}
      >
        {r.decision ?? ""}
      </span>
      <code className="min-h-0 min-w-0 flex-1 overflow-hidden font-mono text-ellipsis whitespace-nowrap select-text">
        {r.action}
      </code>
      {api.touchIdConfirmed(r) && (
        <span className="flex-none" data-testid="audit-touch-id" title={r.detail ?? undefined}>Touch ID</span>
      )}
      {answeredIn !== null && (
        <span className="flex-none tabular-nums" data-testid="audit-answer-time">answered in {formatDuration(answeredIn)}</span>
      )}
    </div>
  );
}

export function RulesSection() {
  const s = useWorkspace();
  const [rules, setRules] = useState<api.PolicyRule[]>([]);
  const [audit, setAudit] = useState<api.AuditRecord[] | null>(null);
  const [unsaved, setUnsaved] = useState<api.AuditRecord[]>([]);
  /**
   * Why a list below is empty, when the reason is that it was never read.
   *
   * Both reads used to end in `.catch(() => {})`, and an empty list is not a blank
   * here, it is a sentence. An empty policy list under a heading that says "Tervin
   * owns approvals" claims there are no rules; the audit log's own empty state says
   * "No audit entry", which is a claim about a record that a failed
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
    // Read from the host's memory, so only the bridge itself can fail it, and then the two
    // reads above say so.
    void api.auditUnrecorded().then(setUnsaved, () => {});
  }, []);

  return (
    <div className="tv flex min-w-0 flex-col">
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
        <div className="overflow-hidden rounded-lg border divide-y">
          {s.clipboardAllowedHosts.length === 0 ? (
            <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground" data-testid="clipboard-hosts-empty">
              No host is allowed without asking. Ticking <strong>Always allow</strong> on a
              request adds one here.
            </div>
          ) : (
            s.clipboardAllowedHosts.map((host) => (
              <div key={host} className="flex min-w-0 items-center gap-2 p-2">
                <code className="min-h-0 min-w-0 flex-1 overflow-hidden font-mono text-ellipsis whitespace-nowrap select-text">
                  {describeHost(host)}
                </code>
                <span className="text-xs text-muted-foreground">writes without asking</span>
                <SettingsButton variant="ghost" size="band" onClick={() => s.forgetClipboardHost(host)}>
                  Forget
                </SettingsButton>
              </div>
            ))
          )}
        </div>
      </Group>

      <Group label={t("settings.label.clipboardReadsFromPrograms")} hint={t("settings.clipboardReads.hint")}>
        <div className="overflow-hidden rounded-lg border divide-y" data-testid="clipboard-read-hosts">
          {s.clipboardReadHosts.length === 0 ? (
            <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground">
              No other host may ask. A refused request offers <strong>Let that host ask</strong>, which adds one here.
            </div>
          ) : (
            s.clipboardReadHosts.map((host) => (
              <div key={host} className="flex min-w-0 items-center gap-2 p-2">
                <code className="min-h-0 min-w-0 flex-1 overflow-hidden font-mono text-ellipsis whitespace-nowrap select-text">
                  {host}
                </code>
                <span className="text-xs text-muted-foreground">{t("settings.clipboardReads.asks")}</span>
                <SettingsButton variant="ghost" size="band" onClick={() => s.forgetClipboardReadHost(host)}>
                  Forget
                </SettingsButton>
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
          <div className="text-xs text-foreground" data-testid="rules-unread">
            Tervin could not read its policy rules, so none are listed. This says nothing
            about which rules are in force: the engine has its own copy.{" "}
            {unread.rules}
          </div>
        )}
        {rules.length > 0 && (
          <div className="overflow-hidden rounded-lg border divide-y">
            {rules.map((r) => (
              <div key={r.id} className="flex min-w-0 items-center gap-2 p-2">
                <Badge
                  variant="outline"
                  className={r.effect === "deny" ? "text-destructive" : r.effect === "allow" ? "text-success" : undefined}
                >
                  {r.effect.replace(/_/g, " ")}
                </Badge>
                <span
                  className="flex-none overflow-hidden text-ellipsis whitespace-nowrap"
                  title={r.name}
                  style={{ width: RULE_COLUMN }}
                >
                  {r.name}
                </span>
                <span className="min-h-0 min-w-0 flex-1 overflow-hidden text-xs text-ellipsis whitespace-nowrap text-muted-foreground">
                  {r.reason}
                </span>
              </div>
            ))}
          </div>
        )}
      </Group>

      <Group label={t("settings.label.auditLog")} hint={t("settings.auditLog.hint")}>
        <div className="max-h-[260px] overflow-auto rounded-lg border">
          {unsaved.length > 0 && (
            <div className="border-b" data-testid="audit-unsaved">
              <div className="px-4 py-1 text-xs text-foreground">
                Tervin could not save these to the audit log, and this list goes when Tervin
                quits. An approval a person gave still stood; an allow Tervin would have acted
                on by itself was refused instead.{" "}
                {[...new Set(unsaved.map((r) => r.unrecorded))].join(" ")}
              </div>
              {unsaved.map((r) => (
                <AuditRow key={r.id} row={r} />
              ))}
            </div>
          )}
          {unread.audit ? (
            // Deliberately not the empty state. "No audit entry" is a claim about
            // a log, and a read that failed is no evidence for it.
            <div data-slot="empty-row" className="px-4 py-1 text-xs text-foreground" data-testid="audit-unread">
              Tervin could not read the audit log, so this shows none of it. Entries are
              written by the rules engine and are not lost by a failed read. {unread.audit}
            </div>
          ) : audit === null ? (
            <div className="px-4 py-1 text-xs text-muted-foreground">Reading the audit log…</div>
          ) : audit.length === 0 ? (
            <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground" data-testid="audit-empty">
              No audit entry. One is written when a Thread asks to run something and when
              a rule decides about it, and deleted once it is older than your history
              setting.
            </div>
          ) : (
            audit.map((r) => <AuditRow key={r.id} row={r} answeredIn={api.answeredInMs(r)} />)
          )}
        </div>
      </Group>
    </div>
  );
}
