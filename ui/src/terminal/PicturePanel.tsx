/**
 * A picture pasted into a pane (#979): the program there gets a path, typed with no Return.
 *
 * On this Mac the picture is a file by the time the path is typed. For a pane that `ssh` took to a
 * host it has to be copied there, so what would be copied and where is shown whole, and nothing is
 * sent before Copy is pressed: `crates/tervin-app/src/remote/picture.rs` has the argument.
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "../components/BlocksPanel";
import { paneImageCopy, paneImageOffer, type PictureSheet } from "../lib/api";
import { MAX_PANE_IMAGE, readImage, type AttachedImage } from "../lib/images";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

export interface HeldPicture {
  backendId: string;
  image: AttachedImage;
  sheet: PictureSheet;
}

/** Types a path at the pane with no Return, and answers why it could not. */
type Insert = (path: string) => string | null;

const say = (text: string) => useWorkspace.getState().pushNotice(text);

/** Make a pasted picture a path at the pane, or hand `show` the sheet for the host the pane is on. */
export async function placePicture(
  backendId: string | null,
  file: File,
  insert: Insert,
  show: (held: HeldPicture) => void,
): Promise<void> {
  if (backendId === null) return say(t("picture.noPane"));
  try {
    const image = await readImage(file, MAX_PANE_IMAGE);
    const offer = await paneImageOffer(backendId, image.data);
    if (offer.kind === "host") return show({ backendId, image, sheet: offer.sheet });
    const why = insert(offer.path);
    if (why !== null) say(why);
    else if (offer.unseen) say(t("picture.unseen"));
  } catch (e) {
    say(describeError(e));
  }
}

export function PicturePanel({ held, insert, onClose }: { held: HeldPicture; insert: Insert; onClose: () => void }) {
  const { backendId, image, sheet } = held;
  const [error, setError] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const sheetBox = panel.current;
    // The pane cuts off what is outside it, so in a short one the buttons are reached by scrolling.
    const pane = sheetBox?.parentElement?.parentElement?.getBoundingClientRect();
    if (sheetBox && pane && pane.height > 0)
      sheetBox.style.maxHeight = `${Math.max(80, pane.bottom - sheetBox.getBoundingClientRect().top - 8)}px`;
    sheetBox?.focus();
    return () => {
      mounted.current = false;
    };
  }, []);

  function copy() {
    setCopying(true);
    setError(null);
    paneImageCopy(backendId, sheet, image.data).then(
      (still) => {
        const at = t("picture.copied", { alias: sheet.alias, path: sheet.path });
        // Closed while it was copied: the person is told, and nothing is typed behind their back.
        if (!mounted.current) return say(at);
        const why = still ? insert(sheet.path) : t("picture.left");
        if (why !== null) say(`${at} ${why}`);
        onClose();
      },
      (e: unknown) => {
        if (!mounted.current) return say(describeError(e));
        setCopying(false);
        setError(describeError(e));
      },
    );
  }

  const facts = [
    [t("picture.to"), `${sheet.alias} (${sheet.resolved})`],
    [t("picture.hostKeys"), sheet.hostKeys.join("\n")],
    [t("picture.file"), sheet.path],
    [t("picture.runs"), sheet.commandLine],
  ] as const;
  return (
    <div className="relative z-10 h-0">
      <section
        ref={panel}
        tabIndex={-1}
        aria-label={t("picture.title", { alias: sheet.alias })}
        data-testid="picture-sheet"
        // The pane takes the keyboard back on any press inside it.
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
        className="absolute inset-x-3 top-2 flex max-h-[70vh] flex-col gap-2 overflow-auto rounded-lg border border-terminal-border bg-terminal-card p-3 font-sans text-sm text-terminal-foreground outline-none"
      >
        <h3 className="font-medium">{t("picture.title", { alias: sheet.alias })}</h3>
        <img
          src={`data:${image.media_type};base64,${image.data}`}
          alt={t("picture.alt", { size: formatBytes(sheet.bytes) })}
          className="max-h-32 self-start rounded-md border border-terminal-border object-contain"
        />
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
          <dt className="text-terminal-muted">{t("picture.size")}</dt>
          <dd>{formatBytes(sheet.bytes)}</dd>
          {facts.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-terminal-muted">{name}</dt>
              <dd dir="ltr" className="font-mono break-all whitespace-pre-wrap select-text">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        {[...sheet.crosses, t("picture.host.known", { alias: sheet.alias }), t("picture.then")].map((line) => (
          <p key={line} className="text-terminal-muted">
            {line}
          </p>
        ))}
        <p role="status" className="empty:hidden">
          {error ?? (copying ? t("picture.copying", { alias: sheet.alias }) : null)}
        </p>
        <div className="flex gap-2">
          {!copying && error === null && (
            <Button size="sm" onClick={copy}>
              {t("picture.copy", { alias: sheet.alias })}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t("farshell.close")}
          </Button>
        </div>
      </section>
    </div>
  );
}
