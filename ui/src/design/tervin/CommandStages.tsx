import type { CommandStage } from "@/lib/api";
import { t } from "@/lib/strings";
import { Literal } from "@/design/tervin/Literal";

/** A word as it was split: one that a space or a quote would make ambiguous is written quoted. */
const word = (text: string) => (/^[\w@%+=:,./-]+$/.test(text) ? text : JSON.stringify(text));

/**
 * How the runtime split the command, and the rule it suggests, as text and never as a control
 * (spec 003 US2.1): Tervin rated the whole command itself, and writes no rule from this.
 */
export function CommandStages({ stages, agent }: { stages: CommandStage[] | undefined; agent: string }) {
  if (!stages?.length) return null;
  return (
    <div className="flex flex-col gap-1 text-xs [overflow-wrap:anywhere]" data-testid="approval-stages">
      <span>{t("approvalCard.stages", { agent })}</span>
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        {stages.map((stage, i) => (
          <li key={i} value={stage.position}>
            <span className="font-mono select-text">
              <Literal text={stage.argv.map(word).join(" ")} />
            </span>
            {!stage.complete && <span> {t("approvalCard.stage.incomplete")}</span>}
            {stage.resolution !== undefined && (
              <div>
                {t("approvalCard.stage.resolution", { agent })} <Literal text={stage.resolution} />
              </div>
            )}
            {stage.suggested_prefix !== undefined && (
              <div>
                {t("approvalCard.stage.prefix", { agent })}{" "}
                <span className="font-mono select-text">
                  <Literal text={stage.suggested_prefix} />
                </span>
                {t("approvalCard.stage.noRule")}
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
