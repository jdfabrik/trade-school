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
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  sma, atr, classify, SCENARIOS, ruleRecord, VISIBLE, FUTURE,
  INTRADAY_SCENARIOS, WORKED_EXAMPLE, FIRST_DECISION, LAST_DECISION, playForward, rulePlan,
} from "./scenarios";
import { replay } from "./replay";
import { REGIMES } from "@/data/index";
import type { Bar } from "@/data/index";
import { INTRADAY_MARKETS, SESSION_TIMES, BARS_PER_SESSION } from "@/data/intraday";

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
  const EVERY = [...SCENARIOS, ...INTRADAY_SCENARIOS, WORKED_EXAMPLE];
  it("keeps entry, recent low and high, typical range and the rule's stop to the cent", () => {
    for (const s of EVERY) {
      expect(cents(s.entry), s.id).toBe(true);
      expect(cents(s.recentLow), s.id).toBe(true);
      expect(cents(s.recentHigh), s.id).toBe(true);
      expect(cents(s.typicalRange), s.id).toBe(true);
      if (s.answer.kind === "pullback") expect(cents(s.answer.stop), s.id).toBe(true);
    }
  });
  it("rounds the recent low down and the high up, so beyond them is beyond the candles", () => {
    for (const s of EVERY) {
      const last6 = s.visible.slice(-6);
      expect(s.recentLow).toBeLessThanOrEqual(Math.min(...last6.map((b) => b.l)));
      expect(s.recentHigh).toBeGreaterThanOrEqual(Math.max(...last6.map((b) => b.h)));
    }
  });
});

/* ---------------------------------------------------------------------------
 * Day trading: 5-minute sessions, out by the close.
 * ------------------------------------------------------------------------- */

const sessionOf = (id: string) => {
  for (const m of INTRADAY_MARKETS) {
    const d = m.sessions.findIndex((x) => x.id === id);
    if (d >= 0) return { market: m, d, session: m.sessions[d], start: d * BARS_PER_SESSION };
  }
  throw new Error(`no session ${id}`);
};

describe("the 5-minute sessions", () => {
  it("is exactly what the committed generator script writes", () => {
    const root = resolve(import.meta.dirname, "../..");
    const fresh = execFileSync("node", [resolve(root, "scripts/generate-intraday.mjs"), "--stdout"], { encoding: "utf8" });
    expect(fresh).toBe(readFileSync(resolve(root, "src/data/intraday.json"), "utf8"));
  });

  it("runs 09:30 to 16:00 in 78 five-minute candles", () => {
    expect(SESSION_TIMES).toHaveLength(78);
    expect(SESSION_TIMES[0]).toBe("09:30");
    expect(SESSION_TIMES[1]).toBe("09:35");
    expect(SESSION_TIMES[77]).toBe("15:55"); // the candle that ends at the 16:00 bell
    for (const m of INTRADAY_MARKETS) for (const s of m.sessions) expect(s.bars).toHaveLength(78);
  });

  it("prints in cents, with candles that hold their open and close, each opening where the last closed", () => {
    const cents = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
    for (const m of INTRADAY_MARKETS) {
      for (const s of m.sessions) {
        s.bars.forEach((b, t) => {
          for (const p of [b.o, b.h, b.l, b.c]) expect(cents(p), `${s.id} ${t}`).toBe(true);
          expect(b.h).toBeGreaterThanOrEqual(Math.max(b.o, b.c));
          expect(b.l).toBeLessThanOrEqual(Math.min(b.o, b.c));
          if (t > 0) expect(b.o).toBe(s.bars[t - 1].c);
        });
      }
    }
  });

  it("looks like a real session: the open is the wildest half hour, and trend days travel further than choppy ones", () => {
    let open = 0, mid = 0;
    const travel: Record<string, number[]> = {};
    for (const m of INTRADAY_MARKETS) {
      for (const s of m.sessions) {
        s.bars.forEach((b, t) => {
          const r = (b.h - b.l) / b.c;
          if (t < 6) open += r / 6;
          else if (t >= 30 && t < 50) mid += r / 20;
        });
        const kind = s.type.split("-")[0];
        (travel[kind] ??= []).push(Math.abs(s.bars[77].c - s.bars[0].o) / s.bars[0].o);
      }
    }
    expect(open / mid).toBeGreaterThan(1.5);
    expect(Object.keys(travel).sort()).toEqual(["chop", "reversal", "trend"]);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(travel.trend)).toBeGreaterThan(2 * avg(travel.chop));
  });
});

