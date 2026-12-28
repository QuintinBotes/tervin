/**
 * Settings from another terminal (#1015): what was found, a tick for each line that can be taken,
 * and every other one with the reason. `fromotherterminals.ts` decides all of it.
 *
 * Nothing is read when this is drawn: the Settings search draws every group, and these are files of
 * another application.
 */

import { useRef, useState } from "react";
import * as api from "../../lib/api";
import { useMasked } from "../../lib/cover";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { ITEM, LIST, NOTE } from "./bodyparts";
import { SettingsButton } from "./controls";
import { offersOf, takeOffers, type Offer } from "./fromotherterminals";

const APPS: [api.OtherTerminal, string][] = [
  ["iterm2", "iTerm2"],
  ["terminal", "Terminal"],
  ["alacritty", "Alacritty"],
];

function Offers({
  label,
  offers,
  ticked,
  onTick,
}: {
  label: string;
  offers: Offer[];
  ticked: (offer: Offer) => boolean;
  onTick: (offer: Offer, on: boolean) => void;
}) {
  const mask = useMasked();
  if (offers.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs font-medium">{label}</span>
      <ul aria-label={label} className={`${LIST} m-0 list-none p-0`}>
        {offers.map((offer) => {
          const isCommand = offer.id.startsWith("command:");
          // What cannot be read here is not offered.
          const covered = isCommand && mask(offer.value) !== offer.value;
          return (
          <li key={offer.id} data-testid={`other-${offer.id}`}>
            <label className={ITEM}>
              <span className="w-4 flex-none">
                {offer.take && !covered && (
                  <input
                    type="checkbox"
                    aria-label={t("settings.other.offer", { to: offer.to, from: offer.from })}
                    checked={ticked(offer)}
                    onChange={(e) => onTick(offer, e.target.checked)}
                  />
                )}
              </span>
              <span className="w-40 flex-none">
                {offer.to}
                <span className={`${NOTE} block break-words`}>{offer.from}</span>
              </span>
              <span className="min-w-0 flex-1 break-words">
                {isCommand ? (
                  <code className="whitespace-pre-wrap font-mono text-xs">{mask(offer.value)}</code>
                ) : (
                  offer.value
                )}
                {(covered || offer.note) && (
                  <span className={`${NOTE} block`}>
                    {covered ? t("settings.other.command.covered") : offer.note}
                  </span>
                )}
              </span>
            </label>
          </li>
          );
        })}
      </ul>
    </div>
  );
}

export function OtherTerminalsSection() {
  const s = useWorkspace();
  const [read, setRead] = useState<{ app: string; found: api.OtherTerminalFound } | null>(null);
  /** Only what the person touched. The rest stands as the line itself says. */
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [said, setSaid] = useState("");
  const status = useRef<HTMLParagraphElement>(null);
  const offers = read && offersOf(read.app, read.found, s);

  const look = async (app: api.OtherTerminal, name: string, choose: boolean) => {
    setSaid("");
    try {
      // So that a profile that is there already is said to be.
      if (useWorkspace.getState().terminalProfiles === null) await s.refreshTerminalProfiles();
      const found = await api.otherTerminalSettings(app, choose);
      if (found === null) return;
      setTicks({});
      setRead({ app: name, found });
    } catch (e) {
      setSaid(describeError(e));
    }
  };

  const ticked = (offer: Offer): boolean => {
    if (!(ticks[offer.id] ?? offer.ticked)) return false;
    // A command is nothing without its profile.
    const { take } = offer;
    return take?.kind !== "command" || ticks[take.profile] === true;
  };
  const tick = (offer: Offer, on: boolean) => {
    const also = on && offer.take?.kind === "command" ? { [offer.take.profile]: true } : {};
    setTicks((now) => ({ ...now, ...also, [offer.id]: on }));
  };
  const take = async () => {
    const all = offers ? [...offers.settings, ...offers.keys, ...offers.profiles] : [];
    const chosen = all.filter((o) => o.take && ticked(o));
    const answer = chosen.length === 0 ? t("settings.other.nothing") : await takeOffers(chosen);
    setSaid(answer);
    status.current?.focus();
  };

  const count = offers?.left.reduce((n, l) => n + l.names.length, 0) ?? 0;
  return (
    <div className="flex min-w-0 flex-col gap-3 py-3">
      <p className={`${NOTE} m-0 max-w-[68ch]`}>{t("settings.other.hint")}</p>
      <ul className={`${LIST} m-0 list-none p-0`}>
        {APPS.map(([app, name]) => (
          <li key={app} className={ITEM}>
            <span className="min-w-0 flex-1">{name}</span>
            <SettingsButton
              variant="ghost"
              size="inline"
              testId={`other-read-${app}`}
              label={t("settings.other.readNamed", { app: name })}
              onClick={() => void look(app, name, false)}
            >
              {t("settings.other.read")}
            </SettingsButton>
            <SettingsButton
              variant="ghost"
              size="inline"
              testId={`other-choose-${app}`}
              label={t("settings.other.chooseNamed", { app: name })}
              onClick={() => void look(app, name, true)}
            >
              {t("settings.other.choose")}
            </SettingsButton>
          </li>
        ))}
      </ul>
      {read && offers && (
        <>
          <p className={`${NOTE} m-0 break-words`} data-testid="other-files">
            {read.found.files.length === 0
              ? t("settings.other.none", { app: read.app })
              : read.found.files
                  .map(({ path, problem }) => (problem ? t("settings.other.partly", { path, problem }) : path))
                  .join(", ")}
          </p>
          <Offers label={t("settings.other.settings", { app: read.app })} offers={offers.settings} ticked={ticked} onTick={tick} />
          <Offers label={t("settings.other.keys", { app: read.app })} offers={offers.keys} ticked={ticked} onTick={tick} />
          <Offers label={t("settings.other.profiles", { app: read.app })} offers={offers.profiles} ticked={ticked} onTick={tick} />
          {count > 0 && (
            <details className="min-w-0">
              <summary className="cursor-pointer text-xs">{t("settings.other.left", { n: count })}</summary>
              <ul
                aria-label={t("settings.other.leftList", { app: read.app })}
                className={`${LIST} mt-2 list-none p-0`}
              >
                {offers.left.map((group, at) => (
                  <li key={at} className={ITEM} data-testid="other-left">
                    <span className="min-w-0 flex-1 break-words">
                      {group.names.join(", ")}
                      <span className={`${NOTE} block`}>{[group.at, group.why].filter(Boolean).join(". ")}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {[...offers.settings, ...offers.keys, ...offers.profiles].some((o) => o.take) && (
            <div>
              <SettingsButton variant="primary" testId="other-take" onClick={() => void take()}>
                {t("settings.other.take")}
              </SettingsButton>
            </div>
          )}
        </>
      )}
      {/* Takes the keyboard after a press, because the button can be gone once all is taken. */}
      <p ref={status} role="status" tabIndex={-1} data-testid="other-status" className="m-0 text-xs">
        {said}
      </p>
    </div>
  );
}
