/**
 * Review Voice in Review (spec 020 US1): the sheet that shows what one review sends, the
 * review while it runs, and its findings as review-voice printed them.
 */

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { VoiceAction } from "../../lib/api";
import { RowMenu } from "./RowMenu";
import type { useReviewVoice } from "../../surfaces/review/useReviewVoice";
import { t } from "@/lib/strings";

type Voice = ReturnType<typeof useReviewVoice>;

const PRE = "m-0 max-h-64 overflow-auto rounded border bg-muted px-2 py-1 font-mono text-xs whitespace-pre";

export function ReviewVoiceSection({ voice }: { voice: Voice }) {
  if (!voice.offered) return null;
  const { sheet, running, done } = voice;
  return (
    <section aria-label={t("reviewVoice.reviewVoice")} data-testid="review-voice"
      className="flex max-h-[60vh] flex-none flex-col gap-1.5 overflow-auto border-b px-3 py-2 text-xs select-text">
      <h2 className="m-0 text-xs font-medium text-muted-foreground">{t("reviewVoice.reviewVoice")}</h2>
      {!sheet && !running && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2">{t("reviewVoice.against")}<Input className="h-7 w-40 font-mono text-xs" value={voice.base} disabled={voice.open.busy}
              onChange={(event) => voice.onBase(event.target.value)} />
          </label>
          <Button variant="outline" size="sm" disabled={voice.open.busy} onClick={voice.open.onPress}>{voice.open.label}</Button>
        </div>
      )}
      {voice.problem && <p role="alert" className="m-0 text-destructive [overflow-wrap:anywhere]">{voice.problem}</p>}
      {sheet && <Sheet sheet={sheet} />}
      {running && (
        <div className="flex flex-wrap items-center gap-2">
          <span role="status">{running.line}</span>
          {running.stop
            ? <Button variant="outline" size="sm" onClick={running.stop}>{t("reviewVoice.stop")}</Button>
            : <span className="text-muted-foreground">{t("reviewVoice.stopping")}</span>}
        </div>
      )}
      {done && <Done done={done} />}
    </section>
  );
}

