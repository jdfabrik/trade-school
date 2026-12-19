// @vitest-environment happy-dom
/**
 * Two things the replay drill needs from the chart.
 *
 * A fixed width in candles, so a day appearing does not squash every candle
 * before it; and a moving-average line drawn only as far as the candles go, so
 * the line can never give away where price goes next.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import CandleChart from "./CandleChart";
import type { Bar } from "@/data/index";

afterEach(cleanup);

const bars: Bar[] = Array.from({ length: 10 }, (_, i) => ({ o: 100 + i, h: 101 + i, l: 99 + i, c: 100.5 + i }));
const wickX = (c: HTMLElement) =>
  [...c.querySelectorAll("g > line + rect")].map((r) => Number(r.previousElementSibling!.getAttribute("x1")));

describe("a fixed number of slots", () => {
  it("keeps each candle where it was when more candles appear", () => {
    const a = render(<CandleChart bars={bars.slice(0, 5)} slots={20} />);
    const before = wickX(a.container);
    cleanup();
    const b = render(<CandleChart bars={bars} slots={20} />);
    expect(wickX(b.container).slice(0, 5)).toEqual(before);
  });

  it("without slots, fills the width as before", () => {
    const a = render(<CandleChart bars={bars.slice(0, 5)} />);
    const five = wickX(a.container);
    cleanup();
    const b = render(<CandleChart bars={bars} />);
    expect(wickX(b.container)[4]).toBeLessThan(five[4]);
  });
});

describe("an overlay line", () => {
  it("is drawn through one point per candle shown, and no further", () => {
    const { container } = render(
      <CandleChart bars={bars.slice(0, 4)} slots={10} overlay={{ values: bars.map((b) => b.c), label: "average" }} />,
    );
    const line = container.querySelector("polyline[data-overlay]")!;
    expect(line.getAttribute("points")!.trim().split(/\s+/)).toHaveLength(4);
  });

  it("does not stretch the price scale to values that are not drawn", () => {
    const far = [...bars.slice(0, 4).map((b) => b.c), 500, 500];
    const a = render(<CandleChart bars={bars.slice(0, 4)} slots={10} overlay={{ values: far, label: "a" }} />);
    const labels = (c: HTMLElement) => [...c.querySelectorAll("text")].map((t) => t.textContent);
    const withOverlay = labels(a.container);
    expect(withOverlay.length).toBeGreaterThan(0);
    cleanup();
    const b = render(<CandleChart bars={bars.slice(0, 4)} slots={10} />);
    expect(withOverlay).toEqual(labels(b.container));
  });

  it("is absent unless asked for", () => {
    const { container } = render(<CandleChart bars={bars} />);
    expect(container.querySelector("polyline[data-overlay]")).toBeNull();
  });
});
