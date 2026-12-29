import { Button } from "@/components/ui/button";
import { Literal } from "@/design/tervin/Literal";
import { focusedHost, focusedKept } from "../lib/hostpane";
import { holdHost } from "../lib/hostread";
import { useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

/** The machine and folder a window is about, on it for as long as it is open. */
export function HostPlace({ host, folder }: { host: string; folder: string }) {
  return (
    <p data-testid="host-place" className="m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">
      {t("hostBoard.place", { host })} <Literal text={folder} />
    </p>
  );
}

/**
 * Above what shows this Mac while the focused pane is on another machine (spec 057, US3): the
 * two can hold the same path, and nothing else on the surface says which one is drawn. Where the
 * pane is a shell kept there, it offers that machine's files, Git or Board instead.
 */
export function HostNote({ of }: { of: "files" | "git" | "review" | "board" }) {
  const host = useWorkspace(focusedHost);
  const session = useWorkspace(focusedKept);
  if (!host) return null;
  return (
    <div className="flex-none border-b px-4 py-2 text-xs" data-testid={`host-note-${of}`}>
      <p className="m-0 text-pretty">{t(`host.here.${of}`, { host })}</p>
      {session && (
        <Button
          size="xs"
          variant="outline"
          className="mt-1.5"
          onClick={() => {
            if (of === "board") {
              useWorkspace.getState().showBoard("tasks");
              return holdHost(session, { board: true });
            }
            holdHost(session, { at: "sheet", problem: null, view: of === "files" ? "files" : "changes" });
            if (of === "review") useWorkspace.getState().setRepositoryColumn(true);
          }}
        >
          {t(`hostRead.open.${of}`, { host })}
        </Button>
      )}
    </div>
  );
}
