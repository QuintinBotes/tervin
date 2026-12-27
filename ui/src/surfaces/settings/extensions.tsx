/**
 * Extensions the person installed (spec 058), under Settings, Advanced.
 *
 * Installing is two presses with the whole folder drawn between them: the pick reads the folder,
 * and Install sends back the digest of what was drawn, so what is copied is what was read here or
 * nothing. The file list is an outsider's words, so it is drawn through `Literal`.
 *
 * A Git address is the second way in, to the same list: the press fetches one commit, and the sheet
 * shows all forty characters of it, whatever was typed.
 *
 * Over a copy that is in use the sheet is an update: what differs first, then the whole of it, unless
 * the files are somebody else's now. Then the whole comes first, as at a first install (#958).
 *
 * The page is in one order: what is installed, what Tervin does not use and why, then where to get
 * more. The sheet takes its place while it is open, and with it the keyboard.
 *
 * A row that is not in use says why, and offers the same list over the copy as it is now. "Data
 * only" is what the manifest declares, and is not a finding about the files; the other word is
 * "Runs a program", and `extension-program.tsx` draws that program.
 *
 * Nothing watches the folder one was installed from: a check for an update reads it again, on the press.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Badge } from "@/components/ui/badge";
import { Literal } from "@/design/tervin/Literal";
import { OnOff, SettingsNote, SettingsRow } from "@/design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { dayLabel, formatClock } from "../../lib/time";
import { LabelledInput } from "./bodyparts";
import { SettingsButton } from "./controls";
import { Catalogues, Revocations } from "./extension-catalogues";
import { ProgramOnSheet, useExtensionPrograms } from "./extension-program";
import { PublisherLine, UntilTaken, UpdateRow, WhatDiffers, differs, newPublisher, sourceWords } from "./extension-update";

/** What a file adds, in a sentence. */
function addsLine(file: api.ExtensionFile): string {
  switch (file.adds) {
    case "manifest":
      return t("extensions.adds.manifest");
    case "palette":
      return t("extensions.adds.palette");
    case "workflow":
      return t("extensions.adds.workflow", { n: file.commands.length });
    case "commands":
      return t("extensions.adds.commands", { n: file.commands.length });
    case "program":
      return t("extensions.adds.program");
    case "nothing":
      return t("extensions.adds.nothing");
  }
}

/** What an extension adds, counted. */
function summary(files: api.ExtensionFile[]): string {
  const count = (adds: api.ExtensionFile["adds"]) => files.filter((f) => f.adds === adds).length;
  return t("extensions.summary", {
    palettes: count("palette"),
    workflows: count("workflow"),
    commands: files.filter((f) => f.adds === "commands").flatMap((f) => f.commands).length,
  });
}

/** The heading of a sheet. It takes the keyboard, and `onGone` gives it back. */
function SheetHeading({ children, onGone }: { children: ReactNode; onGone: () => void }) {
  const at = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    at.current?.focus();
    return onGone;
  }, [onGone]);
  return (
    <h3 ref={at} tabIndex={-1} className="m-0 text-sm font-medium outline-none">
      {children}
    </h3>
  );
}

const PART = "m-0 border-t pt-3 text-sm font-medium";

/** "Data only" is what the manifest declares, and neither word is said of one that was not read. */
function Kind({ of }: { of: Pick<api.ExtensionRow, "version" | "program"> }) {
  const said = of.version === "" ? "extensions.kindUnknown" : of.program ? "extensions.runsProgram" : "extensions.dataOnly";
  return <Badge variant="outline">{t(said)}</Badge>;
}