describe("the day-trade charts", () => {
  it("is half setups and half not", () => {
    const setups = INTRADAY_SCENARIOS.filter((s) => s.answer.kind === "pullback").length;
    expect(setups).toBeGreaterThanOrEqual(15);
    expect(Math.abs(setups * 2 - INTRADAY_SCENARIOS.length)).toBeLessThanOrEqual(2);
    for (const dir of ["long", "short"]) {
      expect(INTRADAY_SCENARIOS.some((s) => s.answer.kind === "pullback" && s.answer.direction === dir), dir).toBe(true);
    }
  });

  it("shows the session from the open to a decision after the first 45 minutes, and replays it to the close", () => {
    for (const s of INTRADAY_SCENARIOS) {
      expect(s.timeframe).toBe("intraday");
      const k = s.visible.length - 1;
      expect(k, s.id).toBeGreaterThanOrEqual(FIRST_DECISION);
      expect(k, s.id).toBeLessThanOrEqual(LAST_DECISION);
      expect(SESSION_TIMES[k] >= "10:15", s.id).toBe(true);
      expect(s.visible.length + s.future.length).toBe(78);
      expect(s.dates).toEqual(SESSION_TIMES);
      expect(s.average).toHaveLength(78);
      const { market, start } = sessionOf(s.regimeId);
      expect(s.decisionIndex).toBe(start + k);
      expect(s.visible[0]).toEqual(market.bars[start]); // 09:30, not yesterday
      expect(s.future.at(-1)).toEqual(market.bars[start + 77]); // the last candle before the bell
      expect(s.entry).toBe(Math.round(market.bars[s.decisionIndex].c * 100) / 100);
      expect(s.future[0]).toEqual(market.bars[s.decisionIndex + 1]);
    }
  });

  it("labels the axis with times of day, not dates", () => {
    for (const s of INTRADAY_SCENARIOS) for (const t of s.dates) expect(t).toMatch(/^\d\d:\d\d$/);
  });

  it("never shows two charts from one session, so no chart shows another's future", () => {
    const sessions = INTRADAY_SCENARIOS.map((s) => s.regimeId);
    expect(new Set(sessions).size).toBe(sessions.length);
    for (const s of INTRADAY_SCENARIOS) expect(sessionOf(s.regimeId).session.warmUp).toBe(false);
  });

  it("keeps the worked example out of the drill", () => {
    expect(WORKED_EXAMPLE.answer.kind).toBe("pullback");
    expect(WORKED_EXAMPLE.answer.direction).toBe("long");
    expect(INTRADAY_SCENARIOS.map((s) => s.regimeId)).not.toContain(WORKED_EXAMPLE.regimeId);
  });

  it("closes a trade still open at the bell, at the last candle's close", () => {
    const quiet = INTRADAY_SCENARIOS.find((s) => s.answer.kind === "pullback" && playForward(s, rulePlan(s)!).exit.kind === "bell");
    expect(quiet).toBeDefined();
    const r = playForward(quiet!, rulePlan(quiet!)!);
    expect(r.exit.bar).toBe(quiet!.future.length - 1);
    expect(r.exit.price).toBe(quiet!.future.at(-1)!.c);
    for (const s of INTRADAY_SCENARIOS.filter((x) => x.answer.kind === "pullback")) {
      expect(playForward(s, rulePlan(s)!).exit.kind).not.toBe("time");
    }
  });

  it("is the same every time, so attempts can be compared", () => {
    expect(INTRADAY_SCENARIOS.slice(0, 5).map((s) => s.id)).toEqual(PINNED_INTRADAY_FIRST_FIVE);
  });
});

