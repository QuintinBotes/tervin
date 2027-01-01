/**
 * The quick terminal's window: one `TerminalPane` with no chrome around it.
 *
 * Its own entry point (`quick.html`) rather than `App` with a flag, and the reason is
 * every listener `App` holds. Events from the host are broadcast to every webview, so a
 * second `App` would run every trigger's commands a second time, answer `ctl open-tab` in
 * a window with no tabs, and save its one pane over the workspace's session. Nothing
 * here imports `App`, so there is nothing of that to isolate; `quick.dom.test.tsx` fails
 * if it ever does. The one pane filters every pane and Block event by its own backend id,
 * as every pane does.
 *
 * What it does not do, on purpose: save or restore a session (`bootstrapped` is never set,
 * so the store's `saveSession` refuses), move the project root (no tab, so the store's
 * focus-follower has no focused pane to follow), or accept a dropped file (the host builds
 * the window without a drop handler).
 */

import React, { useEffect, useLayoutEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import "./design/fonts.css";
import "./design/tailwind.css";
import "./design/app.css";
import { TerminalPane } from "./components/TerminalPane";
import { CopyCovered } from "./design/tervin/CopyCovered";
import { applyTheme, rereadSetting, useWorkspace, type Pane } from "./lib/store";
import { followLanguage, speakFirst, useSpokenTag } from "./lib/language";
import * as api from "./lib/api";
import { keepZeroTimersPrompt } from "./terminal/hiddentimers";

keepZeroTimersPrompt();

/** Best-effort: without the host's answer the window hides, and the question is there on its return. */
const keepWhileAsking = (asking: boolean) => void api.quickTerminalHold(asking).catch(() => {});

/**
 * The quick terminal's one pane.
 *
 * It opens in your home directory rather than the workspace's project: the chord is
 * pressed from any application, about whatever that application was showing, and the
 * project open in the other window is not evidence of what that was.
 */
export function QuickTerminal() {
  useSpokenTag();
  useEffect(followLanguage, []);
  const appearance = useWorkspace((s) => s.appearance);
  const systemAppearance = useWorkspace((s) => s.systemAppearance);
  const [paneId, setPaneId] = useState<string | null>(null);
  const [paneAsks, setPaneAsks] = useState(false);
  const copyAsks = useWorkspace((s) => s.pendingCopy != null);
  useEffect(() => keepWhileAsking(paneAsks || copyAsks), [paneAsks, copyAsks]);

  // The same tokens `App` writes, so the pane is drawn in the chrome the workspace is in.
  // A layout effect for `App`'s reason: the pane reads the `dark` class in its own effects.
  useLayoutEffect(() => {
    applyTheme(appearance, systemAppearance);
    const root = document.documentElement;
    root.style.setProperty("--font-mono", appearance.fontFamily);
    root.style.setProperty("--font-mono-size", `${appearance.fontSize}px`);
    root.style.setProperty("--font-mono-line-height", String(appearance.lineHeight));
  }, [appearance, systemAppearance]);

  // What Settings, in another window, or a saved `settings.toml` changed.
  useEffect(() => {
    const heard = [
      api.on<api.SettingChanged>(api.SETTING_CHANGED_EVENT, (p) => void rereadSetting(p.key, p.emptiesPasteHistory)),
      api.on<api.ConfigReloaded>("config://reloaded", (p) => {
        if (p.file !== "settings" || !p.applied) return;
        void useWorkspace.getState().loadAppearance({ records: p.recorder === api.windowLabel() });
      }),
    ];
    return () => heard.forEach((listening) => void listening.then((stop) => stop(), () => {}));
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      await useWorkspace.getState().loadAppearance();
      const home = await api
        .environment()
        .then((environment) => environment.home)
        .catch(() => null);
      if (!live) return;
      const pane: Pane = {
        id: crypto.randomUUID(),
        title: "Quick terminal",
        // "." is the host's answer for a home it could not name: its own directory.
        cwd: home ?? ".",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      };
      // In `panes` and in no tab. A tab would make it the focused pane, and the store
      // follows the focused pane's directory by moving the project root, which is the
      // workspace window's and not this one's to move.
      useWorkspace.setState({ panes: { [pane.id]: pane } });
      setPaneId(pane.id);
    })();
    return () => {
      live = false;
    };
  }, []);

  if (paneId === null) return null;
  return (
    // The terminal's own tokens: the window is nothing but the well, so there is no chrome
    // for the ground to belong to.
    <div
      data-testid="quick-terminal"
      className="bg-terminal text-terminal-foreground"
      style={{ position: "fixed", inset: 0, display: "flex" }}
    >
      <TerminalPane paneId={paneId} active onFocus={() => {}} onAsking={setPaneAsks} />
      <CopyCovered />
    </div>
  );
}

const root = document.getElementById("quick-root");
if (root) {
  void speakFirst().finally(() =>
    ReactDOM.createRoot(root).render(
      <React.StrictMode>
        <QuickTerminal />
      </React.StrictMode>,
    ),
  );
}
