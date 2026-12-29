/**
 * The words for one overlap report, shared by the Board card, Review and the Thread panel,
 * so the three cannot disagree about whose change it is (spec 013 FR-005).
 */

import type { Checkout, OverlapReport } from "./api";
import { t } from "./strings";

/** Whose checkout it is, as far as this window knows: a Role, a runtime, or an agent. */
export function whose(checkout: Checkout): string {
  if (checkout.root === null) return t("overlap.youInYourProjectDirectory");
  const by = checkout.role_name ?? checkout.runtime_name ?? t("overlap.anAgent");
  return checkout.task_key ? t("overlap.on", { by, taskKey: checkout.task_key }) : by;
}

/** "TERV-2 Builder on Codex", each part only where it is known. */
export function laneLabel(checkout: Checkout): string {
  if (checkout.root === null) return t("overlap.yourProjectDirectory");
  const who = [checkout.task_key ?? t("overlap.anAgentsCopy"), checkout.role_name].filter(Boolean).join(" ");
  return checkout.runtime_name ? t("overlap.on2", { who, runtimeName: checkout.runtime_name }) : who;
}

/** Which checkout, in words: the path of one Tervin cut is under its own data directory and
 * names nothing a person chose. */
export function placeOf(checkout: Checkout): string {
  return checkout.root === null ? t("overlap.yourProjectDirectory2") : t("overlap.theCopyOfTheRepo", { checkout: whose(checkout) });
}

/** "2 files also changed by Builder on TERV-2", one line per other checkout. */
export function overlapLines(report: OverlapReport, mine: (checkout: Checkout) => boolean): string[] {
  const others = new Map<string | null, { who: string; files: number }>();
  for (const row of report.rows) {
    if (!row.changed_in.some(mine)) continue;
    for (const checkout of row.changed_in.filter((c) => !mine(c))) {
      const held = others.get(checkout.root) ?? { who: whose(checkout), files: 0 };
      held.files += 1;
      others.set(checkout.root, held);
    }
  }
  return [...others.values()].map(({ who, files }) => t("overlap.filesAlsoChangedBy", { n: files, who }));
}
