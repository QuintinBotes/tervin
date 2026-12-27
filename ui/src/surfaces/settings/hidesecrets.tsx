/** Covering keys, tokens and passwords on screen, and the person's own patterns (#981). */

import { useEffect } from "react";
import { masked, patternTrouble } from "../../lib/cover";
import { useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { TEXTAREA } from "./bodyparts";
import { Group, SwitchRow } from "./controls";

export function HideSecrets() {
  const s = useWorkspace();
  const { hideSecrets, hideSecretPatterns: patterns } = s.appearance;
  // A pattern is tried as it is kept, so that one that cannot be used is said here and at once.
  useEffect(() => void masked("-"), [hideSecrets, patterns]);
  const written = patterns.join("\n");
  return (
    <Group label={t("settings.changes.name.hideSecrets")} hint={t("cover.settings.hint")}>
      <SwitchRow
        on={hideSecrets}
        onChange={(on) => s.setAppearance({ hideSecrets: on })}
        label={t("cover.settings.switch")}
        hint={t("cover.settings.switch.hint")}
        testId="hide-secrets"
      />
      <label className="flex min-w-0 flex-col gap-1">
        <span className="text-xs font-medium text-muted-foreground">{t("cover.settings.patterns")}</span>
        <textarea
          // Kept when the field is left, not at each key: half a pattern can match everything.
          key={written}
          defaultValue={written}
          data-testid="hide-secret-patterns"
          rows={3}
          spellCheck={false}
          className={TEXTAREA}
          onBlur={(e) => {
            if (e.target.value === written) return;
            const lines = e.target.value.split("\n").filter((line) => line.trim() !== "");
            s.setAppearance({ hideSecretPatterns: [...new Set(lines)] });
          }}
        />
      </label>
      {patterns.map((pattern) => {
        const trouble = patternTrouble(pattern);
        return (
          trouble && (
            <p key={pattern} role="status" className="m-0 text-xs [overflow-wrap:anywhere]">
              {t(`cover.pattern.${trouble}`, { pattern })}
            </p>
          )
        );
      })}
    </Group>
  );
}
