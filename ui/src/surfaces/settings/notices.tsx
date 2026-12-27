/**
 * Settings, Notifications: how a macOS notice goes out (#976): how long a command counts as
 * long, a sound per kind, the Dock, and quiet hours. Which notices are posted at all is
 * `macos.tsx`'s rows, and Slack is `notifications.tsx`'s.
 */
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { OnOff } from "../../design/tervin/Settings";
import type * as api from "../../lib/api";
import { t } from "../../lib/strings";
import { Group, SettingRow } from "./controls";
import { useNotificationSettings } from "./notifications";

/** Seconds, from "I looked away" to a build somebody leaves for lunch. */
const LENGTHS = [10, 30, 60, 300, 900, 3600];

function lengthName(seconds: number): string {
  return seconds >= 60 && seconds % 60 === 0
    ? t("notices.minutes", { n: seconds / 60 })
    : t("notices.seconds", { n: seconds });
}

const SOUNDS = [
  { id: "approval", label: t("notices.sound.approval") },
  { id: "password", label: t("notices.sound.password") },
  { id: "threadEnd", label: t("notices.sound.threadEnd") },
  { id: "longCommand", label: t("notices.sound.longCommand") },
  { id: "program", label: t("notices.sound.program") },
] as const;

/**
 * A time of day. Saved when the field is left, because typing `07:30` passes through three
 * other times; one left incomplete goes back to what is stored.
 */
function TimeOfDay({
  label,
  value,
  testId,
  onSave,
}: {
  label: string;
  value: string;
  testId: string;
  onSave: (next: string) => void;
}) {
  // The host answers `22:00:00`.
  const stored = value.slice(0, 5);
  return (
    <Input
      key={stored}
      type="time"
      aria-label={label}
      data-testid={testId}
      className="w-28"
      defaultValue={stored}
      onBlur={(e) => {
        const next = e.currentTarget.value.slice(0, 5);
        if (!next) e.currentTarget.value = stored;
        else if (next !== stored) onSave(next);
      }}
    />
  );
}

export function NoticeOptions() {
  const { notifications, save } = useNotificationSettings();
  if (!notifications) return null;
  const { longCommandSecs, sounds, dockBounce, quietHours } = notifications.prefs;
  const setQuiet = (change: Partial<api.QuietHours>) =>
    void save((prefs) => ({ ...prefs, quietHours: { ...prefs.quietHours, ...change } }));
  // One from settings.toml may be any number.
  const lengths = [...new Set([...LENGTHS, longCommandSecs])].sort((a, b) => a - b);
  const names = Object.fromEntries(lengths.map((n) => [String(n), lengthName(n)]));

  return (
    <Group label={t("notices.how")}>
      <div>
        <SettingRow testId="notice-length" label={t("notices.length")} why={t("notices.length.line")}>
          <Select
            value={String(longCommandSecs)}
            items={names}
            onValueChange={(next) => {
              if (next) void save((prefs) => ({ ...prefs, longCommandSecs: Number(next) }));
            }}
          >
            <SelectTrigger aria-label={t("notices.length")} className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {lengths.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {lengthName(n)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
        {SOUNDS.map(({ id, label }) => (
          <SettingRow key={id} testId={`notice-sound-${id}`} label={label}>
            <OnOff
              label={label}
              checked={sounds[id]}
              onChange={(on) =>
                void save((prefs) => ({ ...prefs, sounds: { ...prefs.sounds, [id]: on } }))
              }
            />
          </SettingRow>
        ))}
        <SettingRow testId="notice-dock" label={t("notices.dock")} why={t("notices.dock.line")}>
          <OnOff
            label={t("notices.dock")}
            checked={dockBounce}
            onChange={(on) => void save((prefs) => ({ ...prefs, dockBounce: on }))}
          />
        </SettingRow>
        <SettingRow testId="notice-quiet" label={t("notices.quiet")} why={t("notices.quiet.line")}>
          {quietHours.on && (
            <>
              <TimeOfDay
                label={t("notices.quiet.from")}
                testId="notice-quiet-from"
                value={quietHours.from}
                onSave={(from) => setQuiet({ from })}
              />
              <span className="text-xs text-muted-foreground">{t("notices.quiet.until")}</span>
              <TimeOfDay
                label={t("notices.quiet.to")}
                testId="notice-quiet-to"
                value={quietHours.to}
                onSave={(to) => setQuiet({ to })}
              />
            </>
          )}
          <OnOff
            label={t("notices.quiet")}
            checked={quietHours.on}
            onChange={(on) => setQuiet({ on })}
          />
        </SettingRow>
      </div>
    </Group>
  );
}
