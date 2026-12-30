/**
 * Review Voice (spec 020 US6): what review-voice's own store holds and the rules it proposes.
 *
 * Opening this reads one setting and runs nothing. The store is read on a press, because
 * opening it can migrate it, and every line about it is review-voice's own.
 */

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { voiceEnding } from "../../lib/reviewvoice";
import { BusyButton, Group } from "./controls";
import { t } from "@/lib/strings";

interface Rule {
  rule: string;
  confidence?: number;
  blockedBecause?: string | null;
  evidence?: { ownerSignals?: number; contradictingSignals?: number; eventIds?: string[] };
}
interface Policy {
  policyId: string; scopeType: string; scopeKey: string; version: number;
  active: boolean; approvedAt: string | null; contentYaml?: string; provenance?: Rule[] | null;
}
interface Proposed {
  policies?: { policyId: string; version: number; scope: string }[];
  blocked?: { ruleId: string; scope: string; blockedBecause: string | null }[];
  note?: string;
}

/** What a verb printed as JSON, or null when it is not an answer. */
function answer<T>(out: api.VoiceOutput | null): T | null {
  if (!out || out.exit !== 0 || out.problem) return null;
  try {
    return JSON.parse(out.stdout) as T;
  } catch {
    return null;
  }
}

const scopeOf = (p: Policy) => (p.scopeType === "global" ? "global" : `${p.scopeType}:${p.scopeKey}`);

