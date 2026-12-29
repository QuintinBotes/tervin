/**
 * The one question about the window that keeps sign-ins (#1038): what is kept, where, and who is
 * kept out, before anything is; and later why a window did not open, with Forget everything beside
 * it. The profile itself is the window's own process's, and nothing of it is here.
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CommandDialog } from "@/components/ui/command";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { STRINGS, t } from "../lib/strings";

const ask = (address: string, problem: string | null) =>
  useWorkspace.setState({ keptSignIns: { address, problem } });

const open = (address: string, make: boolean) =>
  api.browserProfileOpen(address, make).catch((e: unknown) => ask(address, describeError(e)));

/** Open `address` in the window that keeps sign-ins, or ask first where nothing is kept yet. */
export async function openSignedIn(address: string): Promise<void> {
  try {
    if ((await api.browserProfileStatus()).there) await open(address, false);
    else ask(address, null);
  } catch (e) {
    ask(address, describeError(e));
  }
}

export function KeptSignIns({ address, problem }: { address: string; problem: string | null }) {
  const [there, setThere] = useState(false);
  const [left, setLeft] = useState<string | null>(null);
  const [forgetting, setForgetting] = useState(false);
  const [sure, setSure] = useState(false);
  const first = useRef<HTMLButtonElement | null>(null);
  const close = () => useWorkspace.setState({ keptSignIns: null });
  useEffect(() => {
    // Never on Make or Forget, so that a Return still on its way presses neither.
    first.current?.focus();
    api.browserProfileStatus().then((status) => setThere(status.there), () => {});
  }, [address, problem]);

  const forget = async () => {
    if (forgetting) return;
    setForgetting(true);
    try {
      await api.browserProfileForget();
      ask(address, null);
      setLeft(null);
    } catch (e) {
      setLeft(describeError(e));
    }
    setForgetting(false);
  };

  return (
    <CommandDialog label={t(problem ? "keptSignIns.problem" : "keptSignIns.label")} onClose={close} className="w-[560px]">
      <div className="flex min-h-0 flex-col gap-2 overflow-auto px-4 py-3 text-sm" data-testid="kept-sign-ins">
        <h2 className="m-0 text-sm font-medium">{t(problem ? "keptSignIns.problem" : "keptSignIns.label")}</h2>
        {problem ? (
          <p role="alert" className="m-0 select-text">{problem}</p>
        ) : (
          (["what", "where", "agents", "programs", "not"] as const).map((part) => (
            <p key={part} className="m-0 text-pretty">{t(`keptSignIns.${part}`)}</p>
          ))
        )}
        {sure && <p role="status" className="m-0">{t("keptSignIns.settings.sure")}</p>}
        {left && <p role="alert" className="m-0 text-destructive select-text">{left}</p>}
      </div>
      <div className="flex flex-none items-center justify-end gap-2 border-t px-4 py-3">
        <Button ref={first} variant="outline" size="sm" onClick={close}>
          {t(problem ? "keptSignIns.close" : "keptSignIns.cancel")}
        </Button>
        {/* Only where the host's reason, which is English, names it as the way out: a mistyped address does not. */}
        {there && problem?.includes(STRINGS["keptSignIns.forget"]) && (
          <Button variant="destructive" size="sm" onClick={() => (sure ? void forget() : setSure(true))}>
            {t(sure ? "keptSignIns.forget.sure" : "keptSignIns.forget")}
          </Button>
        )}
        {!problem && (
          <Button
            size="sm"
            onClick={() => {
              close();
              void open(address, true);
            }}
          >
            {t("keptSignIns.make")}
          </Button>
        )}
      </div>
    </CommandDialog>
  );
}
