/**
 * @vitest-environment jsdom
 *
 * A secret by a local address (#916): what the paste approves is what was read, and the value is
 * drawn nowhere after it. The host is stood in for because a jsdom process has none; what it does
 * with the value is driven for real in `crates/tervin-app/tests/secret_address.rs`.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { SecretAddressGroup } from "./secretaddress";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

const VALUE = "made-up-value-0001";
const ROUTE = { name: "EXAMPLE_TOKEN", host: "api.example.com", address_env: "EXAMPLE_URL" };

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
  vi.spyOn(api, "secretAddressState").mockResolvedValue({ held_for: null, threads: 0 });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("the_paste_sends_the_route_that_was_read_and_leaves_the_value_nowhere_on_screen", async () => {
  withProfiles(profile());
  const set = vi.spyOn(api, "secretAddressSet").mockResolvedValue({ held_for: "claude", threads: 0 });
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

  await waitFor(() => expect(set).toHaveBeenCalledExactlyOnceWith("claude", ROUTE, VALUE));
  expect(field.value).toBe("");
  expect(view.container.innerHTML).not.toContain(VALUE);
});

it("a_route_with_no_value_held_asks_for_one_and_never_says_it_is_held", async () => {
  withProfiles(profile({ secret_address: ROUTE }));
  const view = render(<SecretAddressGroup />);
  await act(async () => {});
  expect(view.queryByTestId("secret-address-held")).toBeNull();
  expect(view.getByLabelText("The secret itself")).toBeTruthy();
  expect(view.queryByText("Forget the secret")).toBeNull();
});

it("a_value_pasted_for_one_site_is_gone_when_the_file_names_another", async () => {
  withProfiles(profile({ secret_address: ROUTE }));
  const view = render(<SecretAddressGroup />);
  await act(async () => {});
  fireEvent.change(view.getByLabelText("The secret itself"), { target: { value: VALUE } });
  act(() => withProfiles(profile({ secret_address: { ...ROUTE, host: "other.example.com" } })));
  expect(view.container.textContent).toContain("to other.example.com only");
  expect((view.getByLabelText("The secret itself") as HTMLInputElement).value).toBe("");
});

it("forget_asks_the_host_and_the_limits_are_said_while_a_value_is_held", async () => {
  withProfiles(profile({ secret_address: ROUTE }));
  vi.mocked(api.secretAddressState).mockResolvedValue({ held_for: "claude", threads: 2 });
  const forget = vi.spyOn(api, "secretAddressForget").mockResolvedValue({ held_for: null, threads: 0 });
  const view = render(<SecretAddressGroup />);
  await waitFor(() => expect(view.getByTestId("secret-address-held").textContent).toContain("2 Threads"));
  expect(view.container.textContent).toContain("may still be found");
  fireEvent.click(view.getByText("Forget the secret"));
  await waitFor(() => expect(forget).toHaveBeenCalledOnce());
  await waitFor(() => expect(view.queryByTestId("secret-address-held")).toBeNull());
});
