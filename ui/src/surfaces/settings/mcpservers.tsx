/**
 * The MCP servers in `mcp.json`, their sign-ins, and a list to choose one from (#1018).
 *
 * Three presses reach outside: Check asks one server, the sheet's button opens the browser, and
 * Read this registry asks the address the person typed. Choosing from the list fills the form in and
 * the form's Add writes it down; nothing on this page starts a server. No token crosses to here.
 */

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Server } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Literal } from "@/design/tervin/Literal";
import * as api from "../../lib/api";
import { useMasked } from "../../lib/cover";
import { visibleRuns } from "../../lib/layouts";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { ITEM, LIST, LabelledInput, NOTE, TEXTAREA } from "./bodyparts";
import { Group } from "./controls";

const EMPTY: api.McpForm = {
  name: "",
  transport: "stdio",
  command: "",
  args: [],
  env_from: [],
  url: "",
  token_env: "",
};

/** The form as it is typed: a list is one line each, and is split only when it is sent. */
interface Draft extends Omit<api.McpForm, "args" | "env_from"> {
  args: string;
  env_from: string;
}

const drafted = (form: api.McpForm): Draft => ({
  ...form,
  args: form.args.join("\n"),
  env_from: form.env_from.join(" "),
});

const typed = (draft: Draft): api.McpForm => ({
  ...draft,
  args: draft.args.split("\n").filter((line) => line !== ""),
  env_from: draft.env_from.split(/[\s,]+/).filter(Boolean),
});

/** Whether every field would show what it holds and give it back: a hidden character would be added
 *  unread, and an empty argument or one of two lines would come back as another list. */
const shows = (form: api.McpForm) =>
  form.args.every((arg) => arg !== "" && !arg.includes("\n")) &&
  [form.name, form.command, form.url, form.token_env, ...form.args, ...form.env_from]
    .flatMap((text) => visibleRuns(text))
    .every((run) => typeof run === "string");

const REVOKED: Record<api.McpRevoked, Parameters<typeof t>[0]> = {
  yes: "settings.mcp.signedOut.yes",
  not_offered: "settings.mcp.signedOut.notOffered",
  failed: "settings.mcp.signedOut.failed",
  nothing: "settings.mcp.signedOut.nothing",
};

