/**
 * How terminal text is drawn, and the size of the window around it (#977). Rows of the
 * Appearance section, which draws them after the font and its size.
 */

import { useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { LOOK_BOUNDS } from "../../lib/terminallook";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FOUND_LABEL, FOUND_ROW } from "../../design/tervin/Settings";
import { ChoiceRow, Group, SwitchRow } from "./controls";
import { FromGhostty } from "./ghostty";

const RANGE = "w-full max-w-xs accent-primary";

/** The nine CSS weights, by the names fonts give them. */
const WEIGHTS: Record<string, string> = {
  100: "Thin · 100",
  get 200() { return t("terminallook.extraLight200"); },
  300: "Light · 300",
  400: "Regular · 400",
  500: "Medium · 500",
  600: "Semibold · 600",
  700: "Bold · 700",
  get 800() { return t("terminallook.extraBold800"); },
  900: "Black · 900",
};

const ZOOMS: Record<string, string> = Object.fromEntries(
  [0.8, 0.9, 1, 1.1, 1.25, 1.5].map((z) => [z, `${Math.round(z * 100)}%`]),
);

/** A menu of numbers. A value from `settings.toml` between two rows is a row of its own. */
function NumberSelect({
  label,
  value,
  items,
  other,
  onChange,
}: {
  label: string;
  value: number;
  items: Record<string, string>;
  other: string;
  onChange: (value: number) => void;
}) {
  const all: Record<string, string> = String(value) in items ? items : { ...items, [value]: other };
  return (
    <Select value={String(value)} items={all} onValueChange={(id) => id && onChange(Number(id))}>
      <SelectTrigger aria-label={label} className="w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(all)
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([id, name]) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}

export function TerminalLook() {
  const s = useWorkspace();
  const a = s.appearance;
  return (
    <>
      <Group label={t("settings.field.fontWeight")} hint={t("settings.fontWeight.hint")}>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <NumberSelect
            label={t("settings.field.fontWeight")}
            value={a.fontWeight}
            items={WEIGHTS}
            other={String(a.fontWeight)}
            onChange={(fontWeight) => s.setAppearance({ fontWeight })}
          />
          <span className="text-xs text-muted-foreground">{t("terminallook.boldText")}</span>
          <NumberSelect
            label={t("settings.field.fontWeightBold")}
            value={a.fontWeightBold}
            items={WEIGHTS}
            other={String(a.fontWeightBold)}
            onChange={(fontWeightBold) => s.setAppearance({ fontWeightBold })}
          />
        </div>
        <FromGhostty field="fontWeight" />
        <FromGhostty field="fontWeightBold" />
      </Group>
      <Group label={t("terminallook.letterSpacingScreenPx", { letterSpacing: a.letterSpacing })}>
        <input
          type="range"
          className={RANGE}
          min={LOOK_BOUNDS.letterSpacing[0]}
          max={LOOK_BOUNDS.letterSpacing[1]}
          value={a.letterSpacing}
          aria-label={t("settings.field.letterSpacing")}
          onChange={(e) => s.setAppearance({ letterSpacing: Number(e.target.value) })}
        />
      </Group>
      <Group
        label={a.minimumContrast === 1 ? t("terminallook.smallestContrastOff") : t("terminallook.smallestContrast", { minimumContrast: `${a.minimumContrast}:1` })}
        hint={t("settings.minimumContrast.hint")}
      >
        <input
          type="range"
          className={RANGE}
          min={LOOK_BOUNDS.minimumContrast[0]}
          max={LOOK_BOUNDS.minimumContrast[1]}
          step={0.5}
          value={a.minimumContrast}
          aria-label={t("settings.field.minimumContrast")}
          onChange={(e) => s.setAppearance({ minimumContrast: Number(e.target.value) })}
        />
        <FromGhostty field="minimumContrast" />
      </Group>
      <Group label={t("settings.field.interfaceZoom")} hint={t("settings.interfaceZoom.hint")}>
        <NumberSelect
          label={t("settings.field.interfaceZoom")}
          value={a.interfaceZoom}
          items={ZOOMS}
          other={`${Math.round(a.interfaceZoom * 100)}%`}
          onChange={(interfaceZoom) => s.setAppearance({ interfaceZoom })}
        />
      </Group>
      <Group label={t("terminallook.spaceBesideTextPx", { terminalPaddingX: a.terminalPaddingX })}>
        <input
          type="range"
          className={RANGE}
          min={LOOK_BOUNDS.terminalPaddingX[0]}
          max={LOOK_BOUNDS.terminalPaddingX[1]}
          value={a.terminalPaddingX}
          aria-label={t("settings.field.terminalPaddingX")}
          onChange={(e) => s.setAppearance({ terminalPaddingX: Number(e.target.value) })}
        />
        <FromGhostty field="terminalPaddingX" />
      </Group>
      <Group label={t("terminallook.spaceAboveAndBelowText", { terminalPaddingY: a.terminalPaddingY })} hint={t("settings.terminalPadding.hint")}>
        <input
          type="range"
          className={RANGE}
          min={LOOK_BOUNDS.terminalPaddingY[0]}
          max={LOOK_BOUNDS.terminalPaddingY[1]}
          value={a.terminalPaddingY}
          aria-label={t("settings.field.terminalPaddingY")}
          onChange={(e) => s.setAppearance({ terminalPaddingY: Number(e.target.value) })}
        />
        <FromGhostty field="terminalPaddingY" />
      </Group>
      <div className="flex flex-col gap-3 border-t py-3">
        <SwitchRow
          on={a.fullScreenPadding}
          onChange={(fullScreenPadding) => s.setAppearance({ fullScreenPadding })}
          label={t("settings.label.fullScreenPadding")}
          hint={t("settings.fullScreenPadding.hint")}
        />
        <SwitchRow
          on={a.compactCommands}
          onChange={(compactCommands) => s.setAppearance({ compactCommands })}
          label={t("settings.label.compactCommands")}
        />
      </div>
    </>
  );
}

/** What the mouse does in a pane (#978), beside Copy on select. */
export function TerminalMouse() {
  const s = useWorkspace();
  const a = s.appearance;
  return (
    <>
      <SwitchRow
        on={a.focusFollowsMouse}
        onChange={(focusFollowsMouse) => s.setAppearance({ focusFollowsMouse })}
        label={t("settings.label.focusFollowsMouse")}
        hint={t("settings.focusFollowsMouse.hint")}
      />
      <FromGhostty field="focusFollowsMouse" />
      <div {...FOUND_ROW} className="flex min-w-0 flex-wrap items-start gap-2">
        <span {...FOUND_LABEL}>{t("settings.label.pasteOnClick")}</span>
        <ChoiceRow
          label={t("settings.label.pasteOnClick")}
          options={[
            { id: "off", label: t("terminallook.off") },
            { id: "middle", label: t("terminallook.middleClick") },
            { id: "right", label: t("terminallook.rightClick") },
          ]}
          value={a.pasteOnClick}
          onChange={(pasteOnClick) => s.setAppearance({ pasteOnClick })}
          why={t(`settings.pasteOnClick.${a.pasteOnClick}`)}
        />
      </div>
      <FromGhostty field="pasteOnClick" />
    </>
  );
}
