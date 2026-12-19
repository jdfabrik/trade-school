// @vitest-environment happy-dom
/**
 * "Read one candle", checked against the data it draws.
 *
 * An audit found five ways this widget told a beginner something untrue or left
 * them unable to use it. Each test below pins one of them, and works out what
 * the words must say from the candle's own open / high / low / close rather than
 * from a hardcoded guess.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import CandleAnatomy from "./CandleAnatomy";
import CandleChart from "@/components/CandleChart";
import { REGIMES } from "@/data/index";

// The widget's own stretch of practice data (choppy regime, 44 periods).
const REGIME = REGIMES.find((r) => r.id === "choppy") ?? REGIMES[0];
const BARS = REGIME.bars.slice(246, 246 + 44);
const DATES = REGIME.dates.slice(246, 246 + 44);
const money = (n: number) => `$${n.toFixed(2)}`;

afterEach(cleanup);

/** The paragraph that explains the picked candle. */
function readingText(container: HTMLElement): string {
  return container.querySelector("p.leading-6")?.textContent ?? "";
}

/** The "Which candle" range input. */
function rangeInput(): HTMLInputElement {
  return screen.getByRole("slider", { name: /which candle/i }) as HTMLInputElement;
}

function pick(i: number) {
  fireEvent.change(rangeInput(), { target: { value: String(i) } });
}

/** The candle chart is the first svg in the widget. */
function chartSvg(container: HTMLElement): SVGElement {
  return container.querySelector("svg") as unknown as SVGElement;
}

function pickedIndex(): number {
  return Number(rangeInput().value);
}

describe("the written reading always agrees with the candle", () => {
  it("never says a stop just under the low would have been hit (price never went below the low)", () => {
    const { container } = render(<CandleAnatomy />);
    const offenders: string[] = [];
    BARS.forEach((b, i) => {
      pick(i);
      const text = readingText(container);
      const low = money(b.l).replace("$", "\\$");
      // A stop is only hit if price trades AT or beyond it. Price never went
      // below the low, so a sentence putting a stop under the low may say it
      // survived, but never that it was hit or taken out.
      for (const sentence of text.split(/(?<=\.)\s+/)) {
        const under = new RegExp(`(under|below|beneath)\\s+${low}`).test(sentence);
        const saysHit = /stop/i.test(sentence) && /(been hit|taken out|stopped out|triggered)/i.test(sentence);
        if (under && saysHit && !/surviv|not be hit|never/i.test(sentence)) {
          offenders.push(`bar ${i} (low ${money(b.l)}): ${sentence}`);
        }
      }
    });
    expect(offenders).toEqual([]);
  });

  it("only says buyers took the move back on a candle that did not close below its open", () => {
    const { container } = render(<CandleAnatomy />);
    const offenders: string[] = [];
    BARS.forEach((b, i) => {
      pick(i);
      const text = readingText(container);
      if (/took the whole move back/i.test(text) && b.c < b.o) {
        offenders.push(`bar ${i} o=${b.o} c=${b.c}: ${text}`);
      }
    });
    expect(offenders).toEqual([]);
  });

  it("says 'very little left over' only when little really is left over", () => {
    const { container } = render(<CandleAnatomy />);
    const offenders: string[] = [];
    BARS.forEach((b, i) => {
      pick(i);
      const text = readingText(container);
      const body = Math.abs(b.c - b.o) / (b.h - b.l);
      if (/very little/i.test(text) && 1 - body > 0.25) {
        offenders.push(
          `bar ${i}: body ${Math.round(body * 100)}%, ${Math.round((1 - body) * 100)}% left over`,
        );
      }
    });
    expect(offenders).toEqual([]);
  });

  it("quotes the real leftover share for a body-heavy candle", () => {
    const { container } = render(<CandleAnatomy />);
    fireEvent.click(screen.getByRole("button", { name: /hard close upward/i }));
    const text = readingText(container);
    const b = BARS[pickedIndex()];
    const body = Math.round((Math.abs(b.c - b.o) / (b.h - b.l)) * 100);
    expect(Number(/takes up (\d+)%/.exec(text)?.[1])).toBe(body);
    expect(text).toContain(`${100 - body}%`);
  });
});

describe("stop figures are right against the true four-decimal prices", () => {
  it("rounds the 'would be hit' price up and the 'never traded below' price down", () => {
    const { container } = render(<CandleAnatomy />);
    const problems: string[] = [];
    let checked = 0;
    BARS.forEach((b, i) => {
      pick(i);
      const text = readingText(container);
      if (!/stop/i.test(text)) return;
      const hit = /stop at \$(\d+\.\d\d) or higher would have been hit/.exec(text);
      const safe = /stop a little under \$(\d+\.\d\d) would have survived/.exec(text);
      if (!hit || !safe) {
        problems.push(`bar ${i}: stop sentences not found in: ${text}`);
        return;
      }
      checked++;
      const x = Number(hit[1]);
      const y = Number(safe[1]);
      // A stop is hit only if price reached it: it must be at or above the true low.
      if (x < b.l - 1e-9 || x - b.l >= 0.01) problems.push(`bar ${i}: hit at $${x} but low ${b.l}`);
      // Price never went below the true low, so the "never lower" figure must not exceed it.
      if (y > b.l + 1e-9 || b.l - y >= 0.01) problems.push(`bar ${i}: never below $${y} but low ${b.l}`);
    });
    expect(problems).toEqual([]);
    expect(checked).toBeGreaterThanOrEqual(6);
  });
});

