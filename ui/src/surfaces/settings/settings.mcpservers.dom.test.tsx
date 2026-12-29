/**
 * @vitest-environment jsdom
 *
 * MCP servers in Settings (#1018): nothing is added, opened or read before the press that says so.
 * The host is stood in for because a jsdom process has none; what it does is driven for real in
 * `crates/tervin-app/tests/mcp_sign_in.rs`.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { McpServersGroup } from "./mcpservers";
import * as api from "../../lib/api";

const FORM: api.McpForm = {
  name: "",
  transport: "stdio",
  command: "",
  args: [],
  env_from: [],
  url: "",
  token_env: "",
};
const ROW: api.McpServerRow = {
  name: "far",
  rev: "r1",
  transport: "http",
  at: "https://mcp.example.com/mcp",
  disabled: false,
  token_env: null,
  sign_in: null,
};
const SHEET: api.McpSheet = {
  ticket: "t1",
  server: "https://mcp.example.com/mcp",
  issuer: "https://auth.example.org",
  opens: "https://auth.example.org/authorize",
  exchanges: "https://auth.example.org/token",
  registers: "https://auth.example.org/register",
  scopes: ["read", "write"],
};
const view = (over: Partial<api.McpServersView> = {}): api.McpServersView => ({
  path: "mcp.json",
  servers: [ROW],
  left: [],
  problem: null,
  ...over,
});

beforeEach(() => {
  vi.spyOn(api, "mcpServers").mockResolvedValue(view());
  vi.spyOn(api, "mcpChoices").mockResolvedValue({
    published: [
      {
        title: "Filesystem",
        publisher: "Somebody",
        page: "https://pages.example/fs",
        reaches: "Files.",
        note: "Put the folder in.",
        form: { ...FORM, name: "filesystem", command: "npx", args: ["-y", "fs", "/a folder"] },
      },
    ],
    elsewhere: [{ name: "gh", source: "~/.claude.json (Claude Code)" }],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function drawn() {
  const page = render(<McpServersGroup />);
  await act(async () => {});
  return page;
}

it("the_sheet_names_who_signs_you_in_and_what_is_asked_before_the_browser_opens", async () => {
  vi.spyOn(api, "mcpLook").mockResolvedValue({ kind: "sign_in", ...SHEET });
  let back: (view: api.McpServersView) => void = () => {};
  const signIn = vi.spyOn(api, "mcpSignIn").mockReturnValue(new Promise((done) => { back = done; }));
  const page = await drawn();
  fireEvent.click(page.getByLabelText("Check far"));
  const sheet = await page.findByTestId("mcp-sign-in-sheet");
  for (const text of [SHEET.server, SHEET.issuer, SHEET.opens, SHEET.exchanges, SHEET.registers!, "read", "write"]) {
    expect(sheet.textContent).toContain(text);
  }
  expect(signIn).not.toHaveBeenCalled();
  await act(async () => {});
  fireEvent.click(page.getByText("Open the browser and sign in"));
  await waitFor(() => expect(signIn).toHaveBeenCalledExactlyOnceWith("t1", null));
  const signed = { id: "x", server: ROW.at, issuer: SHEET.issuer, scopes: [], at: "2026-12-28T10:00:00Z", again: false, unsaved: false };
  await act(async () => back(view({ servers: [{ ...ROW, sign_in: signed }] })));
  expect(page.getByTestId("mcp-signed-in").textContent).toContain(SHEET.issuer);
  expect(page.queryByText("Cancel the sign-in")).toBeNull();
});

it("a_cancelled_sign_in_says_so_and_leaves_the_row_signed_out", async () => {
  vi.spyOn(api, "mcpLook").mockResolvedValue({ kind: "sign_in", ...SHEET });
  let refuse: (why: Error) => void = () => {};
  vi.spyOn(api, "mcpSignIn").mockReturnValue(new Promise((_, no) => { refuse = no; }));
  const cancel = vi.spyOn(api, "mcpSignInCancel").mockImplementation(async () => refuse(new Error("The sign-in was cancelled.")));
  const page = await drawn();
  fireEvent.click(page.getByLabelText("Check far"));
  await page.findByTestId("mcp-sign-in-sheet");
  await act(async () => {});
  fireEvent.click(page.getByText("Open the browser and sign in"));
  await act(async () => fireEvent.click(page.getByText("Cancel the sign-in")));
  expect(cancel).toHaveBeenCalledOnce();
  expect(page.getByRole("alert").textContent).toContain("cancelled");
  expect(page.queryByText("Cancel the sign-in")).toBeNull();
  expect(page.queryByTestId("mcp-signed-in")).toBeNull();
});

it("remove_names_the_entry_that_was_drawn", async () => {
  const remove = vi.spyOn(api, "mcpServerRemove").mockResolvedValue(null);
  const page = await drawn();
  fireEvent.click(page.getByLabelText("Remove far"));
  await waitFor(() => expect(remove).toHaveBeenCalledExactlyOnceWith("far", "r1"));
});

it("a_service_that_registers_nobody_asks_for_a_client_id_first", async () => {
  vi.spyOn(api, "mcpLook").mockResolvedValue({ kind: "sign_in", ...SHEET, registers: null });
  const signIn = vi.spyOn(api, "mcpSignIn").mockResolvedValue(view());
  const page = await drawn();
  fireEvent.click(page.getByLabelText("Check far"));
  await page.findByTestId("mcp-sign-in-sheet");
  await act(async () => {});
  fireEvent.click(page.getByText("Open the browser and sign in"));
  expect(page.getByRole("alert").textContent).toContain("client id");
  expect(signIn).not.toHaveBeenCalled();
  fireEvent.change(page.getByLabelText(/^Client id/), { target: { value: "mine" } });
  fireEvent.click(page.getByText("Open the browser and sign in"));
  await waitFor(() => expect(signIn).toHaveBeenCalledExactlyOnceWith("t1", "mine"));
});

it("choosing_fills_the_form_and_only_add_writes_it_down", async () => {
  const add = vi.spyOn(api, "mcpServerAdd").mockResolvedValue(view());
  const page = await drawn();
  fireEvent.click(page.getByText("Choose from a list…"));
  await page.findByLabelText("Use Filesystem");
  expect(page.getByTestId("mcp-choices").textContent).toContain("Nobody at Tervin has reviewed");
  expect(page.getByTestId("mcp-choices").textContent).toContain("https://pages.example/fs");
  expect(page.getByTestId("mcp-choices").textContent).toContain("~/.claude.json (Claude Code)");
  fireEvent.click(page.getByLabelText("Use Filesystem"));
  expect((page.getByLabelText("Program") as HTMLInputElement).value).toBe("npx");
  expect((page.getByLabelText("Arguments, one to a line") as HTMLTextAreaElement).value).toBe("-y\nfs\n/a folder");
  expect(add).not.toHaveBeenCalled();
  fireEvent.click(page.getByText("Add to mcp.json"));
  await waitFor(() =>
    expect(add).toHaveBeenCalledExactlyOnceWith({ ...FORM, name: "filesystem", command: "npx", args: ["-y", "fs", "/a folder"] }),
  );
});

it("another_tools_entry_is_read_on_the_press_and_one_with_hidden_characters_is_not_filled_in", async () => {
  const found = vi.spyOn(api, "mcpChoiceFound");
  found.mockResolvedValue({ form: { ...FORM, name: "gh", command: "x\u202Esh" }, notes: [] });
  const page = await drawn();
  fireEvent.click(page.getByText("Choose from a list…"));
  await page.findByLabelText("Use gh");
  expect(found).not.toHaveBeenCalled();
  fireEvent.click(page.getByLabelText("Use gh"));
  await page.findByText(/something these fields cannot show/);
  expect(page.queryByLabelText("Program")).toBeNull();
  // An empty argument is one line of nothing, which would come back as no argument at all.
  found.mockResolvedValue({ form: { ...FORM, name: "gh", command: "x", args: ["--prefix", "", "serve"] }, notes: [] });
  await act(async () => fireEvent.click(page.getByLabelText("Use gh")));
  expect(page.queryByLabelText("Program")).toBeNull();
});

it("no_registry_is_suggested_and_none_is_read_until_the_press", async () => {
  const read = vi.spyOn(api, "mcpRegistryRead").mockResolvedValue({
    asked: "https://r.example/v0.1/servers",
    more: true,
    servers: [
      {
        name: "a/b",
        version: "1",
        description: "words",
        page: null,
        ways: [{ form: { ...FORM, name: "b", transport: "http", url: "https://b.example/mcp" }, notes: ["It asks."] }],
      },
    ],
  });
  const page = await drawn();
  fireEvent.click(page.getByText("Choose from a list…"));
  const address = page.getByLabelText("Registry's address") as HTMLInputElement;
  expect(address.value + address.placeholder).toBe("");
  fireEvent.change(address, { target: { value: "https://r.example" } });
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(page.getByText("Read this registry"));
  fireEvent.click(await page.findByLabelText("Use a/b"));
  expect(read).toHaveBeenCalledExactlyOnceWith("https://r.example", "");
  expect((page.getByLabelText("Address") as HTMLInputElement).value).toBe("https://b.example/mcp");
  expect(page.container.textContent).toContain("It asks.");
});
