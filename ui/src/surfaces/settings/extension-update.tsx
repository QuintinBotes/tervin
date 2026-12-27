/**
 * An update to an installed extension (spec 058, #958): the row's two presses, and what the sheet
 * says differs from the version in use.
 *
 * What is newly asked for is drawn before any file, because a long diff is where one more ask goes
 * unread. Everything that names a file, a command or a line of one is an outsider's words.
 */

import { useState } from "react";
import { DiffView } from "@/design/tervin/DiffView";
import { Literal } from "@/design/tervin/Literal";
import * as api from "../../lib/api";
import { t } from "../../lib/strings";
import { LabelledInput } from "./bodyparts";
import { SettingsButton } from "./controls";
import { COMMAND, Confinement, Reason } from "./extension-program";

/** Where files are from, in the middle of a sentence. */
export function sourceWords(from: api.ExtensionSource | null): string {
  if (from === null) return t("extensions.source.unknown");
  if ("folder" in from) return t("extensions.source.folder", { folder: from.folder });
  return t("extensions.source.git", { address: from.address, commit: from.commit });
}

/** Whether these files are somebody else's than the installed ones, as far as Tervin can see. */
export const newPublisher = (update: api.ExtensionChanges) =>
  update.publisher === "another_repository" || update.publisher === "elsewhere";

/** Whether a check found anything to ask about. */
export const differs = (update: api.ExtensionChanges | null) =>
  update === null || update.files.length > 0 || newPublisher(update);

const numberOf = (from: api.ExtensionSource | null) => (from && "address" in from ? from.repository : null);

/** Whose the files are. Nothing for a folder that is the same one. */
export function PublisherLine({ sheet, update }: { sheet: api.ExtensionSheet; update: api.ExtensionChanges }) {
  const now = String(numberOf(sheet.origin) ?? "");
  const said = {
    same_folder: null,
    same_repository: t("extensions.update.sameRepository", { now }),
    another_repository: t("extensions.update.anotherRepository", { was: String(numberOf(update.from) ?? ""), now }),
    elsewhere: t("extensions.update.elsewhere", { source: sourceWords(update.from) }),
    not_known: t("extensions.update.notKnown"),
  }[update.publisher];
  if (said === null) return null;
  return (
    <p data-testid="extension-publisher" className={`m-0 break-all ${newPublisher(update) ? "font-medium" : ""}`}>
      <Literal text={said} mono={false} />
    </p>
  );
}

function Command({ says, command }: { says: string; command: string }) {
  return (
    <>
      <p className="m-0 font-medium">{says}</p>
      <pre className={COMMAND}>
        <Literal text={command} />
      </pre>
    </>
  );
}

function ChangedFile({ file }: { file: api.ExtensionFileChange }) {
  const { was, now } = file;
  const said = [
    was === null && t("extensions.update.added"),
    now === null && t("extensions.update.gone"),
    now?.executable && !was?.executable && t("extensions.update.madeExecutable"),
    was?.executable && now && !now.executable && t("extensions.update.notExecutable"),
    file.shown === "same_bytes" && t("extensions.update.sameBytes"),
    file.shown === "not_text" && t("extensions.update.notText"),
    file.shown === "too_long" && t("extensions.update.tooLong"),
    file.shown === "not_compared" && t("extensions.update.notCompared"),
  ].filter((line) => typeof line === "string");
  return (
    <li data-testid="extension-change" className="flex min-w-0 flex-col gap-1 border-t pt-2">
      <Literal text={file.path} />
      {said.length > 0 && <span>{said.join(" ")}</span>}
      {file.shown !== "text" && (
        <span className="flex flex-col text-xs break-all text-muted-foreground">
          {was && <span>{t("extensions.update.hash.was", { hash: was.sha256 })}</span>}
          {now && <span>{t("extensions.update.hash.now", { hash: now.sha256 })}</span>}
        </span>
      )}
      {file.hunks.length > 0 && (
        <div className="overflow-hidden rounded-md border">
          <DiffView hunks={file.hunks} outsider />
        </div>
      )}
    </li>
  );
}

/** What stays as it is until the person presses Update, and what is kept then. */
export function UntilTaken({ sheet, update }: { sheet: api.ExtensionSheet; update: api.ExtensionChanges }) {
  const ran = update.command ? update.command.was !== null : sheet.program !== null;
  return (
    <p className="m-0">
      {t(update.files.length === 0 ? "extensions.update.untilSame" : "extensions.update.until", { version: update.version })}{" "}
      {ran && t("extensions.update.untilProgram")}
    </p>
  );
}

