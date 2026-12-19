// @vitest-environment happy-dom
/**
 * The stop-distance widget, driven the way a learner drives it: drag the slider
 * and read what the page says. Distances below are picked from the practice
 * prices: 3.5 is reached on exactly 12 of the 60 earlier days, 7.75 on 1, and
 * 3.75 on 11.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

import StopNoise from "./StopNoise";

afterEach(cleanup);

function setStop(distance: number) {
  fireEvent.change(screen.getByRole("slider"), { target: { value: String(distance) } });
}

const verdict = () => screen.getByText(/In the sixty days before you bought/).textContent ?? "";

describe("StopNoise", () => {
  it("writes a loss as a loss, with no second minus sign", () => {
    render(<StopNoise />);
    setStop(3.5);
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/for a loss of \$\d/);
    expect(text).not.toMatch(/loss of\s*[−-]/);
  });

  it("colours the count and gives the warning at the same cut-off (12 of 60)", () => {
    render(<StopNoise />);
    setStop(3.5);
    const count = screen.getByText("12 of 60");
    expect(verdict()).toMatch(/standing in traffic/);
    expect(count.className).toMatch(/text-sell/);
  });

  it("does not colour the count red when the warning is not shown (11 of 60)", () => {
    render(<StopNoise />);
    setStop(3.75);
    expect(verdict()).not.toMatch(/standing in traffic/);
    expect(screen.getByText("11 of 60").className).not.toMatch(/text-sell/);
  });

  it("says how often it happens, so one day in sixty is not described like eleven", () => {
    render(<StopNoise />);
    setStop(7.75);
    expect(verdict()).toMatch(/one day in every 60/);
    expect(verdict()).not.toMatch(/fortnight/);
    setStop(3.75);
    expect(verdict()).toMatch(/one day in every 5\b/);
    expect(verdict()).toMatch(/fortnight/);
  });

  it("says nothing was reached when the count is zero", () => {
    render(<StopNoise />);
    setStop(10);
    expect(verdict()).toMatch(/genuinely changed/);
  });
});
