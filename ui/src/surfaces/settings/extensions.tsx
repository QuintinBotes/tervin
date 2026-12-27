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
 * A row that is not in use says why, and offers the same list over the copy as it is now. "Data
 * only" is what the manifest declares, and is not a finding about the files; the other word is
 * "Runs a program", and `extension-program.tsx` draws that program.
 *
 * "Read the folder again" is for a person writing one: the folder it was installed from, through the
 * same list. Nothing watches that folder, and nothing is read without the press.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Badge } from "@/components/ui/badge";
import { Literal } from "@/design/tervin/Literal";
import { SettingsNote, SettingsRow } from "@/design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { dayLabel, formatClock } from "../../lib/time";
import { LabelledInput } from "./bodyparts";
import { SettingsButton } from "./controls";
import { Catalogues, Revocations } from "./extension-catalogues";
import { ProgramOnSheet, useExtensionPrograms } from "./extension-program";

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

/** What an extension in use adds, counted. */
function summary(files: api.ExtensionFile[]): string {
  const count = (adds: api.ExtensionFile["adds"]) => files.filter((f) => f.adds === adds).length;
  return t("extensions.summary", {
    palettes: count("palette"),
    workflows: count("workflow"),
    commands: files.filter((f) => f.adds === "commands").flatMap((f) => f.commands).length,
  });
}

