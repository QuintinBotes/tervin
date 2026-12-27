/**
 * Commands worth keeping, with the varying parts named.
 *
 * Half the commands anyone runs are a shape with one thing changed: deploy to *this*
 * environment, tail *that* service, reset *this* branch. Shell history gives you the last
 * one you happened to type, which is the wrong instance of the shape more often than not
 * — so people keep a scratch file of commands and copy out of it. This is that file, with
 * the holes made explicit:
 *
 * ```text
 * kubectl logs -f {{service}} --namespace {{env:staging}}
 * ```
 *
 * ## It fills in, and sends no Return
 *
 * Accepting a command writes it into the pane and leaves the newline to the user — the
 * same rule as the directory picker, and it matters more here: a saved command is often
 * the destructive kind, and seeing the filled-in line before sending it is the whole
 * safeguard. A picker that ran `deploy prod` on Enter would be a different and much worse
 * product.
 *
 * ## Parsing happens in Rust
 *
 * What counts as a hole is decided in one place. A second implementation here would
 * eventually disagree with the backend about `${HOME}` or `awk '{print $1}'`, and the
 * disagreement would show up as a corrupted command.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { Runs } from "@/design/tervin/Literal";
import { paneWriteRefusal, writeToPane } from "./TerminalPane";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { CommandDialog, CommandInput, CommandList } from "./ui/command";
import { Input } from "./ui/input";

type Mode = { kind: "list" } | { kind: "fill"; command: api.SavedCommandView } | { kind: "new" };

export function SavedCommands() {
  const s = useWorkspace();
  const [commands, setCommands] = useState<api.SavedCommandView[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const inputRef = useRef<HTMLInputElement | null>(null);

  const close = useCallback(() => s.setSavedCommands(false), [s]);

  const load = useCallback(() => {
    api
      .savedCommands()
      .then(setCommands)
      .catch((e) => s.pushNotice(describeError(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
    inputRef.current?.focus();
  }, [load]);

  // Filtered here rather than in the backend: the list is small, and filtering locally
  // keeps typing instant.
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands;
    return commands.filter((c) =>
      `${c.name} ${c.template} ${c.description ?? ""}`.toLowerCase().includes(needle),
    );
  }, [commands, query]);

  useEffect(() => setSelected(0), [query]);

  function accept(view: api.SavedCommandView) {
    // A command with holes needs them filled first; one without goes straight in.
    if (view.parameters.length > 0) {
      setMode({ kind: "fill", command: view });
      return;
    }
    void send(view, []);
  }

  async function send(view: api.SavedCommandView, values: [string, string][]) {
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    const paneId = tab?.activePaneId;
    if (!paneId) {
      s.pushNotice("There is no pane to send a command to.");
      return;
    }
    try {
      const line = await api.savedCommandRender(view.id, view.template, values);
      // Typed with no Return. The newline is the user's to send.
      const wrote = writeToPane(paneId, line);
      if (wrote !== "written") {
        s.pushNotice(paneWriteRefusal(wrote, t("app.notice.noShellForText")));
        return;
      }
      // This opens over any surface, and a line nobody can see cannot be read before Return.
      s.setSurface("terminal");
      close();
    } catch (e) {
      s.pushNotice(describeError(e));
    }
  }

  if (mode.kind === "fill") {
    return (
      <Overlay onClose={close} label={`Fill in ${mode.command.name}`}>
        <FillForm
          command={mode.command}
          onCancel={() => setMode({ kind: "list" })}
          onSubmit={(values) => void send(mode.command, values)}
        />
      </Overlay>
    );
  }

  if (mode.kind === "new") {
    return (
      <Overlay onClose={close} label="Save a command">
        <NewForm
          onCancel={() => setMode({ kind: "list" })}
          onSaved={() => {
            setMode({ kind: "list" });
            load();
          }}
        />
      </Overlay>
    );
  }

  return (
    <Overlay onClose={close} label="Saved commands">
      <CommandInput
        ref={inputRef}
        data-testid="saved-commands-input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setSelected((i) => Math.min(i + 1, Math.max(0, shown.length - 1)));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSelected((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            const hit = shown[selected];
            if (hit) accept(hit);
          } else if (e.key === "Escape") {
            e.preventDefault();
            close();
          }
        }}
        placeholder="Search saved commands"
        aria-label="Search saved commands"
        spellCheck={false}
      />

      <CommandList className="flex-1">
        {shown.length === 0 ? (
          <div data-slot="empty" className="max-w-[62ch] p-4 text-sm text-muted-foreground">
            {query ? (
              <>Nothing saved matches “{query}”.</>
            ) : (
              <>
                Nothing saved yet. <strong>Save a command</strong> below writes one, with
                the parts that change named:{" "}
                <code className="font-mono">{"deploy {{env:staging}}"}</code>.
              </>
            )}
          </div>
        ) : (
          <div role="listbox" aria-label="Saved commands">
            {shown.map((view, i) => (
              // Not a `CommandItem`: that is a button, and this row holds one of its own.
              <div
                key={view.id}
                data-testid="saved-commands-result"
                role="option"
                tabIndex={-1}
                aria-selected={i === selected}
                onMouseEnter={() => setSelected(i)}
                onClick={() => accept(view)}
                className="flex cursor-pointer flex-col rounded-md px-2 py-1 text-sm text-muted-foreground aria-selected:bg-accent aria-selected:text-foreground"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex-none text-foreground">{view.name}</span>
                  <span
                    className="min-w-0 flex-1 overflow-hidden font-mono text-xs text-ellipsis whitespace-nowrap text-muted-foreground"
                    title={view.template}
                  >
                    <Runs text={view.template} />
                  </span>
                  {view.extension !== null && (
                    <Badge variant="outline">{t("extensions.from", { id: view.extension })}</Badge>
                  )}
                  {view.parameters.length > 0 && (
                    <Badge variant="outline" title={view.parameters.map((p) => p.name).join(", ")}>
                      {view.parameters.length} to fill
                    </Badge>
                  )}
                  {/* An extension's goes when the extension is removed, not one at a time. */}
                  {view.extension === null && <Button
                    variant="ghost"
                    size="xs"
                    title="Forget this command"
                    onClick={(e) => {
                      e.stopPropagation();
                      void api
                        .savedCommandDelete(view.id)
                        .then(load)
                        .catch((err) => s.pushNotice(describeError(err)));
                    }}
                  >
                    Forget
                  </Button>}
                </div>
                {view.description && (
                  <div className="text-xs text-muted-foreground">{view.description}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </CommandList>

      <div className="flex flex-none items-center gap-2 border-t px-3 py-2">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">
          Enter fills the prompt with the command as typed text. No Return is sent with it;
          your shell&rsquo;s key bindings apply.
        </span>
        <Button variant="outline" size="sm" data-testid="saved-commands-new" onClick={() => setMode({ kind: "new" })}>
          Save a command
        </Button>
        <Button variant="outline" size="sm" data-testid="saved-commands-close" onClick={close}>
          Close
        </Button>
      </div>
    </Overlay>
  );
}

