/**
 * The charts the replay drill shows, and the rule that says which of them hold a
 * setup.
 *
 * The rule is a definition, not a prediction: "price pulled back to a rising
 * 20-day average and turned up". The drill trains recognising it. Whether it
 * makes money is a separate question, answered by its record on this data,
 * which is computed rather than claimed.
 */
import { describe, it, expect } from "vitest";
import { sma, atr, classify, SCENARIOS, ruleRecord, VISIBLE, FUTURE } from "./scenarios";
import { replay } from "./replay";
import { REGIMES } from "@/data/index";
import type { Bar } from "@/data/index";

const flat = (p: number): Bar => ({ o: p, h: p + 0.5, l: p - 0.5, c: p });

const PINNED_FIRST_FIVE = ["crash-472", "choppy-426", "trending-316", "crash-450", "crash-349"];

describe("the indicators, checked by hand", () => {
  it("averages the last n closes", () => {
    expect(sma([1, 2, 3, 4, 5], 4, 3)).toBe(4); // (3+4+5)/3
  });
  it("averages the true range, gaps included", () => {
    const bars: Bar[] = [flat(100), { o: 103, h: 104, l: 102.5, c: 103 }, flat(103)];
    // bar 1: max(1.5, |104−100|, |102.5−100|) = 4; bar 2: max(1, |103.5−103|, |102.5−103|) = 1
    expect(atr(bars, 2, 2)).toBe(2.5);
  });
});

describe("the rule", () => {
  /** Thirty quiet days climbing $1 a day, then a dip back to the average. */
  function trendThenDip(turnUp: boolean): Bar[] {
    const bars: Bar[] = [];
    for (let i = 0; i < 60; i++) {
      const p = 100 + i;
      bars.push({ o: p - 0.5, h: p + 0.6, l: p - 0.9, c: p });
    }
    // Pull back three days toward the 20-day average (about 150.5 by now).
    for (const p of [156, 153, 151]) bars.push({ o: p + 1, h: p + 1.2, l: p - 0.4, c: p });
    const last = 151.5;
    bars.push(turnUp
      ? { o: 150.6, h: 151.8, l: 150.2, c: last }
      : { o: 152.4, h: 152.6, l: 151, c: last - 0.2 });
    return bars;
  }

  it("calls a dip to a rising average that turns up a pullback to buy", () => {
    const bars = trendThenDip(true);
    const c = classify(bars, bars.length - 1);
    expect(c.kind).toBe("pullback");
    expect(c.direction).toBe("long");
    expect(c.stop).toBeLessThan(Math.min(...bars.slice(-6).map((b) => b.l)));
  });

  it("does not call it until the day turns", () => {
    const bars = trendThenDip(false);
    expect(classify(bars, bars.length - 1).kind).not.toBe("pullback");
  });

  it("calls a sideways market no trend", () => {
    const bars: Bar[] = Array.from({ length: 80 }, (_, i) => flat(100 + (i % 2 ? 0.3 : -0.3)));
    expect(classify(bars, 79).kind).toBe("no-trend");
  });

  it("gives every verdict a plain reason", () => {
    for (const s of SCENARIOS) expect(s.answer.reasons.length).toBeGreaterThan(0);
  });
});

describe("the scenario set", () => {
  it("is half setups and half not, so passing is right as often as trading", () => {
    const setups = SCENARIOS.filter((s) => s.answer.kind === "pullback").length;
    expect(setups).toBeGreaterThanOrEqual(15);
    expect(Math.abs(setups * 2 - SCENARIOS.length)).toBeLessThanOrEqual(2);
  });

  it("always has a full chart to read and a full future to replay", () => {
    for (const s of SCENARIOS) {
      expect(s.visible).toHaveLength(VISIBLE);
      expect(s.future).toHaveLength(FUTURE);
      expect(s.dates).toHaveLength(VISIBLE + FUTURE);
    }
  });

  it("enters at the last visible close, and the future starts the day after", () => {
    for (const s of SCENARIOS) {
      const regime = REGIMES.find((r) => r.id === s.regimeId)!;
      // To the cent, because that is what the screen shows and what can be typed.
      expect(s.entry).toBe(Math.round(regime.bars[s.decisionIndex].c * 100) / 100);
      expect(Math.abs(s.entry - regime.bars[s.decisionIndex].c)).toBeLessThanOrEqual(0.005 + 1e-9);
      expect(s.future[0]).toEqual(regime.bars[s.decisionIndex + 1]);
    }
  });

  it("puts every suggested stop on the side that makes it a stop", () => {
    for (const s of SCENARIOS.filter((x) => x.answer.kind === "pullback")) {
      const { direction, stop } = s.answer;
      expect(direction === "long" ? stop! < s.entry : stop! > s.entry).toBe(true);
    }
  });

  it("has unique ids and never repeats overlapping charts", () => {
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(SCENARIOS.length);
    for (const r of REGIMES) {
      const idx = SCENARIOS.filter((s) => s.regimeId === r.id).map((s) => s.decisionIndex).sort((a, b) => a - b);
      for (let i = 1; i < idx.length; i++) expect(idx[i] - idx[i - 1]).toBeGreaterThanOrEqual(15);
    }
  });

  it("is the same every time, so attempts can be compared", () => {
    // Pinned: a change to the data, the rule or the shuffle seed reorders these,
    // and a returning trader's "chart 12" would silently become a different chart.
    expect(SCENARIOS.slice(0, 5).map((s) => s.id)).toEqual(PINNED_FIRST_FIVE);
  });
});

