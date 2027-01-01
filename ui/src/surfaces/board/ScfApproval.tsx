/**
 * One of SCF's approvals (spec 042 US4): what SCF says a person must be shown, and the answers
 * SCF offers. All of it is SCF's text, drawn as text.
 *
 * A press sends one request, and nothing here repeats one or reads again by itself. The digest
 * handed back is of the read on screen, so the host sends nothing for a gate that has changed.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";

const NOTE = "text-xs text-muted-foreground";
const TEXT = "whitespace-pre-wrap break-words";

/** The parts with a heading of their own, in SCF's order. The rest is in the raw disclosure. */
const PARTS = [
  "requirements",
  "diff",
  "verification",
  "traceability",
  "knowledge_refs",
  "confidence",
  "risk_flags",
  "precedents",
] as const;

/** Any value SCF sent, whole: a list as a list, an object as its names and values. */
function Said({ value }: { value: unknown }) {
  if (Array.isArray(value)) {
    return (
      <ul className="flex min-w-0 flex-col gap-1">
        {value.map((one, i) => <li key={i} className="min-w-0"><Said value={one} /></li>)}
      </ul>
    );
  }
  if (value !== null && typeof value === "object") {
    return (
      <dl className="flex min-w-0 flex-wrap gap-x-3">
        {Object.entries(value).filter(([, one]) => one !== null).map(([name, one]) => (
          <div key={name} className="flex min-w-0 gap-1">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="min-w-0"><Said value={one} /></dd>
          </div>
        ))}
      </dl>
    );
  }
  return <span className={TEXT}>{String(value)}</span>;
}

