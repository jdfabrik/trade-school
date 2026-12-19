// @vitest-environment happy-dom
/**
 * The "Move the stop" widget, driven the way a learner drives it.
 *
 * Each test pins a place where the words on screen did not match the state:
 * a warning that outlived the move, "cost you more" on an exact tie, "left it
 * where you planned" after tightening, and a planned loss typed in by hand.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import MovingStop from "./MovingStop";

afterEach(cleanup);

const slider = () => screen.getByLabelText(/where your stop sits/i) as HTMLInputElement;
const setStop = (v: number) => fireEvent.change(slider(), { target: { value: String(v) } });
const startOf = () => Number(slider().value);
const text = () => document.body.textContent ?? "";

async function toThirdStretch() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /try a different stretch/i }));
  await user.click(screen.getByRole("button", { name: /try a different stretch/i }));
  return user;
}

describe("MovingStop", () => {
  it("shows the real planned loss (shares x risk per share), not a fixed $250", () => {
    render(<MovingStop />);
    // 92 shares x $2.70 = $248.40, shown as $248
    const label = screen.getByText("Planned loss");
    expect(label.parentElement?.textContent).toContain("$248");
    expect(label.parentElement?.textContent).not.toContain("$250");
  });

  it("drops the warning once the stop is back at the plan", async () => {
    render(<MovingStop />);
    const user = userEvent.setup();
    const planned = startOf();
    setStop(planned - 1);
    expect(text()).toMatch(/given the trade more room/i);
    await user.click(screen.getByRole("button", { name: /back to where you planned it/i }));
    expect(text()).not.toMatch(/given the trade more room/i);
  });

  it("judges a returned stop as left at the plan, not as widened", async () => {
    render(<MovingStop />);
    const user = await toThirdStretch();
    const planned = startOf();
    setStop(planned - 1);
    await user.click(screen.getByRole("button", { name: /back to where you planned it/i }));
    await user.click(screen.getByRole("button", { name: /play the rest/i }));
    expect(text()).toMatch(/left the stop where you planned/i);
    expect(text()).not.toMatch(/giving it room/i);
  });

  it("does not say widening cost more on an exact tie", async () => {
    render(<MovingStop />);
    const user = await toThirdStretch(); // the stop is never threatened here
    setStop(startOf() - 1);
    await user.click(screen.getByRole("button", { name: /play the rest/i }));
    expect(text()).not.toMatch(/cost you more than the plan allowed/i);
    expect(text()).toMatch(/no difference/i);
  });

  it("still says widening cost more when it really did", async () => {
    render(<MovingStop />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /try a different stretch/i })); // the punishing one
    setStop(Number(slider().min));
    await user.click(screen.getByRole("button", { name: /play the rest/i }));
    expect(text()).toMatch(/cost you more than the plan allowed/i);
  });

  it("does not claim a tightened stop was left where it was planned", async () => {
    render(<MovingStop />);
    const user = await toThirdStretch();
    setStop(startOf() + 0.5);
    await user.click(screen.getByRole("button", { name: /play the rest/i }));
    expect(text()).not.toMatch(/left the stop where you planned/i);
    expect(text()).toMatch(/closer/i);
  });
  it("still counts a widened stop that was moved back after days were played", async () => {
    render(<MovingStop />);
    const user = userEvent.setup();
    const planned = startOf();
    setStop(Number(slider().min));
    for (let n = 0; n < 3; n += 1) {
      await user.click(screen.getByRole("button", { name: /play the next day/i }));
    }
    await user.click(screen.getByRole("button", { name: /back to where you planned it/i }));
    expect(startOf()).toBeCloseTo(planned, 2);
    await user.click(screen.getByRole("button", { name: /play the rest/i }));
    expect(text()).not.toMatch(/left the stop where you planned/i);
    expect(text()).toMatch(/giving it room/i);
  });

  it("does not call widen-then-tighten a tightening", async () => {
    render(<MovingStop />);
    const user = userEvent.setup();
    setStop(Number(slider().min));
    for (let n = 0; n < 3; n += 1) {
      await user.click(screen.getByRole("button", { name: /play the next day/i }));
    }
    setStop(Number(slider().max));
    await user.click(screen.getByRole("button", { name: /play the rest/i }));
    expect(text()).not.toMatch(/moved the stop closer/i);
    expect(text()).toMatch(/giving it room/i);
  });
});

describe("the 'what to notice' claim matches the stretches", () => {
  it("says up to three times, which is what the widest stop on the second stretch costs", () => {
    render(<MovingStop />);
    // The slider's floor is entry − 3 × the planned risk, so no stretch can lose more than 3R.
    expect(screen.getByText(/up to three times the loss you\s+agreed to/i)).toBeTruthy();
    expect(screen.queryByText(/several times the loss/i)).toBeNull();
  });
});

describe("a widened stop is only blamed or credited when the extra room was used", () => {
  /*
   * Widening matters only on a day when price reaches where the planned stop
   * was. A day with a wide stop that price never came near changed nothing; any
   * difference in the result came from whatever was done to the stop later.
   */
  it("does not say room 'cost more than the plan allowed' on a trade that made money", async () => {
    render(<MovingStop />);
    const user = await toThirdStretch(); // price never comes near the planned stop here
    const planned = startOf();
    setStop(planned - 1);
    await user.click(screen.getByRole("button", { name: /play the next day/i }));
    setStop(Number(slider().max)); // then tighten as far as it goes
    await user.click(screen.getByRole("button", { name: /play the rest/i }));
    expect(text()).not.toMatch(/cost you more than the plan allowed/i);
    expect(text()).toMatch(/extra room made no difference/i);
    expect(text()).toMatch(/took you out sooner/i);
  });

  it("does not credit room that was never used for a result the tightening produced", async () => {
    render(<MovingStop />);
    const user = userEvent.setup(); // first stretch: the plan is stopped out on day 3
    const planned = startOf();
    setStop(planned - 1);
    await user.click(screen.getByRole("button", { name: /play the next day/i })); // day 1 stays above the plan's stop
    setStop(planned + 1);
    await user.click(screen.getByRole("button", { name: /play the rest/i }));
    expect(text()).not.toMatch(/giving it room paid/i);
    expect(text()).toMatch(/extra room made no difference/i);
  });
});
