/**
 * The names of the spaces, before the strip (#930). Drawn only where there are two or more.
 *
 * Presentational. `SpaceNames` reads the store. A name takes a tab or a pane dropped on it, which
 * the drags find by `data-space`.
 */

import { useEffect, useRef, useState } from "react";
import { Pause, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/strings";

export interface SpaceTab {
  id: string;
  name: string;
  /** Panes there waiting on you. */
  waiting: number;
  /** What you type reaches a pane there. */
  broadcast: boolean;
}

export function SpaceTabs({
  spaces,
  here,
  onGo,
  onRename,
}: {
  spaces: SpaceTab[];
  here: string | undefined;
  onGo: (id: string) => void;
  onRename: (id: string, name: string) => void;
}) {
  const [renaming, setRenaming] = useState<string | null>(null);
  // Return and Escape give the keyboard back to the name the field stood in place of, as the
  // rename of a tab does. A blur does not: it went where the person pressed.
  const back = useRef<string | null>(null);
  useEffect(() => {
    if (renaming !== null || back.current === null) return;
    document.querySelector<HTMLElement>(`[data-space="${CSS.escape(back.current)}"]`)?.focus();
    back.current = null;
  }, [renaming]);
  return (
    <div
      role="group"
      aria-label={t("space.strip")}
      className="mr-auto flex max-w-[40%] flex-none items-center gap-0.5 overflow-x-auto border-r border-border px-2"
    >
      {spaces.map(({ id, name, waiting, broadcast }) =>
        renaming === id ? (
          <Input
            key={id}
            autoFocus
            aria-label={t("space.rename")}
            defaultValue={name}
            className="h-6 w-28 text-xs"
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter" && !event.nativeEvent.isComposing) onRename(id, event.currentTarget.value);
              else if (event.key !== "Escape") return;
              back.current = id;
              setRenaming(null);
            }}
            onBlur={() => setRenaming(null)}
          />
        ) : (
          <Button
            key={id}
            data-space={id}
            variant={id === here ? "secondary" : "ghost"}
            size="xs"
            className="data-drop:ring-2 data-drop:ring-primary"
            aria-pressed={id === here}
            title={t("space.help")}
            onClick={() => onGo(id)}
            onDoubleClick={() => setRenaming(id)}
          >
            <span className="max-w-32 truncate">{name}</span>
            {waiting > 0 && (
              <span className="tv-tab-waiting items-center gap-1">
                <Pause aria-hidden />
                {t("space.waiting", { n: waiting })}
              </span>
            )}
            {broadcast && (
              <span data-space-broadcast className="inline-flex flex-none items-center gap-1">
                <Radio aria-hidden />
                {t("app.tabBroadcast")}
              </span>
            )}
          </Button>
        ),
      )}
    </div>
  );
}
