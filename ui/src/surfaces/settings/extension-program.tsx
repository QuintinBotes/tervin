/**
 * The programs of installed extensions (spec 058, #955): each one's command, Start and Stop, a
 * switch for each thing it may ask Tervin for, and what it is showing.
 *
 * The switches are over what it asks Tervin for and nothing else, so what macOS keeps it from, or
 * that nothing stops what it does on its own, is drawn with them (#964). The author's reasons and what the program
 * printed are an outsider's words, drawn through `Literal`.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ContributionsPanel } from "../../components/ContributionsPanel";
import { Literal } from "@/design/tervin/Literal";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { SettingsButton, SwitchRow } from "./controls";

export const COMMAND = "m-0 rounded-md border bg-muted p-1.5 font-mono text-xs break-all whitespace-pre-wrap";

/** Why the author says so, marked as the author's. */
export function Reason({ text }: { text: string }) {
  return (
    <span className="text-xs text-muted-foreground">
      {t("extensions.program.reason")} <Literal text={text} mono={false} />
    </span>
  );
}

/**
 * What macOS keeps the program from, or that nothing does, with the author's reason for either way
 * out. Where the check failed nothing is said of macOS: the host's sentence says why, and the caller
 * draws it.
 */
export function Confinement({ of }: { of: api.ExtensionConfinement }) {
  const reason = of.unconfined ?? of.network;
  const said = of.unconfined !== null
    ? "extensions.program.warning"
    : of.failed !== null
      ? of.network !== null
        ? "extensions.program.network.asked"
        : null
      : of.network !== null
        ? of.checked
          ? "extensions.program.confined.network"
          : "extensions.program.confined.network.unchecked"
        : of.checked
          ? "extensions.program.confined"
          : "extensions.program.confined.unchecked";
  return (
    <div className="flex min-w-0 flex-col">
      {said !== null && <p className="m-0 font-medium">{t(said)}</p>}
      {reason !== null && <Reason text={reason} />}
    </div>
  );
}

