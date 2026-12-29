/**
 * Catalogues of extensions (spec 058, #957): the ones the person added, a search over what they
 * list, and the sheet that shows whose key signed one before it is added.
 *
 * Tervin suggests no address, and nothing here connects but Read, Read again and an entry's
 * Install. Names, descriptions, licences and reasons are an outsider's words, drawn through
 * `Literal`. Listed is not reviewed, and the page says so where the entries are.
 */

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Literal } from "@/design/tervin/Literal";
import { SettingsNote, SettingsRow } from "@/design/tervin/Settings";
import * as api from "../../lib/api";
import { t } from "../../lib/strings";
import { dayLabel, formatClock } from "../../lib/time";
import { LabelledInput } from "./bodyparts";
import { SettingsButton } from "./controls";

/** How many entries are drawn at first, and how many each press adds. */
const DRAWN = 50;

const when = (at: string) => `${dayLabel(at)} ${formatClock(at)}`;

/** What a catalogue revoked of an installed extension, in its own words, on that extension's row. */
export function Revocations({ revoked }: { revoked: api.ExtensionRevocation[] }) {
  return revoked.map((r) => (
    <span key={`${r.by} ${r.reason}`} className="block break-all">
      <Literal text={t("extensions.revoked", { by: r.by, when: when(r.at) })} mono={false} />{" "}
      <Literal text={r.reason} mono={false} /> {r.on && t("extensions.revoked.on")}
    </span>
  ));
}

/** Whose key signed it, before anything is kept. */
function AddSheet({
  sheet,
  heading,
  onAdd,
  onCancel,
}: {
  sheet: api.CatalogueSheet;
  heading: (title: string) => ReactNode;
  onAdd: () => void;
  onCancel: () => void;
}) {
  const title = t("catalogues.sheet.title");
  return (
    <section aria-label={title} data-testid="catalogue-sheet" className="flex min-w-0 flex-col gap-2 border-t py-3 text-sm">
      {heading(title)}
      <span className="break-all">
        <Literal text={sheet.address} />
      </span>
      <p className="m-0">{t("catalogues.sheet.key")}</p>
      <code className="break-all">{sheet.key}</code>
      <p className="m-0">{t("catalogues.sheet.means")}</p>
      <p className="m-0">{t("catalogues.sheet.lists", { n: sheet.entries, number: sheet.number })}</p>
      <div className="flex gap-2">
        <SettingsButton variant="primary" size="inline" onClick={onAdd}>
          {t("catalogues.sheet.add")}
        </SettingsButton>
        <SettingsButton variant="ghost" size="inline" onClick={onCancel}>
          {t("extensions.sheet.cancel")}
        </SettingsButton>
      </div>
    </section>
  );
}

/**
 * `doing` runs one request at a time and says a refusal, `say` says what happened, `onSheet` draws
 * an entry's files to answer about, `changed` reads the installed extensions again, and `heading`
 * is the title of a sheet, which takes the keyboard.
 */
