/**
 * History's Decisions view. Drawn by `design/tervin/Decisions.tsx`, which Tailwind reads; the
 * two empty states stay here, where `components/empty.dom.test.tsx` reads them.
 */

import { Empty } from "../../design/tervin/Empty";
import { DecisionsView } from "../../design/tervin/Decisions";
import { useLedger } from "./useLedger";
import { t } from "../../lib/strings";

export function LedgerSurface() {
  const ledger = useLedger();
  return (
    <DecisionsView
      ledger={ledger}
      empty={ledger.empty && (
        <div data-testid="ledger-empty">
          <Empty absent={t("ledger.noRowsInTheLedger")} route={ledger.emptyRoute} />
        </div>
      )}
      noMatch={ledger.noMatch && (
        <div data-testid="ledger-nomatch">
          <Empty absent={ledger.noMatchLead} route={ledger.noMatchRoute}>
            <p className="m-0 text-xs text-muted-foreground">{ledger.noMatchWay}</p>
          </Empty>
        </div>
      )}
    />
  );
}
