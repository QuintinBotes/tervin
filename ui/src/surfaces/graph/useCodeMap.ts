/**
 * The Code view's reads (spec 053). A source is read only when somebody presses it, never
 * when the view opens: the cargo source starts `cargo metadata`, and opening a view is not
 * consent to run anything.
 *
 * This is the command's first reader (T008). The view that calls it, the store's
 * `codeMaps` that outlive a visit to the surface, and the check that keeps an answer only
 * for the root and generation its press captured are T009's, with their tests.
 */

import { useCallback, useState } from "react";
import * as api from "../../lib/api";
import type { CodeMap, CodeMapSource } from "../../lib/api";

export function useCodeMap() {
  const [maps, setMaps] = useState<Partial<Record<CodeMapSource, CodeMap>>>({});
  const read = useCallback(async (source: CodeMapSource) => {
    const map = await api.codeMapRead(source);
    setMaps((held) => ({ ...held, [source]: map }));
  }, []);
  return { maps, read };
}
