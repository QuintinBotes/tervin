import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../../lib/api";
import { copyText } from "../../lib/cover";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { dayLabel } from "../../lib/time";

const clock = (at: string) =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

/** Where it went, and who took it there where that was not Tervin's own connection. */
function where({ to, by }: api.RequestRow): string {
  switch (by.kind) {
    case "program":
      return to === null
        ? t("diagnostics.requests.askedUnknown", { name: by.name })
        : t("diagnostics.requests.asked", { name: by.name, to });
    case "page":
      return t("diagnostics.requests.page", { to: to ?? "" });
    case "tervin_maybe_proxied":
      return t("diagnostics.requests.proxied", { to: to ?? t("diagnostics.requests.unread.address") });
    case "tervin":
      return to ?? t("diagnostics.requests.unread.address");
  }
}

const ENDED = {
  open: "diagnostics.requests.ended.open",
  answered: "diagnostics.requests.ended.answered",
  no_connection: "diagnostics.requests.ended.noConnection",
  timed_out: "diagnostics.requests.ended.timedOut",
  failed: "diagnostics.requests.ended.failed",
  cut_off: "diagnostics.requests.ended.cutOff",
  stopped: "diagnostics.requests.ended.stopped",
  asked: "diagnostics.requests.ended.asked",
} as const;

function ended({ by, ended }: api.RequestRow): string {
  // A program with no connection to its name is one that never ran.
  if (by.kind === "program" && ended === "no_connection") return t("diagnostics.requests.ended.notStarted");
  return t(ENDED[ended]);
}

const bytes = (n: number | null) => (n === null ? t("diagnostics.requests.notCounted") : String(n));

/** The requests Tervin made since it was opened (#1019): read when Diagnostics opens and on a press. */
export function useRequests() {
  const [read, setRead] = useState<{ value: api.Requests } | { problem: string } | null>(null);
  /** The feature shown; null is all of them. */
  const [feature, setFeature] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const wanted = useWorkspace((s) => s.wantedRequests);

  /** The newest reading asked for: an older one that answers later is not drawn over it. */
  const asked = useRef(0);
  const refresh = useCallback(() => {
    setSaid(null);
    const mine = ++asked.current;
    const draw = (next: typeof read) => {
      if (mine === asked.current) setRead(next);
    };
    api.requestsRead().then((value) => draw({ value }), (error: unknown) => draw({ problem: describeError(error) }));
  }, []);
  useEffect(refresh, [refresh]);
  const shown = useCallback(() => {
    useWorkspace.getState().requestsShown();
    // The group may have been on screen a while when it is asked for again.
    refresh();
  }, [refresh]);

  const held = read !== null && "value" in read ? read.value : null;
  const labels = useMemo(() => new Map(held?.features.map((f) => [f.feature, f.label])), [held]);
  const matching = held?.requests.filter((row) => feature === null || row.feature === feature) ?? [];
  // As many as one feature can hold, so choosing a feature always draws all of it.
  const rows = matching.slice(0, held?.kept).map((row) => ({
    key: row.id,
    at: row.at,
    when: `${dayLabel(row.at)} ${clock(row.at)}`,
    what: labels.get(row.feature) ?? row.feature,
    where: where(row),
    ended: ended(row),
    sent: bytes(row.sent),
    received: bytes(row.received),
  }));

  return {
    problem: read !== null && "problem" in read ? read.problem : null,
    reading: read === null,
    features: held?.features ?? [],
    feature,
    choose: (next: string | null) => {
      setSaid(null);
      setFeature(next);
    },
    rows,
    more: matching.length > rows.length ? t("diagnostics.requests.more", { shown: rows.length, n: matching.length }) : null,
    gone: (held?.features ?? [])
      .filter((f) => f.gone > 0 && (feature === null || f.feature === feature))
      .map((f) => t("diagnostics.requests.gone", { n: f.gone, label: f.label, kept: held?.kept ?? 0 })),
    said,
    refresh,
    copy: async () => {
      const head = ["when", "what", "where", "ended", "sent", "received"] as const;
      const lines = rows.map((row) => [row.at, row.what, row.where, row.ended, row.sent, row.received].join("\t"));
      const wrote = await copyText([head.map((name) => t(`diagnostics.requests.${name}`)).join("\t"), ...lines].join("\n"));
      // The person's own no to copying a covered value, which needs no message.
      setSaid(wrote === undefined ? null
        : wrote ? t("diagnostics.requests.copied", { n: rows.length }) : t("pane.copy.refused"));
    },
    wanted,
    shown,
  };
}
