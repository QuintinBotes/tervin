/**
 * Files the panel shows as pictures: a picture, a page of a PDF, and what an SVG's text draws (#1014).
 *
 * Always an `<img>`, from an address of this window's own memory. That is the whole safety of it: an
 * SVG in an `<img>` runs no script, follows no link and fetches nothing, and the same SVG put in the
 * page would do all three. A PDF never reaches this window; the host draws the page.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError } from "../lib/store";
import { t } from "../lib/strings";
import { Button } from "@/components/ui/button";

/** What a file that is not text is shown as, by its name. The host decides by its bytes. */
export function pictureKind(path: string): "picture" | "pdf" | null {
  const lower = path.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  return [".png", ".jpg", ".jpeg", ".gif", ".webp"].some((s) => lower.endsWith(s)) ? "picture" : null;
}

/** An SVG is text with a rendering, so it has Edit and Preview, as a document has. */
export const isSvgPath = (path: string) => path.toLowerCase().endsWith(".svg");

export function Picture({
  of,
  type,
  alt,
  size,
}: {
  of: ArrayBuffer | string;
  type?: string;
  alt: string;
  /** Its own size, where the picture does not say one. */
  size?: { width: number; height: number };
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [damaged, setDamaged] = useState(false);
  useEffect(() => {
    const made = URL.createObjectURL(new Blob([of], { type }));
    setUrl(made);
    setDamaged(false);
    return () => URL.revokeObjectURL(made);
  }, [of, type]);
  if (damaged) {
    return (
      <p className="m-0 text-sm text-muted-foreground" data-testid="picture-damaged">
        {t("viewer.picture.damaged")}
      </p>
    );
  }
  if (url === null) return null;
  return (
    <img
      src={url}
      alt={alt}
      {...size}
      className="h-auto max-w-full"
      data-testid="picture"
      onError={() => setDamaged(true)}
    />
  );
}

/** One file, read when it is opened. A refusal is the host's sentence and is the panel's to draw. */
export function PictureFile({
  path,
  kind,
  onRefused,
}: {
  path: string;
  kind: "picture" | "pdf";
  onRefused: (why: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [read, setRead] = useState<{ page: number; pages: number; bytes: ArrayBuffer } | null>(null);
  /** Why a later page is not here. The pages that can be drawn stay in reach. */
  const [missing, setMissing] = useState<string | null>(null);
  const refused = useRef(onRefused);
  refused.current = onRefused;
  const first = useRef(true);
  const name = path.slice(path.lastIndexOf("/") + 1);

  useEffect(() => {
    let current = true;
    setMissing(null);
    const asked =
      kind === "picture"
        ? api.fsReadPicture(path).then((bytes) => ({ page: 1, pages: 1, bytes }))
        : api.fsPdfPage(path, page).then((answer) => ({
            page,
            // The host puts the number of pages in front of the picture.
            pages: new DataView(answer).getUint32(0),
            bytes: answer.slice(4),
          }));
    asked.then(
      (answer) => {
        if (!current) return;
        first.current = false;
        setRead(answer);
      },
      (e) => {
        if (!current) return;
        if (first.current) refused.current(describeError(e));
        else setMissing(describeError(e));
      },
    );
    return () => {
      current = false;
    };
  }, [path, kind, page]);

  if (read === null) return <div className="text-xs text-muted-foreground">{t("viewer.reading")}</div>;
  const said = t("viewer.pdf.page", { page, pages: read.pages });
  return (
    <div className="flex min-w-0 flex-col items-start gap-3" data-testid="picture-file">
      {kind === "pdf" && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {/* Absent at an end, as every control here with nothing to do is. */}
          {page > 1 && (
            <Button size="xs" variant="outline" data-testid="pdf-previous" onClick={() => setPage(page - 1)}>
              {t("viewer.pdf.previous")}
            </Button>
          )}
          <span role="status" data-testid="pdf-page">
            {said}
            {read.page !== page && missing === null && ` ${t("viewer.reading")}`}
          </span>
          {page < read.pages && (
            <Button size="xs" variant="outline" data-testid="pdf-next" onClick={() => setPage(page + 1)}>
              {t("viewer.pdf.next")}
            </Button>
          )}
        </div>
      )}
      {missing !== null ? (
        <p className="m-0 text-sm text-muted-foreground" data-testid="pdf-missing">
          {missing}
        </p>
      ) : (
        // Not under another page's number: the one on screen goes until the one asked for is here.
        read.page === page && <Picture of={read.bytes} alt={kind === "pdf" ? `${name}, ${said}` : name} />
      )}
    </div>
  );
}
