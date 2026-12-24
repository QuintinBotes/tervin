/**
 * What Tervin knows about a project: the notes an agent proposed, the ones a person
 * approved, and the box to add one (spec 014).
 *
 * **Presentational**, as `Diagnostics.tsx` is: `useKnowledge()` in `surfaces/diagnostics`
 * owns the words and the presses, and the only state here is what is being typed.
 */

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { CapabilityLevel, KnowledgeStatus, MemoryNote } from "@/lib/api";
import { t } from "@/lib/strings";
import { dayLabel, formatClock } from "@/lib/time";
import type { useKnowledge } from "@/surfaces/diagnostics/useKnowledge";
import type { useTextSearch } from "@/surfaces/diagnostics/useTextSearch";

type Knowledge = ReturnType<typeof useKnowledge>;

const SENTENCE = "m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]";

/** Who wrote it, in words that never lend an outside name more than it has. */
function Author({ note }: { note: MemoryNote }) {
  return (
    <p className={SENTENCE} data-testid="note-author">
      {note.author_kind === "human"
        ? t("diagnostics.knowledge.byYou")
        : t("diagnostics.knowledge.byProgram", { name: note.author_name })}
      {" · "}{dayLabel(note.created_at)} {formatClock(note.created_at)}
    </p>
  );
}

function Note({ note, refuseWord, onRefuse, children }: {
  note: MemoryNote;
  refuseWord: string;
  onRefuse: (reason: string) => Promise<boolean>;
  children?: ReactNode;
}) {
  /** The reason being typed; null until Refuse is pressed. */
  const [reason, setReason] = useState<string | null>(null);
  return (
    <li className="flex min-w-0 flex-col gap-2 border-t py-3 first:border-t-0" data-testid="memory-note">
      {/* Whole, and as it is stored: this is what the agents will read. */}
      <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]" data-testid="note-text">{note.text}</p>
      <Author note={note} />
      {reason === null ? (
        <div className="flex flex-wrap gap-2">
          {children}
          <Button variant="outline" size="sm" onClick={() => setReason("")}>{refuseWord}</Button>
        </div>
      ) : (
        <form className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void onRefuse(reason).then((done) => { if (done) setReason(null); });
          }}>
          <Input autoFocus aria-label={t("diagnostics.knowledge.why")} placeholder={t("diagnostics.knowledge.why")}
            value={reason} onChange={(event) => setReason(event.target.value)} className="max-w-[420px] flex-1" />
          <Button type="submit" variant="outline" size="sm">{refuseWord}</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setReason(null)}>{t("diagnostics.knowledge.keep")}</Button>
        </form>
      )}
    </li>
  );
}

/** Promote an approved note to a skill, under a folder name the person types. */
function Promote({ onPromote }: { onPromote: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState<string | null>(null);
  if (name === null) {
    return <Button variant="outline" size="sm" onClick={() => setName("")}>{t("diagnostics.knowledge.promote")}</Button>;
  }
  return (
    <form className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void onPromote(name).then((done) => { if (done) setName(null); });
      }}>
      <Input autoFocus aria-label={t("diagnostics.knowledge.skillName")} placeholder={t("diagnostics.knowledge.skillName")}
        value={name} onChange={(event) => setName(event.target.value)} className="max-w-[240px] flex-1 font-mono" />
      <Button type="submit" variant="outline" size="sm">{t("diagnostics.knowledge.promote")}</Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setName(null)}>{t("diagnostics.knowledge.keep")}</Button>
    </form>
  );
}

function List({ title, count, testId, children }: { title: string; count: number; testId: string; children: ReactNode }) {
  return (
    <section aria-label={title} data-testid={testId} className="flex min-w-0 flex-col">
      <h3 className="m-0 flex gap-2 text-xs font-medium text-muted-foreground">
        {title}<span className="tabular-nums" data-testid="note-count">{count}</span>
      </h3>
      <ul className="m-0 list-none p-0">{children}</ul>
    </section>
  );
}