/** The shared shell, so the three states cannot drift apart visually. */
function Overlay({
  children,
  onClose,
  label,
}: {
  children: React.ReactNode;
  onClose: () => void;
  label: string;
}) {
  return (
    <CommandDialog label={label} onClose={onClose} className="w-[700px]">
      {children}
    </CommandDialog>
  );
}

/** One field per hole, defaults prefilled so the common case is one keystroke. */
function FillForm({
  command,
  onCancel,
  onSubmit,
}: {
  command: api.SavedCommandView;
  onCancel: () => void;
  onSubmit: (values: [string, string][]) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(command.parameters.map((p) => [p.name, p.default ?? ""])),
  );
  const firstRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => firstRef.current?.focus(), []);

  const entries = command.parameters.map(
    (p) => [p.name, values[p.name] ?? ""] as [string, string],
  );
  // Shown live, because the point of the confirmation step is seeing the actual line.
  // Spaces inside a hole are the host's to ignore (`saved::hole_at`), so `{{ env }}` is `env` here too.
  const preview = command.template.replace(
    /\{\{([^{}]*)\}\}/g,
    (hole, body: string) => values[body.split(":")[0]!.trim()] || hole,
  );
  const unfilled = command.parameters.filter((p) => !values[p.name]);

  return (
    <>
      <div className="flex h-10 flex-none items-center gap-2.5 border-b px-4">
        <span className="text-xs font-medium text-muted-foreground">{command.name}</span>
        {command.extension !== null && (
          <Badge variant="outline">{t("extensions.from", { id: command.extension })}</Badge>
        )}
        <span className="min-w-0 flex-1 overflow-hidden text-xs text-ellipsis whitespace-nowrap text-muted-foreground">
          {command.description ?? ""}
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-3">
        {command.parameters.map((p, i) => (
          <label key={p.name} className="flex min-w-0 flex-col gap-1">
            <span className="text-xs text-muted-foreground">{p.name}</span>
            <Input
              ref={i === 0 ? firstRef : undefined}
              data-testid={`saved-command-value-${p.name}`}
              value={values[p.name] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [p.name]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onSubmit(entries);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  onCancel();
                }
              }}
              placeholder={p.default ?? ""}
              spellCheck={false}
            />
          </label>
        ))}

        <div className="mt-2 flex min-w-0 flex-col gap-1">
          <span className="text-xs text-muted-foreground">This is what will be typed</span>
          <pre className="m-0 rounded-md border bg-muted p-2 font-mono text-xs break-all whitespace-pre-wrap select-text">
            <Runs text={preview} />
          </pre>
          {unfilled.length > 0 && (
            // Stated rather than silently emptied. An unfilled hole is sent as its
            // default when it has one, and as the placeholder text as written when it has none.
            <span className="text-xs text-foreground">
              {unfilled.map((p) => p.name).join(", ")} not filled in. One with a default is
              sent as that default; one without is sent as its placeholder, as written.
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-none items-center gap-2 border-t px-3 py-2">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">
          It is typed into the pane with no Return; your shell&rsquo;s key bindings apply.
        </span>
        <Button variant="outline" size="sm" onClick={onCancel}>
          Back
        </Button>
        <Button variant="default" size="sm" data-testid="saved-command-fill" onClick={() => onSubmit(entries)}>
          {/* What the click does, in the verb that cannot be mistaken for running.
              Spec 39.3 took the invariant's own word off every control that wore it. */}
          Type into the pane
        </Button>
      </div>
    </>
  );
}

