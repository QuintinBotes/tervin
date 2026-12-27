/** The picture behind the terminal (#995): choosing it, how strong it is, and why it is not drawn. */

import { useEffect, useState } from "react";
import { findPalette, toXtermTheme } from "../../design/themes";
import * as api from "../../lib/api";
import { describeError, terminalIsDark, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import {
  chooseTerminalPicture,
  forgetTerminalPicture,
  loadTerminalPicture,
  strongestPicture,
  useTerminalPicture,
} from "../../lib/terminalimage";
import { Group, SettingsButton, SwitchRow } from "./controls";

export function TerminalImage() {
  const s = useWorkspace();
  const a = s.appearance;
  const picture = useTerminalPicture(a.terminalImage);
  const dark = terminalIsDark(a, s.systemAppearance);
  const [limit, setLimit] = useState<number | null>(null);
  // An effect, because the theme's tokens are read off the root after its class has moved.
  useEffect(() => {
    setLimit(
      picture.status === "ready"
        ? strongestPicture(toXtermTheme(findPalette(a.themeId)), picture.extremes)
        : null,
    );
  }, [picture, a.themeId, dark, s.customPalettes, s.extensionPalettes]);

  const choose = async () => {
    try {
      if (await chooseTerminalPicture()) s.setAppearance({ terminalImage: true });
    } catch (e) {
      s.pushNotice(describeError(e));
    }
  };
  const remove = async () => {
    try {
      await api.terminalImageRemove();
      s.setAppearance({ terminalImage: false });
      forgetTerminalPicture();
    } catch (e) {
      s.pushNotice(describeError(e));
    }
  };

  const strength = Math.min(a.terminalImageStrength, limit ?? a.terminalImageStrength);
  const why =
    picture.status === "failed"
      ? t("settings.terminalImage.failed", { why: picture.why })
      : limit === 0
        ? t("settings.terminalImage.noRoom", { palette: findPalette(a.themeId).name })
        : null;
  return (
    <Group label={t("settings.label.terminalImage")} hint={t("settings.terminalImage.hint")}>
      <SwitchRow
        on={a.terminalImage}
        label={t("settings.label.terminalImage")}
        onChange={(terminalImage) => {
          s.setAppearance({ terminalImage });
          // Read again at each switch on, so a copy that was put back is found.
          if (terminalImage) void loadTerminalPicture();
          else forgetTerminalPicture();
        }}
      />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <SettingsButton variant="ghost" size="inline" onClick={() => void choose()}>
          Choose a picture
        </SettingsButton>
        <SettingsButton variant="ghost" size="inline" onClick={() => void remove()}>
          Remove the copy
        </SettingsButton>
      </div>
      {why && (
        <div role="status" className="text-xs text-muted-foreground">
          {why}
        </div>
      )}
      {limit !== null && limit > 0 && (
        <>
          <div>{`${t("settings.field.terminalImageStrength")} · ${strength}%`}</div>
          <input
            type="range"
            className="w-full max-w-xs accent-primary"
            min={1}
            max={limit}
            value={strength}
            aria-label={t("settings.field.terminalImageStrength")}
            onChange={(e) => s.setAppearance({ terminalImageStrength: Number(e.target.value) })}
          />
          <div className="text-xs text-muted-foreground">
            {t("settings.terminalImage.limit", { limit: String(limit), palette: findPalette(a.themeId).name })}
          </div>
        </>
      )}
    </Group>
  );
}