/** SCF's votes, each with SCF's word on whether it counted, and "does not say" where it has none. */
function Votes({ read }: { read: api.ScfApproval }) {
  const counted = (vote: Record<string, unknown>) =>
    vote.counted === true ? t("scf.votes.counted") : vote.counted === false ? t("scf.votes.notCounted") : t("scf.votes.unsaid");
  return (
    <section className="flex min-w-0 flex-col gap-1" data-testid="scf-votes">
      <h4 className="text-xs font-medium text-muted-foreground">{t("scf.votes")}</h4>
      {read.votes_unread !== null ? (
        <p className={TEXT}>{t("scf.votes.unread", { why: read.votes_unread })}</p>
      ) : read.votes.length === 0 ? (
        <p>{t("scf.votes.none")}</p>
      ) : (
        <ul className="flex min-w-0 flex-col gap-1">
          {read.votes.map((vote, i) => (
            <li key={i} className={TEXT}>
              {t("scf.votes.row", {
                decision: String(vote.decision ?? "?"),
                who: String(vote.approver_user_id ?? "?"),
                at: String(vote.created_at ?? "?"),
              })}{" "}
              {counted(vote)}
              {typeof vote.note === "string" && <span className="block text-muted-foreground">{vote.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function empty(value: unknown): boolean {
  return value === null || value === undefined || (Array.isArray(value) && value.length === 0);
}

export function ScfApproval({ id }: { id: string }) {
  const [read, setRead] = useState<api.ScfApproval | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState<api.ScfSent | null>(null);
  const [sending, setSending] = useState<api.ScfAction | null>(null);
  /** State is a render late, and a second click can come before it. */
  const busy = useRef(false);
  const asked = useRef(0);
  const here = useRef(true);

  async function open() {
    const mine = ++asked.current;
    setRead(null);
    setSent(null);
    setProblem(null);
    try {
      const answer = await api.scfApproval(id);
      if (asked.current === mine) setRead(answer);
    } catch (e) {
      if (asked.current === mine) setProblem(describeError(e));
    }
  }

  useEffect(() => {
    here.current = true;
    void open();
    return () => { asked.current += 1; here.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one read for one opening
  }, [id]);

  async function press(action: api.ScfAction) {
    if (!read || sent || busy.current) return;
    busy.current = true;
    setSending(action);
    try {
      const answer = await api.scfDecide(id, action, note.trim() || null, read.digest);
      setSent(answer);
      tell(answer.words);
    } catch (e) {
      // Quoted and no more: a call that failed here does not say whether the host sent it.
      setRead(null);
      setProblem(describeError(e));
      tell(describeError(e));
    } finally {
      busy.current = false;
      setSending(null);
    }
  }

  /** What came of a press reaches the person who closed this before SCF answered. */
  function tell(words: string) {
    if (!here.current) useWorkspace.getState().pushNotice(t("scf.approval.closed", { id, words }));
  }

  const context = read?.context ?? {};
  const line = (name: string) => (typeof context[name] === "string" ? (context[name] as string) : null);
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-lg border p-3 text-sm select-text" data-testid="scf-approval">
      {!read && !problem && <p className={NOTE}>{t("scf.approval.reading")}</p>}
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
      {read && (
        <>
          <p className={NOTE}>
            {t("scf.approval.from", {
              gate: String(read.approval.gate_type),
              status: String(read.approval.status),
              server: read.server,
              at: read.read_at,
            })}
          </p>
          {line("goal") && <p className={`${TEXT} font-medium`}>{line("goal")}</p>}
          {line("details_missing") && (
            <p data-testid="scf-details-missing" className={TEXT}>
              {t("scf.approval.missing", { why: line("details_missing")! })}
            </p>
          )}
          {line("run_held") && (
            <p className={TEXT}>{t("scf.approval.runHeld", { why: line("run_held")! })}</p>
          )}
          {PARTS.filter((part) => !empty(context[part])).map((part) => (
            <section key={part} className="flex min-w-0 flex-col gap-1" data-part={part}>
              <h4 className="text-xs font-medium text-muted-foreground">{t(`scf.part.${part}`)}</h4>
              <Said value={context[part]} />
            </section>
          ))}
          <Votes read={read} />
          <details>
            <summary className={`cursor-pointer ${NOTE}`}>{t("scf.raw")}</summary>
            <pre className="overflow-x-auto text-xs">
              {JSON.stringify({ approval: read.approval, context: read.context, votes: read.votes }, null, 2)}
            </pre>
          </details>
          {read.cannot_decide && (
            <p className={TEXT}>{t("scf.approval.cannot", { why: read.cannot_decide })}</p>
          )}
          {read.decider_unsaid && <p className={TEXT}>{t("scf.approval.unsaid")}</p>}
          {!read.held && <p>{t("scf.approval.needsToken")}</p>}
          {read.actions.length > 0 && !sent && (
            <>
              <p className={NOTE}>{t("scf.approval.whose")}</p>
              {!line("revision") && <p className={NOTE}>{t("scf.approval.unpinned")}</p>}
              <label className={`flex flex-col gap-1 ${NOTE}`}>
                {t("scf.approval.note")}
                <textarea
                  className="w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  rows={2}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                {read.actions.map((action) => (
                  <Button key={action} size="sm" variant="outline" disabled={sending !== null} onClick={() => void press(action)}>
                    {sending === action ? t("scf.approval.sending") : t(`scf.action.${action}`)}
                  </Button>
                ))}
              </div>
            </>
          )}
        </>
      )}
      {sent && <p role="status" data-state={sent.state} data-testid="scf-sent" className={TEXT}>{sent.words}</p>}
      {(sent || problem) && (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => void open()}>
          {t("scf.approval.again")}
        </Button>
      )}
    </div>
  );
}

/**
 * The deciding token's one field. What is pasted is read from the form once and the field is
 * emptied, so it is in no React state, and the host answers only that it holds one.
 */
export function ScfDeciding({ onChange }: { onChange: () => void }) {
  const [held, setHeld] = useState<api.ScfDeciding | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.scfDecidingHeld().then(
      (answer) => { if (live) setHeld(answer); },
      (e) => { if (live) setProblem(describeError(e)); },
    );
    return () => { live = false; };
  }, []);

  async function tell(asked: Promise<api.ScfDeciding>) {
    setProblem(null);
    try {
      setHeld(await asked);
      onChange();
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="scf-deciding">
      {held?.held ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {t("scf.deciding.held", { server: held.server })}
          <Button size="sm" variant="ghost" onClick={() => void tell(api.scfDecidingForget())}>
            {t("scf.deciding.forget")}
          </Button>
        </div>
      ) : held ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const token = String(new FormData(form).get("deciding") ?? "");
            form.reset();
            if (token.trim()) void tell(api.scfDecidingHold(token, held.digest));
          }}
        >
          <label className={`flex flex-col gap-1 ${NOTE}`}>
            {t("scf.deciding.label", { server: held.server })}
            <Input type="password" name="deciding" autoComplete="off" spellCheck={false} />
          </label>
          <Button type="submit" size="sm" variant="outline">{t("scf.deciding.hold")}</Button>
        </form>
      ) : null}
      <p className={NOTE}>{t("scf.deciding.why")}</p>
      {problem && <p role="alert" className="text-sm text-destructive select-text">{problem}</p>}
    </div>
  );
}
