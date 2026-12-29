/**
 * Whether a newer Tervin is published (#928): the switch, the last answer, and what to do about it.
 *
 * A release's own words are never drawn: the host passes on three numbers, and every sentence and
 * address here is Tervin's.
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { OnOff } from "@/design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { NOTE } from "./bodyparts";
import { Group } from "./controls";

function sentence({ answer, build }: api.NewerVersion): string {
  switch (answer.kind) {
    case "not_checked":
      return t("settings.newer.notChecked");
    case "newer":
      return t("settings.newer.newer", { latest: answer.latest, build });
    case "none_newer":
      return t(answer.ahead ? "settings.newer.ahead" : "settings.newer.same", { latest: answer.latest, build });
    case "could_not_check":
      return t("settings.newer.failed", { reason: answer.reason });
  }
}

/** The daily check and another window both write the answer while this one is open. */
const READ_AGAIN = 60_000;

export function NewerVersion() {
  const [found, setFound] = useState<api.NewerVersion | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Counts what this window asked for, so an older read never lands over a newer answer. */
  const asked = useRef(0);

  const take = async (read: Promise<api.NewerVersion>) => {
    asked.current++;
    setBusy(true);
    setRefusal(null);
    try {
      setFound(await read);
    } catch (e) {
      // The last answer would read as this one's.
      setFound((was) => was && { ...was, asked_at: null, answer: { kind: "not_checked" } });
      setRefusal(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void take(api.newerVersionRead());
    const timer = setInterval(() => {
      const mine = asked.current;
      // Quiet, so the button is not taken away once a minute.
      api.newerVersionRead().then((now) => mine === asked.current && setFound(now), () => {});
    }, READ_AGAIN);
    return () => clearInterval(timer);
  }, []);

  const answer = found?.answer;
  return (
    <Group label={t("settings.newer")} hint={t("settings.newer.hint")}>
      {found && (
        <div className="flex flex-wrap items-center gap-3">
          <OnOff
            label={t("settings.newer")}
            testId="newer-switch"
            checked={found.on}
            onChange={(on) => void take(api.newerVersionSwitch(on))}
          />
          {found.on && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void take(api.newerVersionCheck())}>
              {busy ? t("settings.newer.checking") : t("settings.newer.check")}
            </Button>
          )}
        </div>
      )}
      {/* Mounted while empty, so a screen reader hears the answer arrive. */}
      <div role="status" data-testid="newer-answer" className={NOTE}>
        {refusal ??
          (found?.on && !busy && (
            <>
              {sentence(found)}
              {found.asked_at && ` ${t("settings.newer.asked", { time: new Date(found.asked_at).toLocaleString() })}`}
            </>
          ))}
      </div>
      {found?.on && !busy && (answer?.kind === "newer" || answer?.kind === "none_newer") && (
        <div className={NOTE}>{t("settings.newer.numbers")}</div>
      )}
      {found?.on && !busy && answer?.kind === "newer" && (
        <div data-testid="newer-steps" className={`${NOTE} flex min-w-0 flex-col gap-1 select-text`}>
          <span>{t("settings.newer.steps")}</span>
          <pre className="m-0 overflow-auto font-mono">
            {`git fetch --tags\ngit checkout v${answer.latest}\npnpm install --frozen-lockfile\npnpm app:build`}
          </pre>
          <span>{t("settings.newer.releases")}</span>
          <span>{t("settings.newer.stops")}</span>
        </div>
      )}
    </Group>
  );
}
