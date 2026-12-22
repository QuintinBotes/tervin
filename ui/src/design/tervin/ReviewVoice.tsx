/**
 * Review Voice in Review (spec 020 US1): the sheet that shows what one review sends, the
 * review while it runs, and its findings as review-voice printed them.
 */

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { useReviewVoice } from "../../surfaces/review/useReviewVoice";

type Voice = ReturnType<typeof useReviewVoice>;

const PRE = "m-0 max-h-64 overflow-auto rounded border bg-muted px-2 py-1 font-mono text-xs whitespace-pre";

export function ReviewVoiceSection({ voice }: { voice: Voice }) {
  if (!voice.offered) return null;
  const { sheet, running, done } = voice;
  return (
    <section aria-label="Review Voice" data-testid="review-voice"
      className="flex max-h-[60vh] flex-none flex-col gap-1.5 overflow-auto border-b px-3 py-2 text-xs select-text">
      <h2 className="m-0 text-xs font-medium text-muted-foreground">Review Voice</h2>
      {!sheet && !running && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2">
            Against
            <Input className="h-7 w-40 font-mono text-xs" value={voice.base} disabled={voice.open.busy}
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
            ? <Button variant="outline" size="sm" onClick={running.stop}>Stop</Button>
            : <span className="text-muted-foreground">Stopping…</span>}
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
      <Paths label="Files in the diff" paths={sheet.reviewed} />
      {sheet.leftOut.length > 0 && <Paths label="Changed, and left out of the diff by review-voice" paths={sheet.leftOut} />}
      <pre data-testid="review-voice-diff" className={PRE}>{sheet.diff}</pre>
      {sheet.conventions.map((doc) => (
        <details key={doc.path}>
          <summary className="cursor-pointer">
            {doc.path}, sent as this repository&apos;s conventions{doc.truncated && ", cut by review-voice as shown"}
          </summary>
          <pre className={PRE}>{doc.content}</pre>
        </details>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={sheet.onRun}>Run</Button>
        <Button variant="ghost" size="sm" onClick={sheet.onCancel}>Cancel</Button>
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

function Done({ done }: { done: NonNullable<Voice["done"]> }) {
  return (
    <div data-testid="review-voice-done" className="flex flex-col gap-1.5">
      <span className="font-medium">{done.title}</span>
      {done.lines.map((line) => <p key={line} className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line}</p>)}
      {done.findings.map((f) => (
        <div key={f.id} data-testid="review-voice-finding" className="flex flex-col gap-1 border-t pt-1.5">
          <div className="flex flex-wrap items-baseline gap-2">
            <span>{f.tier}</span>
            <span className="font-mono text-muted-foreground [overflow-wrap:anywhere]">{f.where}</span>
          </div>
          <p className="m-0 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{f.text}</p>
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
      {done.run && <p className="m-0 text-muted-foreground">{done.run}</p>}
    </div>
  );
}
