/** Settings, Notifications: which sound a notice makes and how loud (#1011). */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { SettingsNote } from "../../design/tervin/Settings";
import { SettingRow } from "./controls";

export function NoticeSoundRows() {
  const [sound, setSound] = useState<api.NoticeSound | null>(null);
  // Where the slider stands while it is dragged. Saved when it is let go: each save writes a file.
  const [dragged, setDragged] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const say = (e: unknown) => setError(describeError(e));
  useEffect(() => {
    const read = () => void api.noticeSound().then(setSound, say);
    read();
    // Another window can have chosen since.
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, []);
  if (!sound) return error && <SettingsNote>{error}</SettingsNote>;

  const change = (next: Promise<api.NoticeSound>) => {
    setError(null);
    void next
      // Refused, so what is drawn goes back to what is kept.
      .catch((e) => (say(e), api.noticeSound()))
      .then(setSound, say)
      .finally(() => setDragged(null));
  };
  const names: Record<string, string> = {
    default: t("notices.which.default"),
    ...Object.fromEntries(sound.system.map((name) => [name, name])),
    ...(sound.own || sound.name === "own" ? { own: t("notices.which.own") } : {}),
  };
  const volume = dragged ?? sound.volume;
  const saveVolume = () => {
    if (dragged === null || dragged === sound.volume) return;
    // Taken as saved now, or leaving the slider would save what letting go of it just did.
    setSound({ ...sound, volume: dragged });
    change(api.noticeSoundSave({ volume: dragged }));
  };

  return (
    <div>
      {error && <SettingsNote>{error}</SettingsNote>}
      <SettingRow testId="notice-which" label={t("notices.which")} why={t("notices.which.line")}>
        <Select
          value={sound.name}
          items={names}
          onValueChange={(name) => {
            if (name) change(api.noticeSoundSave({ name }));
          }}
        >
          <SelectTrigger aria-label={t("notices.which")} className="w-36">
            {/* One from settings.toml may name no sound this Mac has. */}
            <SelectValue>{names[sound.name] ?? sound.name}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Object.entries(names).map(([name, label]) => (
              <SelectItem key={name} value={name}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" onClick={() => change(api.noticeSoundChoose())}>
          {t("notices.which.choose")}
        </Button>
      </SettingRow>
      {sound.problem && (
        <p role="status" className="m-0 pb-3 text-xs text-muted-foreground">
          {sound.problem}
        </p>
      )}
      {/* The alert sound that stands in for one that cannot be played has no volume either. */}
      {sound.name !== "default" && !sound.problem && (
        <SettingRow testId="notice-volume" label={t("notices.volume")} why={t("notices.volume.line")}>
          <input
            type="range"
            className="w-36 accent-primary"
            min={10}
            max={100}
            step={5}
            value={volume}
            aria-label={t("notices.volume")}
            aria-valuetext={`${volume}%`}
            onChange={(e) => setDragged(Number(e.target.value))}
            onPointerUp={saveVolume}
            onKeyUp={saveVolume}
            onBlur={saveVolume}
          />
          <span className="text-xs text-muted-foreground tabular-nums">{volume}%</span>
          <Button variant="outline" size="sm" onClick={() => void api.noticeSoundPlay().catch(say)}>
            {t("notices.which.play")}
          </Button>
        </SettingRow>
      )}
    </div>
  );
}
