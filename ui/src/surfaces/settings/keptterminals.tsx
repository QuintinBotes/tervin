/**
 * The terminals that go on without the window (#992): the switch, and the list with a Stop on
 * each. The list is what the process holding them answered now, so it is the same after a
 * relaunch, and it names what an older Tervin still holds too.
 */

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { ITEM, LIST, NOTE } from "./bodyparts";
import { Group, SwitchRow, TextField } from "./controls";

export function KeptTerminals() {
  const keep = useWorkspace((s) => s.appearance.keepTerminals);
  const prefix = useWorkspace((s) => s.appearance.attachPrefix);
  const restores = useWorkspace((s) => s.appearance.restoreSession);
  const setAppearance = useWorkspace((s) => s.setAppearance);
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const [terminals, setTerminals] = useState<api.KeptTerminal[]>();
  const [problem, setProblem] = useState<string>();
  const [ending, setEnding] = useState<string>();
  const [busy, setBusy] = useState<string>();

  const read = useCallback(
    () =>
      api.keptTerminals().then(
        (rows) => {
          setTerminals(rows);
          setProblem(undefined);
        },
        // An unread list is not an empty one, so what was drawn does not stay either.
        (e) => {
          setTerminals(undefined);
          setProblem(describeError(e));
        },
      ),
    [],
  );
  useEffect(() => {
    void read();
  }, [read]);

  async function stop(id: string) {
    setBusy(id);
    setEnding(undefined);
    await api.keptTerminalEnd(id).catch((e) => pushNotice(describeError(e)));
    await read();
    setBusy(undefined);
  }

  const row = {
    on: keep && restores,
    onChange: (keepTerminals: boolean) => setAppearance({ keepTerminals }),
    label: t("settings.label.keepTerminals"),
    hint: t("settings.keepTerminals.next"),
  };
  return (
    <Group label={t("settings.keepTerminals")} hint={t("settings.keepTerminals.hint")}>
      {restores ? (
        <SwitchRow {...row} />
      ) : (
        <SwitchRow {...row} disabled disabledReason={t("settings.keepTerminals.needsRestore")} />
      )}
      <div className="flex items-center gap-2">
        <span className={`${NOTE} flex-1`} role="status">
          {problem ??
            (terminals &&
              (terminals.length === 0
                ? t("settings.keepTerminals.none")
                : t("settings.keepTerminals.attach")))}
        </span>
        <Button size="xs" variant="ghost" onClick={() => void read()}>
          {t("settings.keepTerminals.readAgain")}
        </Button>
      </div>
      {!!terminals?.length && (
        <div className={LIST}>
          {terminals.map((one) => {
            const name = one.program ?? t("settings.keepTerminals.unnamed");
            const where =
              one.at ??
              (one.tab === null
                ? t("settings.keepTerminals.notShown")
                : t("settings.keepTerminals.tab", { n: one.tab }));
            return (
              <div key={one.pane_id} data-testid="kept-terminal" className={`${ITEM} flex-wrap`}>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{name}</span>
                  <span className={`${NOTE} [overflow-wrap:anywhere] select-text`}>
                    {[where, one.cwd, one.pane_id].filter(Boolean).join(" · ")}
                  </span>
                  {!one.showable && (
                    <span className={NOTE}>{t("settings.keepTerminals.otherVersion")}</span>
                  )}
                </div>
                {ending === one.pane_id ? (
                  <>
                    <Button size="xs" variant="destructive" onClick={() => void stop(one.pane_id)}>
                      {t("settings.keepTerminals.sure")}
                    </Button>
                    <Button size="xs" variant="outline" onClick={() => setEnding(undefined)}>
                      {t("settings.keepTerminals.keep")}
                    </Button>
                  </>
                ) : (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={busy !== undefined}
                    aria-label={t("settings.keepTerminals.stopOne", { name: `${name}, ${where}` })}
                    onClick={() => setEnding(one.pane_id)}
                  >
                    {t(busy === one.pane_id ? "settings.keepTerminals.stopping" : "settings.keepTerminals.stop")}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
      <TextField
        label={t("settings.label.attachPrefix")}
        value={prefix}
        onChange={(attachPrefix) => setAppearance({ attachPrefix })}
        placeholder="ctrl+b"
        spellCheck={false}
        note={t("settings.attachPrefix.hint")}
      />
    </Group>
  );
}
