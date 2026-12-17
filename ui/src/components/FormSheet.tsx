/**
 * A sidecar's question (spec 041 FR-010): a sheet titled "<name> asks", never the approval sheet.
 *
 * The name is the one Tervin gave the sidecar's nonce, passed in by the caller; the payload only
 * supplies the title and flat fields of five primitive kinds, which the host has already checked
 * and cleaned. What the person typed goes back to that sidecar alone. No field is a password
 * field, and the sheet says not to type one.
 */

import { useState } from "react";
import * as api from "../lib/api";
import { describeError } from "../lib/store";
import { t } from "../lib/strings";

type Value = string | number | boolean;

function initial(field: api.SidecarFormField): Value | undefined {
  if (field.type === "boolean") return false;
  if (field.type === "one-of") return field.options?.[0];
  return undefined;
}

export function FormSheet({
  sidecar,
  form,
  onDone,
  send: deliver = (reply) => api.formAnswer(sidecar, form.form_id, reply),
}: {
  /** Who asks: a sidecar's name from its nonce, or an MCP server's name as its host reported it. */
  sidecar: string;
  form: api.SidecarForm;
  onDone: () => void;
  /** Where the answer goes; a sidecar's form by default. */
  send?: (reply: api.FormReply) => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, Value | undefined>>(() =>
    Object.fromEntries(form.fields.map((f) => [f.name, initial(f)])),
  );
  const [failed, setFailed] = useState<string | null>(null);

  const send = (answer: api.FormReply) =>
    deliver(answer).then(onDone, (e: unknown) => setFailed(describeError(e)));

  const submit = () => {
    const typed: Record<string, Value> = {};
    for (const [name, value] of Object.entries(values)) if (value !== undefined) typed[name] = value;
    void send({ state: "answered", values: typed });
  };

  const set = (name: string, value: Value | undefined) => setValues((v) => ({ ...v, [name]: value }));
  const title = t("form.asks", { name: sidecar });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border bg-popover p-4 text-sm text-popover-foreground"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          void send({ state: "cancelled" });
        }
      }}
    >
      <h2 className="font-medium">{title}</h2>
      <p>{form.title}</p>
      <p>{t("form.no_password", { name: sidecar })}</p>
      {form.fields.map((field) => {
        const label = field.label ?? field.name;
        const id = `form-${form.form_id}-${field.name}`;
        const value = values[field.name];
        return (
          <label key={field.name} htmlFor={id} className="flex flex-col gap-1">
            <span>{label}</span>
            {field.type === "boolean" ? (
              <input id={id} type="checkbox" checked={value === true} onChange={(e) => set(field.name, e.target.checked)} />
            ) : field.type === "one-of" ? (
              <select id={id} value={String(value ?? "")} onChange={(e) => set(field.name, e.target.value)}>
                {(field.options ?? []).map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : field.type === "string" ? (
              <input
                id={id}
                type="text"
                autoFocus={field === form.fields[0]}
                autoComplete="off"
                value={String(value ?? "")}
                onChange={(e) => set(field.name, e.target.value)}
              />
            ) : (
              <input
                id={id}
                type="number"
                step={field.type === "integer" ? 1 : "any"}
                value={value === undefined ? "" : String(value)}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === "") return set(field.name, undefined);
                  const n = field.type === "integer" ? Number.parseInt(raw, 10) : Number(raw);
                  set(field.name, Number.isFinite(n) ? n : undefined);
                }}
              />
            )}
          </label>
        );
      })}
      {failed && <p role="alert">{failed}</p>}
      <div className="flex gap-2">
        <button type="button" className="rounded border px-2 py-1" onClick={submit}>
          {t("form.send", { name: sidecar })}
        </button>
        <button type="button" className="rounded border px-2 py-1" onClick={() => void send({ state: "declined" })}>
          {t("form.decline")}
        </button>
      </div>
    </div>
  );
}
