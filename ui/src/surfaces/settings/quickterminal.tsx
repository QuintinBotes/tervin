/**
 * Where the quick terminal opens and when it goes (#990): under its chord in Settings,
 * Keyboard. The host reads the row at each press (`crates/tervin-app/src/quick.rs`), so a
 * change is in force at the next one.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { ChoiceRow, Group, SwitchRow } from "./controls";
import { t } from "../../lib/strings";

const KEY = "quickTerminal";

interface QuickLook {
  edge: "top" | "bottom" | "left" | "right";
  size: number;
  screen: "mouse" | "main";
  hideOnBlur: boolean;
  keepOnTop: boolean;
}

/** `Look::default()` in `quick.rs`, which `quickterminal.dom.test.tsx` holds it to. */
export const QUICK_DEFAULT: QuickLook = {
  edge: "top",
  size: 0.4,
  screen: "mouse",
  hideOnBlur: true,
  keepOnTop: true,
};

async function stored(): Promise<QuickLook> {
  const raw = await api.settingsGet(KEY);
  try {
    return { ...QUICK_DEFAULT, ...(raw ? (JSON.parse(raw) as Partial<QuickLook>) : {}) };
  } catch {
    // The host reads such a row as the default too.
    return QUICK_DEFAULT;
  }
}

const said = (e: unknown) => useWorkspace.getState().pushNotice(describeError(e));

export function QuickTerminalLook() {
  const [look, setLook] = useState<QuickLook | null>(null);
  const saving = useRef(Promise.resolve());
  const reread = useCallback(() => stored().then(setLook, said), []);
  useEffect(() => {
    void reread();
    // A saved `settings.toml` moves the row under this page, and so does another window.
    const heard = ["config://reloaded", api.SETTING_CHANGED_EVENT].map((event) => api.on(event, () => void saving.current.then(reread)));
    return () => heard.forEach((listening) => void listening.then((stop) => stop(), () => {}));
  }, [reread]);
  if (!look) return null;

  const change = (patch: Partial<QuickLook>) => {
    setLook({ ...look, ...patch });
    // Only this field, because `settings.toml` or another window may have moved another, and one
    // at a time, so a slider's steps are stored in the order they were made.
    saving.current = saving.current
      .then(() => api.settingsMerge(KEY, { fields: { set: patch } }))
      .catch((e) => {
        said(e);
        // What was not stored is not in force.
        return reread();
      });
  };
  const across = look.edge === "left" || look.edge === "right" ? "quickterminal.windowOfTheWidth" : "quickterminal.windowOfTheHeight";

  return (
    <Group
      label={t(across, { round: Math.round(look.size * 100) })}
      hint={t("quickterminal.inForceAtTheNext")}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-3" data-testid="quick-look">
        <ChoiceRow
          label={t("quickterminal.edgeOfTheScreenThe")}
          options={[
            { id: "top", label: t("quickterminal.top") },
            { id: "bottom", label: t("quickterminal.bottom") },
            { id: "left", label: t("quickterminal.left") },
            { id: "right", label: t("quickterminal.right") },
          ]}
          value={look.edge}
          onChange={(edge) => change({ edge })}
        />
        <ChoiceRow
          label={t("quickterminal.screenTheQuickTerminalOpens")}
          options={[
            { id: "mouse", label: t("quickterminal.screenWithThePointer") },
            { id: "main", label: t("quickterminal.mainScreen") },
          ]}
          value={look.screen}
          onChange={(screen) => change({ screen })}
        />
      </div>
      <input
        type="range"
        className="w-full max-w-xs accent-primary"
        // `SIZE_BOUNDS` in `quick.rs`.
        min={0.2}
        max={1}
        step={0.05}
        value={look.size}
        aria-label={t("quickterminal.quickTerminalSize")}
        onChange={(e) => change({ size: Number(e.target.value) })}
      />
      <SwitchRow
        on={look.hideOnBlur}
        onChange={(hideOnBlur) => change({ hideOnBlur })}
        label={t("quickterminal.hideWhenYouGoTo")}
        hint={t("quickterminal.itStaysWhileAQuestion")}
      />
      <SwitchRow
        on={look.keepOnTop}
        onChange={(keepOnTop) => change({ keepOnTop })}
        label={t("quickterminal.keepAboveOtherWindows")}
      />
    </Group>
  );
}
