/**
 * Where the quick terminal opens and when it goes (#990): under its chord in Settings,
 * Keyboard. The host reads the row at each press (`crates/tervin-app/src/quick.rs`), so a
 * change is in force at the next one.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { ChoiceRow, Group, SwitchRow } from "./controls";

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
  const across = look.edge === "left" || look.edge === "right" ? "width" : "height";

  return (
    <Group
      label={`Quick terminal window · ${Math.round(look.size * 100)}% of the screen's ${across}`}
      hint="In force at the next press of its key. It covers neither the menu bar nor the Dock."
    >
      <div className="flex min-w-0 flex-wrap items-center gap-3" data-testid="quick-look">
        <ChoiceRow
          label="Edge of the screen the quick terminal opens at"
          options={[
            { id: "top", label: "Top" },
            { id: "bottom", label: "Bottom" },
            { id: "left", label: "Left" },
            { id: "right", label: "Right" },
          ]}
          value={look.edge}
          onChange={(edge) => change({ edge })}
        />
        <ChoiceRow
          label="Screen the quick terminal opens on"
          options={[
            { id: "mouse", label: "Screen with the pointer" },
            { id: "main", label: "Main screen" },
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
        aria-label="Quick terminal size"
        onChange={(e) => change({ size: Number(e.target.value) })}
      />
      <SwitchRow
        on={look.hideOnBlur}
        onChange={(hideOnBlur) => change({ hideOnBlur })}
        label="Hide when you go to another window"
        hint="It stays while a question of its own is open."
      />
      <SwitchRow
        on={look.keepOnTop}
        onChange={(keepOnTop) => change({ keepOnTop })}
        label="Keep above other windows"
      />
    </Group>
  );
}