export function Catalogues({
  doing,
  say,
  onSheet,
  changed,
  heading,
}: {
  doing: (what: () => Promise<void>) => Promise<void>;
  say: (text: string | null) => void;
  onSheet: (sheet: api.ExtensionSheet) => void;
  changed: () => Promise<void>;
  heading: (title: string) => ReactNode;
}) {
  const [catalogues, setCatalogues] = useState<api.Catalogue[]>([]);
  const [listed, setListed] = useState(false);
  const [sheet, setSheet] = useState<api.CatalogueSheet | null>(null);
  const [address, setAddress] = useState("");
  const [wanted, setWanted] = useState("");
  const [drawn, setDrawn] = useState(DRAWN);
  const [unread, setUnread] = useState(false);

  const list = useCallback(async () => {
    try {
      setCatalogues(await api.catalogueList());
      setListed(true);
      setUnread(false);
    } catch (e) {
      setUnread(true);
      throw e;
    }
  }, []);
  // Reads what is kept, and connects to nothing.
  useEffect(() => void list().catch(() => undefined), [list]);

  /** A read that failed can have turned something off first, so both lists are read whatever happened. */
  const act = (what: () => Promise<void>) =>
    doing(async () => {
      try {
        await what();
      } finally {
        await list();
        await changed();
      }
    });

  const look = () =>
    doing(async () => {
      say(t("extensions.git.reading", { address }));
      setSheet(await api.catalogueLook(address));
      say(null);
    });

  const add = (from: api.CatalogueSheet) =>
    act(async () => {
      setSheet(null);
      await api.catalogueAdd(from.address, from.key, from.commit);
      setAddress("");
    });

  const install = (from: api.Catalogue, entry: api.CatalogueEntry) =>
    doing(async () => {
      say(t("extensions.git.reading", { address: entry.repository }));
      onSheet(await api.catalogueFetch(from.address, entry.id, entry.sha256));
      say(null);
    });

  const words = wanted.trim().toLowerCase();
  const found = catalogues.flatMap((from) =>
    from.entries
      .filter((e) => [e.name, e.description].some((text) => text.toLowerCase().includes(words)))
      .map((entry) => ({ from, entry })),
  );
  const any = catalogues.some((c) => c.entries.length > 0);

  return (
    <div className="flex min-w-0 flex-col border-t" data-testid="catalogues">
      <h3 className="m-0 pt-3 text-sm font-medium">{t("catalogues.title")}</h3>
      <SettingsNote>{t("catalogues.about")}</SettingsNote>
      {unread ? (
        <SettingsNote>{t("catalogues.unread")}</SettingsNote>
      ) : (
        catalogues.length === 0 && <SettingsNote>{t(listed ? "catalogues.none" : "catalogues.loading")}</SettingsNote>
      )}
      {catalogues.map((c) => (
        <SettingsRow
          key={c.address}
          testId="catalogue"
          label={
            <span className="break-all">
              <Literal text={c.address} mono={false} />
            </span>
          }
          description={
            <span className="flex flex-col gap-1 break-all">
              <span>{t("catalogues.read.when", { when: when(c.at), number: c.number, n: c.entries.length })}</span>
              {c.stopped && (
                <span>
                  {t("catalogues.stopped", { when: when(c.stopped.at) })} <Literal text={c.stopped.why} mono={false} />
                </span>
              )}
              <span>{t("catalogues.key", { key: c.key })}</span>
            </span>
          }
        >
          <SettingsButton
            variant="ghost"
            size="inline"
            label={t("catalogues.read.label", { address: c.address })}
            onClick={() => void act(() => api.catalogueRead(c.address))}
          >
            {t("catalogues.read")}
          </SettingsButton>
          <SettingsButton
            variant="ghost"
            size="inline"
            label={t("extensions.remove.label", { id: c.address })}
            onClick={() => void act(() => api.catalogueRemove(c.address))}
          >
            {t("extensions.remove")}
          </SettingsButton>
        </SettingsRow>
      ))}
      {any && (
        <div className="flex min-w-0 flex-col gap-2 border-t py-3">
          <LabelledInput label={t("catalogues.search")} value={wanted} onChange={setWanted} />
          <SettingsNote>{t("catalogues.listed")}</SettingsNote>
          <p role="status" className="m-0 text-xs text-muted-foreground">
            {t("catalogues.found", { n: found.length })}{" "}
            {found.length > drawn && t("catalogues.found.first", { n: drawn })}
          </p>
          <ul className="m-0 flex list-none flex-col p-0">
            {found.slice(0, drawn).map(({ from, entry }) => (
              <li key={`${from.address} ${entry.id}`} data-testid="catalogue-entry">
                <SettingsRow
                  label={<Literal text={entry.name} mono={false} />}
                  description={
                    <span className="flex flex-col gap-1 break-all">
                      <Literal text={entry.description} mono={false} />
                      <span>
                        {entry.id} {entry.version}, <Literal text={entry.licence} mono={false} />
                      </span>
                      <Literal
                        text={t("catalogues.entry.from", { repository: entry.repository, address: from.address })}
                        mono={false}
                      />
                    </span>
                  }
                >
                  <SettingsButton
                    variant="ghost"
                    size="inline"
                    label={t("catalogues.install.label", { id: entry.id, version: entry.version, address: from.address })}
                    onClick={() => void install(from, entry)}
                  >
                    {t("catalogues.install")}
                  </SettingsButton>
                </SettingsRow>
              </li>
            ))}
          </ul>
          {found.length > drawn && (
            <div>
              <SettingsButton variant="ghost" size="inline" onClick={() => setDrawn(drawn + DRAWN)}>
                {t("catalogues.more", { n: DRAWN })}
              </SettingsButton>
            </div>
          )}
        </div>
      )}
      {sheet ? (
        <AddSheet sheet={sheet} heading={heading} onAdd={() => void add(sheet)} onCancel={() => setSheet(null)} />
      ) : (
        <div className="flex flex-col gap-2 border-t py-3">
          <LabelledInput mono label={t("catalogues.address")} value={address} onChange={setAddress} />
          <div>
            <SettingsButton variant="ghost" size="inline" testId="catalogue-look" onClick={() => void look()}>
              {t("catalogues.look")}
            </SettingsButton>
          </div>
        </div>
      )}
    </div>
  );
}
