/**
 * The two menus over a prompt box, and what they stage: the agent's own slash commands, and
 * what `@` offers beside files and live Threads (#987). Both composers draw these.
 *
 * Like `PathComplete`, neither takes focus: the arrows and Return are the text box's own keys
 * and the highlighted row is its caller's. Neither sends anything.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Badge } from "@/components/ui/badge";
import {
  byteLength,
  commandRows,
  commitRows,
  conversationRows,
  describeAttachment,
  sentText,
  slashMatches,
  slashQuery,
  watchStarts,
  workflowRows,
  type AtRow,
  type PickedText,
} from "../lib/attach";
import type { CapabilityLevel } from "../lib/api";
import { useCovered, useMasked } from "../lib/cover";
import { imageBytes, imageRefusal } from "../lib/images";
import { findSecrets, type SecretSpan } from "../lib/secrets";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { formatBytes } from "./BlocksPanel";

const POPUP = "tv overflow-hidden rounded-lg bg-popover text-popover-foreground ring-1 ring-foreground/10";
const ROW =
  "flex h-7 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-xs text-muted-foreground aria-selected:bg-accent aria-selected:text-foreground";
const CLIP = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap";
/** Rows of each kind: four kinds stay above the file list without covering the pane. */
const EACH = 3;
const NONE: Record<string, unknown>[] = [];
/** Slash rows drawn at once; the rest are counted, and typing narrows them. */
const SLASH_ROWS = 12;

/** The rows behind `@` that are neither a file nor a live Thread. Nothing is drawn for none. */
export function AtSources({
  query,
  current,
  selected,
  onRows,
  onAccept,
}: {
  query: string;
  /** The Thread the prompt goes to, which is not a past conversation. */
  current: string | null;
  selected: number;
  /** The rows now drawn, by key, so a highlight can follow the row it is on. */
  onRows: (keys: string[]) => void;
  onAccept: (picked: PickedText) => void;
}) {
  const masked = useMasked();
  const [commands, setCommands] = useState<AtRow[]>([]);
  const [older, setOlder] = useState(false);
  const [listed, setListed] = useState<AtRow[][]>([]);
  /** Which kinds could not be read, and why: a kind that is missing is not a kind with none. */
  const [unread, setUnread] = useState<Record<string, string>>({});
  const [reading, setReading] = useState<string | null>(null);
  /** Moves with the query and on unmount, so text read for a menu that has gone is dropped. */
  const turn = useRef(0);

  const failed = useCallback((kind: string, e: unknown) => {
    setUnread((was) => ({ ...was, [kind]: describeError(e) }));
    return [];
  }, []);

  useEffect(() => {
    let gone = false;
    void Promise.all([
      conversationRows(current).catch((e: unknown) => failed(t("thread.at.conversations"), e)),
      commitRows().catch((e: unknown) => failed(t("thread.at.commits"), e)),
      workflowRows().catch((e: unknown) => failed(t("thread.at.workflows"), e)),
    ]).then((rows) => {
      if (!gone) setListed(rows);
    });
    return () => {
      gone = true;
    };
  }, [current, failed]);

  useEffect(() => {
    const mine = ++turn.current;
    setReading(null);
    // The file list's own debounce, for its own reason: calls to the host, not disk.
    const timer = setTimeout(() => {
      void commandRows(query, EACH)
        .catch((e: unknown) => ({ rows: failed(t("thread.at.commands"), e), older: false }))
        .then((found) => {
          if (mine !== turn.current) return;
          setCommands(found.rows);
          setOlder(found.older);
        });
    }, 60);
    return () => {
      turn.current += 1;
      clearTimeout(timer);
    };
  }, [query, failed]);

  const typed = query.toLowerCase();
  const rows = [
    ...commands,
    ...listed.flatMap((kind) => kind.filter((row) => row.name.toLowerCase().includes(typed)).slice(0, EACH)),
  ];
  const count = rows.length;
  const keys = JSON.stringify(rows.map((row) => row.key));
  // Before paint: a row that is drawn and not yet counted is one Return does not press.
  useLayoutEffect(() => onRows(JSON.parse(keys) as string[]), [keys, onRows]);
  useLayoutEffect(() => () => onRows([]), [onRows]);

  const accept = (row: AtRow) => {
    if (reading !== null) return;
    const mine = turn.current;
    setReading(row.key);
    void row
      .read()
      .then((picked) => {
        if (mine === turn.current) onAccept(picked);
      })
      .catch((e: unknown) => {
        if (mine !== turn.current) return;
        setReading(null);
        failed(row.name, e);
      });
  };

  const problems = Object.entries(unread);
  if (count === 0 && problems.length === 0 && !older) return null;
  return (
    <div className={POPUP} data-testid="at-sources">
      <div className="border-b px-3 py-1.5 text-xs text-muted-foreground">{t("thread.at.lead")}</div>
      {count > 0 && (
        <div role="listbox" aria-label={t("thread.at.label")} className="max-h-60 overflow-auto p-1">
          {rows.map((row, index) => (
            <button
              key={row.key}
              role="option"
              aria-selected={index === selected}
              title={masked(row.name)}
              className={ROW}
              data-testid="at-source"
              // `mousedown`: a click fires after the blur that closes the menu.
              onMouseDown={(e) => {
                e.preventDefault();
                accept(row);
              }}
            >
              <span className="w-24 flex-none">{row.kind}</span>
              <span className={`${CLIP} flex-1 font-mono text-foreground`}>{masked(row.name)}</span>
              <span className={`${CLIP} max-w-40`}>{reading === row.key ? t("thread.at.reading") : row.detail}</span>
            </button>
          ))}
        </div>
      )}
      {older && (
        <div className="px-3 py-1 text-xs text-muted-foreground" data-testid="at-older">
          {t("thread.at.older")}
        </div>
      )}
      {problems.map(([kind, why]) => (
        <div key={kind} className="px-3 py-1 text-xs" data-testid="at-unread">
          {t("thread.at.unread", { kind: masked(kind), reason: why })}
        </div>
      ))}
    </div>
  );
}