describe("the rule's record is computed, not claimed", () => {
  const record = ruleRecord();

  it("takes one trade at a time: no signal is counted while a trade is still open", () => {
    // The same dip often re-fires on the next few days. Counting each of those
    // would multiply one outcome. A trader can only be in one trade at a time.
    const byRegime = new Map<string, typeof record.list>();
    for (const t of record.list) byRegime.set(t.regimeId, [...(byRegime.get(t.regimeId) ?? []), t]);
    for (const [id, list] of byRegime) {
      for (let k = 1; k < list.length; k++) {
        expect(list[k].index, `${id} trade ${k}`).toBeGreaterThan(list[k - 1].exitIndex);
      }
    }
  });

  it("only contains real signals, each replayed with the rule's own plan", () => {
    for (const t of record.list) {
      const r = REGIMES.find((x) => x.id === t.regimeId)!;
      const c = classify(r.bars, t.index);
      expect(c.kind).toBe("pullback");
      if (c.kind !== "pullback") continue;
      const entry = r.bars[t.index].c;
      const risk = Math.abs(entry - c.stop);
      const res = replay(r.bars.slice(t.index + 1, t.index + 1 + FUTURE), {
        direction: c.direction, entry, stop: c.stop,
        target: c.direction === "long" ? entry + 2 * risk : entry - 2 * risk,
      });
      expect(t.r).toBeCloseTo(res.r, 10);
      expect(t.exitIndex).toBe(t.index + 1 + res.exit.bar);
    }
  });

  it("skips no signal that arrives while flat", () => {
    for (const r of REGIMES) {
      const taken = record.list.filter((t) => t.regimeId === r.id);
      let k = 0;
      let flatFrom = VISIBLE - 1;
      for (let i = VISIBLE - 1; i < r.bars.length - FUTURE; i++) {
        if (i < flatFrom || classify(r.bars, i).kind !== "pullback") continue;
        expect(taken[k]?.index, `${r.id} signal at ${i}`).toBe(i);
        flatFrom = taken[k].exitIndex + 1;
        k++;
      }
      expect(k).toBe(taken.length);
    }
  });

  it("adds up", () => {
    expect(record.trades).toBe(record.list.length);
    expect(record.wins).toBe(record.list.filter((t) => t.r > 0).length);
    expect(record.averageR).toBeCloseTo(record.list.reduce((a, t) => a + t.r, 0) / record.trades, 10);
  });
});

describe("the levels the drill marks are the levels it shows", () => {
  const cents = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
  it("keeps entry, recent low and high, typical range and the rule's stop to the cent", () => {
    for (const s of SCENARIOS) {
      expect(cents(s.entry), s.id).toBe(true);
      expect(cents(s.recentLow), s.id).toBe(true);
      expect(cents(s.recentHigh), s.id).toBe(true);
      expect(cents(s.dailyRange), s.id).toBe(true);
      if (s.answer.kind === "pullback") expect(cents(s.answer.stop), s.id).toBe(true);
    }
  });
  it("rounds the recent low down and the high up, so beyond them is beyond the candles", () => {
    for (const s of SCENARIOS) {
      const last6 = s.visible.slice(-6);
      expect(s.recentLow).toBeLessThanOrEqual(Math.min(...last6.map((b) => b.l)));
      expect(s.recentHigh).toBeGreaterThanOrEqual(Math.max(...last6.map((b) => b.h)));
    }
  });
});