export function McpServersGroup() {
  const [view, setView] = useState<api.McpServersView | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ name: string; sheet: api.McpSheet } | null>(null);
  const [older, setOlder] = useState<api.McpServerRow | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [listed, setListed] = useState(false);
  const busy = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  const load = useCallback(async () => {
    try {
      setView(await api.mcpServers());
    } catch (e) {
      setProblem(describeError(e));
    }
  }, []);
  // Again when a Thread starts or ends: an agent's request is where a sign-in is found to have ended.
  const threads = useWorkspace((s) => Object.values(s.threads).map((th) => `${th.id} ${th.state}`).join());
  useEffect(() => void load(), [load, threads]);

  /** One thing at a time: a second press while one is on its way does nothing. */
  async function press(doing: string, act: () => Promise<string | null>) {
    if (busy.current) return;
    busy.current = true;
    setProblem(null);
    setStatus(doing);
    try {
      setStatus(await act());
    } catch (e) {
      setStatus(null);
      setProblem(describeError(e));
      // What was held may have ended with it, and the rows say so.
      await load();
    } finally {
      busy.current = false;
    }
  }

  const check = (row: api.McpServerRow) =>
    press(t("settings.mcp.checking", { name: row.name }), async () => {
      setSheet(null);
      setOlder(null);
      const found = await api.mcpLook(row.name, row.rev);
      await load();
      if (found.kind === "sign_in") {
        setSheet({ name: row.name, sheet: found });
        return null;
      }
      if (found.older && row.transport !== "sse") setOlder(row);
      const words = found.signed_in ? "settings.mcp.answersSignedIn" : "settings.mcp.answers";
      return t(words, { name: row.name });
    });

  async function signIn(clientId: string) {
    if (!sheet) return;
    setWaiting(true);
    await press(t("settings.mcp.waiting"), async () => {
      const { ticket } = sheet.sheet;
      // A sheet answers one press. What went wrong is said, and Check draws another.
      setSheet(null);
      setView(await api.mcpSignIn(ticket, clientId.trim() || null));
      return t("settings.mcp.signedIn", { name: sheet.name });
    });
    setWaiting(false);
  }

  const signOut = (one: api.McpSignedIn) =>
    press(t("settings.mcp.signingOut"), async () => {
      const revoked = await api.mcpSignOut(one.id);
      await load();
      return t(REVOKED[revoked]);
    });

  const remove = ({ name, rev }: api.McpServerRow) =>
    press(t("settings.mcp.removing", { name }), async () => {
      const revoked = await api.mcpServerRemove(name, rev);
      setSheet(null);
      await load();
      return [t("settings.mcp.removed", { name }), revoked && t(REVOKED[revoked])].filter(Boolean).join(" ");
    });

  const setToOlder = ({ name, rev }: api.McpServerRow) =>
    press(t("settings.mcp.saving"), async () => {
      setView(await api.mcpServerOlder(name, rev));
      setOlder(null);
      return t("settings.mcp.olderSet", { name });
    });

  function choose(filled: api.McpFilled) {
    setProblem(null);
    setStatus(null);
    if (!shows(filled.form)) {
      setProblem(t("settings.mcp.hidden"));
      return;
    }
    setDraft(drafted(filled.form));
    setNotes(filled.notes);
    requestAnimationFrame(() => form.current?.querySelector("input")?.focus());
  }

  function add(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    void press(t("settings.mcp.saving"), async () => {
      setView(await api.mcpServerAdd(typed(draft)));
      setDraft(null);
      return t("settings.mcp.added", { name: draft.name.trim() });
    });
  }

  return (
    <Group label={t("settings.label.mcpFile")} hint={t("settings.mcp.hint")}>
      <div className="flex min-w-0 flex-col gap-3" data-testid="mcp-servers">
        {view?.problem && <p role="alert" className="m-0 text-sm text-destructive select-text">{view.problem}</p>}
        {view && !view.problem && view.servers.length === 0 && (
          <p className={`m-0 ${NOTE}`}>{t("settings.mcp.none", { path: view.path })}</p>
        )}
        {view && view.servers.length > 0 && (
          <div className={LIST}>
            {view.servers.map((row) => (
              <Row key={row.name} row={row}>
                {row.transport !== "stdio" && row.token_env === null && (
                  <Press label={t("settings.mcp.checkFor", { name: row.name })} onClick={() => void check(row)}>
                    {t("settings.mcp.check")}
                  </Press>
                )}
                {row.sign_in && (
                  <Press label={t("settings.mcp.signOutOf", { name: row.name })} onClick={() => void signOut(row.sign_in!)}>
                    {t("settings.mcp.signOut")}
                  </Press>
                )}
                <Press label={t("settings.mcp.removeNamed", { name: row.name })} onClick={() => void remove(row)}>
                  {t("settings.mcp.remove")}
                </Press>
              </Row>
            ))}
          </div>
        )}
        {view && view.left.length > 0 && (
          <>
            <p className={`m-0 ${NOTE}`}>{t("settings.mcp.left")}</p>
            <div className={LIST}>
              {view.left.map((one) => (
                <div key={one.id} className={ITEM}>
                  <span className="min-w-0 flex-1 break-words"><Literal text={one.server} /></span>
                  <Press label={t("settings.mcp.signOutOf", { name: one.server })} onClick={() => void signOut(one)}>
                    {t("settings.mcp.signOut")}
                  </Press>
                </div>
              ))}
            </div>
          </>
        )}
        {status && <p role="status" className="m-0 text-sm select-text">{status}</p>}
        {problem && <p role="alert" className="m-0 text-sm text-destructive select-text">{problem}</p>}
        {waiting && (
          <Button size="sm" variant="outline" className="self-start" onClick={() => void api.mcpSignInCancel()}>
            {t("settings.mcp.cancel")}
          </Button>
        )}
        {older !== null && (
          <div className="flex flex-wrap items-center gap-2">
            <span className={NOTE}>{t("settings.mcp.isOlder", { name: older.name })}</span>
            <Button size="sm" variant="outline" onClick={() => void setToOlder(older)}>
              {t("settings.mcp.setOlder")}
            </Button>
          </div>
        )}
        {sheet && (
          <Sheet
            key={sheet.sheet.ticket}
            name={sheet.name}
            sheet={sheet.sheet}
            onSignIn={(id) => void signIn(id)}
            onClose={() => setSheet(null)}
          />
        )}
        {draft ? (
          <form
            ref={form}
            aria-label={t("settings.mcp.form")}
            className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-3"
            onSubmit={add}
          >
            <Fields draft={draft} onChange={setDraft} />
            {notes.map((note, at) => (
              <p key={at} className={`m-0 ${NOTE}`}><Literal text={note} mono={false} /></p>
            ))}
            <p className={`m-0 ${NOTE}`}>
              {t(draft.transport === "stdio" ? "settings.mcp.willRun" : "settings.mcp.willReach")}
            </p>
            <div className="flex gap-2">
              <Button type="submit" size="sm">{t("settings.mcp.add")}</Button>
              <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>{t("settings.mcp.close")}</Button>
            </div>
          </form>
        ) : (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => choose({ form: EMPTY, notes: [] })}>
              {t("settings.mcp.addOne")}
            </Button>
          </div>
        )}
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          aria-expanded={listed}
          onClick={() => setListed(!listed)}
        >
          {t("settings.mcp.choose")}
        </Button>
        {listed && <Choices onChoose={choose} />}
      </div>
    </Group>
  );
}

