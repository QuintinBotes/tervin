/**
 * The microphone is on (#1037): a glyph and a word, over every surface and every sheet, for as long
 * as the host has it open. No switch hides it.
 *
 * The live region holds the word and not what is heard: a screen reader that read the words back
 * would be heard by the microphone.
 */

import { Mic, MicOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { dropDictation, toggleDictation, useDictation, type Dictating } from "@/lib/dictation";
import { useWorkspace } from "@/lib/store";
import { t } from "@/lib/strings";

const WORD = {
  asking: "dictation.mark.asking",
  on: "dictation.mark.on",
  closing: "dictation.mark.closing",
} as const;

export function DictationMark() {
  const now = useDictation((s) => s.now);
  return (
    <>
      <span role="status" className="sr-only" data-testid="dictation-said">
        {now && t(WORD[now.phase])}
      </span>
      {now && <Mark now={now} />}
    </>
  );
}

function Mark({ now }: { now: Dictating }) {
  const { target, phase, language, heard } = now;
  const pane = useWorkspace((s) => (target.kind === "pane" ? s.panes[target.paneId]?.name : undefined));
  const on = phase === "on";
  const Glyph = on ? Mic : MicOff;
  return (
    <div
      data-testid="dictation-mark"
      data-phase={phase}
      // The words go to what has the keyboard, so a press here must not take it.
      onMouseDown={(e) => e.preventDefault()}
      className="tv fixed top-2 left-1/2 z-[210] flex w-[min(32rem,90vw)] -translate-x-1/2 flex-col gap-1 rounded-xl border bg-popover px-3 py-2 text-popover-foreground shadow-md"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Glyph aria-hidden className={`size-4 flex-none ${on ? "text-primary" : "text-muted-foreground"}`} />
        <span className="text-sm font-medium">{t(WORD[phase])}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {target.kind === "composer" ? t("dictation.mark.composer") : (pane ?? t("dictation.mark.pane"))}
          {language && ` · ${language}`}
        </span>
        {on && (
          <Button size="xs" variant="outline" onClick={() => toggleDictation(null)}>
            {t("dictation.mark.stop")}
          </Button>
        )}
        {phase !== "closing" && (
          <Button size="xs" variant="ghost" onClick={dropDictation}>
            {t(on ? "dictation.mark.discard" : "dictation.mark.cancel")} <Kbd>{t("dictationMark.esc")}</Kbd>
          </Button>
        )}
      </div>
      {heard && <p className="m-0 line-clamp-3 text-sm break-words">{heard}</p>}
    </div>
  );
}
