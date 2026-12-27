/**
 * The line that makes a shell inside `ssh`, a container or another shell say what it runs (#994).
 *
 * It is shown whole, and one press sends it: `crates/tervin-app/src/far_shell.rs` has the argument
 * and does the sending, the Return included. Nothing here can press one. Send does not take the
 * keyboard as this opens, so a Return meant for the shell sends nothing.
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Runs } from "@/design/tervin/Literal";
import { farShellOffer, farShellSetUp, type FarShellOffer } from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

const HISTORY = { bash: "farshell.history.bash", zsh: "farshell.history.zsh" } as const;

export function FarShellPanel({ backendId, onClose }: { backendId: string; onClose: () => void }) {
  const [offer, setOffer] = useState<FarShellOffer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const mounted = useRef(true);

  function show() {
    setError(null);
    setOffer(null);
    farShellOffer(backendId).then(
      (made) => mounted.current && setOffer(made),
      (e) => mounted.current && setError(describeError(e)),
    );
  }

  useEffect(() => {
    mounted.current = true;
    panel.current?.focus();
    show();
    return () => {
      mounted.current = false;
    };
  }, [backendId]); // eslint-disable-line react-hooks/exhaustive-deps -- once for each shell

  function send(line: string) {
    setSending(true);
    farShellSetUp(backendId, line).then(
      () => mounted.current && onClose(),
      (e) => {
        // Closed while it waited, and the person is still owed the answer.
        if (!mounted.current) return useWorkspace.getState().pushNotice(describeError(e));
        setSending(false);
        // One press spends the line, so another press needs another.
        setOffer(null);
        setError(describeError(e));
      },
    );
  }

  const history = HISTORY[offer?.shell as keyof typeof HISTORY] ?? "farshell.history.unknown";
  return (
    <div className="relative z-10 h-0">
      <section
        ref={panel}
        tabIndex={-1}
        aria-label={t("farshell.title")}
        data-testid="far-shell"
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
        <h3 className="font-medium">{t("farshell.title")}</h3>
        {offer && (
          <>
            <p>
              {t("farshell.sends")}{" "}
              <code className="font-mono [overflow-wrap:anywhere]">
                <Runs text={offer.command} />
              </code>
            </p>
            <pre
              data-testid="far-shell-line"
              dir="ltr"
              className="rounded-md border border-terminal-border p-2 font-mono text-xs break-all whitespace-pre-wrap"
            >
              {offer.line}
            </pre>
            <p className="text-terminal-muted">{t("farshell.changes")}</p>
            <p className="text-terminal-muted">{t(history)}</p>
            <p className="text-terminal-muted">{t("farshell.word")}</p>
          </>
        )}
        <p role="status" className="empty:hidden">
          {error ?? (sending && offer ? t("farshell.waiting", { n: offer.waitSeconds }) : null)}
        </p>
        <div className="flex gap-2">
          {offer && (
            <Button size="sm" disabled={sending} onClick={() => send(offer.line)}>
              {t("farshell.send")}
            </Button>
          )}
          {error && (
            <Button size="sm" onClick={show}>
              {t("farshell.again")}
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
