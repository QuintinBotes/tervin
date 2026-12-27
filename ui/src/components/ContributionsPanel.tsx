/**
 * "From sidecars" (spec 041 US3): what each running sidecar contributed, grouped by sidecar.
 *
 * Every group is headed with the name Tervin gave the sidecar's nonce (FR-009), never a field of
 * the payload, and its status is its first line (owner decision T027). A count is drawn as words,
 * never as a bar or a percentage. Badges are listed with the id they are about, in tones that are
 * weight and outline, never a verdict or gate colour. Rows do nothing when pressed (T026). The
 * only control a contribution brings is the button that opens its form, and that button's name is
 * Tervin's sentence, so no payload can place an approve, allow or merge control.
 *
 * An extension's program (spec 058) shows the same things, drawn by the same panel on its own row.
 */

import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { t } from "../lib/strings";
import { FormSheet } from "./FormSheet";
import { Button } from "./ui/button";

const TONE: Record<api.SidecarBadge["tone"], string> = {
  neutral: "border-border text-muted-foreground",
  info: "border-foreground/40 text-foreground",
  warn: "border-foreground text-foreground font-semibold",
};

function statusLine(name: string, status: NonNullable<api.SidecarGroup["status"]>): string {
  const count = status.done == null ? "" : `, ${status.done}${status.unit ? ` ${status.unit}` : ""}`;
  return `${name}: ${status.text}${count}`;
}

const WORDS = {
  sidecar: { title: "contributions.title", from: "contributions.from", badge: "contributions.badge" },
  extension: {
    title: "contributions.extension.title",
    from: "contributions.extension.from",
    badge: "contributions.extension.badge",
  },
} as const;

export function ContributionsPanel({
  groups,
  by = "sidecar",
  send,
}: {
  groups: api.SidecarGroup[];
  by?: keyof typeof WORDS;
  /** Where a form's answer goes; to the sidecar that asked by default. */
  send?: (formId: string, reply: api.FormReply) => Promise<void>;
}) {
  const [open, setOpen] = useState<{ sidecar: string; form: api.SidecarForm } | null>(null);
  const label = t(WORDS[by].title);
  // A sheet is drawn only while its form is still pending: an exit or an answer withdraws it.
  const shown =
    open &&
    groups.some((g) => g.sidecar === open.sidecar && g.forms.some((f) => f.form_id === open.form.form_id))
      ? open
      : null;

  return (
    <section aria-label={label} className="flex flex-col gap-3 text-sm">
      <h3 className="m-0 text-sm font-medium">{label}</h3>
      {groups.length === 0 && <p>{t("contributions.none")}</p>}
      {groups.map((g) => (
        <div
          key={g.sidecar}
          role="group"
          aria-label={t(WORDS[by].from, { name: g.sidecar })}
          className="flex flex-col gap-1 border-t pt-2"
        >
          {g.status && <p>{statusLine(g.sidecar, g.status)}</p>}
          {!g.status && <p className="font-medium">{g.sidecar}</p>}
          {g.ended && <p>{g.ended}</p>}
          {g.badges.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {g.badges.map((b) => (
                <span
                  key={b.target}
                  title={t(WORDS[by].badge, { name: g.sidecar, target: b.target })}
                  className={`rounded border px-1 ${TONE[b.tone]}`}
                >
                  {b.text}
                </span>
              ))}
            </div>
          )}
          {g.rows.length > 0 && (
            <ul className="flex flex-col gap-1">
              {g.rows.map((r) => (
                <li key={`${r.list}\u0000${r.id}`} className="flex flex-col">
                  <span>
                    {r.main}
                    {r.tag && <span className="ml-2 text-muted-foreground">{r.tag}</span>}
                  </span>
                  {r.sub && <span className="text-muted-foreground">{r.sub}</span>}
                </li>
              ))}
            </ul>
          )}
          {g.forms.map((f) => (
            <Button
              key={f.form_id}
              variant="outline"
              size="sm"
              className="self-start"
              aria-label={t("contributions.answer", { name: g.sidecar, title: f.title })}
              onClick={() => setOpen({ sidecar: g.sidecar, form: f })}
            >
              {t("contributions.answer", { name: g.sidecar, title: f.title })}
            </Button>
          ))}
        </div>
      ))}
      {shown && (
        <FormSheet
          key={shown.form.form_id}
          sidecar={shown.sidecar}
          form={shown.form}
          onDone={() => setOpen(null)}
          send={send && ((reply) => send(shown.form.form_id, reply))}
        />
      )}
    </section>
  );
}

/** The panel, fed by the host: read once, then redrawn on every `sidecar://contributions`. */
export function SidecarContributions() {
  const [groups, setGroups] = useState<api.SidecarGroup[]>([]);
  useEffect(() => {
    let live = true;
    api.sidecarContributions().then(
      (g) => live && setGroups(g),
      () => {},
    );
    const off = api.on<api.SidecarGroup[]>(api.SIDECAR_CONTRIBUTIONS_EVENT, (g) => live && setGroups(g));
    return () => {
      live = false;
      void off.then((stop) => stop());
    };
  }, []);
  return <ContributionsPanel groups={groups} />;
}