export function KnowledgeCard({ knowledge }: { knowledge: Knowledge }) {
  const [draft, setDraft] = useState("");
  const { proposed, approved, refused } = knowledge;
  return (
    <section data-testid="diagnostics-knowledge" aria-label={t("diagnostics.knowledge")}
      className="flex min-w-0 flex-none flex-col gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-sm font-semibold">{t("diagnostics.knowledge")}</h2>
        <p className={SENTENCE}>{knowledge.sentence}</p>
      </div>
      {knowledge.said && <p role="status" className="m-0 text-xs" data-testid="knowledge-said">{knowledge.said}</p>}

      {proposed.length > 0 && (
        <List title={t("diagnostics.knowledge.proposed")} count={proposed.length} testId="notes-proposed">
          {proposed.map((note) => (
            <Note key={note.id} note={note} refuseWord={t("diagnostics.knowledge.refuse")}
              onRefuse={(reason) => knowledge.refuse(note.id, reason)}>
              <Button variant="outline" size="sm" onClick={() => void knowledge.approve(note.id)}>
                {t("diagnostics.knowledge.approve")}
              </Button>
            </Note>
          ))}
        </List>
      )}

      {approved.length > 0 && (
        <List title={t("diagnostics.knowledge.approved")} count={approved.length} testId="notes-approved">
          {approved.map((note) => (
            <Note key={note.id} note={note} refuseWord={t("diagnostics.knowledge.takeBack")}
              onRefuse={(reason) => knowledge.refuse(note.id, reason)}>
              <Promote onPromote={(name) => knowledge.promote(note.id, name)} />
            </Note>
          ))}
        </List>
      )}

      {refused.length > 0 && (
        <details data-testid="notes-refused">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            {t("diagnostics.knowledge.refused", { n: refused.length })}
          </summary>
          <ul className="m-0 list-none p-0">
            {refused.map((note) => (
              <li key={note.id} className="flex min-w-0 flex-col gap-1 border-t py-3 first:border-t-0">
                <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{note.text}</p>
                <Author note={note} />
                <p className={SENTENCE}>{t("diagnostics.knowledge.reason", { reason: note.reason ?? "" })}</p>
              </li>
            ))}
          </ul>
        </details>
      )}

      {knowledge.ready && (
        <form className="flex flex-col items-start gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void knowledge.add(draft).then((done) => { if (done) setDraft(""); });
          }}>
          <textarea aria-label={t("diagnostics.knowledge.draft")} placeholder={t("diagnostics.knowledge.draft")}
            value={draft} rows={2} onChange={(event) => setDraft(event.target.value)}
            className="w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50" />
          <Button type="submit" variant="outline" size="sm">{t("diagnostics.knowledge.add")}</Button>
        </form>
      )}
    </section>
  );
}

type TextSearch = ReturnType<typeof useTextSearch>;

/** The open project's text search: its switch, what the last run read, and a query. */
/** A capability's sentence, where it has one. */
function said(level: CapabilityLevel): string | null {
  return level.level === "partial" ? level.note : level.level === "unsupported" ? level.reason : null;
}

/** Which embedder this project's text goes to, and what it last said. */
function EmbedderLine({ status }: { status: KnowledgeStatus }) {
  const { embedder, answered, embeddings } = status;
  const parts: string[] = [];
  if (embedder && embeddings.level === "supported" && answered) {
    parts.push(t("diagnostics.search.embedder.answered", {
      model: answered.model, host: answered.host, when: `${dayLabel(answered.at)} ${formatClock(answered.at)}`,
    }));
  } else if (embedder) {
    parts.push(t("diagnostics.search.embedder.chosen", { model: embedder.model, host: status.embedder_origin ?? embedder.url }));
  }
  if (embedder) {
    parts.push(embedder.remote
      ? t("diagnostics.search.embedder.remote", { folders: embedder.folders.join(", ") })
      : t("diagnostics.search.embedder.local"));
  }
  const why = said(embeddings);
  if (why) parts.push(why);
  return <p className={SENTENCE} data-testid="search-embedder">{parts.join(" ")}</p>;
}

/** The host an address names, for a person to read; the typed text where it is not one. */
function hostOf(address: string): string {
  try {
    return new URL(address).host;
  } catch {
    return address;
  }
}