function Sheet({ sheet }: { sheet: NonNullable<Voice["sheet"]> }) {
  return (
    <div role="group" aria-label={sheet.title} data-testid="review-voice-sheet" className="flex flex-col gap-1.5 rounded-lg border px-3 py-2">
      <span className="text-sm font-medium">{sheet.title}</span>
      <p className="m-0 text-sm [overflow-wrap:anywhere]">{sheet.sentence}</p>
      {sheet.more.map((line) => <p key={line} className="m-0 text-muted-foreground [overflow-wrap:anywhere]">{line}</p>)}
      <code className="font-mono [overflow-wrap:anywhere]">{sheet.command}</code>
      <Paths label={t("reviewVoice.filesInTheDiff")} paths={sheet.reviewed} />
      {sheet.leftOut.length > 0 && <Paths label={t("reviewVoice.changedAndLeftOutOf")} paths={sheet.leftOut} />}
      {sheet.unread.map((line) => <p key={line} className="m-0 text-destructive [overflow-wrap:anywhere]">{line}</p>)}
      <pre data-testid="review-voice-diff" className={PRE}>{sheet.diff}</pre>
      {sheet.conventions.map((doc) => (
        <details key={doc.path}>
          <summary className="cursor-pointer">{t("reviewVoice.sentAsThisRepositorysConventions", { path: doc.path })}{doc.truncated && t("reviewVoice.cutByReviewVoiceAs")}
          </summary>
          <pre className={PRE}>{doc.content}</pre>
        </details>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={sheet.onRun}>{t("reviewVoice.run")}</Button>
        <Button variant="ghost" size="sm" onClick={sheet.onCancel}>{t("reviewVoice.cancel")}</Button>
      </div>
    </div>
  );
}

function Paths({ label, paths }: { label: string; paths: string[] }) {
  return (
    <div>
      <span className="text-muted-foreground">{label}</span>
      <ul aria-label={label} className="m-0 pl-4 font-mono">
        {paths.map((path) => <li key={path} className="[overflow-wrap:anywhere]">{path}</li>)}
      </ul>
    </div>
  );
}

/** The presses that take words, and what their box asks for. */
const WORDS: Partial<Record<VoiceAction, { verb: string; label: string }>> = {
  dismiss: { get verb() { return t("reviewVoice.dismiss"); }, get label() { return t("reviewVoice.whyItIsNotA"); } },
  never_flag: { get verb() { return t("reviewVoice.neverFlag"); }, get label() { return t("reviewVoice.whyItShouldNotBe"); } },
  rewrite: { get verb() { return t("reviewVoice.rewrite"); }, get label() { return t("reviewVoice.theWordsToUseInstead"); } },
};

/** What a person may tell review-voice about one finding. */
function Say({ busy, say }: { busy: boolean; say: (action: VoiceAction, words: string) => void }) {
  const [asked, setAsked] = useState<VoiceAction | null>(null);
  const [words, setWords] = useState("");
  const box = asked && WORDS[asked];
  const open = (action: VoiceAction) => { setAsked(action); setWords(""); };
  if (asked && box) {
    const empty = asked === "rewrite" && !words.trim();
    return (
      <form className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => { event.preventDefault(); if (!empty && !busy) { say(asked, words); setAsked(null); } }}>
        <Input autoFocus aria-label={box.label} placeholder={box.label} className="h-7 min-w-0 flex-1 text-xs"
          value={words} onChange={(event) => setWords(event.target.value)} />
        <Button type="submit" size="sm" disabled={empty || busy}>{box.verb}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setAsked(null)}>{t("reviewVoice.cancel")}</Button>
        {empty && <span className="text-muted-foreground">{t("reviewVoice.aRewriteNeedsItsWords")}</span>}
      </form>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" disabled={busy} onClick={() => say("keep", "")}>{t("reviewVoice.keep")}</Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => open("dismiss")}>{t("reviewVoice.dismiss")}</Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => open("rewrite")}>{t("reviewVoice.rewrite")}</Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => open("never_flag")}>{t("reviewVoice.neverFlag")}</Button>
      <RowMenu items={[
        { label: t("reviewVoice.raiseSeverity"), disabled: busy, onSelect: () => say("raise_severity", "") },
        { label: t("reviewVoice.lowerSeverity"), disabled: busy, onSelect: () => say("lower_severity", "") },
        { label: t("reviewVoice.onlyInThisRepository"), disabled: busy, onSelect: () => say("repo_specific", "") },
      ]} />
    </div>
  );
}

function Done({ done }: { done: NonNullable<Voice["done"]> }) {
  return (
    <div data-testid="review-voice-done" className="flex flex-col gap-1.5">
      <span className="font-medium">{done.title}</span>
      {done.lines.map((line) => <p key={line} className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line}</p>)}
      {done.findings.map((f) => (
        <div key={f.key} data-testid="review-voice-finding" className="flex flex-col gap-1 border-t pt-1.5">
          <div className="flex flex-wrap items-baseline gap-2">
            <span>{f.tier}</span>
            <span className="font-mono text-muted-foreground [overflow-wrap:anywhere]">{f.where}</span>
          </div>
          <p className="m-0 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{f.text}</p>
          {f.say && <Say busy={f.busy} say={f.say} />}
          {f.said && <p role="status" className="m-0 text-muted-foreground [overflow-wrap:anywhere]">{f.said}</p>}
        </div>
      ))}
      {done.held.map((h) => (
        <div key={h.key} data-testid="review-voice-held" className="flex flex-col gap-0.5 border-t pt-1.5 text-muted-foreground">
          <span className="font-mono [overflow-wrap:anywhere]">{h.where}</span>
          <span className="[overflow-wrap:anywhere]">{h.why}</span>
          {h.text && <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{h.text}</span>}
        </div>
      ))}
      {done.notes.map((note, i) => <p key={i} className="m-0 text-muted-foreground [overflow-wrap:anywhere]">{note}</p>)}
      {done.why && (
        <div>
          <Button variant="outline" size="sm" disabled={done.why.busy} onClick={done.why.onPress}>{t("reviewVoice.whyTheseFindings")}</Button>
        </div>
      )}
      {done.why?.text && <pre data-testid="review-voice-why" className={PRE}>{done.why.text}</pre>}
      {done.run && <p className="m-0 text-muted-foreground">{done.run}</p>}
    </div>
  );
}