function Sheet({
  sheet,
  onInstall,
  onCancel,
}: {
  sheet: api.ExtensionSheet;
  onInstall: () => void;
  onCancel: () => void;
}) {
  const title = t("extensions.sheet.title", { id: sheet.id, version: sheet.version });
  return (
    <section aria-label={title} data-testid="extension-sheet" className="flex min-w-0 flex-col gap-3 border-t py-3 text-sm">
      <h3 className="m-0 text-sm font-medium">{title}</h3>
      {sheet.origin ? (
        <p className="m-0 break-all" data-testid="extension-origin">
          <Literal text={t("extensions.sheet.from", { ...sheet.origin })} mono={false} />
        </p>
      ) : (
        <Literal text={sheet.folder} />
      )}
      <p className="m-0">
        {t(sheet.origin ? "extensions.sheet.whatGit" : "extensions.sheet.what", { n: sheet.files.length })}
      </p>
      {sheet.listed !== null && (
        <p className="m-0 break-all" data-testid="extension-listed">
          <Literal text={t("extensions.sheet.listed", { address: sheet.listed })} mono={false} />
        </p>
      )}
      {sheet.replaces && <p className="m-0">{t("extensions.sheet.replaces", { id: sheet.id })}</p>}
      {sheet.program && <ProgramOnSheet program={sheet.program} />}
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
      <p className="m-0 text-xs break-all text-muted-foreground">
        {t("extensions.sheet.digest", { digest: sheet.digest })}
      </p>
      <div className="flex gap-2">
        <SettingsButton variant="primary" size="inline" testId="extension-install-yes" onClick={onInstall}>
          {t("extensions.sheet.install")}
        </SettingsButton>
        <SettingsButton variant="ghost" size="inline" testId="extension-install-no" onClick={onCancel}>
          {t("extensions.sheet.cancel")}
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
  const [address, setAddress] = useState("");
  const [revision, setRevision] = useState("");
  const busy = useRef(false);

  /** One request at a time; a second press while one runs does nothing. A refusal is said here. */
  const doing = useCallback(async (what: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setSaid(null);
    try {
      await what();
    } catch (e) {
      setSaid(describeError(e));
    } finally {
      busy.current = false;
    }
  }, []);

  const readRows = useCallback(async () => {
    useWorkspace.getState().setExtensions(await api.extensionList());
    setListed(true);
  }, []);
  const list = useCallback(() => void doing(readRows), [doing, readRows]);
  // Read again on open: the copies are files, and one may have changed since the launch.
  useEffect(list, [list]);
  const programOf = useExtensionPrograms(rows, list);

  const read = (folder: string) => doing(async () => setSheet(await api.extensionInspect(folder)));

  /** The same list as a pick, unless what is there is what is in use. */
  const reread = (id: string, folder: string) =>
    doing(async () => {
      const sheet = await api.extensionInspect(folder);
      // Listed again: the copy can have changed since the page was drawn, and then it is not in use.
      const now = await api.extensionList();
      useWorkspace.getState().setExtensions(now);
      if (now.some((row) => row.id === id && row.problem === null && sheet.id === id && sheet.digest === row.digest)) {
        setSaid(t("extensions.reread.same", { id }));
      } else setSheet(sheet);
    });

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

  const remove = (id: string) =>
    doing(async () => {
      useWorkspace.getState().setExtensions(await api.extensionRemove(id));
      setSaid(t("extensions.removed", { id }));
    });

  const turnOn = (row: api.ExtensionRow) =>
    doing(async () => {
      useWorkspace.getState().setExtensions(await api.extensionTurnOn(row.id, row.revoked));
      setSaid(t("extensions.turnedOn", { id: row.id }));
    });

  return (
    <div className="flex min-w-0 flex-col" data-testid="extensions-section">
      <SettingsNote>{t("extensions.about")}</SettingsNote>
      {said && (
        <p role="status" className="m-0 py-2 text-sm whitespace-pre-wrap">
          <Literal text={said} mono={false} preserveNewlines />
        </p>
      )}
      {sheet ? (
        <Sheet sheet={sheet} onInstall={() => void install(sheet)} onCancel={() => setSheet(null)} />
      ) : (
        <>
          {listed && rows.length === 0 && <SettingsNote>{t("extensions.none")}</SettingsNote>}
          {rows.flatMap((row) => [
            <SettingsRow
              key={row.id}
              testId={`extension-${row.id}`}
              label={
                <>
                  {row.id} {row.version}{" "}
                  {/* Neither word where the manifest was not read. */}
                  {row.version !== "" && (
                    <Badge variant="outline">{t(row.program ? "extensions.runsProgram" : "extensions.dataOnly")}</Badge>
                  )}
                </>
              }
              description={
                <>
                  {row.problem === null ? (
                    <span className="break-all">
                      {summary(row.files)}{" "}
                      {row.origin ? (
                        <Literal
                          text={t("extensions.fromGit", {
                            address: row.origin.address,
                            commit: row.origin.commit,
                            when: `${dayLabel(row.origin.at)} ${formatClock(row.origin.at)}`,
                          })}
                          mono={false}
                        />
                      ) : (
                        t("extensions.fromFolder")
                      )}
                    </span>
                  ) : (
                    <>
                      {t("extensions.notUsed")} <Literal text={row.problem} mono={false} preserveNewlines />
                    </>
                  )}
                  <Revocations revoked={row.revoked} />
                </>
              }
            >
              {row.revoked.some((r) => !r.on) && (
                <SettingsButton
                  variant="ghost"
                  size="inline"
                  label={t("extensions.turnOn.label", { id: row.id })}
                  onClick={() => void turnOn(row)}
                >
                  {t("extensions.turnOn")}
                </SettingsButton>
              )}
              {row.ours && row.problem !== null && row.revoked.every((r) => r.on) && (
                <SettingsButton
                  variant="ghost"
                  size="inline"
                  label={t("extensions.again.label", { id: row.id })}
                  onClick={() => void read(row.folder)}
                >
                  {t("extensions.again")}
                </SettingsButton>
              )}
              {row.source !== null && (
                <SettingsButton
                  variant="ghost"
                  size="inline"
                  label={t("extensions.reread.label", { id: row.id })}
                  onClick={() => void reread(row.id, row.source!)}
                >
                  {t("extensions.reread")}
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
            </SettingsRow>,
            programOf(row.id),
          ])}
          <div className="border-t py-3">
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
        </>
      )}
      {/* Kept while the sheet is up, so a cancelled one comes back to the same search. */}
      <div hidden={sheet !== null}>
        <Catalogues doing={doing} say={setSaid} onSheet={setSheet} changed={readRows} />
      </div>
    </div>
  );
}
