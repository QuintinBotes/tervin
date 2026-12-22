/** Launchpad's rows (spec 013 US5). Presentational: every word comes from `useLaunchpad()`. */

import { Button } from "@/components/ui/button";
import { t } from "@/lib/strings";
import type { useLaunchpad } from "@/surfaces/review/useLaunchpad";
import { Said } from "./ReviewHistory";

export function LaunchpadRows({ launchpad }: { launchpad: ReturnType<typeof useLaunchpad> }) {
  return (
    <>
      <Said problem={launchpad.problem} sentence={launchpad.sentence} />
      {launchpad.done && <p role="status" className="m-0 text-xs">{launchpad.done}</p>}
      {launchpad.more && <p className="m-0 text-xs text-muted-foreground">{launchpad.more}</p>}
      {launchpad.groups.map((group) => (
        <section key={group.title} aria-label={group.title} className="flex flex-col gap-2">
          <h2 className="m-0 text-sm font-medium">{group.title}</h2>
          {group.rows.length === 0 && <p className="m-0 text-xs text-muted-foreground">{t("launchpad.none")}</p>}
          {group.rows.map((row) => (
            <div key={row.key} data-testid="launchpad-row" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-card px-3.5 py-2 select-text">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{row.title}</span>
              <span className="font-mono text-xs [overflow-wrap:anywhere] text-muted-foreground">{row.url}</span>
              {row.held && <span className="text-xs text-muted-foreground">{row.held}</span>}
              {row.take && (
                <Button variant="outline" size="sm" aria-label={row.take.label} disabled={launchpad.busy} onClick={row.take.onPress}>
                  {t("launchpad.take")}
                </Button>
              )}
            </div>
          ))}
        </section>
      ))}
      {launchpad.voice && (
        <section aria-label={launchpad.voice.ask.label} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" disabled={launchpad.voice.ask.disabled} onClick={launchpad.voice.ask.onPress}>
              {launchpad.voice.ask.label}
            </Button>
          </div>
          <p className="m-0 text-xs text-muted-foreground">{launchpad.voice.sentence}</p>
          {launchpad.voice.problem && <p role="alert" className="m-0 text-xs text-destructive [overflow-wrap:anywhere]">{launchpad.voice.problem}</p>}
          {launchpad.voice.answer && (
            <>
              <h2 className="m-0 text-sm font-medium">{launchpad.voice.answer.title}</h2>
              {launchpad.voice.answer.none && <p className="m-0 text-xs text-muted-foreground">{launchpad.voice.answer.none}</p>}
              {launchpad.voice.answer.rows.map((row) => (
                <div key={row.key} data-testid="voice-queue-row" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-card px-3.5 py-2 select-text">
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{row.title}</span>
                  <span className="font-mono text-xs [overflow-wrap:anywhere]">{row.word}</span>
                </div>
              ))}
              <p className="m-0 text-xs text-muted-foreground">{launchpad.voice.answer.more}</p>
            </>
          )}
        </section>
      )}
    </>
  );
}
