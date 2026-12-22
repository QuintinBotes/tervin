/**
 * The ACP registry, read on one press and drawn as what somebody else published (spec 033 US5;
 * `specs/033-protocol-currency/reviews/us5-registry.md`, F5, F6 and F9).
 *
 * Choosing an entry fills the Add form at most. Nothing here adds, downloads or runs anything,
 * no URL an entry names is fetched or linked, and every published string goes through
 * {@link Literal} or {@link Published}, because it is text from the network.
 */

import { useState } from "react";
import { Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Literal } from "@/design/tervin/Literal";
import { visibleRuns } from "@/lib/layouts";
import { formatClock } from "@/lib/time";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { LIST, NOTE } from "./bodyparts";

/** One way to start one entry, as the person chose it, and the platform the host read it for. */
export interface Chosen {
  entry: api.RegistryEntry;
  distribution: api.RegistryDistribution;
  platform: string;
}

/** The Add form's one line as the words it is split into. */
export function wordsOf(command: string): string[] {
  return command.trim().split(/\s+/).filter(Boolean);
}

/** Whether a field would show every character of this. */
function shows(text: string): boolean {
  return visibleRuns(text).every((run) => typeof run === "string");
}

/** The entry's name for the form, or nothing where the field could not show it as published. */
export function nameOf(entry: api.RegistryEntry): string {
  const name = (entry.name || entry.id).trim();
  return shows(name) ? name : "";
}

/** Two clamped lines hold fewer; what is past it is marked, and is drawn whole nowhere. */
const DRAWN = 300;

/** Published text for a row, one string whatever it holds, so a hostile entry costs no elements. */
function plain(text: string): string {
  const drawn = visibleRuns(text.slice(0, DRAWN))
    .map((run) => (typeof run === "string" ? run : run.escape))
    .join("");
  return text.length > DRAWN ? `${drawn}…` : drawn;
}

function Published({ text }: { text: string }) {
  return <bdi dir="ltr">{plain(text)}</bdi>;
}

/** What a runner's distribution runs, or null for one no runner starts. */
function vectorOf(distribution: api.RegistryDistribution): string[] | null {
  if (distribution.kind !== "npx" && distribution.kind !== "uvx") return null;
  const { package: pkg, args } = distribution.value;
  return distribution.kind === "npx" ? ["npx", "-y", pkg, ...args] : ["uvx", pkg, ...args];
}

/**
 * One version of one package by name. Anything else a runner accepts (a bare name, a tag, a
 * path, a URL, a tarball) can run something other than the package the sentence would name: a
 * bare `tsc` runs whatever `tsc` the project's `node_modules` holds.
 */
function pinned(pkg: string): boolean {
  return /^(@[\w.-]+\/)?\w[\w.-]*(@|==)\d[\w.+-]*$/.test(pkg) && !/\.(tgz|tar|tar\.gz)$/i.test(pkg);
}

/** Why a runner's entry is shown and not filled, or null where {@link lineFor} has a line. */
function refusal(distribution: api.RegistryDistribution): string | null {
  if (distribution.kind !== "npx" && distribution.kind !== "uvx") return null;
  if (Object.keys(distribution.value.env).length > 0) return t("settings.registry.needsEnv");
  if (typedLine(distribution) === null) return t("settings.registry.notTypable");
  return pinned(distribution.value.package) ? null : t("settings.registry.notPinned");
}

/** The line to put in the form, or null where the form would run something else. */
export function lineFor(distribution: api.RegistryDistribution): string | null {
  return refusal(distribution) === null ? typedLine(distribution) : null;
}

/**
 * The line to put in the form, or null where the field would change it: a word its split would
 * lose or cut, or a character it could not show.
 */
function typedLine(distribution: api.RegistryDistribution): string | null {
  const vector = vectorOf(distribution);
  if (!vector) return null;
  const line = vector.join(" ");
  const back = wordsOf(line);
  const kept = back.length === vector.length && back.every((word, i) => word === vector[i]);
  return kept && shows(line) ? line : null;
}

function EnvLines({ env }: { env: Record<string, string> }) {
  const pairs = Object.entries(env);
  if (pairs.length === 0) return null;
  return (
    <>
      {pairs.map(([key, value]) => (
        <div key={key}>
          <Literal text={`${key}=${value}`} />
        </div>
      ))}
    </>
  );
}

