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
  // Its own answer, because the tooltip under "seal broken" says one row does not match
  // its own seal, and for this row that is false: the hash agrees and decides nothing,
  // since the row carries the byte the seal separates fields with and can be read as
  // more than one set of fields. Saying a person's history was tampered with on that
  // evidence is the claim the honesty rule exists to refuse.
  if (checked.result === "unsealable") {
    return {
      state: t("ledger.seal.state.unsealable"),
      detail: t("ledger.seal.detail.unsealable", { seq: checked.at_seq }),
      tone: "tone-amber",
      why: t("ledger.seal.why.unsealable"),
    };
  }
  if (checked.result === "unreadable") {
    return {
      state: t("ledger.seal.state.unreadable"),
      detail: t("ledger.seal.detail.unreadable", { seq: checked.at_seq }),
      tone: "tone-amber",
      why: t("ledger.seal.why.unreadable"),
    };
  }
  if (checked.result === "end_mismatch") {
    return {
      state: t("ledger.seal.state.endMismatch"),
      detail: t("ledger.seal.detail.endMismatch"),
      tone: "tone-amber",
      why: t("ledger.seal.why.endMismatch"),
    };
  }
  return {
    state: t("ledger.seal.state.broken"),
    detail: t("ledger.seal.detail.broken", { seq: checked.at_seq }),
    tone: "tone-amber",
    why: t("ledger.seal.why.broken"),
  };
}