function Press({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return <Button size="sm" variant="outline" aria-label={label} onClick={onClick}>{children}</Button>;
}

function Row({ row, children }: { row: api.McpServerRow; children: ReactNode }) {
  const masked = useMasked();
  const signed = row.sign_in;
  return (
    <div data-testid="mcp-server-row" className="flex min-w-0 flex-wrap items-start gap-2 px-3 py-2">
      <Server aria-hidden className="mt-0.5 size-4 flex-none text-muted-foreground" />
      <div className="min-w-0 flex-1 break-words">
        <div className="flex flex-wrap items-center gap-2">
          <Literal text={row.name} mono={false} />
          <Badge variant="outline">{t(`settings.mcp.kind.${row.transport}`)}</Badge>
          {row.disabled && <Badge variant="outline">{t("settings.mcp.off")}</Badge>}
        </div>
        <div className={NOTE}><Literal text={masked(row.at)} /></div>
        {row.token_env !== null && <div className={NOTE}>{t("settings.mcp.tokenFrom", { name: row.token_env })}</div>}
        {signed && (
          <div className={NOTE} data-testid="mcp-signed-in">
            {signed.again
              ? t("settings.mcp.again")
              : t("settings.mcp.signedInAt", { issuer: signed.issuer, time: new Date(signed.at).toLocaleString() })}
          </div>
        )}
        {signed?.unsaved && <div className="text-xs">{t("settings.mcp.unsaved")}</div>}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

/** What pressing the button does, before it is pressed: who, where and what is asked for. */
function Sheet({
  name,
  sheet,
  onSignIn,
  onClose,
}: {
  name: string;
  sheet: api.McpSheet;
  onSignIn: (clientId: string) => void;
  onClose: () => void;
}) {
  const [clientId, setClientId] = useState("");
  const [asked, setAsked] = useState(false);
  const facts: [string, string][] = [
    [t("settings.mcp.sheet.server"), sheet.server],
    [t("settings.mcp.sheet.issuer"), sheet.issuer],
    [t("settings.mcp.sheet.opens"), sheet.opens],
    [t("settings.mcp.sheet.exchanges"), sheet.exchanges],
  ];
  if (sheet.registers !== null) facts.push([t("settings.mcp.sheet.registers"), sheet.registers]);
  const needsId = sheet.registers === null;
  return (
    <section
      aria-label={t("settings.mcp.sheet.title", { name })}
      data-testid="mcp-sign-in-sheet"
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-3"
    >
      <h4 className="m-0 text-sm font-medium">{t("settings.mcp.sheet.title", { name })}</h4>
      <dl className="m-0 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className={NOTE}>{label}</dt>
            <dd className="m-0 min-w-0 break-words"><Literal text={value} /></dd>
          </div>
        ))}
        <dt className={NOTE}>{t("settings.mcp.sheet.scopes")}</dt>
        <dd className="m-0 min-w-0 break-words">
          {sheet.scopes.length === 0
            ? t("settings.mcp.sheet.noScopes")
            : sheet.scopes.map((scope) => <div key={scope}><Literal text={scope} /></div>)}
        </dd>
      </dl>
      <p className={`m-0 ${NOTE}`}>{t("settings.mcp.sheet.kept")}</p>
      <LabelledInput
        mono
        label={t(needsId ? "settings.mcp.sheet.needsId" : "settings.mcp.sheet.ownId")}
        value={clientId}
        onChange={setClientId}
      />
      {asked && needsId && !clientId.trim() && (
        <p role="alert" className="m-0 text-sm text-destructive">{t("settings.mcp.sheet.idFirst")}</p>
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          onClick={() => {
            setAsked(true);
            if (!needsId || clientId.trim()) onSignIn(clientId);
          }}
        >
          {t("settings.mcp.sheet.signIn")}
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>{t("settings.mcp.close")}</Button>
      </div>
    </section>
  );
}

function Fields({ draft, onChange }: { draft: Draft; onChange: (draft: Draft) => void }) {
  const set = (key: keyof Draft) => (value: string) => onChange({ ...draft, [key]: value });
  return (
    <>
      <div className="flex flex-wrap items-end gap-2">
        <LabelledInput label={t("settings.mcp.name")} value={draft.name} onChange={set("name")} />
        <label className={`flex flex-col gap-1 ${NOTE}`}>
          {t("settings.mcp.kind")}
          <select
            className="h-8 rounded-lg border border-border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            value={draft.transport}
            onChange={(e) => set("transport")(e.target.value)}
          >
            {(["stdio", "http", "sse"] as const).map((kind) => (
              <option key={kind} value={kind}>{t(`settings.mcp.kind.${kind}`)}</option>
            ))}
          </select>
        </label>
      </div>
      {draft.transport === "stdio" ? (
        <>
          <LabelledInput mono label={t("settings.mcp.command")} value={draft.command} onChange={set("command")} />
          <label className={`flex flex-col gap-1 ${NOTE}`}>
            {t("settings.mcp.args")}
            <textarea
              className={TEXTAREA}
              rows={3}
              spellCheck={false}
              value={draft.args}
              onChange={(e) => set("args")(e.target.value)}
            />
          </label>
          <LabelledInput mono label={t("settings.mcp.envFrom")} value={draft.env_from} onChange={set("env_from")} />
        </>
      ) : (
        <>
          <LabelledInput mono label={t("settings.mcp.url")} value={draft.url} onChange={set("url")} />
          <LabelledInput mono label={t("settings.mcp.tokenEnv")} value={draft.token_env} onChange={set("token_env")} />
        </>
      )}
    </>
  );
}

/** The list, in three parts that each say where they come from. */
function Choices({ onChoose }: { onChoose: (filled: api.McpFilled) => void }) {
  const [choices, setChoices] = useState<api.McpChoices | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.mcpChoices().then(
      (answer) => { if (live) setChoices(answer); },
      (e) => { if (live) setFailed(describeError(e)); },
    );
    return () => { live = false; };
  }, []);

  async function use(one: api.McpElsewhere) {
    setFailed(null);
    try {
      onChoose(await api.mcpChoiceFound(one.name, one.source));
    } catch (e) {
      setFailed(describeError(e));
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="mcp-choices">
      <p className="m-0 text-sm">{t("settings.mcp.unreviewed")}</p>
      {failed && <p role="alert" className="m-0 text-sm text-destructive select-text">{failed}</p>}
      {choices && (
        <>
          <p className={`m-0 ${NOTE}`}>{t("settings.mcp.from.app")}</p>
          <div className={LIST}>
            {choices.published.map((one) => (
              <Choice key={one.title} title={one.title} onUse={() => onChoose({ form: one.form, notes: [one.note] })}>
                <div className={NOTE}>{t("settings.mcp.publisher", { name: one.publisher })} <Literal text={one.page} /></div>
                <Way form={one.form} />
                <div className={NOTE}>{one.reaches}</div>
              </Choice>
            ))}
          </div>
          <p className={`m-0 ${NOTE}`}>
            {t(choices.elsewhere.length > 0 ? "settings.mcp.from.files" : "settings.mcp.from.noFiles")}
          </p>
          {choices.elsewhere.length > 0 && (
            <div className={LIST}>
              {choices.elsewhere.map((one) => (
                <Choice key={`${one.source} ${one.name}`} title={one.name} onUse={() => void use(one)}>
                  <div className={NOTE}><Literal text={one.source} mono={false} /></div>
                </Choice>
              ))}
            </div>
          )}
        </>
      )}
      <Registry onChoose={onChoose} />
    </div>
  );
}

function Choice({ title, onUse, children }: { title: string; onUse: () => void; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-2 px-3 py-2" data-testid="mcp-choice">
      <div className="min-w-0 flex-1 break-words">
        <Literal text={title} mono={false} />
        {children}
      </div>
      <Press label={t("settings.mcp.useNamed", { name: title })} onClick={onUse}>{t("settings.mcp.use")}</Press>
    </div>
  );
}

/** The exact address or line an entry comes down to. */
function Way({ form }: { form: api.McpForm }) {
  return (
    <div className={NOTE}>
      <Literal text={form.transport === "stdio" ? [form.command, ...form.args].join(" ") : form.url} />
    </div>
  );
}

function Registry({ onChoose }: { onChoose: (filled: api.McpFilled) => void }) {
  const [address, setAddress] = useState("");
  const [words, setWords] = useState("");
  const [page, setPage] = useState<api.McpRegistryPage | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const reading = useRef(false);

  async function read(event: FormEvent) {
    event.preventDefault();
    if (reading.current || !address.trim()) return;
    reading.current = true;
    setSaid(t("settings.mcp.registry.reading"));
    // Another registry's rows would otherwise stand under this one's address.
    setPage(null);
    try {
      setPage(await api.mcpRegistryRead(address, words));
      setSaid(null);
    } catch (e) {
      setSaid(describeError(e));
    } finally {
      reading.current = false;
    }
  }

  return (
    <>
      <p className={`m-0 ${NOTE}`}>{t("settings.mcp.from.registry")}</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => void read(e)}>
        <LabelledInput mono label={t("settings.mcp.registry.address")} value={address} onChange={setAddress} />
        <LabelledInput label={t("settings.mcp.registry.words")} value={words} onChange={setWords} />
        <Button type="submit" size="sm" variant="outline">{t("settings.mcp.registry.read")}</Button>
      </form>
      {said && <p role="status" className="m-0 text-sm select-text">{said}</p>}
      {page && (
        <>
          <p className={`m-0 ${NOTE}`}>
            {t("settings.mcp.registry.head", { n: page.servers.length })} <Literal text={page.asked} />
          </p>
          {page.more && <p className={`m-0 ${NOTE}`}>{t("settings.mcp.registry.more")}</p>}
          {page.servers.length > 0 && (
            <div className={`${LIST} max-h-96 overflow-y-auto`}>
              {page.servers.map((one, at) => (
                // By place: a name is published text, and nothing makes it unique.
                <div key={at} className="flex min-w-0 flex-col gap-1 px-3 py-2" data-testid="mcp-listed">
                  <div className="break-words">
                    <Literal text={[one.name, one.version].filter(Boolean).join(" ")} mono={false} />
                  </div>
                  <div className={`${NOTE} break-words`}><Literal text={one.description} mono={false} /></div>
                  {one.page !== null && <div className={`${NOTE} break-words`}><Literal text={one.page} /></div>}
                  {one.ways.length === 0 && <div className={NOTE}>{t("settings.mcp.registry.noWay")}</div>}
                  {one.ways.map((way, i) => (
                    <div key={i} className="flex min-w-0 items-start gap-2">
                      <div className="min-w-0 flex-1 break-words"><Way form={way.form} /></div>
                      <Press label={t("settings.mcp.useNamed", { name: one.name })} onClick={() => onChoose(way)}>
                        {t("settings.mcp.use")}
                      </Press>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
