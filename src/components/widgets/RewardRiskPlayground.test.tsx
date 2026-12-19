// @vitest-environment happy-dom
/**
 * The reward:risk playground, driven the way a learner drives it: drag the two
 * sliders, then read the dots, the count under them and the break-even figure.
 *
 * The point of the widget is that those three say the same thing. They did not:
 * at a stop of $0.40 and a target of $1.20 — exactly 3 to 1 — the card read
 * "25.0%" while the dots and the count said 6 of 20. A quarter of 20 is 5. The
 * price arithmetic left 25.0000000000002% behind, and rounding that up to whole
 * trades turned a hair of float error into a whole extra win.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

import RewardRiskPlayground from "./RewardRiskPlayground";

afterEach(cleanup);

const STEP = 0.05;

function sliders() {
  return {
    stop: screen.getByRole("slider", { name: /stop, below the buy/i }),
    target: screen.getByRole("slider", { name: /target, above the buy/i }),
  };
}

/** Set both sliders the way the browser reports them: as strings. */
function setDistances(stop: string, target: string) {
  const s = sliders();
  fireEvent.change(s.stop, { target: { value: stop } });
  fireEvent.change(s.target, { target: { value: target } });
}

/** The dots row: the element straight after its heading line. */
function dotsRow(): HTMLElement {
  const heading = screen.getByText(/wins needed just to end level/i);
  const row = heading.nextElementSibling;
  if (!(row instanceof HTMLElement)) throw new Error("dots row not found");
  return row;
}

function read() {
  const row = dotsRow();
  const filled = Array.from(row.children).filter((d) =>
    d.className.includes("bg-buy"),
  ).length;
  const countText = screen.getByText(/^\d+ out of 20$/).textContent ?? "";
  const count = Number(countText.split(" ")[0]);
  const statLabel = screen.getByText("Wins needed to break even");
  const pctText = statLabel.nextElementSibling?.textContent ?? "";
  const pct = Number(pctText.replace("%", ""));
  const wrongText = screen.getByText(/you can be wrong \d+ times/i).textContent ?? "";
  const wrong = Number(/wrong (\d+) times/.exec(wrongText)?.[1]);
  return { filled, count, pctText, pct, wrong };
}

/**
 * Wins needed out of 20, worked in whole slider steps so there is no float to
 * go wrong: break-even is stop / (stop + target), and 20 of those rounded up.
 */
function exactNeeded(stop: string, target: string): number {
  const s = Math.round(Number(stop) / STEP);
  const t = Math.round(Number(target) / STEP);
  return Math.ceil((20 * s) / (s + t));
}

describe("the dots, the count and the percentage agree", () => {
  const cases: [stop: string, target: string, needed: number, label: string][] = [
    ["1", "3", 5, "25.0%"], // the starting position, as a control
    ["0.4", "1.2", 5, "25.0%"], // exactly 3 to 1
    ["0.4", "0.6", 8, "40.0%"], // exactly 1.5 to 1
    ["0.4", "1.6", 4, "20.0%"], // exactly 4 to 1
    ["0.4", "3.6", 2, "10.0%"], // exactly 9 to 1
  ];

  for (const [stop, target, needed, label] of cases) {
    it(`stop ${stop}, target ${target}: ${needed} of 20 at ${label}`, () => {
      render(<RewardRiskPlayground />);
      setDistances(stop, target);
      const r = read();
      expect(r.pctText).toBe(label);
      expect(r.count).toBe(needed);
      expect(r.filled).toBe(needed);
      expect(r.wrong).toBe(20 - needed);
    });
  }

  it("never prints a percentage that points to a different number of wins", () => {
    // 0.30 / 5.65 breaks even at 5.04%. One win in 20 is 5%, which falls just
    // short, so two are needed — and the label must not read as a flat 5.0%.
    render(<RewardRiskPlayground />);
    setDistances("0.3", "5.65");
    const r = read();
    expect(r.count).toBe(2);
    expect(r.filled).toBe(2);
    expect(Math.ceil(r.pct / 5 - 1e-9)).toBe(r.count);
  });

  it("matches the exact count at every target with a $0.40 stop", () => {
    render(<RewardRiskPlayground />);
    const misses: string[] = [];
    for (let t = 5; t <= 160; t += 1) {
      const target = (t * STEP).toFixed(2);
      setDistances("0.4", target);
      const want = exactNeeded("0.4", target);
      const r = read();
      const fromLabel = Math.ceil(r.pct / 5 - 1e-9);
      if (r.count !== want || r.filled !== want || fromLabel !== want) {
        misses.push(
          `${target}: dots ${r.filled}, count ${r.count}, ${r.pctText}, want ${want}`,
        );
      }
    }
    expect(misses).toEqual([]);
  });
});

describe("a screen reader hears the count", () => {
  it("puts the number of wins in the dots' accessible name", () => {
    render(<RewardRiskPlayground />);
    setDistances("0.4", "1.2");
    expect(screen.getByRole("img", { name: /^5 of your next 20 trades/i })).toBe(
      dotsRow(),
    );
  });

  it("updates the name when the target moves", () => {
    render(<RewardRiskPlayground />);
    setDistances("0.4", "3.6");
    expect(screen.getByRole("img", { name: /^2 of your next 20 trades/i })).toBe(
      dotsRow(),
    );
  });
});
