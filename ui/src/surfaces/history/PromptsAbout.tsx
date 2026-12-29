import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "../../lib/strings";

export function PromptsAbout() {
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div className="tv flex flex-none flex-col border-t">
      {/* `aria-expanded` with `aria-controls`: the id is a claim a reader follows, and one
          written without the other is one that can go missing without anything saying so.
          History's About control beside it takes the same shape. */}
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-controls="prompts-about-body"
        data-testid="prompts-about"
        title={open ? t("history.about.hide") : t("history.about.show")}
        onClick={() => setOpen((v) => !v)}
        className="justify-start self-start text-muted-foreground"
      >
        <Chevron aria-hidden />{t("promptsAbout.aboutPromptHistory")}</Button>
      <div
        id="prompts-about-body"
        hidden={!open}
        className="max-h-[33vh] overflow-auto p-4 text-sm text-pretty"
      >
        <p className="m-0">{t("promptsAbout.aShellRecordsWhatYou")}{" "}<em>{t("promptsAbout.asked")}</em>{" "}{t("promptsAbout.inAFormYouCan")}</p>
        <p className="mt-2 mb-0">{t("promptsAbout.everyThreadsPromptsAndReplies")}</p>
        <div className="mt-4 text-xs text-muted-foreground">
          {/* The label names the subject, and the two sentences under it carry the
              difference: one history is kept, the other expires. */}
          <div className="mb-1 font-medium">{t("promptsAbout.retention")}</div>
          <div>
            <strong>{t("promptsAbout.commands")}</strong>{t("promptsAbout.andTheOutputRecordedIn")}</div>
          <div className="mt-1">
            <strong>{t("promptsAbout.prompts")}</strong>{t("promptsAbout.withTheRestOfThe")}</div>
        </div>
      </div>
    </div>
  );
}
