/**
 * A key, token or password in the page's own text, covered until it is pressed (#981).
 *
 * The value is not in the document while it is covered: not in the text, a title or an
 * attribute. So a screen reader, the browser's own search and a copy it makes by itself find
 * dots there. What copies on purpose asks for the value here.
 */

import { useMemo, type ReactNode } from "react";
import { useCovered, useShown } from "@/lib/cover";
import type { SecretSpan } from "@/lib/secrets";
import { t } from "@/lib/strings";

const values = new WeakMap<Element, string>();

/** What a cover stands for, given its element. */
export const coveredValue = (cover: Element): string => values.get(cover) ?? "";

export function Cover({ value, children }: { value: string; children?: ReactNode }) {
  const [shown, show] = useShown();
  if (shown) return <span data-cover="shown">{children ?? value}</span>;
  return (
    <span
      ref={(el) => {
        if (el) values.set(el, value);
      }}
      data-cover=""
      role="button"
      tabIndex={0}
      aria-label={t("cover.press")}
      title={t("cover.press")}
      className="secret-cover-text"
      onClick={(event) => {
        // The line it stands on can be a control of its own.
        event.stopPropagation();
        show();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        show();
      }}
    >
      {"•".repeat(value.length)}
    </span>
  );
}

/** One line of plain text with its covered parts covered. */
export function CoveredLine({ text, spans }: { text: string; spans: readonly SecretSpan[] }) {
  if (spans.length === 0) return text;
  const out: ReactNode[] = [];
  let at = 0;
  for (const { start, end } of spans) {
    const value = text.slice(start, end);
    out.push(text.slice(at, start), <Cover key={`${start}:${value}`} value={value} />);
    at = end;
  }
  out.push(text.slice(at));
  return <>{out}</>;
}

/** Plain text of one line or many. */
export function CoveredText({ text }: { text: string }) {
  const lines = useMemo(() => text.split("\n"), [text]);
  const spans = useCovered(lines);
  if (spans.every((line) => line.length === 0)) return text;
  return lines.map((line, i) => (
    <span key={i}>
      {i > 0 && "\n"}
      <CoveredLine text={line} spans={spans[i]!} />
    </span>
  ));
}
