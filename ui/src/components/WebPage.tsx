/**
 * One web page as context, by two presses (#1017): Fetch asks the site for it, and Attach stages
 * the text that was shown. Nothing else calls either, and an address reaches this field only by
 * being typed or pasted.
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CommandDialog } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import * as api from "../lib/api";
import { handOver } from "../lib/attach";
import { formatBytes } from "./BlocksPanel";
import { plainText } from "../lib/plaintext";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

export function WebPage() {
  const setWebPage = useWorkspace((s) => s.setWebPage);
  const [address, setAddress] = useState("");
  const [page, setPage] = useState<api.WebPageText | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);
  const field = useRef<HTMLInputElement | null>(null);
  useEffect(() => field.current?.focus(), []);

  const fetch = async () => {
    if (fetching) return;
    setFetching(true);
    setProblem(null);
    // What is on screen is what Attach attaches, so an earlier page does not wait behind a new one.
    setPage(null);
    try {
      setPage(await api.webPageFetch(address));
    } catch (e) {
      setProblem(describeError(e));
    }
    setFetching(false);
  };

  const attach = (shown: api.WebPageText) => {
    // The site alone in the label, which another program may read from the timeline: the rest of
    // an address can be private. Never the title, which is the page's own claim of what it is.
    const site = new URL(shown.address).host;
    handOver({ kind: "text", label: t("webPage.webPage", { site }), name: plainText(shown.address), text: shown.text });
    setWebPage(false);
  };

  return (
    <CommandDialog label={t("webpage.label")} onClose={() => setWebPage(false)} className="w-[700px]">
      <form
        className="flex flex-none items-center gap-2 border-b px-3 py-2"
        onSubmit={(event) => {
          event.preventDefault();
          void fetch();
        }}
      >
        <Input
          ref={field}
          aria-label={t("webpage.address")}
          placeholder="https://"
          value={address}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(event) => setAddress(event.target.value)}
        />
        <Button type="submit" variant="outline" size="sm">
          {t("webpage.fetch")}
        </Button>
      </form>
      <div role="status" className="flex-none px-3 pt-2 text-xs text-muted-foreground">
        {fetching ? t("webpage.fetching") : page ? t("webpage.shown") : t("webpage.before")}
      </div>
      {problem && (
        <p role="alert" className="m-0 px-3 pt-2 text-xs text-foreground select-text">
          {problem}
        </p>
      )}
      {page && (
        <>
          <div className="flex min-w-0 flex-none flex-col gap-0.5 px-3 pt-2 text-xs select-text">
            {page.title && <span className="text-sm text-foreground">{page.title}</span>}
            <span className="font-mono break-all text-foreground">{plainText(page.address)}</span>
            <span className="text-muted-foreground">
              {[t("webpage.size", { size: formatBytes(page.bytes) }), page.cut && t("webpage.cut")]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
          <pre
            data-testid="webpage-text"
            tabIndex={0}
            role="region"
            aria-label={t("webpage.text")}
            className="m-3 min-h-0 flex-1 overflow-auto rounded-lg border p-2.5 font-mono text-xs whitespace-pre-wrap outline-none select-text focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {page.text}
          </pre>
        </>
      )}
      <div className="mt-2 flex flex-none items-center justify-end gap-2 border-t px-3 py-2">
        <Button variant="outline" size="sm" onClick={() => setWebPage(false)}>
          {t("webpage.close")}
        </Button>
        {page && (
          <Button size="sm" data-testid="webpage-attach" onClick={() => attach(page)}>
            {t("webpage.attach")}
          </Button>
        )}
      </div>
    </CommandDialog>
  );
}
