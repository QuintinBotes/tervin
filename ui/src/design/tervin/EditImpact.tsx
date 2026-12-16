/**
 * What an agent's file edit reaches, beside the approval that asks about it (#342).
 *
 * Proofmesh's word and said as Proofmesh's, with the commit it read. The buttons never wait for
 * it: it is asked for after they are drawn, and what it says changes nothing they do.
 *
 * **Its two lines' room is there from the first paint and stays**, whatever comes back, because
 * an answer that pushed the buttons down would move Allow under a pointer already on its way.
 * What does not fit is cut, and whole in the title and behind the disclosure.
 */

import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import {
  approvalImpact,
  type ApprovalRequest,
  type EditImpact as Impact,
  type ImpactFound,
  type ImpactPlace,
} from "@/lib/api";
import { t } from "@/lib/strings";
import { ProofmeshFresh } from "@/components/ProofmeshFresh";

/** How much of a commit is drawn. The whole of it is in the title. */
const SHORT = 8;

export function EditImpact({ request }: { request: ApprovalRequest }) {
  // Never an edit, so there is no room to keep. An ACP agent's edit is a `tool_call`.
  if (request.kind === "command" || request.kind === "network_request") return null;
  // By request, so one request's answer is never drawn under the next.
  return <Asked key={request.id} id={request.id} />;
}

function Asked({ id }: { id: string }) {
  const [impact, setImpact] = useState<Impact>({ state: "nothing" });
  // How stale the snapshot is, read only while the answer is open (#343): a closed one keeps its
  // two lines, and a sheet of requests does not run `proofmesh status` for each.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let current = true;
    approvalImpact(id).then(
      (answer) => current && setImpact(answer),
      // No answer is drawn as none was asked for: the approval is whole without it.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [id]);

  return (
    <div
      className="min-h-8 flex-none text-xs leading-4 [overflow-wrap:anywhere]"
      role="status"
      data-testid="approval-impact"
    >
      {impact.state === "unanswered" && (
        <div className="line-clamp-2" title={impact.why}>
          {impact.why}
        </div>
      )}
      {impact.state === "reach" && (
        <details className="group" onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary className="flex cursor-pointer list-none gap-1 outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <ChevronRight aria-hidden className="size-4 flex-none group-open:rotate-90" />
            <span className="line-clamp-2" title={sentence(impact, impact.commit)}>
              {sentence(impact, impact.commit.slice(0, SHORT))}
            </span>
          </summary>
          <div className="mt-1 flex max-h-48 flex-col gap-1.5 overflow-auto select-text">
            <div>{sentence(impact, impact.commit)}</div>
            <Places title={t("impact.list.dependents")} found={impact.dependents} />
            <Places title={t("impact.list.tests")} found={impact.tests} />
            {impact.limitations.length > 0 && (
              <div>
                <div className="font-medium">{t("impact.list.limits")}</div>
                {impact.limitations.map((said) => (
                  <div key={said}>· {said}</div>
                ))}
              </div>
            )}
            <div>{t("impact.mainCheckout")}</div>
            {open && <ProofmeshFresh />}
          </div>
        </details>
      )}
    </div>
  );
}

/** The commit first: whether this is the code being edited is the part that may not be cut. */
function sentence(
  { difference, subjects, dependents, tests }: Extract<Impact, { state: "reach" }>,
  commit: string,
): string {
  const [name, ...others] = subjects;
  const what =
    name === undefined
      ? t("impact.what.file")
      : others.length === 0
        ? t("impact.what.one", { name })
        : t("impact.what.more", { name, n: others.length });
  const say = (key: "impact.dependents" | "impact.tests", found: ImpactFound) =>
    t(
      found.total === 0
        ? `${key}.none`
        : found.inferred
          ? `${key}.inferred`
          : found.at_least
            ? `${key}.atLeast`
            : key,
      {
        n: found.total,
        what,
      },
    );
  const read = t(`impact.read.${difference}`, { commit });
  return `${read} ${say("impact.dependents", dependents)} ${say("impact.tests", tests)}`;
}

function Places({ title, found }: { title: string; found: ImpactFound }) {
  if (found.shown.length === 0) return null;
  const left = found.total - found.shown.length;
  return (
    <div>
      <div className="font-medium">{title}</div>
      {found.shown.map((place, i) => (
        <div key={i}>
          {place.name} <span className="font-mono">{where(place)}</span>
          {place.inferred && ` ${t("impact.list.inferred")}`}
        </div>
      ))}
      {left > 0 && <div>{t("impact.list.more", { n: left })}</div>}
    </div>
  );
}

function where({ path, line }: ImpactPlace): string {
  return line === null ? path : `${path}:${line}`;
}
