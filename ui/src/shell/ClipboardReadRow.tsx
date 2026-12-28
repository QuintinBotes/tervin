import { Button } from "../components/ui/button";
import { paneWords } from "../lib/spaces";
import { describeHost, useWorkspace, type ClipboardRead } from "../lib/store";
import { t } from "../lib/strings";

/**
 * A program asks to read the clipboard, or was refused because its host may not ask (#1025).
 *
 * The size and not the text: the page never has the text. Neither button is styled as the
 * expected one, as in the row for a clipboard write.
 */
export function ClipboardReadRow({ read }: { read: ClipboardRead }) {
  const at = useWorkspace((s) => paneWords(s, read.paneId)) ?? "";
  const answer = useWorkspace((s) => s.answerClipboardRead);
  const where = describeHost(read.host);
  return (
    <div
      data-testid="clipboard-read"
      className="flex min-w-0 flex-wrap items-center gap-1.5 bg-accent px-3 py-1.5 text-[12px]"
    >
      <span className="size-1.5 flex-none rounded-full bg-foreground" aria-hidden="true" />
      <span className="flex min-w-60 flex-1 flex-col gap-1 text-pretty">
        <span>
          {read.bytes !== null
            ? t("clipboardRead.ask", { at, where, bytes: read.bytes })
            : t("clipboardRead.offer", { at, where })}
        </span>
        {read.host === "local" && <span className="text-muted-foreground">{t("app.remote.noHost")}</span>}
      </span>
      <Button variant="outline" size="sm" data-testid="clipboard-read-no" onClick={() => answer(read.id, false)}>
        {read.bytes !== null ? t("clipboardRead.refuse") : t("clipboardRead.keepRefusing")}
      </Button>
      <Button variant="outline" size="sm" data-testid="clipboard-read-yes" onClick={() => answer(read.id, true)}>
        {read.bytes !== null ? t("clipboardRead.handOver") : t("clipboardRead.mayAsk")}
      </Button>
    </div>
  );
}
