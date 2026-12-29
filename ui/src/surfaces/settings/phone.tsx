/**
 * Settings, Approvals, Phone (#929): the switch, the line to run, and the one paired phone.
 *
 * Reachable is said of a phone only once one has signed in, which is the first Tervin sees of it.
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { OnOff, SettingsNote } from "@/design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { NOTE } from "./bodyparts";
import { Group } from "./controls";

/** A phone answers the code while this is open, and only the host hears it. */
const READ_AGAIN = 2000;

const when = (time: string) => new Date(time).toLocaleString();

export function PhoneSection() {
  const [now, setNow] = useState<api.PhoneStatus | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** Counts what this window asked for, so an older read never lands over a newer answer. */
  const asked = useRef(0);

  const take = async (read: Promise<api.PhoneStatus>) => {
    const mine = ++asked.current;
    setRefusal(null);
    try {
      const got = await read;
      if (mine === asked.current) setNow(got);
    } catch (e) {
      if (mine === asked.current) setRefusal(describeError(e));
    }
  };
  useEffect(() => {
    void take(api.phoneStatus());
    const timer = setInterval(() => {
      const mine = asked.current;
      // Quiet: a read that fails says nothing a press has not said.
      api.phoneStatus().then((got) => mine === asked.current && setNow(got), () => {});
    }, READ_AGAIN);
    return () => clearInterval(timer);
  }, []);

  return (
    <Group label={t("settings.phone")} hint={t("settings.phone.hint")}>
      {now && (
        <OnOff
          label={t("settings.phone.switch")}
          testId="phone-switch"
          checked={now.on}
          onChange={(on) => void take(api.phoneSwitch(on))}
        />
      )}
      {/* Mounted while empty, so a screen reader hears what went wrong. */}
      <div role="status" data-testid="phone-problem" className={NOTE}>
        {refusal ?? now?.problem}
      </div>
      <SettingsNote>{t("settings.phone.needs")}</SettingsNote>
      {now?.port != null && now.line && (
        <div className={`${NOTE} flex min-w-0 flex-col gap-1 select-text`} data-testid="phone-steps">
          <span>{t("settings.phone.open", { port: now.port })}</span>
          <span>{t("settings.phone.run")}</span>
          <pre className="m-0 overflow-auto font-mono">{now.line}</pre>
          <span>{t("settings.phone.end", { line: now.line.replace(/ serve .*$/, " serve --https=443 off") })}</span>
          <span>{t("settings.phone.address")}</span>
          <pre className="m-0 overflow-auto font-mono">{now.address}</pre>
        </div>
      )}
      {now?.asking ? (
        <Asking asking={now.asking} onAnswer={(yes) => void take(api.phonePairAnswer(now.asking!.id, yes))} />
      ) : now?.code ? (
        <div role="status" data-testid="phone-code" className="flex flex-col gap-1">
          <span className="font-mono text-xl select-text">{now.code.replace(/^(....)/, "$1 ")}</span>
          <span className={NOTE}>{t("settings.phone.code")}</span>
        </div>
      ) : null}
      {now?.phone && (
        <div data-testid="phone-paired" className="flex flex-col items-start gap-2">
          <span>{t("settings.phone.paired", { name: now.phone.name, time: when(now.phone.paired_at) })}</span>
          <span className={NOTE}>
            {now.phone.ended ??
              (now.phone.seen_at
                ? t("settings.phone.seen", { time: when(now.phone.seen_at) })
                : t("settings.phone.never"))}
          </span>
          <Button variant="outline" size="sm" onClick={() => void take(api.phoneForget())}>
            {t("settings.phone.forget")}
          </Button>
          <span className={NOTE}>{t("settings.phone.lost")}</span>
        </div>
      )}
      {now?.port != null && !now.phone && !now.asking && (
        <div>
          <Button variant="outline" size="sm" onClick={() => void take(api.phonePair())}>
            {t("settings.phone.pair")}
          </Button>
        </div>
      )}
    </Group>
  );
}

function Asking({ asking, onAnswer }: { asking: NonNullable<api.PhoneStatus["asking"]>; onAnswer: (yes: boolean) => void }) {
  return (
    <div role="group" aria-label={t("settings.phone.yours")} data-testid="phone-asking" className="flex flex-col gap-2">
      <span className="font-medium">{t("settings.phone.yours")}</span>
      <span>{t("settings.phone.asking", { name: asking.name })}</span>
      {asking.login && <span className={NOTE}>{t("settings.phone.login", { login: asking.login })}</span>}
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => onAnswer(true)}>
          {t("settings.phone.yes")}
        </Button>
        <Button variant="outline" size="sm" onClick={() => onAnswer(false)}>
          {t("settings.phone.no")}
        </Button>
      </div>
    </div>
  );
}