function Sheet({
  sheet,
  heading,
  onInstall,
  onCancel,
}: {
  sheet: api.ExtensionSheet;
  heading: (title: string) => ReactNode;
  onInstall: () => void;
  onCancel: () => void;
}) {
  const { update } = sheet;
  const title = update
    ? t("extensions.update.title", { id: sheet.id, was: update.version, now: sheet.version })
    : t("extensions.sheet.title", { id: sheet.id, version: sheet.version });
  const asFirst = update === null || newPublisher(update);
  return (
    <section aria-label={title} data-testid="extension-sheet" className="flex min-w-0 flex-col gap-3 border-t py-3 text-sm">
      {heading(title)}
      <div>
        <Kind of={sheet} />
      </div>
      {sheet.origin ? (
        <p className="m-0 break-all" data-testid="extension-origin">
          <Literal text={t("extensions.sheet.from", { address: sheet.origin.address, commit: sheet.origin.commit })} mono={false} />
        </p>
      ) : (
        <Literal text={sheet.folder} />
      )}
      {update && (
        <>
          <PublisherLine sheet={sheet} update={update} />
          <UntilTaken sheet={sheet} update={update} />
          {!asFirst && (
            <>
              <WhatDiffers sheet={sheet} update={update} />
              <h4 className={PART}>
                {t("extensions.update.everything", { version: sheet.version })}
              </h4>
            </>
          )}
        </>
      )}
      {sheet.listed !== null && (
        <p className="m-0 break-all" data-testid="extension-listed">
          <Literal text={t("extensions.sheet.listed", { address: sheet.listed })} mono={false} />
        </p>
      )}
      {sheet.replaces !== null && update === null && <p className="m-0">{t("extensions.sheet.replaces", { id: sheet.id })}</p>}
      {sheet.off && <p className="m-0">{t("extensions.sheet.off", { id: sheet.id })}</p>}
      <h4 className={PART}>{t("extensions.sheet.program")}</h4>
      {sheet.program ? (
        <ProgramOnSheet program={sheet.program} />
      ) : (
        <p className="m-0">{t("extensions.sheet.noProgram")}</p>
      )}
      <h4 className={PART}>{t("extensions.sheet.adds")}</h4>
      <p className="m-0">{summary(sheet.files)}</p>
      <h4 className={PART}>{t("extensions.sheet.files")}</h4>
      <p className="m-0">
        {t(sheet.origin ? "extensions.sheet.whatGit" : "extensions.sheet.what", { n: sheet.files.length })}
      </p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {sheet.files.map((file) => (
          <li key={file.path} data-testid="extension-file" className="flex min-w-0 flex-col gap-1 border-t pt-2">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <Literal text={file.path} />
              <span className="text-xs text-muted-foreground">{t("extensions.bytes", { n: file.bytes })}</span>
              {file.executable && (
                <span className="text-xs text-muted-foreground">{t("extensions.executable")}</span>
              )}
            </div>
            <span className="text-xs text-muted-foreground">
              {addsLine(file)} {file.name !== null && <Literal text={file.name} mono={false} />}
            </span>
            <span className="text-xs break-all text-muted-foreground">
              {t("extensions.file.hash", { hash: file.sha256 })}
            </span>
            {file.commands.map((command, i) => (
              <div key={i} className="flex min-w-0 flex-col gap-0.5 pl-4">
                {command.name !== null && (
                  <span className="text-xs text-muted-foreground">
                    <Literal text={command.name} mono={false} />
                  </span>
                )}
                <pre className="m-0 rounded-md border bg-muted p-1.5 font-mono text-xs break-all whitespace-pre-wrap">
                  <Literal text={command.command} preserveNewlines />
                </pre>
              </div>
            ))}
          </li>
        ))}
      </ul>
      {update && asFirst && (
        <>
          <h4 className={PART}>
            {t("extensions.update.differs", { version: update.version })}
          </h4>
          <WhatDiffers sheet={sheet} update={update} />
        </>
      )}
      <p className="m-0 text-xs break-all text-muted-foreground">
        {t("extensions.sheet.digest", { digest: sheet.digest })}
      </p>
      <div className="flex gap-2">
        <SettingsButton variant="primary" size="inline" testId="extension-install-yes" onClick={onInstall}>
          {t(update ? "extensions.update.take" : "extensions.sheet.install")}
        </SettingsButton>
        <SettingsButton variant="ghost" size="inline" testId="extension-install-no" onClick={onCancel}>
          {t(update ? "extensions.update.leave" : "extensions.sheet.cancel")}
        </SettingsButton>
      </div>
    </section>
  );
}