/** Saving a new command, with a live read-out of the holes it found. */
function NewForm({ onCancel, onSaved }: { onCancel: () => void; onSaved: () => void }) {
  const s = useWorkspace();
  const [name, setName] = useState("");
  const [template, setTemplate] = useState("");
  const [description, setDescription] = useState("");
  const nameRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => nameRef.current?.focus(), []);

  // A rough count for feedback only. The backend's parser is authoritative, and the
  // saved command's real parameters come back from it — this is deliberately not a
  // second implementation of what a hole is.
  const holes = [...template.matchAll(/\{\{\s*([A-Za-z0-9_-]+)\s*(?::[^{}]*)?\}\}/g)].map(
    (m) => m[1]!,
  );
  const unique = [...new Set(holes)];

  function save() {
    void api
      .savedCommandUpsert(name, template, description)
      .then(onSaved)
      .catch((e) => s.pushNotice(describeError(e)));
  }

  return (
    <>
      <div className="flex h-10 flex-none items-center gap-2.5 border-b px-4">
        <span className="text-xs font-medium text-muted-foreground">Save a command</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-3">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-xs text-muted-foreground">Name</span>
          <Input
            ref={nameRef}
            data-testid="saved-command-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            spellCheck={false}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            Command. Name the parts that change: <code className="font-mono">{"{{like_this}}"}</code> or{" "}
            <code className="font-mono">{"{{like_this:default}}"}</code>
          </span>
          <textarea
            data-testid="saved-command-template"
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            rows={3}
            spellCheck={false}
            className="min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 font-mono text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-xs text-muted-foreground">What it does (optional)</span>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <span className="text-xs text-muted-foreground">
          {unique.length === 0
            ? "No parts to fill in; it goes straight into the pane."
            : `You will be asked for: ${unique.join(", ")}`}
        </span>
      </div>
      <div className="flex flex-none items-center gap-2 border-t px-3 py-2">
        <div className="min-w-0 flex-1" />
        <Button variant="outline" size="sm" onClick={onCancel}>
          Back
        </Button>
        <Button
          variant="default"
          size="sm"
          data-testid="saved-command-save"
          onClick={save}
          disabled={!name.trim() || !template.trim()}
        >
          Save
        </Button>
      </div>
    </>
  );
}
