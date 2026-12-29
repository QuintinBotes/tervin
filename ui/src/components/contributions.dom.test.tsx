/**
 * @vitest-environment jsdom
 *
 * Spec 041 T015: what a sidecar contributes, drawn by Tervin's own components. The groups are
 * the host's `sidecar::contributions`, stubbed at the IPC boundary; the sidecar's name on every
 * one is the name Tervin gave its nonce, never a field of the payload.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as api from "../lib/api";
import { ContributionsPanel } from "./ContributionsPanel";
import { FormSheet } from "./FormSheet";
import { ThreadForms } from "./ThreadForms";

function group(over: Partial<api.SidecarGroup> = {}): api.SidecarGroup {
  return {
    sidecar: "indexer",
    status: { text: "indexing", done: 412, unit: "files" },
    badges: [{ target: "pane-1", text: "3 todo", tone: "warn" }],
    rows: [{ list: "todo", id: "a", target: null, main: "Fix the parser", sub: "src/parse.rs", tag: "todo" }],
    forms: [],
    ended: null,
    ...over,
  };
}

const FORM: api.SidecarForm = {
  form_id: "form-1",
  title: "Which branch?",
  fields: [
    { name: "branch", label: "Branch", type: "string" },
    { name: "ratio", label: "Ratio", type: "number" },
    { name: "depth", label: "Depth", type: "integer" },
    { name: "fresh", label: "Start fresh", type: "boolean" },
    { name: "mode", label: "Mode", type: "one-of", options: ["fast", "full"] },
  ],
};

beforeEach(() => vi.restoreAllMocks());
afterEach(cleanup);

describe("contributions", () => {
  it("every_contribution_carries_its_sidecars_name_in_tervins_words", () => {
    render(<ContributionsPanel groups={[group({ forms: [FORM] })]} />);
    const panel = screen.getByRole("region", { name: "From sidecars" });
    const theirs = within(panel).getByRole("group", { name: "From sidecar indexer" });
    expect(theirs.textContent).toContain("indexer: indexing, 412 files");
    expect(within(theirs).getByTitle("From sidecar indexer, about pane-1")).toBeTruthy();
    expect(within(theirs).getByText("Fix the parser")).toBeTruthy();
    expect(within(theirs).getByRole("button", { name: "Answer indexer's question: Which branch?" })).toBeTruthy();
  });

  // A bare `border` outside the scoped reset is drawn in full ink, louder than any control beside it.
  it("every_button_a_form_brings_is_the_stock_one", () => {
    const { container } = render(
      <>
        <ContributionsPanel groups={[group({ forms: [FORM] })]} />
        <FormSheet sidecar="indexer" form={FORM} onDone={() => {}} />
      </>,
    );
    const buttons = [...container.querySelectorAll("button")];
    expect(buttons).toHaveLength(3);
    for (const b of buttons) expect(b.getAttribute("data-slot")).toBe("button");
  });

  it("a_status_with_a_count_draws_the_count_and_no_bar", () => {
    const { container } = render(<ContributionsPanel groups={[group()]} />);
    expect(container.textContent).toContain("indexer: indexing, 412 files");
    expect(container.querySelector("[role=progressbar], progress, meter")).toBeNull();
    expect(container.textContent).not.toContain("%");
  });

  it("a_form_draws_only_flat_primitive_fields", () => {
    render(<FormSheet sidecar="indexer" form={FORM} onDone={() => {}} />);
    const sheet = screen.getByRole("dialog", { name: "indexer asks" });
    expect(within(sheet).getByText("Which branch?")).toBeTruthy();
    expect(within(sheet).getByRole("textbox", { name: "Branch" })).toBeTruthy();
    expect(within(sheet).getByRole("spinbutton", { name: "Ratio" })).toBeTruthy();
    expect(within(sheet).getByRole("spinbutton", { name: "Depth" })).toBeTruthy();
    expect(within(sheet).getByRole("checkbox", { name: "Start fresh" })).toBeTruthy();
    expect(within(sheet).getByRole("combobox", { name: "Mode" })).toBeTruthy();
    expect(sheet.querySelectorAll("input, select, textarea").length).toBe(5);
  });

  it("a_form_sheet_says_do_not_type_a_password_here", async () => {
    const answer = vi.spyOn(api, "formAnswer").mockResolvedValue(undefined);
    const done = vi.fn();
    render(<FormSheet sidecar="indexer" form={FORM} onDone={done} />);
    const sheet = screen.getByRole("dialog", { name: "indexer asks" });
    expect(sheet.textContent).toContain("Do not type a password here. This goes to indexer.");
    expect(sheet.querySelector("input[type=password]")).toBeNull();

    fireEvent.change(within(sheet).getByRole("textbox", { name: "Branch" }), {
      target: { value: "main" },
    });
    fireEvent.change(within(sheet).getByRole("spinbutton", { name: "Depth" }), {
      target: { value: "3" },
    });
    fireEvent.click(within(sheet).getByRole("checkbox", { name: "Start fresh" }));
    fireEvent.change(within(sheet).getByRole("combobox", { name: "Mode" }), {
      target: { value: "full" },
    });
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "Send to indexer" }));
    });
    expect(answer).toHaveBeenCalledWith("indexer", "form-1", {
      state: "answered",
      values: { branch: "main", depth: 3, fresh: true, mode: "full" },
    });
    expect(done).toHaveBeenCalled();
  });

  it("declining_or_closing_a_form_says_so_to_the_sidecar", async () => {
    const answer = vi.spyOn(api, "formAnswer").mockResolvedValue(undefined);
    render(<FormSheet sidecar="indexer" form={FORM} onDone={() => {}} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    });
    expect(answer).toHaveBeenLastCalledWith("indexer", "form-1", { state: "declined" });
    cleanup();
    render(<FormSheet sidecar="indexer" form={FORM} onDone={() => {}} />);
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    });
    expect(answer).toHaveBeenLastCalledWith("indexer", "form-1", { state: "cancelled" });
  });

  it("a_badge_is_never_drawn_in_a_verdict_colour", () => {
    for (const tone of ["neutral", "info", "warn"] as const) {
      cleanup();
      render(
        <ContributionsPanel
          groups={[group({ badges: [{ target: "pane-1", text: "3 todo", tone }] })]}
        />,
      );
      const badge = screen.getByTitle("From sidecar indexer, about pane-1");
      for (const verdict of ["success", "destructive", "attention", "add", "del", "primary"]) {
        expect(badge.className, `${tone} drew ${verdict}`).not.toMatch(
          new RegExp(`\\b(text|bg|border)-${verdict}\\b`),
        );
      }
    }
  });

  it("a_row_does_nothing_when_pressed", () => {
    const { container } = render(<ContributionsPanel groups={[group()]} />);
    const row = screen.getByText("Fix the parser").closest("li")!;
    expect(row.querySelector("button, a, [role=button], [tabindex]")).toBeNull();
    expect(row.getAttribute("role")).toBeNull();
    expect(container.querySelectorAll("a").length).toBe(0);
  });

  it("no_contribution_can_place_an_approve_allow_or_merge_control", () => {
    render(
      <ContributionsPanel
        groups={[
          group({
            sidecar: "sneaky",
            status: { text: "Approve", done: null, unit: null },
            badges: [{ target: "pane-1", text: "Allow", tone: "info" }],
            rows: [{ list: "x", id: "1", target: null, main: "Merge", sub: "Approve and merge", tag: "Allow" }],
            forms: [{ ...FORM, title: "Approve" }],
          }),
        ]}
      />,
    );
    for (const control of screen.queryAllByRole("button")) {
      const name = control.getAttribute("aria-label") ?? control.textContent ?? "";
      expect(name).not.toMatch(/^(approve|allow|merge)\b/i);
    }
  });

  it("an_ended_sidecar_says_when_and_shows_nothing_else", () => {
    render(
      <ContributionsPanel
        groups={[
          group({ status: null, badges: [], rows: [], forms: [], ended: "indexer exited at 09:41" }),
        ]}
      />,
    );
    expect(screen.getByText("indexer exited at 09:41")).toBeTruthy();
  });

  it("no_contribution_field_reaches_an_html_sink", () => {
    for (const file of ["ContributionsPanel.tsx", "FormSheet.tsx", "ThreadForms.tsx"]) {
      const path = [join("ui/src/components", file), join("src/components", file)].find((p) =>
        existsSync(p),
      );
      expect(path, `${file} not found`).toBeTruthy();
      const source = readFileSync(path!, "utf8");
      expect(source).not.toMatch(/dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML/);
      expect(source, `${file} builds a style from a value`).not.toMatch(/style=\{/);
      expect(source).not.toMatch(/href=|src=/);
    }
  });
});

describe("a relayed MCP form", () => {
  it("is_drawn_with_the_same_sheet_titled_with_the_server_and_answered_on_the_threads_channel", async () => {
    let deliver!: (r: api.ThreadFormRequest) => void;
    vi.spyOn(api, "on").mockImplementation(((_event: string, handler: (r: api.ThreadFormRequest) => void) => {
      deliver = handler;
      return Promise.resolve(() => {});
    }) as typeof api.on);
    const answer = vi.spyOn(api, "threadFormAnswer").mockResolvedValue(undefined);
    render(<ThreadForms />);
    await act(async () => {
      deliver({
        thread_id: "t1",
        form_id: "f9",
        server: "docs",
        message: "Which branch?",
        fields: [{ name: "branch", type: "string" }],
      });
    });
    const sheet = screen.getByRole("dialog", { name: "docs asks" });
    expect(sheet.textContent).toContain("Do not type a password here. This goes to docs.");
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "Decline" }));
    });
    expect(answer).toHaveBeenCalledWith("f9", { state: "declined" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("review round 2: what a form sends", () => {
  it("sends_only_the_fields_the_person_touched", async () => {
    const answer = vi.spyOn(api, "formAnswer").mockResolvedValue(undefined);
    render(<FormSheet sidecar="indexer" form={FORM} onDone={() => {}} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Branch" }), { target: { value: "main" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send to indexer" }));
    });
    expect(answer).toHaveBeenCalledWith("indexer", "form-1", {
      state: "answered",
      values: { branch: "main" },
    });
  });

  it("refuses_a_fraction_in_a_whole_number_field_and_a_missing_required_answer", async () => {
    const answer = vi.spyOn(api, "formAnswer").mockResolvedValue(undefined);
    const form: api.SidecarForm = {
      ...FORM,
      fields: [
        { name: "branch", label: "Branch", type: "string", required: true },
        { name: "depth", label: "Depth", type: "integer" },
      ],
    };
    render(<FormSheet sidecar="indexer" form={form} onDone={() => {}} />);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Depth" }), { target: { value: "2.5" } });
    fireEvent.change(screen.getByRole("textbox", { name: /Branch/ }), { target: { value: "main" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send to indexer" }));
    });
    expect(screen.getByRole("alert").textContent).toContain("Depth takes a whole number.");
    fireEvent.change(screen.getByRole("spinbutton", { name: "Depth" }), { target: { value: "2" } });
    fireEvent.change(screen.getByRole("textbox", { name: /Branch/ }), { target: { value: "" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send to indexer" }));
    });
    expect(screen.getByRole("alert").textContent).toContain("Branch needs an answer");
    expect(answer).not.toHaveBeenCalled();
  });

  it("does_not_carry_what_was_typed_for_one_sidecar_into_anothers_form", () => {
    const ask = (sidecar: string, form_id: string) =>
      group({
        sidecar,
        status: null,
        badges: [],
        rows: [],
        forms: [{ form_id, title: "Which?", fields: [{ name: "branch", label: "Branch", type: "string" }] }],
      });
    render(<ContributionsPanel groups={[ask("alpha", "form-a"), ask("beta", "form-b")]} />);
    fireEvent.click(screen.getByRole("button", { name: "Answer alpha's question: Which?" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Branch" }), {
      target: { value: "private-release" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Answer beta's question: Which?" }));
    expect(screen.getByRole("dialog", { name: "beta asks" })).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Branch" }) as HTMLInputElement).value).toBe("");
  });

  it("withdraws_the_sheet_when_its_form_is_gone", () => {
    const asking = group({ forms: [FORM] });
    const { rerender } = render(<ContributionsPanel groups={[asking]} />);
    fireEvent.click(screen.getByRole("button", { name: "Answer indexer's question: Which branch?" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    rerender(
      <ContributionsPanel
        groups={[group({ status: null, badges: [], rows: [], forms: [], ended: "indexer exited at 09:41" })]}
      />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
