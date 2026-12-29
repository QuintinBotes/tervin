/**
 * An MCP server's question that an agent's host relayed (spec 041 US3.5): the same sheet a
 * sidecar's form uses, titled "<server> asks" with the server's name as the host reported it.
 * One at a time, oldest first; the answer goes back on the host's own channel.
 */

import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { FormSheet } from "./FormSheet";
import { OncePagesAway } from "./PagePane";

export function ThreadForms() {
  const [queue, setQueue] = useState<api.ThreadFormRequest[]>([]);
  useEffect(() => {
    // Stop or expiry can withdraw a question while another is still on the sheet.
    const closed = api.on<string>(api.THREAD_FORM_CLOSED_EVENT, (id) =>
      setQueue((q) => q.filter((request) => request.form_id !== id)),
    );
    const off = api.on<api.ThreadFormRequest>(api.THREAD_FORM_EVENT, (request) =>
      setQueue((q) => [...q, request]),
    );
    return () => {
      void closed.then((stop) => stop());
      void off.then((stop) => stop());
    };
  }, []);
  const next = queue[0];
  if (!next) return null;
  return (
    <OncePagesAway>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim">
        <FormSheet
          key={next.form_id}
          sidecar={next.server}
          form={{ form_id: next.form_id, title: next.message, fields: next.fields }}
          send={(reply) => api.threadFormAnswer(next.form_id, reply)}
          onDone={() => setQueue((q) => q.filter((request) => request.form_id !== next.form_id))}
        />
      </div>
    </OncePagesAway>
  );
}