describe("closing prices only is drawn on the candles' own price scale", () => {
  it("has the same pixels-per-dollar as the candle chart", () => {
    const { container } = render(<CandleAnatomy />);

    const wicks = Array.from(container.querySelectorAll("g[clip-path] g > line"));
    const ys = wicks.flatMap((l) => [Number(l.getAttribute("y1")), Number(l.getAttribute("y2"))]);
    const candlePxPerDollar =
      (Math.max(...ys) - Math.min(...ys)) /
      (Math.max(...BARS.map((b) => b.h)) - Math.min(...BARS.map((b) => b.l)));

    fireEvent.click(screen.getByRole("button", { name: /closing prices only/i }));
    const line = container.querySelector("polyline");
    expect(line).not.toBeNull();
    const ly = (line!.getAttribute("points") ?? "")
      .trim()
      .split(/\s+/)
      .map((p) => Number(p.split(",")[1]));
    const closes = BARS.map((b) => b.c);
    const linePxPerDollar =
      (Math.max(...ly) - Math.min(...ly)) / (Math.max(...closes) - Math.min(...closes));

    expect(linePxPerDollar).toBeCloseTo(candlePxPerDollar, 1);
  });
});

describe("candles can be picked from the keyboard", () => {
  it("makes the chart focusable and announces the picked candle's date and four prices", () => {
    const { container } = render(<CandleAnatomy />);
    const svg = chartSvg(container);
    expect(svg.getAttribute("tabindex")).toBe("0");

    const i = pickedIndex();
    const b = BARS[i];
    const said = `${svg.getAttribute("aria-label")} ${svg.getAttribute("aria-valuetext") ?? ""}`;
    for (const s of [DATES[i], money(b.o), money(b.h), money(b.l), money(b.c)]) {
      expect(said).toContain(s);
    }
  });

  it("keeps the chart's accessible name fixed and puts the candle detail in the value text", async () => {
    const user = userEvent.setup();
    const { container } = render(<CandleAnatomy />);
    const svg = chartSvg(container);
    const name = svg.getAttribute("aria-label");
    const text0 = svg.getAttribute("aria-valuetext");
    svg.focus();
    await user.keyboard("{ArrowRight}");
    expect(svg.getAttribute("aria-label")).toBe(name);
    expect(svg.getAttribute("aria-valuetext")).not.toBe(text0);
    const b = BARS[pickedIndex()];
    expect(name).not.toContain(money(b.o));
    expect(name).not.toContain(money(b.c));
    expect(svg.getAttribute("aria-valuetext")).toContain(money(b.c));
  });

  it("moves the picked candle with the arrow keys and Home / End", async () => {
    const user = userEvent.setup();
    const { container } = render(<CandleAnatomy />);
    const svg = chartSvg(container);
    const start = pickedIndex();

    svg.focus();
    expect(document.activeElement).toBe(svg);

    await user.keyboard("{ArrowRight}");
    expect(pickedIndex()).toBe(Math.min(43, start + 1));
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(pickedIndex()).toBe(Math.max(0, Math.min(43, start + 1) - 2));

    await user.keyboard("{End}");
    expect(pickedIndex()).toBe(43);
    await user.keyboard("{ArrowRight}");
    expect(pickedIndex()).toBe(43);
    await user.keyboard("{Home}");
    expect(pickedIndex()).toBe(0);

    // the announcement follows the selection
    const said = `${svg.getAttribute("aria-label")} ${svg.getAttribute("aria-valuetext") ?? ""}`;
    expect(said).toContain(DATES[0]);
    expect(said).toContain(money(BARS[0].c));
  });

  it("still picks a candle by mouse click", () => {
    const { container } = render(<CandleAnatomy />);
    const candles = container.querySelectorAll("g[clip-path] > g");
    expect(candles.length).toBe(44);
    fireEvent.click(candles[5]);
    expect(pickedIndex()).toBe(5);
  });

  it("stays a plain, non-focusable picture when no onFocus is given", () => {
    const { container } = render(<CandleChart bars={BARS} dates={DATES} />);
    const svg = chartSvg(container);
    expect(svg.getAttribute("tabindex")).toBeNull();
    expect(within(container).queryByRole("slider")).toBeNull();
  });
});