export function ReviewVoiceSection() {
  const [path, setPath] = useState("");
  const [view, setView] = useState<api.VoiceStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [proposed, setProposed] = useState<Proposed | null>(null);

  useEffect(() => {
    api.settingsGet(api.REVIEW_VOICE_BUNDLE_KEY).then((v) => setPath(v ?? ""), (e: unknown) => setProblem(describeError(e)));
  }, []);

  async function during(what: string, work: () => Promise<void>) {
    setBusy(what);
    setProblem(null);
    setSaid(null);
    try {
      await work();
    } catch (e) {
      setProblem(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  const read = async () => setView(await api.reviewVoiceStatus());
  const save = () => during(t("reviewvoice.savingThePath"), async () => {
    await api.settingsSet(api.REVIEW_VOICE_BUNDLE_KEY, path.trim());
    // What was read was read with the bundle before this one.
    setView(null);
    setProposed(null);
    setSaid(t("reviewvoice.savedNothingWasRun"));
  });
  const policy = (what: string, request: api.VoicePolicyRequest) => during(what, async () => {
    setProposed(null);
    const out = await api.reviewVoicePolicy(request);
    const stored = request.kind === "calibrate" ? answer<Proposed>(out) : null;
    if (stored) setProposed(stored);
    else setSaid(voiceEnding(out));
    await read();
  });

  const shown = answer<{ policies?: Policy[] }>(view?.policies ?? null);
  const rows = shown?.policies ?? [];
  // review-voice prints a scope without its invisible characters, so two scopes can read alike;
  // an Approve on one of them would not say which.
  const alike = (p: Policy) => rows.filter((q) => scopeOf(q) === scopeOf(p) && q.version === p.version).length > 1;

  return (
    <div data-testid="settings-review-voice" className="tv flex min-w-0 flex-col gap-3 text-sm select-text">
      <Group label={t("reviewvoice.bundle")} hint={t("reviewvoice.thePathToReviewVoice")}>
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label={t("reviewvoice.pathToReviewVoiceMjs")} className="min-w-0 flex-1 font-mono" value={path} onChange={(e) => setPath(e.target.value)} />
          <BusyButton variant="ghost" busy={busy !== null} busyReason={busy ?? ""} onClick={() => void save()}>{t("reviewvoice.save")}</BusyButton>
        </div>
      </Group>
      <div className="flex flex-wrap items-center gap-2">
        <BusyButton variant="ghost" busy={busy !== null} busyReason={busy ?? ""} onClick={() => void during(t("reviewvoice.readingTheStore"), read)}>{t("reviewvoice.readReviewVoicesStore")}</BusyButton>
        {view?.store && (
          <BusyButton variant="ghost" busy={busy !== null} busyReason={busy ?? ""} onClick={() => void policy(t("reviewvoice.proposingRules"), { kind: "calibrate" })}>{t("reviewvoice.proposeRules")}</BusyButton>
        )}
      </div>
      {problem && <p role="alert" className="m-0 text-xs text-destructive [overflow-wrap:anywhere]">{problem}</p>}
      {said && <p role="status" className="m-0 text-xs [overflow-wrap:anywhere] whitespace-pre-wrap">{said}</p>}
      {proposed && (
        <div role="status" className="flex flex-col gap-1 text-xs">
          {proposed.note && <span>{proposed.note}</span>}
          {proposed.policies?.map((p) => <span key={p.policyId}>{t("reviewvoice.storedAsPendingV", { scope: p.scope, version: p.version })}</span>)}
          {proposed.blocked?.map((b) => <span key={`${b.scope} ${b.ruleId}`}>{t("reviewvoice.notStored", { scope: b.scope, ruleId: b.ruleId })}{" "}{b.blockedBecause ?? t("reviewvoice.reviewVoiceGaveNoReason")}</span>)}
        </div>
      )}
      {(view?.absent ?? view?.noStore) && <p className="m-0 text-xs [overflow-wrap:anywhere]">{view?.absent ?? view?.noStore}</p>}
      {view?.bundle && (
        <p className="m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">{t("reviewvoice.reviewVoiceAt", { version: view.bundle.version, path: view.bundle.path })}{view.store && t("reviewvoice.store", { store: view.store })}
        </p>
      )}
      {view?.status && (
        view.status.exit === 0 && !view.status.problem
          ? <pre className="m-0 overflow-x-auto font-mono text-xs">{view.status.stdout}</pre>
          : <p className="m-0 text-xs text-destructive">{voiceEnding(view.status)}</p>
      )}
      {view?.policies && !shown && <p className="m-0 text-xs text-destructive">{voiceEnding(view.policies)}</p>}
      {shown && rows.length === 0 && <p className="m-0 text-xs text-muted-foreground">{t("reviewvoice.reviewVoiceHasStoredNo")}</p>}
      {rows.map((p) => {
        const pending = !p.active && p.approvedAt === null;
        return (
          <div key={p.policyId} data-testid="voice-policy" className="flex flex-col gap-1 border-t py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs whitespace-pre-wrap">{scopeOf(p)}</span>
              <span>v{p.version}</span>
              <span className="text-xs text-muted-foreground">{p.active ? t("reviewvoice.active") : pending ? t("reviewvoice.pending") : t("reviewvoice.approvedEarlierNotActive")}</span>
              {pending && (alike(p)
                ? <span className="text-xs text-muted-foreground">{t("reviewvoice.anotherRowReadsTheSame", { policyId: p.policyId })}</span>
                : (
                  <BusyButton variant="ghost" busy={busy !== null} busyReason={busy ?? ""} label={t("reviewvoice.approveV", { p: scopeOf(p), version: p.version })}
                    onClick={() => void policy(t("reviewvoice.approving"), { kind: "approve", policyId: p.policyId })}>{t("reviewvoice.approve")}</BusyButton>
                ))}
            </div>
            {!p.provenance && <span className="text-xs text-muted-foreground">{t("reviewvoice.reviewVoiceRecordedNoRules")}</span>}
            {p.provenance?.map((r, i) => (
              <div key={i} className="text-xs text-muted-foreground">
                <span className="whitespace-pre-wrap text-foreground">{r.rule}</span>
                {` ${t("reviewvoice.fromYouAgainstConfidenceEvents", { ownerSignals: r.evidence?.ownerSignals ?? "?", contradictingSignals: r.evidence?.contradictingSignals ?? "?", confidence: r.confidence ?? "?", eventIds: r.evidence?.eventIds?.join(", ") ?? "?" })}`}
                {r.blockedBecause && `. ${r.blockedBecause}`}
              </div>
            ))}
            {p.contentYaml && (
              <>
                {/* The sentence above names a severity and an exception that `matchingSuppression`
                    in review-voice 1.30.0 does not look at, so the rule itself is drawn too. */}
                <span className="text-xs text-muted-foreground">{t("reviewvoice.whatReviewVoiceAppliesA")}</span>
                <pre className="m-0 max-h-40 overflow-auto rounded border bg-muted px-2 py-1 font-mono text-xs">{p.contentYaml}</pre>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
