/**
 * The Ghostty config in Settings (#968): the one switch, what each value in force came from, the
 * keys taken over, and every line that is not used with the reason. `lib/ghostty.ts` decides all of it.
 */

import { APPEARANCE_NAMES } from "../../lib/settingshistory";
import {
  GHOSTTY_FIELDS,
  ghosttyLayer,
  type GhosttyField,
  type GhosttyNote,
} from "../../lib/ghostty";
import { formatChord } from "../../lib/keymap";
import { useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { Kbd } from "@/components/ui/kbd";
import { ITEM, LIST, NOTE } from "./bodyparts";
import { Group, SettingsButton, SwitchRow } from "./controls";

/** Under a control whose value is Ghostty's: which line it is. Nothing where it is Tervin's. */
export function FromGhostty({ field }: { field: GhosttyField }) {
  const ghostty = useWorkspace((s) => s.ghostty);
  const source = ghostty.read?.sources[field];
  if (!source || !(field in ghostty.beneath)) return null;
  return (
    <div className={NOTE} data-testid={`from-ghostty-${field}`}>
      {source.map(({ line, at }) => t("settings.ghostty.from", { line, at })).join(". ")}
    </div>
  );
}

function Where({ note }: { note: GhosttyNote }) {
  return (
    <span className="block min-w-0 flex-1 break-words">
      <code className="font-mono text-xs">{note.line}</code>
      <span className={`${NOTE} block`}>
        {note.at}
        {note.why && `. ${note.why}`}
      </span>
    </span>
  );
}

export function GhosttySection() {
  const s = useWorkspace();
  const { read, beneath } = s.ghostty;
  const layer = read && ghosttyLayer(read.keys, s.keybindings, s.customKeybindings);
  const unused = read && layer ? [...read.unused, ...layer.unused] : [];
  return (
    <Group label={t("settings.ghostty")} hint={t("settings.ghostty.hint")}>
      <SwitchRow
        on={s.appearance.ghosttyConfig}
        onChange={(ghosttyConfig) => s.setAppearance({ ghosttyConfig })}
        label={t("settings.ghostty.switch")}
        testId="ghostty-config"
      />
      {read && layer && (
        <>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className={NOTE} data-testid="ghostty-files">
              {read.files.length === 0
                ? t("settings.ghostty.none")
                : read.files.map((f) => (f.problem ? `${f.path} (${f.problem})` : f.path)).join(", ")}
            </span>
            <SettingsButton
              variant="ghost"
              size="inline"
              onClick={() => void s.readGhostty()}
            >
              {t("settings.ghostty.again")}
            </SettingsButton>
          </div>

          {GHOSTTY_FIELDS.some((f) => read.sources[f]) && (
            <ul aria-label={t("settings.ghostty.values")} className={`${LIST} m-0 list-none p-0`}>
              {GHOSTTY_FIELDS.map((field) => {
                const source = read.sources[field];
                if (!source) return null;
                const name = t(APPEARANCE_NAMES[field]);
                return (
                  <li key={field} className={ITEM} data-testid={`ghostty-value-${field}`}>
                    <span className="w-40 flex-none">{name}</span>
                    <span className="min-w-0 flex-1">
                      {source.map((note) => (
                        <Where key={note.at} note={note} />
                      ))}
                    </span>
                    {field in beneath ? (
                      <span className={NOTE}>{t("settings.ghostty.inUse")}</span>
                    ) : field === "themeId" && !read.themes[s.ghostty.dark ? "dark" : "light"] ? (
                      <span className={NOTE}>{t("settings.ghostty.otherMode")}</span>
                    ) : (
                      <>
                        <span className={NOTE}>{t("settings.ghostty.tervins")}</span>
                        <SettingsButton
                          variant="ghost"
                          size="inline"
                          label={t("settings.ghostty.takeNamed", { name })}
                          onClick={() => s.takeFromGhostty(field)}
                        >
                          {t("settings.ghostty.take")}
                        </SettingsButton>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {layer.used.length > 0 && (
            <ul aria-label={t("settings.ghostty.keys")} className={`${LIST} m-0 list-none p-0`}>
              {layer.used.map(({ key, label, took }) => (
                <li key={key.keys} className={ITEM} data-testid="ghostty-key">
                  <span className="w-40 flex-none">
                    <Kbd>{formatChord(key.keys)}</Kbd>
                  </span>
                  <span className="min-w-0 flex-1">
                    {label}
                    <span className={`${NOTE} block`}>
                      {key.note.at}
                      {key.note.why && `. ${key.note.why}`}
                      {took.length > 0 && `. ${t("settings.ghostty.took", { names: took.join(", ") })}`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}

          {unused.length > 0 && (
            <details className="min-w-0">
              <summary className="cursor-pointer text-xs">
                {t("settings.ghostty.unused", { n: unused.length })}
              </summary>
              <ul aria-label={t("settings.ghostty.unusedList")} className={`${LIST} mt-2 list-none p-0`}>
                {unused.map((note, index) => (
                  // The same line can be named twice, for two reasons.
                  <li key={index} className={ITEM} data-testid="ghostty-unused">
                    <Where note={note} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </Group>
  );
}
