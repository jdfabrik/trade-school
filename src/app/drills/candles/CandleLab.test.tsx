// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import CandleLab from "./CandleLab";

/** Draws through points given as [share across, price 0 to 100]. */
function draw(points: [number, number][]) {
  const board = screen.getByRole("application", { name: /drawing area/i });
  vi.spyOn(board, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 600, height: 360 } as DOMRect);
  const at = ([x, p]: [number, number]) => ({ clientX: x * 600, clientY: 340 - (p / 100) * 320, pointerId: 1 });
  fireEvent.pointerDown(board, at(points[0]));
  for (const p of points.slice(1)) fireEvent.pointerMove(board, at(p));
  fireEvent.pointerUp(board, at(points[points.length - 1]));
}
const said = () => screen.getByRole("status").textContent ?? "";

beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the candle lab", () => {
  it("passes a drawing that does what was asked, and moves on", () => {
    render(<CandleLab />);
    draw([[0, 20], [0.5, 50], [1, 80]]);
    expect(said()).toMatch(/that is it.*strong up candle/i);
    fireEvent.click(screen.getByRole("button", { name: /next challenge/i }));
    expect(screen.getByRole("heading", { level: 2 }).textContent).toMatch(/sellers win/i);
    expect(screen.getByRole("button", { name: "Challenge 1, done" })).toBeTruthy();
  });
  it("says what was drawn when it is not what was asked", () => {
    render(<CandleLab />);
    draw([[0, 80], [1, 20]]);
    expect(said()).toMatch(/not quite.*strong down candle/i);
    expect(screen.queryByRole("button", { name: /next challenge/i })).toBeNull();
  });
  it("ignores going back in time", () => {
    render(<CandleLab />);
    draw([[0, 20], [0.6, 60], [0.3, 0], [1, 80]]);
    expect(said()).toMatch(/strong up candle/i); // the dip to 0 never happened
  });
  it("treats a tap as a tap", () => {
    render(<CandleLab />);
    draw([[0.5, 50]]);
    expect(said()).toBe("");
  });
  it("can be drawn and passed with the arrow keys alone", () => {
    render(<CandleLab />);
    const board = screen.getByRole("application", { name: /drawing area/i });
    for (let i = 0; i < 10; i += 1) fireEvent.keyDown(board, { key: "ArrowUp" });
    expect(said()).toMatch(/that is it/i);
  });
  it("can show an example without any drawing, and does not count it as done", async () => {
    render(<CandleLab />);
    fireEvent.click(screen.getByRole("button", { name: /show me one/i }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(said()).toMatch(/like this/i);
    expect(screen.queryByRole("button", { name: /, done/ })).toBeNull();
  });
});