export function ExtensionsSection() {
  const rows = useWorkspace((s) => s.extensions);
  const [sheet, setSheet] = useState<api.ExtensionSheet | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  /** Whether the host has answered, without which an empty list is not "none". */
  const [listed, setListed] = useState(false);
  const [unread, setUnread] = useState(false);
  /** Counts the presses that ended, so the keyboard is looked after once the answer is drawn. */
  const [ended, setEnded] = useState(0);
  const [address, setAddress] = useState("");
  const [revision, setRevision] = useState("");
  const busy = useRef(false);
  const page = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLHeadingElement>(null);
  /** The control in `page` that the keyboard was on at the last press. */
  const pressed = useRef<Element | null>(null);

  /** Put the keyboard back on what was pressed, or on the first heading, where it was left on nothing. */
  const settle = useCallback(() => {
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    const was = pressed.current;
    const there = was instanceof HTMLElement && was.isConnected && was.closest("[hidden]") === null;
    (there ? was : top.current)?.focus();
  }, []);
  // A row that went took its button with it. With a mouse nothing had the keyboard, and nothing moves.
  useEffect(() => {
    if (pressed.current !== null) settle();
  }, [ended, settle]);
  const heading = useCallback((title: string) => <SheetHeading onGone={settle}>{title}</SheetHeading>, [settle]);

  /** One request at a time; a second press while one runs is told so. A refusal is said here. */
  const doing = useCallback(async (what: () => Promise<void>) => {
    if (busy.current) return setSaid(t("extensions.busy"));
    busy.current = true;
    const on = document.activeElement;
    pressed.current = page.current?.contains(on) ? on : null;
    setSaid(null);
    try {
      await what();
    } catch (e) {
      setSaid(describeError(e));
      // A refusal is often about a row that another window changed, so the rows are read again.
      await api.extensionList().then(useWorkspace.getState().setExtensions, () => undefined);
    } finally {
      busy.current = false;
      setEnded((n) => n + 1);
    }
  }, []);

  const readRows = useCallback(async () => {
    const before = useWorkspace.getState().extensions;
    try {
      const found = await api.extensionList();
      // A press that was answered meanwhile has the later rows.
      if (useWorkspace.getState().extensions === before) useWorkspace.getState().setExtensions(found);
      setListed(true);
      setUnread(false);
    } catch (e) {
      setUnread(true);
      throw e;
    }
  }, []);
  // On its own and not a press, so it stands in the way of none.
  const list = useCallback(() => void readRows().catch((e: unknown) => setSaid(describeError(e))), [readRows]);
  // Read again on open: the copies are files, and one may have changed since the launch.
  useEffect(list, [list]);
  const programOf = useExtensionPrograms(rows, list);

  const read = (folder: string) => doing(async () => setSheet(await api.extensionInspect(folder)));

  async function pick() {
    const picked = await open({ directory: true, multiple: false, title: t("extensions.pick") });
    if (typeof picked === "string") await read(picked);
  }

  const fetch = () =>
    doing(async () => {
      setSaid(t("extensions.git.reading", { address }));
      setSheet(await api.extensionFetch(address, revision));
      setSaid(null);
    });

  const install = (from: api.ExtensionSheet) =>
    doing(async () => {
      // Closed whatever the answer: a refusal is about files that are not the ones drawn.
      setSheet(null);
      useWorkspace.getState().setExtensions(await api.extensionInstall(from));
      setSaid(t("extensions.installed", { id: from.id }));
    });

  const check = (row: api.ExtensionRow, revision: string | null) =>
    doing(async () => {
      if (row.origin === null) return;
      if ("address" in row.origin) {
        setSaid(t("extensions.git.reading", { address: row.origin.address }));
      }
      const found = await api.extensionCheck(row.id, row.origin.at, revision);
      if (differs(found.update)) {
        setSheet(found);
        setSaid(null);
      } else {
        const source = found.origin ?? { folder: found.folder };
        const same = t("extensions.update.none", { id: row.id, source: sourceWords(source) });
        const unknown = found.update?.publisher === "not_known";
        setSaid(unknown ? `${same} ${t("extensions.update.notKnown")}` : same);
      }
    });

  const goBack = (id: string, { digest, version }: { digest: string; version: string }) =>
    doing(async () => {
      useWorkspace.getState().setExtensions(await api.extensionGoBack(id, digest));
      setSaid(t("extensions.previous.done", { id, version }));
    });

  const remove = (id: string) =>
    doing(async () => {
      useWorkspace.getState().setExtensions(await api.extensionRemove(id));
      setSaid(t("extensions.removed", { id }));
    });

  /** Beside `doing` and not in it: Off does not wait for a server that is slow to answer. */
  async function turn(row: api.ExtensionRow, on: boolean) {
    const at = document.activeElement;
    try {
      const now = await api.extensionSwitch(row.id, on, row.revoked);
      useWorkspace.getState().setExtensions(now);
      const why = now.find((r) => r.id === row.id)?.problem;
      if (!on) setSaid(t("extensions.switchedOff", { id: row.id }));
      else if (why) setSaid(t("extensions.stillNotUsed", { id: row.id, why }));
      else setSaid(t(row.off ? "extensions.switchedOn" : "extensions.turnedOn", { id: row.id }));
    } catch (e) {
      setSaid(describeError(e));
      list();
    }
    pressed.current = page.current?.contains(at) ? at : pressed.current;
    setEnded((n) => n + 1);
  }

  const drawn = (row: api.ExtensionRow) => (
    <li key={row.id} aria-label={row.id}>
      <SettingsRow
        testId={`extension-${row.id}`}
        label={
          <>
            {row.id} {row.version} <Kind of={row} />
          </>
        }
        description={
          <span className="flex flex-col gap-1 break-all">
            {row.problem !== null && (
              <span>
                {t("extensions.notUsed")} <Literal text={row.problem} mono={false} preserveNewlines />
              </span>
            )}
            <Revocations revoked={row.revoked} />
            {row.version !== "" && <span>{summary(row.files)}</span>}
            {row.ours && (
              <span>
                {row.origin ? (
                  <Literal
                    text={t("extensions.fromSource", {
                      source: sourceWords(row.origin),
                      when: `${dayLabel(row.origin.at)} ${formatClock(row.origin.at)}`,
                    })}
                    mono={false}
                  />
                ) : (
                  t("extensions.fromUnknown")
                )}
              </span>
            )}
          </span>
        }
      >
        {row.ours && (row.problem === null || row.off) && (
          <OnOff
            checked={row.problem === null}
            onChange={(on) => void turn(row, on)}
            label={t("extensions.switch", { id: row.id })}
          />
        )}
        {row.revoked.some((r) => !r.on) && (
          <SettingsButton
            variant="ghost"
            size="inline"
            label={t("extensions.turnOn.label", { id: row.id })}
            onClick={() => void turn(row, true)}
          >
            {t("extensions.turnOn")}
          </SettingsButton>
        )}
        {row.ours && row.problem !== null && !row.off && row.revoked.every((r) => r.on) && (
          <SettingsButton
            variant="ghost"
            size="inline"
            label={t("extensions.again.label", { id: row.id })}
            onClick={() => void read(row.folder)}
          >
            {t("extensions.again")}
          </SettingsButton>
        )}
        {row.ours && (
          <SettingsButton
            variant="ghost"
            size="inline"
            label={t("extensions.remove.label", { id: row.id })}
            onClick={() => void remove(row.id)}
          >
            {t("extensions.remove")}
          </SettingsButton>
        )}
      </SettingsRow>
      {programOf(row)}
      {row.ours && (
        <UpdateRow
          // A new copy has its own branch and version to go back to.
          key={row.origin?.at}
          row={row}
          onCheck={(revision) => void check(row, revision)}
          onBack={(previous) => void goBack(row.id, previous)}
        />
      )}
    </li>
  );
  const kept = rows.filter((row) => row.problem === null || row.off);
  const notUsed = rows.filter((row) => row.problem !== null && !row.off);

  return (
    <div ref={page} className="flex min-w-0 flex-col" data-testid="extensions-section">
      {/* There before it says anything, or a screen reader does not read it out. It stays in view:
          the press it answers can be a page further down. */}
      <div role="status" className={said ? "sticky top-0 z-10 border-b bg-background py-2 text-sm whitespace-pre-wrap" : undefined}>
        {said && <Literal text={said} mono={false} preserveNewlines />}
      </div>
      {sheet && (
        <Sheet
          sheet={sheet}
          heading={heading}
          onInstall={() => void install(sheet)}
          onCancel={() => setSheet(null)}
        />
      )}
      {/* Kept while the sheet is up, so a cancelled one comes back to what was typed and searched. */}
      <div hidden={sheet !== null}>
        <SettingsNote>{t("extensions.about")}</SettingsNote>
        <h3 ref={top} tabIndex={-1} className="m-0 border-t pt-3 pb-3 text-sm font-medium outline-none">
          {t("extensions.heading.installed")}
        </h3>
        {unread && (
          <div className="flex flex-col items-start gap-2 pb-3">
            <SettingsNote>{t("extensions.unread")}</SettingsNote>
            <SettingsButton variant="ghost" size="inline" onClick={list}>
              {t("extensions.unread.again")}
            </SettingsButton>
          </div>
        )}
        {!unread && !listed && rows.length === 0 && <SettingsNote>{t("extensions.loading")}</SettingsNote>}
        {!unread && listed && rows.length === 0 && <SettingsNote>{t("extensions.none")}</SettingsNote>}
        <ul className="m-0 list-none p-0">{kept.map(drawn)}</ul>
        {notUsed.length > 0 && (
          <>
            <h3 className="m-0 border-t pt-3 pb-3 text-sm font-medium">{t("extensions.heading.notUsed")}</h3>
            <ul className="m-0 list-none p-0">{notUsed.map(drawn)}</ul>
          </>
        )}
        <h3 className="m-0 border-t pt-3 text-sm font-medium">{t("extensions.heading.add")}</h3>
        <div className="py-3">
          <SettingsButton variant="ghost" size="inline" testId="extension-pick" onClick={() => void pick()}>
            {t("extensions.pick")}
          </SettingsButton>
        </div>
        <div className="flex flex-col gap-2 border-t py-3">
          <div className="flex flex-wrap items-end gap-2">
            <LabelledInput
              mono
              className="flex-[2_1_16rem]"
              label={t("extensions.git.address")}
              placeholder="https://example.com/name/extension.git"
              value={address}
              onChange={setAddress}
            />
            <LabelledInput
              mono
              className="flex-[1_1_10rem]"
              label={t("extensions.git.revision")}
              value={revision}
              onChange={setRevision}
            />
          </div>
          <div>
            <SettingsButton variant="ghost" size="inline" testId="extension-fetch" onClick={() => void fetch()}>
              {t("extensions.git.pick")}
            </SettingsButton>
          </div>
          <SettingsNote>{t("extensions.git.about")}</SettingsNote>
        </div>
        <Catalogues doing={doing} say={setSaid} onSheet={setSheet} changed={readRows} heading={heading} />
      </div>
    </div>
  );
}
