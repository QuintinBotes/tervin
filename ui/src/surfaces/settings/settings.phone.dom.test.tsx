/**
 * @vitest-environment jsdom
 *
 * Settings, Phone (#929). What a phone may do is held in `crates/tervin-app/tests/phone.rs`.
 */

import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../../lib/api";
import { PhoneSection } from "./phone";

const OFF: api.PhoneStatus = {
  on: false,
  port: null,
  problem: null,
  address: null,
  line: null,
  code: null,
  asking: null,
  phone: null,
};
const OPEN: api.PhoneStatus = {
  ...OFF,
  on: true,
  port: 51234,
  address: "https://desk.example.ts.net/",
  line: "tailscale serve --bg 51234",
};

async function draw(status: api.PhoneStatus) {
  cleanup();
  vi.spyOn(api, "phoneStatus").mockResolvedValue(status);
  render(<PhoneSection />);
  await act(async () => {});
}

const press = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await act(async () => {});
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("off_offers_nothing_but_the_switch_and_says_a_phone_can_never_allow", async () => {
  await draw(OFF);
  expect(document.body.textContent).toContain("Allowing stays on this Mac");
  expect(screen.queryAllByRole("button")).toEqual([]);
  const flip = vi.spyOn(api, "phoneSwitch").mockRejectedValue({ code: "phone", message: "Tailscale is signed out on this Mac." });
  fireEvent.click(screen.getByTestId("phone-switch"));
  await act(async () => {});
  expect(flip).toHaveBeenCalledWith(true);
  expect(screen.getByTestId("phone-problem").textContent).toBe("Tailscale is signed out on this Mac.");
});

it("on_shows_the_line_as_the_persons_to_run_and_claims_no_reach", async () => {
  await draw(OPEN);
  const steps = screen.getByTestId("phone-steps").textContent!;
  expect(steps).toContain("Open on this Mac only, at port 51234.");
  expect(steps).toContain("Tervin does not run it");
  expect(steps).toContain("tailscale serve --bg 51234");
  expect(steps).toContain("tailscale serve --https=443 off");
  await draw({ ...OPEN, phone: { name: "Mine", paired_at: "2026-12-28T10:00:00Z", seen_at: null, ended: null } });
  expect(screen.getByTestId("phone-paired").textContent).toContain("No phone has signed in yet");
  expect(screen.queryByRole("button", { name: "Pair a phone" })).toBeNull();
});

it("a_phone_is_paired_by_a_yes_about_the_one_on_the_screen", async () => {
  await draw(OPEN);
  vi.spyOn(api, "phonePair").mockResolvedValue({ ...OPEN, code: "12345678" });
  await press("Pair a phone");
  expect(screen.getByTestId("phone-code").textContent).toContain("1234 5678");

  await draw({ ...OPEN, asking: { id: "that-one", name: "Mine", login: "me@example.com" } });
  expect(screen.getByTestId("phone-asking").textContent).toContain("it is no proof");
  const answer = vi.spyOn(api, "phonePairAnswer").mockResolvedValue(OPEN);
  await press("Yes, pair it");
  expect(answer).toHaveBeenCalledWith("that-one", true);
});

it("a_paired_phone_can_be_forgotten_also_with_the_switch_off", async () => {
  await draw({ ...OFF, phone: { name: "Mine", paired_at: "2026-11-01T10:00:00Z", seen_at: null, ended: "This phone was paired more than 30 days ago." } });
  expect(screen.getByTestId("phone-paired").textContent).toContain("more than 30 days ago");
  const forget = vi.spyOn(api, "phoneForget").mockResolvedValue(OFF);
  await press("Forget this phone");
  expect(forget).toHaveBeenCalled();
  expect(screen.queryByTestId("phone-paired")).toBeNull();
});

it("a_forget_that_could_not_be_written_down_can_be_pressed_again", async () => {
  const shut = "This phone is shut out until Tervin closes, and Tervin could not write that down. Press Forget again.";
  await draw({ ...OPEN, phone: { name: "Mine", paired_at: "2026-12-28T10:00:00Z", seen_at: null, ended: shut } });
  expect(screen.getByTestId("phone-paired").textContent).toContain(shut);
  expect(screen.getByRole("button", { name: "Forget this phone" })).toBeTruthy();
});