/** The commands this agent reported. Choosing one writes it in the box and sends nothing. */
function SlashMenu({
  names,
  unfit,
  agent,
  selected,
  onPick,
}: {
  names: string[];
  unfit: number;
  agent: string;
  selected: number;
  onPick: (name: string) => void;
}) {
  const more = names.length - SLASH_ROWS;
  return (
    <div className={POPUP} data-testid="slash-menu">
      <div className="border-b px-3 py-1.5 text-xs text-muted-foreground">{t("thread.slash.lead", { agent })}</div>
      {names.length > 0 && (
        <div role="listbox" aria-label={t("thread.slash.label")} className="p-1">
          {names.slice(0, SLASH_ROWS).map((name, index) => (
            <button
              key={name}
              role="option"
              aria-selected={index === selected}
              className={ROW}
              onMouseDown={(e) => {
                e.preventDefault();
                onPick(name);
              }}
            >
              <span className={`${CLIP} font-mono`}>/{name}</span>
            </button>
          ))}
        </div>
      )}
      {more > 0 && <div className="px-3 py-1 text-xs text-muted-foreground">{t("thread.slash.more", { n: more })}</div>}
      {unfit > 0 && <div className="px-3 py-1 text-xs text-muted-foreground">{t("thread.slash.unfit", { n: unfit })}</div>}
    </div>
  );
}

/** One staged thing: text whole when it is opened, a picture as it is, and anything else by name. */
export function StagedAttachment({ attachment }: { attachment: Record<string, unknown> }) {
  const masked = useMasked();
  if (attachment.kind === "image") {
    const data = String(attachment.data);
    const size = formatBytes(imageBytes(data));
    return (
      <span className="flex min-w-0 items-center gap-2 text-xs" data-testid="staged-image">
        <img
          src={`data:${String(attachment.media_type)};base64,${data}`}
          alt={t("picture.alt", { size })}
          className="max-h-16 max-w-32 rounded-md border object-contain"
        />
        <span className="font-mono">
          {describeAttachment(attachment)} · {size}
        </span>
      </span>
    );
  }
  const text = sentText(attachment);
  if (text === null)
    return (
      <Badge variant="outline" className="font-mono">
        {describeAttachment(attachment)}
      </Badge>
    );
  const selection = attachment.kind === "selection";
  // Covered in its name only: opened, it is exactly what will be sent.
  return (
    <details className="min-w-0 text-xs" data-testid="staged-text">
      <summary className="cursor-pointer font-mono" title={t("thread.at.show")}>
        {t("thread.at.staged", {
          label: selection ? t("staged.selection") : String(attachment.label).split(/[: ]/, 1)[0]!,
          name: selection ? describeAttachment(attachment) : masked(String(attachment.name)),
          size: formatBytes(byteLength(text)),
        })}
      </summary>
      <pre className="mt-1 max-h-48 overflow-auto rounded-md border p-2 whitespace-pre-wrap select-text">{text}</pre>
    </details>
  );
}

/**
 * What a person has to know about the staged things before they go: that one holds a value shaped
 * like a secret, what of a file is sent, and why a picture will not go to this agent.
 */
