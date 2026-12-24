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
        <Chevron aria-hidden />
        About prompt history
      </Button>
      <div
        id="prompts-about-body"
        hidden={!open}
        className="max-h-[33vh] overflow-auto p-4 text-sm text-pretty"
      >
        <p className="m-0">
          A shell records what you typed. No agent records what you <em>asked</em> in a
          form you can search.
        </p>
        <p className="mt-2 mb-0">
          Every Thread&apos;s prompts and replies are kept here, searchable by their text,
          whichever agent produced them. Reasoning passages are left out: they are long,
          model-specific, and would bury what you wrote under a model&apos;s thinking about it.
        </p>
        <div className="mt-4 text-xs text-muted-foreground">
          {/* The label names the subject, and the two sentences under it carry the
              difference: one history is kept, the other expires. */}
          <div className="mb-1 font-medium">Retention</div>
          <div>
            <strong>Commands</strong>, and the output recorded in their blocks, are kept.
            They are small and stay useful for years.
          </div>
          <div className="mt-1">
            <strong>Prompts</strong>, with the rest of the agent history, saved pane output
            and the audit log expire after a window, thirty days by default, because a transcript is
            large and stops being useful quickly. The control is at the bottom of the list.
          </div>
        </div>
      </div>
    </div>
  );
}
