/**
 * @vitest-environment jsdom
 *
 * A secret by a local address (#916): what the paste approves is what was read, and the value is
 * drawn nowhere after it. The host is stood in for because a jsdom process has none; what it does
 * with the value is driven for real in `crates/tervin-app/tests/secret_address.rs`.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { SecretAddressGroup } from "./secretaddress";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

const VALUE = "made-up-value-0001";
const ROUTE = { name: "EXAMPLE_TOKEN", host: "api.example.com", address_env: "EXAMPLE_URL" };

const held = (over: Partial<api.SecretAddressState> = {}): api.SecretAddressState => ({
  profile: "claude",
  host: ROUTE.host,
  held: true,
  threads: 0,
  last: null,
  ...over,
});

const profile = (over: Partial<api.AgentProfile> = {}): api.AgentProfile => ({
  id: "claude",
  name: "Claude Code",
  runtime_id: "claude-code",
  binary: "claude",
  args: [],
  env: {},
  sensitive: false,
  ...over,
});

const withProfiles = (...profiles: api.AgentProfile[]) =>
  useWorkspace.setState({ agents: { profiles } as api.AgentsOverview, refreshAgents: async () => {} });

beforeEach(() => {
  vi.spyOn(api, "secretAddressState").mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("the_paste_sends_the_route_that_was_read_and_leaves_the_value_nowhere_on_screen", async () => {
  withProfiles(profile());
  const set = vi.spyOn(api, "secretAddressSet").mockResolvedValue([held()]);
  const view = render(<SecretAddressGroup />);
  await act(async () => {});
  fireEvent.change(view.getByLabelText("Secret's variable"), { target: { value: ROUTE.name } });
  fireEvent.change(view.getByLabelText("Site it goes to"), { target: { value: ROUTE.host } });
  fireEvent.change(view.getByLabelText("Variable for the address"), { target: { value: ROUTE.address_env } });
  expect(view.container.textContent).toContain("to api.example.com only");
  const field = view.getByLabelText("The secret itself") as HTMLInputElement;
  expect(field.type).toBe("password");
  fireEvent.change(field, { target: { value: VALUE } });
  fireEvent.click(view.getByText("Hold it until Tervin closes"));

  await waitFor(() => expect(set).toHaveBeenCalledExactlyOnceWith(profile(), ROUTE, VALUE));
  expect(field.value).toBe("");
  expect(view.container.innerHTML).not.toContain(VALUE);
});

it("a_route_with_no_value_held_asks_for_one_and_never_says_it_is_held", async () => {
  withProfiles(profile({ secret_addresses: [ROUTE] }));
  const view = render(<SecretAddressGroup />);
  await act(async () => {});
  expect(view.queryByTestId("secret-address-held")).toBeNull();
  expect(view.getByLabelText(/^The secret itself, for/)).toBeTruthy();
  expect(view.queryByText("Forget the secret")).toBeNull();
});

it("a_value_pasted_for_one_site_is_gone_when_the_file_names_another", async () => {
  withProfiles(profile({ secret_addresses: [ROUTE] }));
  const view = render(<SecretAddressGroup />);
  await act(async () => {});
  fireEvent.change(view.getByLabelText(/^The secret itself, for/), { target: { value: VALUE } });
  act(() => withProfiles(profile({ secret_addresses: [{ ...ROUTE, host: "other.example.com" }] })));
  expect(view.container.textContent).toContain("to other.example.com only");
  expect((view.getByLabelText(/^The secret itself, for/) as HTMLInputElement).value).toBe("");
});

it("forget_asks_the_host_and_the_limits_are_said_while_a_value_is_held", async () => {
  withProfiles(profile({ secret_addresses: [ROUTE] }));
  vi.mocked(api.secretAddressState).mockResolvedValue([held({ threads: 2 })]);
  const forget = vi.spyOn(api, "secretAddressForget").mockResolvedValue([]);
  const view = render(<SecretAddressGroup />);
  await waitFor(() => expect(view.getByTestId("secret-address-held").textContent).toContain("2 Threads"));
  expect(view.container.textContent).toContain("may still be found");
  fireEvent.click(view.getByText("Forget the secret"));
  await waitFor(() => expect(forget).toHaveBeenCalledExactlyOnceWith("claude", ROUTE.host));
  await waitFor(() => expect(view.queryByTestId("secret-address-held")).toBeNull());
});

it("each_secret_is_a_row_of_its_own_with_its_last_use_and_only_that_one_is_removed", async () => {
  const second = { name: "SECOND_TOKEN", host: "other.example.com", address_env: "SECOND_URL" };
  withProfiles(profile({ secret_addresses: [ROUTE, second] }), profile({ id: "home", name: "Home", secret_addresses: [ROUTE] }));
  vi.mocked(api.secretAddressState).mockResolvedValue([
    held({ last: { at: "2026-12-28T10:00:00Z", thread: "t-1", method: "GET", outcome: "HTTP 200" } }),
    held({ host: second.host, held: false }),
  ]);
  const remove = vi.spyOn(api, "secretAddressRemove").mockResolvedValue([]);
  const view = render(<SecretAddressGroup />);
  const row = (name: string) => within(view.getByRole("region", { name }));
  await waitFor(() => expect(row("api.example.com, for Claude Code").getByText(/Last used: GET .* by t-1\. HTTP 200\./)).toBeTruthy());
  expect(row("other.example.com, for Claude Code").queryByTestId("secret-address-held")).toBeNull();
  // The same site under another profile is told apart, and says nothing of the first one's value.
  expect(row("api.example.com, for Home").getByText("Not used since Tervin opened.")).toBeTruthy();
  expect(row("api.example.com, for Home").queryByTestId("secret-address-held")).toBeNull();
  fireEvent.click(row("other.example.com, for Claude Code").getByText("Remove"));
  await waitFor(() => expect(remove).toHaveBeenCalledExactlyOnceWith("claude", second.host));
});

it("a_value_pasted_before_the_site_was_changed_is_gone", async () => {
  withProfiles(profile());
  const view = render(<SecretAddressGroup />);
  await act(async () => {});
  fireEvent.change(view.getByLabelText("Site it goes to"), { target: { value: ROUTE.host } });
  fireEvent.change(view.getByLabelText("The secret itself"), { target: { value: VALUE } });
  fireEvent.change(view.getByLabelText("Site it goes to"), { target: { value: "other.example.com" } });
  expect((view.getByLabelText("The secret itself") as HTMLInputElement).value).toBe("");
});

it("a_remove_that_failed_does_not_go_on_saying_the_value_is_held_and_a_use_is_drawn_when_it_comes", async () => {
  vi.useFakeTimers();
  try {
    withProfiles(profile({ secret_addresses: [ROUTE] }));
    vi.mocked(api.secretAddressState).mockResolvedValueOnce([held()]).mockResolvedValueOnce([held({ held: false })]);
    vi.spyOn(api, "secretAddressRemove").mockRejectedValue({ code: "save_profiles", message: "not saved" });
    const view = render(<SecretAddressGroup />);
    expect(view.container.textContent).not.toContain("Not used since");
    await act(async () => {});
    expect(view.getByTestId("secret-address-held")).toBeTruthy();
    await act(async () => { fireEvent.click(view.getByText("Remove")); });
    expect(view.getByRole("alert").textContent).toContain("not saved");
    expect(view.queryByTestId("secret-address-held")).toBeNull();
    vi.mocked(api.secretAddressState).mockResolvedValue([
      held({ last: { at: "2026-12-28T10:00:00Z", thread: "t-1", method: "GET", outcome: "HTTP 200" } }),
    ]);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(view.container.textContent).toContain("HTTP 200");
  } finally {
    vi.useRealTimers();
  }
});
