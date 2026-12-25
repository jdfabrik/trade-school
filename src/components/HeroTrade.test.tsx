// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import HeroTrade, { type HeroChart } from "./HeroTrade";
import { HERO_CHARTS } from "@/lib/heroCharts";

const flat = (p: number) => ({ o: p, h: p + 0.5, l: p - 0.5, c: p });
const chart = (id: string, future: number[]): HeroChart => ({
  id, direction: "long", entry: 100, bars: Array.from({ length: 30 }, (_, i) => flat(96 + (i % 9))), future: future.map(flat),
});
const charts = [chart("win", [101, 102, 104, 108]), chart("lose", [99, 97, 90])];
const letter = () => screen.getByLabelText(/^Grade/).getAttribute("aria-label");
const press = (name: string, key: string, n: number) => {
  const line = screen.getByRole("slider", { name });
  for (let i = 0; i < n; i += 1) fireEvent.keyDown(line, { key });
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the trade on the home page", () => {
  it("starts on a poor plan that moving the target fixes", () => {
    render(<HeroTrade charts={charts} />);
    expect(["Grade D", "Grade F"]).toContain(letter());
    press("Target line", "PageUp", 4);
    expect(letter()).toBe("Grade A");
  });
  it.each(HERO_CHARTS.map((c) => [c.id, c] as const))("%s has room for an A plan without touching the stop", (_, c) => {
    render(<HeroTrade charts={[c]} />);
    expect(letter()).not.toBe("Grade A");
    press("Target line", c.direction === "long" ? "PageUp" : "PageDown", 60);
    expect(letter()).toBe("Grade A");
  });
  it("does not let the entry be moved", () => {
    render(<HeroTrade charts={charts} />);
    const entry = screen.getByRole("slider", { name: "Entry line" });
    fireEvent.keyDown(entry, { key: "ArrowUp" });
    expect(entry.getAttribute("aria-valuetext")).toBe("100.00");
  });
  it("keeps the same grade through a loss, and says so", async () => {
    render(<HeroTrade charts={[charts[1]]} />);
    press("Target line", "PageUp", 4);
    fireEvent.click(screen.getByRole("button", { name: /play it out/i }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    const t = document.body.textContent ?? "";
    expect(t).toMatch(/stopped out\. you lost 1\.\d+× what you risked/i);
    expect(t).toMatch(/your plan is still an A/i);
  });
  it("keeps a line on the chart however often a key is pressed", () => {
    render(<HeroTrade charts={charts} />);
    press("Stop line", "PageDown", 80);
    const line = screen.getByRole("slider", { name: "Stop line" });
    expect(Number(line.getAttribute("aria-valuenow"))).toBeGreaterThanOrEqual(Number(line.getAttribute("aria-valuemin")) - 0.01);
  });
  it("moves on to the next chart, unplayed", async () => {
    render(<HeroTrade charts={charts} />);
    fireEvent.click(screen.getByRole("button", { name: /play it out/i }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(document.body.textContent).toMatch(/target hit/i);
    fireEvent.click(screen.getByRole("button", { name: /another chart/i }));
    expect(screen.getByRole("button", { name: /play it out/i })).toBeTruthy();
  });
});
