import { focusedHost } from "../lib/hostpane";
import { useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

/**
 * Above what shows this Mac while the focused pane is on another machine (spec 057, US3): the
 * two can hold the same path, and nothing else on the surface says which one is drawn.
 */
export function HostNote({ of }: { of: "files" | "git" | "review" }) {
  const host = useWorkspace(focusedHost);
  if (!host) return null;
  return (
    <p className="flex-none border-b px-4 py-2 text-xs text-pretty" data-testid={`host-note-${of}`}>
      {t(`host.here.${of}`, { host })}
    </p>
  );
}
