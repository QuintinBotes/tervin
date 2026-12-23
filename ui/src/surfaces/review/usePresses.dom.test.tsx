/** @vitest-environment jsdom */
import { expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePresses } from "./usePresses";

it("a_press_that_ends_after_another_task_was_chosen_reads_that_task_again", async () => {
  let end!: (said: string) => void;
  const [first, second] = [vi.fn(), vi.fn()];
  const view = renderHook(({ after }) => usePresses(after), { initialProps: { after: first } });
  let press!: Promise<void>;
  act(() => { press = view.result.current.act(() => new Promise((done) => { end = done; })); });
  view.rerender({ after: second });
  await act(async () => { end("Done."); await press; });
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});
