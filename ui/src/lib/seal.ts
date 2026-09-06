import type { LedgerVerification } from "./api";
import { t } from "./strings";

// Settings and Ledger must make the same claim about a check of the same file.
// An unchecked seal says nothing about whether the file is intact.
export function sealState(
  checked: LedgerVerification | null,
  checking: boolean,
): { state: string; detail: string; tone: string; why: string } {
  if (checking) {
    return {
      state: t("ledger.seal.state.checking"),
      detail: t("ledger.seal.detail.checking"),
      tone: "tone-muted",
      why: t("ledger.seal.why.checking"),
    };
  }
  if (checked === null) {
    return {
      state: t("ledger.seal.state.unchecked"),
      detail: t("ledger.seal.detail.unchecked"),
      tone: "tone-muted",
      why: t("ledger.seal.why.unchecked"),
    };
  }
  if (checked.result === "intact") {
    return {
      state: t("ledger.seal.state.intact"),
      detail:
        checked.checked === 0
          ? t("ledger.seal.detail.empty")
          : t("ledger.seal.detail.walked", { n: checked.checked }),
      tone: "tone-green",
      why: t("ledger.seal.why.intact"),
    };
  }
  return {
    state: t("ledger.seal.state.broken"),
    detail: t("ledger.seal.detail.broken", { seq: checked.at_seq }),
    tone: "tone-amber",
    why: t("ledger.seal.why.broken"),
  };
}
