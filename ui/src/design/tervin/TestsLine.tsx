import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/strings";
import { cn } from "@/lib/utils";
import type { TestsLine as Line } from "@/surfaces/review/testsline";

/** "✗ Tests: 23 passed, 1 failed", the command it came from, and "Show failed test". */
export function TestsLine({ tests, testId = "tests-line" }: { tests: Line; testId?: string }) {
  return (
    <span data-testid={testId} className="inline-flex flex-wrap items-center gap-2.5 text-sm">
      <span className={cn("inline-flex items-center gap-1.5", tests.failed ? "text-destructive" : "text-success")}>
        {tests.failed ? <X aria-hidden className="size-3.5" /> : <Check aria-hidden className="size-3.5" />}
        {tests.text}
      </span>
      <span className="font-mono text-xs text-muted-foreground">{tests.from}</span>
      {tests.show && (
        <Button variant="link" size="xs" className="h-auto p-0" onClick={tests.show}>
          {t("review.tests.show")}
        </Button>
      )}
    </span>
  );
}