/** Everything that differs from the version in use, what it newly asks for first. */
export function WhatDiffers({ sheet, update }: { sheet: api.ExtensionSheet; update: api.ExtensionChanges }) {
  const { version, command, asks, wider, dropped, files } = update;
  return (
    <section aria-label={t("extensions.update.differs", { version })} data-testid="extension-update" className="flex min-w-0 flex-col gap-2">
      {command?.was === null && command.now !== null && (
        <Command says={t("extensions.update.program.new", { version })} command={command.now} />
      )}
      {wider !== null && (
        <div data-testid="extension-wider">
          <p className="m-0 font-medium">{t("extensions.update.wider")}</p>
          <Confinement of={wider} />
        </div>
      )}
      {asks.length > 0 && (
        <>
          <p className="m-0 font-medium">{t("extensions.update.asks")}</p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {asks.map((ask) => (
              <li key={ask.ask} data-testid="extension-new-ask" className="flex min-w-0 flex-col">
                <span>
                  <code>{ask.ask}</code> {ask.means} {ask.off && t("extensions.update.off")}
                </span>
                <Reason text={ask.reason} />
              </li>
            ))}
          </ul>
        </>
      )}
      {command && command.was !== null && command.now !== null && (
        <>
          <Command says={t("extensions.update.program.was")} command={command.was} />
          <Command says={t("extensions.update.program.now")} command={command.now} />
        </>
      )}
      {command && command.was !== null && command.now === null && (
        <Command says={t("extensions.update.program.gone")} command={command.was} />
      )}
      {dropped.length > 0 && (
        <p className="m-0">
          {t("extensions.update.dropped")} <code>{dropped.join(", ")}</code>
        </p>
      )}
      {asks.length === 0 && wider === null && command === null && sheet.program !== null && <p className="m-0">{t("extensions.update.nothingNew")}</p>}
      <p className="m-0">{files.length === 0 ? t("extensions.update.noFile", { version }) : t("extensions.update.files", { n: files.length, version })}</p>
      {update.not_compared !== null && (
        <p className="m-0">
          <Literal text={t("extensions.update.failed", { why: update.not_compared })} mono={false} />
        </p>
      )}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {files.map((file) => (
          <ChangedFile key={file.path} file={file} />
        ))}
      </ul>
    </section>
  );
}

/** Under an extension: a check of one whose copy is as it was agreed to, which connects only on its press, and the way back. */
export function UpdateRow({
  row,
  onCheck,
  onBack,
}: {
  row: api.ExtensionRow;
  onCheck: (revision: string | null) => void;
  onBack: (previous: NonNullable<api.ExtensionRow["previous"]>) => void;
}) {
  const { id, previous } = row;
  // The host compares with no other: one that changed or was revoked has no check.
  const origin = row.problem === null || row.off ? row.origin : null;
  const git = origin && "address" in origin ? origin : null;
  // A commit names the files that are already here, so it is left for the person to write another.
  const [revision, setRevision] = useState(git && git.revision?.toLowerCase() !== git.commit ? (git.revision ?? "") : "");
  if (origin === null && previous === null) return null;
  return (
    <div data-testid={`extension-update-${id}`} className="flex min-w-0 flex-col gap-2 pb-3 pl-4 text-sm">
      {origin && (
        <div className="flex flex-wrap items-end gap-2">
          {git && (
            <LabelledInput
              mono
              className="flex-[0_1_16rem]"
              label={t("extensions.update.revision", { id })}
              value={revision}
              onChange={setRevision}
            />
          )}
          <SettingsButton
            variant="ghost"
            size="inline"
            label={t("extensions.update.check.label", { id })}
            onClick={() => onCheck(git && revision)}
          >
            {t("extensions.update.check")}
          </SettingsButton>
        </div>
      )}
      {previous && (
        <div className="flex min-w-0 flex-col items-start gap-1">
          <span className="break-all">
            <Literal
              text={t("extensions.previous", {
                version: previous.version,
                digest: previous.digest,
                source: sourceWords(previous.origin),
              })}
              mono={false}
            />
          </span>
          <SettingsButton
            variant="ghost"
            size="inline"
            label={t("extensions.previous.back.label", { id, version: previous.version })}
            onClick={() => onBack(previous)}
          >
            {t("extensions.previous.back", { version: previous.version })}
          </SettingsButton>
        </div>
      )}
    </div>
  );
}