/** What the chosen entry publishes, and what launching it would do. */
export function ChosenEntry({ chosen }: { chosen: Chosen }) {
  const { entry, distribution, platform } = chosen;
  const vector = vectorOf(distribution);
  return (
    <div role="status" data-testid="acp-registry-chosen" className={`${NOTE} mt-2 flex min-w-0 flex-col gap-1 break-words`}>
      <div>
        <Literal text={entry.name || entry.id} mono={false} />
      </div>
      {vector && (distribution.kind === "npx" || distribution.kind === "uvx") && (
        <>
          <div>
            {t("settings.registry.command")} <Literal text={vector.join(" ")} />
          </div>
          <EnvLines env={distribution.value.env} />
          {lineFor(distribution) !== null ? (
            <div>
              {t(distribution.kind === "npx" ? "settings.registry.npx" : "settings.registry.uvx", {
                package: distribution.value.package,
              })}
            </div>
          ) : (
            <div>{refusal(distribution)}</div>
          )}
        </>
      )}
      {distribution.kind === "binary" && <BinaryTarget target={distribution.value[platform]} platform={platform} />}
    </div>
  );
}

function BinaryTarget({ target, platform }: { target: api.RegistryBinary | undefined; platform: string }) {
  if (!target) return <div>{t("settings.registry.noArchive", { platform })}</div>;
  return (
    <>
      <div>
        {t("settings.registry.archive")} <Literal text={target.archive} />
      </div>
      <div>
        {target.sha256 === null ? (
          t("settings.registry.noDigest")
        ) : (
          <>
            {t("settings.registry.digest")} <Literal text={target.sha256} />
          </>
        )}
      </div>
      <div>
        {t("settings.registry.command")} <Literal text={[target.cmd, ...target.args].join(" ")} />
      </div>
      <EnvLines env={target.env} />
      {Object.keys(target.env).length > 0 && <div>{t("settings.registry.needsEnv")}</div>}
      <div>{t("settings.registry.install")}</div>
    </>
  );
}

function Row({ entry, busy, onChoose }: { entry: api.RegistryEntry; busy: boolean; onChoose: (d: api.RegistryDistribution) => void }) {
  return (
    <div data-testid="acp-registry-row" className="flex min-w-0 items-start gap-2 px-3 py-2">
      {/* A glyph of Tervin's own: the published icon would be a second request (F5). */}
      <Package aria-hidden className="mt-0.5 size-4 flex-none text-muted-foreground" />
      <div className="min-w-0 flex-1 break-words">
        <div>
          <Published text={entry.name || entry.id} />
        </div>
        {entry.version && (
          <div className={NOTE}>
            {t("settings.registry.version")} <Published text={entry.version} />
          </div>
        )}
        {[entry.description, entry.repository, entry.website ?? ""].filter(Boolean).map((text, i) => (
          <div key={i} className={`${NOTE} line-clamp-2`}>
            <Published text={text} />
          </div>
        ))}
        {entry.distributions.length === 0 && <div className={NOTE}>{t("settings.registry.noDistribution")}</div>}
        {entry.distributions.map(
          (d, i) =>
            d.kind === "other" && (
              <div key={i} className={NOTE}>
                {t("settings.registry.unknownKind")} <Published text={d.value.kind} />
              </div>
            ),
        )}
      </div>
      {entry.distributions.map(
        (d, i) =>
          d.kind !== "other" && (
            <Button
              key={i}
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={t("settings.registry.chooseFor", { kind: d.kind, name: plain(entry.name || entry.id) })}
              onClick={() => onChoose(d)}
            >
              {t("settings.registry.choose", { kind: d.kind })}
            </Button>
          ),
      )}
    </div>
  );
}

/** The button that names the host, and what came back from the last press of it. */
export function AcpRegistry({ busy, onChoose }: { busy: boolean; onChoose: (chosen: Chosen) => void }) {
  const [reading, setReading] = useState(false);
  const [read, setRead] = useState<api.RegistryRead | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  async function press() {
    setReading(true);
    setFailed(null);
    try {
      setRead(await api.acpRegistryRead());
    } catch (e) {
      // The last list stays, under the time it was read.
      setFailed(describeError(e));
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="mt-3 flex min-w-0 flex-col items-start gap-2">
      <Button variant="outline" disabled={reading} onClick={() => void press()}>
        {reading ? t("settings.registry.reading") : t("settings.registry.read")}
      </Button>
      {failed && (
        <div role="status" data-testid="acp-registry-failed" className={NOTE}>
          {failed}
        </div>
      )}
      {read && (
        <>
          <div data-testid="acp-registry-head" title={read.read_at} className={NOTE}>
            {t("settings.registry.head", { time: formatClock(read.read_at), url: read.url })}
          </div>
          {read.unreadable > 0 && (
            <div data-testid="acp-registry-unreadable" className={NOTE}>
              {t("settings.registry.unreadable", { n: read.unreadable })}
            </div>
          )}
          {read.entries.length === 0 ? (
            <div className={NOTE}>{t("settings.registry.empty")}</div>
          ) : (
            <div data-testid="acp-registry-list" className={`${LIST} max-h-96 w-full overflow-y-auto`}>
              {read.entries.map((entry, index) => (
                <Row
                  // By place: an id is published text, and nothing makes it unique.
                  key={index}
                  entry={entry}
                  busy={busy}
                  onChoose={(distribution) => onChoose({ entry, distribution, platform: read.platform })}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