/** On the sheet, before anything is installed: that it runs a program, which, and what it asks. */
export function ProgramOnSheet({ program }: { program: api.ExtensionProgram }) {
  return (
    <div data-testid="extension-sheet-program" className="flex min-w-0 flex-col gap-2">
      {program.confinement.failed !== null && <p className="m-0 font-medium">{program.confinement.failed}</p>}
      <Confinement of={program.confinement} />
      <p className="m-0">{t("extensions.program.starts")}</p>
      <pre className={COMMAND}>
        <Literal text={program.command} />
      </pre>
      <p className="m-0">{t(program.asks.length === 0 ? "extensions.program.asksNothing" : "extensions.program.asks")}</p>
      {program.asks.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {program.asks.map((ask) => (
            <li key={ask.ask} className="flex min-w-0 flex-col">
              <span>
                <code>{ask.ask}</code> {ask.means}
              </span>
              <Reason text={ask.reason} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Program({ row, again }: { row: api.ExtensionProgramRow; again: () => void }) {
  const [said, setSaid] = useState<string | null>(null);
  const [log, setLog] = useState<string | null>(null);
  const doing = (what: Promise<unknown>) =>
    what
      .then(
        () => setSaid(null),
        (e: unknown) => setSaid(describeError(e)),
      )
      .then(again);
  const { id, asks } = row;

  return (
    <div data-testid={`extension-program-${id}`} className="flex min-w-0 flex-col gap-2 pb-3 pl-4 text-sm">
      {row.confinement && <Confinement of={row.confinement} />}
      <pre className={COMMAND}>
        <Literal text={row.command} />
      </pre>
      <span>
        <Literal text={row.note} mono={false} />
      </span>
      {row.unmet
        .filter((why) => why !== row.note)
        .map((why) => (
          <span key={why}>{why}</span>
        ))}
      {said && (
        <p role="status" className="m-0">
          <Literal text={said} mono={false} />
        </p>
      )}
      <div className="flex gap-2">
        {row.running ? (
          <SettingsButton
            variant="ghost"
            size="inline"
            label={t("extensions.program.stop.label", { id })}
            onClick={() => void doing(api.extensionStop(id))}
          >
            {t("sidecars.stop")}
          </SettingsButton>
        ) : (
          row.unmet.length === 0 && (
            <SettingsButton
              variant="primary"
              size="inline"
              label={t("extensions.program.start.label", { id })}
              onClick={() => void doing(api.extensionStart(id, row.digest))}
            >
              {t("sidecars.start")}
            </SettingsButton>
          )
        )}
        <SettingsButton
          variant="ghost"
          size="inline"
          label={t("extensions.program.log.label", { id })}
          onClick={() => void doing(api.extensionLog(id).then((text) => setLog(text ?? t("sidecars.log.none"))))}
        >
          {t("sidecars.log")}
        </SettingsButton>
      </div>
      {log !== null && (
        <div className="flex min-w-0 flex-col gap-1">
          <span>{t("sidecars.log.whose", { name: id })}</span>
          <pre className={`${COMMAND} max-h-64 overflow-auto`}>
            <Literal text={log} preserveNewlines />
          </pre>
        </div>
      )}
      <p className="m-0">{t(asks.length === 0 ? "extensions.program.asksNothing" : "extensions.program.switches")}</p>
      {asks.map((ask) => (
        <div key={ask.ask} className="flex min-w-0 flex-col">
          {/* The id is in the name, so two extensions that ask for one thing are told apart. */}
          <SwitchRow
            on={!row.withdrawn.includes(ask.ask)}
            onChange={(on) => void doing(api.extensionAsk(id, ask.ask, on))}
            label={t("extensions.program.switch", { id, ask: ask.ask })}
            hint={ask.means}
          />
          <Reason text={ask.reason} />
        </div>
      ))}
      {row.shown && (
        <ContributionsPanel
          groups={[row.shown]}
          by="extension"
          send={(formId, reply) => api.extensionFormAnswer(id, formId, reply)}
        />
      )}
    </div>
  );
}

/**
 * Every installed extension's program, by the extension's id; read again while the page is open.
 *
 * `changed` is called when the copies are not the ones the last read found, so the rows above are
 * read again and a changed one offers its files.
 */
export function useExtensionPrograms(rows: api.ExtensionRow[], changed: () => void) {
  const [programs, setPrograms] = useState<api.ExtensionProgramRow[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [answered, setAnswered] = useState(false);
  const any = rows.some((row) => row.program !== null) || programs.length > 0;
  const asked = useRef(0);
  const copies = useRef<string | null>(null);

  const read = useCallback(() => {
    // A slow answer never draws over a later one.
    const mine = ++asked.current;
    api.extensionPrograms().then(
      (found) => {
        if (mine !== asked.current) return;
        setPrograms(found);
        setAnswered(true);
        setFailed(null);
        const now = found.map((row) => `${row.id} ${row.digest}`).join("\n");
        if (copies.current !== null && copies.current !== now) changed();
        copies.current = now;
      },
      (e: unknown) => {
        if (mine === asked.current) setFailed(describeError(e));
      },
    );
  }, [changed]);
  useEffect(() => {
    if (!any) return;
    read();
    // A program exits, is stopped and shows things on its own.
    const again = setInterval(read, 2000);
    return () => clearInterval(again);
  }, [any, read, rows]);

  return ({ id, program }: api.ExtensionRow) => {
    const found = programs.find((p) => p.id === id);
    if (!found && program === null) return null;
    if (failed || !answered) {
      return (
        <p className="m-0 pb-3 pl-4 text-sm">
          {failed ? t("extensions.program.unread", { why: failed }) : t("extensions.program.loading")}
        </p>
      );
    }
    // One that is not in use and was never started stands nowhere, and its row says why.
    return found ? <Program row={found} again={read} /> : null;
  };
}