export function StagedNotes({ image, paneThread }: { image: CapabilityLevel | undefined; paneThread?: string }) {
  const staged = useWorkspace((s) => (paneThread === undefined ? s.stagedAttachments : (s.paneAttachments[paneThread] ?? NONE)));
  const lines = useMemo(() => staged.flatMap((one) => sentText(one)?.split("\n") ?? []), [staged]);
  // Read whether or not covering is on: that is what is drawn, and this is about what is sent.
  const shapes = useMemo(() => findSecrets(lines), [lines]);
  // With covering on, the person's own patterns count too. A line not read yet has a negative id,
  // and hides the shapes found in it, so the larger count is the one to say.
  const covered = useCovered(lines);
  const values = (found: SecretSpan[][]) => new Set(found.flat().map((span) => span.id).filter((id) => id >= 0)).size;
  const secrets = Math.max(values(shapes), values(covered));
  const refusal = imageRefusal(image);
  const has = (kind: string) => staged.some((one) => one.kind === kind);
  const notes = [
    secrets > 0 && t("staged.secrets", { n: secrets }),
    has("file") && t("staged.path"),
    has("image") && (refusal ?? t("staged.picture")),
    has("image") && image?.level === "partial" && image.note,
  ].filter((note) => typeof note === "string");
  if (notes.length === 0) return null;
  return (
    <div role="status" className="mt-1 flex flex-col gap-0.5 text-xs" data-testid="staged-notes">
      {notes.map((note) => (
        <span key={note}>{note}</span>
      ))}
    </div>
  );
}

/**
 * Both menus over one text box: what they offer, and what a pick does to the draft.
 *
 * `before` is how many rows the caller draws above these and `files` how many file rows it
 * draws below, since Return presses the nth option on the page.
 */
export function usePromptMenus({
  prompt,
  setPrompt,
  inputRef,
  commands,
  agent,
  current,
  at,
  closeAt,
  before,
  files,
  selected,
  setSelected,
  paneThread,
}: {
  prompt: string;
  setPrompt: (text: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** The commands the agent this prompt goes to reported; null where it goes to none. */
  commands: readonly string[] | null;
  agent: string;
  current: string | null;
  at: { at: number; query: string } | null;
  closeAt: () => void;
  before: number;
  files: number;
  selected: number;
  setSelected: (next: (was: number) => number) => void;
  /** The Thread of a box in a conversation pane, where what is picked is staged. */
  paneThread?: string;
}) {
  const stage = useWorkspace((s) => s.stageAttachment);
  const [slash, setSlash] = useState<string | null>(null);
  const [sources, setSources] = useState(0);
  useEffect(watchStarts, []);

  const place = useRef({ keys: [] as string[], before, files });
  place.current.before = before;
  place.current.files = files;
  // Rows arrive late and above others. The highlight stays on the row it was on: Return must
  // not press something that took its place after it was read.
  const onRows = useCallback(
    (keys: string[]) => {
      const { keys: was, before: above, files: below } = place.current;
      place.current.keys = keys;
      setSources(keys.length);
      setSelected((i) => {
        if (i < above) return i;
        const last = Math.max(0, above + keys.length + below - 1);
        const held = was[i - above];
        if (held === undefined) return below > 0 ? Math.min(i + keys.length - was.length, last) : Math.min(i, last);
        const now = keys.indexOf(held);
        return now >= 0 ? above + now : Math.min(i, last);
      });
    },
    [setSelected],
  );

  // An agent can change its commands between turns, when nothing else asks for them.
  const refresh = useWorkspace((s) => s.refreshThreadInfo);
  const asking = slash !== null && commands !== null;
  useEffect(() => {
    if (asking && current) void refresh(current);
  }, [asking, current, refresh]);

  const offered = slash !== null && commands !== null ? slashMatches(commands, slash) : null;
  const names = offered?.names ?? [];
  const slashOpen = names.length > 0 || (offered !== null && offered.unfit > 0 && slash === "");

  /** Put `text` in the box with the caret at `caret`, after React has written the value. */
  const write = (text: string, caret: number) => {
    setPrompt(text);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(caret, caret);
    });
  };

  return {
    sources,
    /** How many slash rows Return and the arrows walk; 0 while that menu is closed. */
    slashRows: Math.min(names.length, SLASH_ROWS),
    closeSlash: () => setSlash(null),
    /** Read the draft again after it, or its caret, moved. `on` is false on the terminal route. */
    sync: (value: string, cursor: number, on: boolean) => setSlash(on ? slashQuery(value, cursor) : null),
    slashMenu: slashOpen ? (
      <SlashMenu
        names={names}
        unfit={offered?.unfit ?? 0}
        agent={agent}
        selected={selected}
        onPick={(name) => {
          const rest = prompt.slice(inputRef.current?.selectionStart ?? prompt.length);
          setSlash(null);
          write(`/${name} ${rest.trimStart()}`, name.length + 2);
        }}
      />
    ) : null,
    atSources: at ? (
      <AtSources
        query={at.query}
        current={current}
        selected={selected - before}
        onRows={onRows}
        onAccept={(picked) => {
          // The `@word` was the search and not the prompt's words, so it goes with the pick.
          // Its end is counted and not read off the caret, which may have moved while it was read.
          const end = at.at + 1 + at.query.length;
          stage(picked, paneThread);
          closeAt();
          write(prompt.slice(0, at.at) + prompt.slice(end), at.at);
        }}
      />
    ) : null,
  };
}
