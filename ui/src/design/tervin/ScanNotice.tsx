/**
 * What publish-guard said of the publish or commit an approval is about, without refusing it
 * (spec 026 US1): that it has no config, so it checked nothing. The sentence is the plugin's.
 *
 * Nothing is drawn where it said nothing. The plugin is silent about a clean scan and about an
 * owner it does not protect alike, so its silence is neither "checked" nor "not protected". A
 * finding is never here either: it refuses the action before any approval opens.
 */

import { Badge } from "@/components/ui/badge";
import type { ApprovalRequest } from "@/lib/api";
import { t } from "@/lib/strings";
import { Literal } from "./Literal";

export function ScanNotice({ request }: { request: ApprovalRequest }) {
  if (!request.scan_notice) return null;
  return (
    <div data-testid="approval-publish-guard" className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
      <span className="font-mono">publish-guard</span>
      <Badge variant="outline">{t("stack.partial")}</Badge>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <Literal text={request.scan_notice} mono={false} />
      </span>
    </div>
  );
}
