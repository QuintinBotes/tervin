/**
 * A sidecar's question (spec 041 FR-010): a sheet titled "<name> asks", never the approval sheet.
 *
 * The name is the one Tervin gave the sidecar's nonce, passed in by the caller; the payload only
 * supplies the title and flat fields of five primitive kinds, which the host has already checked
 * and cleaned. What the person typed goes back to that sidecar alone, and only what they typed:
 * a field they did not touch is left out rather than sent as a default they never chose. No
 * field is a password field, and the sheet says not to type one.
 */

import { useState } from "react";
import * as api from "../lib/api";
import { describeError } from "../lib/store";
import { t } from "../lib/strings";
import { Button } from "./ui/button";

type Value = string | number | boolean;

/** A number field's text as the person typed it, read without changing its meaning. */
function readNumber(field: api.SidecarFormField, raw: string): number | undefined | "invalid" {
  if (raw.trim() === "") return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return "invalid";
  if (field.type === "integer" && !Number.isInteger(n)) return "invalid";
  return n;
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
  const [values, setValues] = useState<Record<string, Value | undefined>>({});
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<string | null>(null);

  const send = (answer: api.FormReply) =>
    deliver(answer).then(onDone, (e: unknown) => setFailed(describeError(e)));

  const submit = () => {
    const typed: Record<string, Value> = {};
    for (const field of form.fields) {
      const label = field.label ?? field.name;
      if (field.type === "number" || field.type === "integer") {
        const number = readNumber(field, raw[field.name] ?? "");
        if (number === "invalid") {
          setFailed(t(field.type === "integer" ? "form.whole" : "form.number", { label }));
          return;
        }
        if (number !== undefined) typed[field.name] = number;
      } else if (values[field.name] !== undefined) {
        typed[field.name] = values[field.name]!;
      }
      if (field.required && typed[field.name] === undefined) {
        setFailed(t("form.required", { label }));
        return;
      }
    }
    void send({ state: "answered", values: typed });
  };

  const set = (name: string, value: Value | undefined) => setValues((v) => ({ ...v, [name]: value }));
  const title = t("form.asks", { name: sidecar });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="flex max-h-[80vh] flex-col gap-3 overflow-auto rounded-lg border bg-popover p-4 text-sm text-popover-foreground"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          void send({ state: "cancelled" });
        }
      }}
    >
      <h2 className="m-0 text-base font-medium">{title}</h2>
      <p>{form.title}</p>
      <p>{t("form.no_password", { name: sidecar })}</p>
      {form.fields.map((field, i) => {
        const label = field.label ?? field.name;
        const id = `form-${form.form_id}-${field.name}`;
        const value = values[field.name];
        return (
          <label key={field.name} htmlFor={id} className="flex flex-col gap-1">
            <span>
              {label}
              {field.required && ` ${t("form.requiredMark")}`}
            </span>
            {field.type === "boolean" ? (
              <input id={id} type="checkbox" checked={value === true} onChange={(e) => set(field.name, e.target.checked)} />
            ) : field.type === "one-of" ? (
              <select
                id={id}
                value={value === undefined ? "" : String(value)}
                onChange={(e) => set(field.name, e.target.value === "" ? undefined : e.target.value)}
              >
                <option value="">{t("form.choose")}</option>
                {field.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : field.type === "string" ? (
              <input
                id={id}
                type="text"
                autoComplete="off"
                autoFocus={i === 0}
                value={String(value ?? "")}
                onChange={(e) => set(field.name, e.target.value === "" ? undefined : e.target.value)}
              />
            ) : (
              <input
                id={id}
                type="number"
                step={field.type === "integer" ? 1 : "any"}
                value={raw[field.name] ?? ""}
                onChange={(e) => setRaw((r) => ({ ...r, [field.name]: e.target.value }))}
              />
            )}
          </label>
        );
      })}
      {failed && <p role="alert">{failed}</p>}
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={submit}>
          {t("form.send", { name: sidecar })}
        </Button>
        <Button variant="outline" size="sm" onClick={() => void send({ state: "declined" })}>
          {t("form.decline")}
        </Button>
      </div>
    </div>
  );
}
