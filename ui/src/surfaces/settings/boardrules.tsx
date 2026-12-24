/**
 * Board rules: when a Task moves into one status, move it to another (spec 012, US6).
 *
 * The rows are the host's `board_rules`, read once on open. A rule has one effect, a move
 * between statuses nothing else decides, so this section offers no target a rule cannot
 * hold and the host refuses any pair it does not allow; the refusal is drawn in its words.
 *
 * **A tripped rule turns on again only from its own row.** The host keeps a tripped rule off
 * until a save carries the trip the editor showed. The row draws the trip's sentence beside
 * the switch, so pressing that switch is the press that saw it, and it sends that trip.
 *
 * No delete: a rule is turned off (IPC B5).
 */

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Empty } from "@/design/tervin/Empty";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { ChoiceRow, Group, SettingsButton, SwitchRow } from "./controls";
import {
  RULE_MOVE_TO,
  RULE_WHEN,
  boardRuleLine,
  ruleStatusChoices,
} from "./useSettings";

export function BoardRulesSection() {
  const [rules, setRules] = useState<api.BoardRule[] | null>(null);
  /** Why the list is empty when it was never read: no evidence that there are no rules. */
  const [unread, setUnread] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [when, setWhen] = useState<api.TaskStatus>("ready");
  const [moveTo, setMoveTo] = useState<api.TaskStatus>("blocked");

  function read() {
    return api
      .boardRuleList()
      .then((rows) => {
        setRules(rows);
        setUnread(null);
      })
      .catch((e) => setUnread(describeError(e)));
  }

  useEffect(() => {
    void read();
  }, []);

  async function save(draft: api.BoardRuleDraft) {
    setProblem(null);
    try {
      await api.boardRuleSave(draft);
    } catch (e) {
      setProblem(describeError(e));
    }
    await read();
  }

  const add = () => void save({ whenStatus: when, moveTo, enabled: true });

  return (
    <div className="tv flex min-w-0 flex-col">
      <Group label={t("settings.label.boardRules")} hint={t("settings.boardRules.hint")}>
        {unread && (
          <div className="text-xs text-foreground" data-testid="board-rules-unread">
            Tervin could not read this project's board rules, so none are listed. {unread}
          </div>
        )}
        {rules !== null && rules.length === 0 && !unread && (
          <div data-testid="board-rules-empty">
            <Empty
              absent="No board rules in this project"
              route={{ kind: "control", label: "Add rule", onPress: add }}
            >
              Choose the two statuses below; Add rule saves that pair, turned on.
            </Empty>
          </div>
        )}
        {rules !== null && rules.length > 0 && (
          <div className="overflow-hidden rounded-lg border divide-y">
            {rules.map((rule) => (
              <div key={rule.id} data-testid={`board-rule-${rule.id}`} className="flex items-start gap-2 p-2">
                <Badge variant="outline">board</Badge>
                <SwitchRow
                  on={rule.enabled}
                  label={boardRuleLine(rule)}
                  hint={rule.sub || undefined}
                  onChange={(enabled) =>
                    void save({
                      id: rule.id,
                      whenStatus: rule.when_status,
                      moveTo: rule.move_to,
                      enabled,
                      ...(rule.tripped_at === null ? {} : { seenTrippedAt: rule.tripped_at }),
                    })
                  }
                />
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="board-rule-new">
          <span>When a Task moves into</span>
          <ChoiceRow label="When a Task moves into" options={ruleStatusChoices(RULE_WHEN)} value={when} onChange={setWhen} />
          <span>move it to</span>
          <ChoiceRow label="Move it to" options={ruleStatusChoices(RULE_MOVE_TO)} value={moveTo} onChange={setMoveTo} />
          <SettingsButton
            variant="ghost"
            size="band"
            testId="board-rule-add"
            onClick={add}
          >
            Add rule
          </SettingsButton>
        </div>
        {problem && (
          <div className="text-xs text-foreground" data-testid="board-rules-problem">
            {problem}
          </div>
        )}
      </Group>
    </div>
  );
}
