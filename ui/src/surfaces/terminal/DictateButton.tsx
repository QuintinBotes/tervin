/** The composer's Dictate (#1037), drawn while the switch in Settings is on. */

import { Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toggleDictation, useDictation } from "@/lib/dictation";
import { useWorkspace } from "@/lib/store";
import { t } from "@/lib/strings";

export function DictateButton() {
  const offered = useWorkspace((s) => s.appearance.dictation);
  const threadId = useWorkspace((s) => s.activeThreadId);
  const on = useDictation((s) => s.now !== null);
  if (!offered) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      data-testid="composer-dictate"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => toggleDictation({ kind: "composer", threadId })}
    >
      <Mic aria-hidden />
      {t(on ? "dictation.button.stop" : "dictation.button")}
    </Button>
  );
}
