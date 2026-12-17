import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";

export function useDrive() {
  const [rows, setRows] = useState<api.PreviewRow[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<Promise<api.PreviewRow[]> | null>(null);

  const refresh = useCallback(async () => {
    // A poll begun before Stop must never put the closed window back.
    const read = api.driveList();
    latest.current = read;
    try {
      const previews = await read;
      if (read !== latest.current) return;
      setRows(previews);
      setListError(null);
    } catch (reason) {
      if (read === latest.current) setListError(describeError(reason));
    }
  }, []);

  useEffect(() => {
    void refresh();
    // Closing a preview or pressing Stop in its bar sends no event to this window.
    const timer = setInterval(refresh, 3000);
    return () => {
      clearInterval(timer);
      latest.current = null;
    };
  }, [refresh]);

  async function change(previewId: number, request: Promise<api.PreviewRow | void>) {
    setError(null);
    try {
      const updated = await request;
      // A grant answers with a new window (security design D4) and leaves the first open.
      setRows((current) =>
        updated
          ? [...current.filter((row) => row.id !== updated.id), updated]
          : current.filter((row) => row.id !== previewId),
      );
      return true;
    } catch (reason) {
      setError(describeError(reason));
      return false;
    } finally {
      if (latest.current) void refresh();
    }
  }

  return {
    rows,
    grant: (previewId: number, threadId: string) =>
      change(previewId, api.driveGrant(previewId, threadId)),
    stop: (previewId: number) => change(previewId, api.driveStop(previewId)),
    // A successful poll says nothing about why the host refused a grant.
    error: error ?? listError,
    clearError: () => setError(null),
  };
}