/** Lists what a remote embedder would be sent, and saves the choice only on its confirm. */
function ConsentSheet({ host, folders, onCancel, onSend }: {
  host: string; folders: string[]; onCancel: () => void; onSend: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent aria-modal="true" showCloseButton={false} className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("diagnostics.search.consent.title", { host })}</DialogTitle>
          <DialogDescription>{t("diagnostics.search.consent.body", { host })}</DialogDescription>
        </DialogHeader>
        {folders.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-1 p-0 font-mono text-xs">
            {folders.map((folder) => (
              <li key={folder} className="[overflow-wrap:anywhere]">
                {folder === "." ? t("diagnostics.search.consent.root") : folder}
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-muted-foreground">{t("diagnostics.search.consent.none")}</p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel}>{t("diagnostics.search.consent.cancel")}</Button>
          <Button disabled={folders.length === 0} onClick={onSend}>{t("diagnostics.search.consent.send")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Where a person chooses the project's embedder: on this machine at once, remote behind the sheet. */
function EmbedderChoice({ search, status }: { search: TextSearch; status: KnowledgeStatus }) {
  const [url, setUrl] = useState("");
  const [model, setModel] = useState("");
  const [key, setKey] = useState("");
  const [asking, setAsking] = useState(false);
  const chosen = (remote: boolean) => ({
    url, model, key_var: key === "" ? null : key, remote, folders: remote ? status.folders : [],
  });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input aria-label={t("diagnostics.search.embedder.address")} placeholder="http://127.0.0.1:1234/v1"
        value={url} onChange={(event) => setUrl(event.target.value)} className="max-w-[260px] flex-1" />
      <Input aria-label={t("diagnostics.search.embedder.model")} placeholder={t("diagnostics.search.embedder.model")}
        value={model} onChange={(event) => setModel(event.target.value)} className="max-w-[180px] flex-1" />
      <Input aria-label={t("diagnostics.search.embedder.key")} placeholder={t("diagnostics.search.embedder.key")}
        value={key} onChange={(event) => setKey(event.target.value)} className="max-w-[180px] flex-1" />
      <Button variant="outline" size="sm" onClick={() => void search.chooseEmbedder(chosen(false))}>
        {t("diagnostics.search.embedder.useLocal")}
      </Button>
      <Button variant="outline" size="sm" onClick={() => setAsking(true)}>
        {t("diagnostics.search.embedder.useRemote")}
      </Button>
      {status.embedder && (
        <Button variant="ghost" size="sm" onClick={() => void search.chooseEmbedder(null)}>
          {t("diagnostics.search.embedder.stop")}
        </Button>
      )}
      {asking && (
        <ConsentSheet host={hostOf(url)} folders={status.folders} onCancel={() => setAsking(false)}
          onSend={() => { setAsking(false); void search.chooseEmbedder(chosen(true)); }} />
      )}
    </div>
  );
}

export function TextSearchCard({ search }: { search: TextSearch }) {
  const [query, setQuery] = useState("");
  const { status, found } = search;
  const indexed = status?.indexed ?? null;
  return (
    <section data-testid="diagnostics-search" aria-label={t("diagnostics.search")}
      className="flex min-w-0 flex-none flex-col gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-sm font-semibold">{t("diagnostics.search")}</h2>
        <p className={SENTENCE}>{t("diagnostics.search.line")}</p>
      </div>
      {status === null ? (
        <p className={SENTENCE}>{search.problem === null ? t("diagnostics.search.reading") : t("diagnostics.search.unread", { detail: search.problem })}</p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-xs">
            <Switch checked={status.on} onCheckedChange={(on) => void search.switchTo(on)}
              aria-label={t("diagnostics.search.switch", { project: status.project })} />
            <span className="[overflow-wrap:anywhere]">{t("diagnostics.search.switch", { project: status.project })}</span>
            <span data-testid="search-switch-word" className="font-medium">
              {status.on ? t("diagnostics.search.on") : t("diagnostics.search.off")}
            </span>
          </label>
          {status.on && (
            <>
              <p className={SENTENCE} data-testid="search-indexed">
                {search.running ? t("diagnostics.search.running")
                  : indexed === null ? t("diagnostics.search.never")
                    : t("diagnostics.search.indexed", {
                      files: indexed.files, chunks: indexed.chunks, skipped: indexed.skipped,
                      when: `${dayLabel(indexed.at)} ${formatClock(indexed.at)}`,
                    })}
              </p>
              {indexed?.truncated && <p className={SENTENCE} data-testid="search-truncated">{t("diagnostics.search.truncated")}</p>}
              {status.problem && <p className={SENTENCE}>{t("diagnostics.search.unread", { detail: status.problem })}</p>}
              <label className="flex items-center gap-2 text-xs">
                <Switch checked={status.transcripts} onCheckedChange={(on) => void search.transcriptsTo(on)}
                  aria-label={t("diagnostics.search.transcripts", { project: status.project })} />
                <span className="[overflow-wrap:anywhere]">{t("diagnostics.search.transcripts", { project: status.project })}</span>
              </label>
              <p className={SENTENCE}>{t("diagnostics.search.transcripts.hint")}</p>
              <EmbedderLine status={status} />
              <EmbedderChoice search={search} status={status} />
              <div>
                <Button variant="outline" size="sm" disabled={search.running} onClick={() => void search.reindex()}>
                  {t("diagnostics.search.reindex")}
                </Button>
              </div>
              <form className="flex flex-wrap items-center gap-2"
                onSubmit={(event) => { event.preventDefault(); void search.search(query); }}>
                <Input aria-label={t("diagnostics.search.query")} placeholder={t("diagnostics.search.query")}
                  value={query} onChange={(event) => setQuery(event.target.value)} className="max-w-[420px] flex-1" />
                <Button type="submit" variant="outline" size="sm">{t("diagnostics.search.find")}</Button>
              </form>
              {found !== null && (
                <p className={SENTENCE} data-testid="search-mode">
                  {found.mode === "fused" ? t("diagnostics.search.mode.fused")
                    : found.reason ? t("diagnostics.search.mode.ftsWhy", { reason: found.reason })
                      : t("diagnostics.search.mode.fts")}
                </p>
              )}
              {found !== null && (found.passages.length === 0 ? <p className={SENTENCE}>{t("diagnostics.search.none")}</p> : (
                <ul className="m-0 list-none p-0" data-testid="search-results">
                  {found.passages.map((passage) => (
                    <li key={`${passage.path}:${passage.start_line}`} className="flex min-w-0 flex-col gap-1 border-t py-2 first:border-t-0">
                      <p className="m-0 font-mono text-xs [overflow-wrap:anywhere]">
                        {t("diagnostics.search.lines", { path: passage.path, start: passage.start_line, end: passage.end_line })}
                      </p>
                      <pre className="m-0 max-h-32 overflow-auto whitespace-pre-wrap text-xs [overflow-wrap:anywhere]">{passage.text}</pre>
                    </li>
                  ))}
                </ul>
              ))}
            </>
          )}
        </>
      )}
      {search.said && <p role="status" className="m-0 text-xs" data-testid="search-said">{search.said}</p>}
    </section>
  );
}