describe("the rule's day-trading record is computed, not claimed", () => {
  const record = ruleRecord("intraday");

  it("never holds a trade from one session into the next", () => {
    for (const t of record.list) {
      const { start } = sessionOf(t.session!);
      expect(t.index).toBeGreaterThanOrEqual(start + FIRST_DECISION);
      expect(t.index).toBeLessThanOrEqual(start + LAST_DECISION);
      expect(t.exitIndex, t.session).toBeLessThanOrEqual(start + 77);
    }
  });

  it("takes one trade at a time", () => {
    for (let k = 1; k < record.list.length; k++) {
      const [a, b] = [record.list[k - 1], record.list[k]];
      if (a.session === b.session) expect(b.index).toBeGreaterThan(a.exitIndex);
    }
  });

  it("only contains real signals, each replayed with the rule's own plan and closed at the bell", () => {
    expect(record.trades).toBeGreaterThan(20);
    for (const t of record.list) {
      const { market, start } = sessionOf(t.session!);
      const c = classify(market.bars, t.index, "intraday");
      expect(c.kind).toBe("pullback");
      if (c.kind !== "pullback") continue;
      const entry = market.bars[t.index].c;
      const risk = Math.abs(entry - c.stop);
      const res = replay(market.bars.slice(t.index + 1, start + 78), {
        direction: c.direction, entry, stop: c.stop,
        target: c.direction === "long" ? entry + 2 * risk : entry - 2 * risk,
      }, { closeAtBell: true });
      expect(t.r).toBeCloseTo(res.r, 10);
      expect(t.exitIndex).toBe(t.index + 1 + res.exit.bar);
    }
  });

  it("skips no signal that arrives while flat", () => {
    for (const m of INTRADAY_MARKETS) {
      m.sessions.forEach((session, d) => {
        if (session.warmUp) return;
        const taken = record.list.filter((t) => t.session === session.id);
        let k = 0;
        let flatFrom = 0;
        for (let i = d * 78 + FIRST_DECISION; i <= d * 78 + LAST_DECISION; i++) {
          if (i < flatFrom || classify(m.bars, i, "intraday").kind !== "pullback") continue;
          expect(taken[k]?.index, `${session.id} signal at ${i}`).toBe(i);
          flatFrom = taken[k].exitIndex + 1;
          k++;
        }
        expect(k).toBe(taken.length);
      });
    }
  });

  it("adds up, and is kept apart from the daily record", () => {
    expect(record.wins).toBe(record.list.filter((t) => t.r > 0).length);
    expect(record.averageR).toBeCloseTo(record.list.reduce((a, t) => a + t.r, 0) / record.trades, 10);
    expect(ruleRecord("daily")).toBe(ruleRecord());
    expect(ruleRecord("daily").list.some((t) => t.session)).toBe(false);
  });
});

describe("the rule's words match the candles", () => {
  it("talks about days on daily charts and candles on 5-minute ones", () => {
    const day = SCENARIOS.find((s) => s.answer.kind === "pullback")!;
    const five = INTRADAY_SCENARIOS.find((s) => s.answer.kind === "pullback")!;
    expect(day.answer.reasons.join(" ")).toMatch(/20-day average/);
    expect(five.answer.reasons.join(" ")).toMatch(/20-candle average/);
    expect(five.answer.reasons.join(" ")).not.toMatch(/day|week/);
    for (const s of INTRADAY_SCENARIOS) expect(s.answer.reasons.join(" "), s.id).not.toMatch(/20-day|two weeks/);
  });
});

const PINNED_INTRADAY_FIRST_FIVE = ["m6-2025-03-07-1105", "m1-2025-03-13-1105", "m2-2025-03-06-1205", "m5-2025-03-13-1210", "m4-2025-03-12-1110"];
