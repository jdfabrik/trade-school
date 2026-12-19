/**
 * Marking a round of the replay drill.
 *
 * Five separate skills, each marked on its own, because "you lost money" is not
 * feedback anyone can act on. The outcome is reported but never marked: a good
 * plan that loses is still a good plan.
 */
import { describe, it, expect } from "vitest";
import { scoreRound, ACCOUNT, MAX_TARGET_RANGES, type Decision } from "./replayDrill";
import { SCENARIOS, INTRADAY_SCENARIOS, WORKED_EXAMPLE, playForward, rulePlan, type Scenario } from "./scenarios";
import { affordableSize } from "./trade";

const setup = SCENARIOS.find((s) => s.answer.kind === "pullback" && s.answer.direction === "long")!;
const none = SCENARIOS.find((s) => s.answer.kind === "no-trend")!;

/** A textbook plan for a long setup: the rule's own stop, 2.5R, the right size. */
function goodLong(s: Scenario, overrides: Partial<Exclude<Decision, { action: "pass" }>> = {}): Decision {
  const stop = s.answer.stop!;
  const risk = s.entry - stop;
  return {
    action: "long",
    stop,
    target: s.entry + 2.5 * risk,
    shares: affordableSize(ACCOUNT, 1, s.entry, stop),
    ...overrides,
  };
}
const mark = (r: ReturnType<typeof scoreRound>, skill: string) => r.marks.find((m) => m.skill === skill);

describe("spotting", () => {
  it("passing on a chart with no setup is right", () => {
    const r = scoreRound(none, { action: "pass" });
    expect(mark(r, "spotting")?.correct).toBe(true);
    expect(r.marks).toHaveLength(1);
  });
  it("passing on a setup is a miss", () => {
    expect(mark(scoreRound(setup, { action: "pass" }), "spotting")?.correct).toBe(false);
  });
  it("trading against the trend is wrong even with a perfect plan", () => {
    const stop = setup.recentHigh + setup.typicalRange;
    const risk = stop - setup.entry;
    const r = scoreRound(setup, {
      action: "short", stop, target: setup.entry - 3 * risk,
      shares: affordableSize(ACCOUNT, 1, setup.entry, stop),
    });
    expect(mark(r, "spotting")?.correct).toBe(false);
  });
  it("trading a chart with no setup is wrong", () => {
    const stop = none.recentLow - 0.2 * none.typicalRange;
    const r = scoreRound(none, goodLong({ ...none, answer: { ...none.answer, stop } } as Scenario));
    expect(mark(r, "spotting")?.correct).toBe(false);
  });
});

describe("the plan", () => {
  it("a textbook plan gets all four plan marks", () => {
    const r = scoreRound(setup, goodLong(setup));
    for (const s of ["spotting", "stop", "target", "sizing", "discipline"]) {
      expect(mark(r, s)?.correct, s).toBe(true);
    }
  });

  it("a stop inside the recent dip is marked down", () => {
    const stop = setup.recentLow + 0.25 * (setup.entry - setup.recentLow);
    const r = scoreRound(setup, goodLong(setup, { stop, shares: affordableSize(ACCOUNT, 1, setup.entry, stop) }));
    expect(mark(r, "stop")?.correct).toBe(false);
    expect(mark(r, "stop")?.detail).toMatch(/recent low/i);
  });

  it("a stop many days' ranges away is marked down", () => {
    const stop = setup.entry - 4 * setup.typicalRange;
    const r = scoreRound(setup, goodLong(setup, { stop, target: setup.entry + 12 * setup.typicalRange, shares: affordableSize(ACCOUNT, 1, setup.entry, stop) }));
    expect(mark(r, "stop")?.correct).toBe(false);
  });

  it("a target under twice the risk is marked down", () => {
    const risk = setup.entry - setup.answer.stop!;
    const r = scoreRound(setup, goodLong(setup, { target: setup.entry + 1.5 * risk }));
    expect(mark(r, "target")?.correct).toBe(false);
  });

  it("one share more than the rule allows is too many", () => {
    const allowed = affordableSize(ACCOUNT, 1, setup.entry, setup.answer.stop!);
    const r = scoreRound(setup, goodLong(setup, { shares: allowed + 1 }));
    expect(mark(r, "sizing")?.correct).toBe(false);
    expect(mark(r, "sizing")?.detail).toContain(allowed.toLocaleString("en-US"));
  });

  it("a size well under the rule is marked as a miscalculation, not as danger", () => {
    const allowed = affordableSize(ACCOUNT, 1, setup.entry, setup.answer.stop!);
    const m = mark(scoreRound(setup, goodLong(setup, { shares: Math.floor(allowed / 2) })), "sizing")!;
    expect(m.correct).toBe(false);
    expect(m.headline).toMatch(/small/i);
  });
});

describe("sticking to the plan", () => {
  it("closing by hand is marked, and the plan's own result is reported beside it", () => {
    const r = scoreRound(setup, { ...goodLong(setup), exitAt: 0 } as Decision);
    expect(mark(r, "discipline")?.correct).toBe(false);
    expect(r.outcome!.taken.exit.kind).toBe("manual");
    expect(r.outcome!.plan.exit.kind).not.toBe("manual");
  });

  it("the result never changes a plan mark", () => {
    // Same chart and plan, two opposite futures: one runs to the target, one
    // straight through the stop. Every plan mark must be word-for-word the same.
    const d = goodLong(setup) as Exclude<Decision, { action: "pass" }>;
    const flat = (price: number) => ({ o: price, h: price, l: price, c: price, v: 0 });
    const up = { ...setup, future: setup.future.map(() => flat(d.target + 1)) };
    const down = { ...setup, future: setup.future.map(() => flat(d.stop - 1)) };
    const a = scoreRound(up, d);
    const b = scoreRound(down, d);
    expect(a.outcome!.taken.r).toBeGreaterThan(0);
    expect(b.outcome!.taken.r).toBeLessThan(0);
    for (const s of ["spotting", "stop", "target", "sizing"]) {
      expect(mark(b, s)).toEqual(mark(a, s));
    }
  });
});

describe("what happened next, when you passed", () => {
  it("shows the rule's own trade on a setup you passed", () => {
    const r = scoreRound(setup, { action: "pass" });
    expect(r.ruleTrade).toBeDefined();
    expect(r.ruleTrade!.exit.kind).toMatch(/stop|target|time/);
  });
  it("has no rule trade to show on a chart without a setup", () => {
    expect(scoreRound(none, { action: "pass" }).ruleTrade).toBeUndefined();
  });
});

describe("quick-fire", () => {
  it("marks spotting the same way the full round does", async () => {
    const { markSpotting } = await import("./replayDrill");
    for (const s of SCENARIOS) {
      for (const action of ["pass", "long", "short"] as const) {
        const full = action === "pass" ? scoreRound(s, { action }) : null;
        const quick = markSpotting(s, action);
        if (full) expect(quick.correct).toBe(mark(full, "spotting")!.correct);
        const right = s.answer.kind === "pullback" ? action === s.answer.direction : action === "pass";
        expect(quick.correct, `${s.id} ${action}`).toBe(right);
      }
    }
  });
});

/*
 * A trader can only read the screen (prices to the cent) and type cents. A plan
 * worked out entirely from what is shown must be marked on those same numbers.
 */
describe("a plan worked out from the screen, to the cent", () => {
  const shown = (n: number) => Number(n.toFixed(2));
  const setups = [...SCENARIOS, ...INTRADAY_SCENARIOS, WORKED_EXAMPLE].filter((s) => s.answer.kind === "pullback");

  for (const s of setups) {
    if (s.answer.kind !== "pullback") continue;
    const long = s.answer.direction === "long";
    const entry = shown(s.entry);
    const stop = long ? shown(s.recentLow) - 0.01 : shown(s.recentHigh) + 0.01;
    const risk = shown(Math.abs(entry - stop));
    const target = shown(long ? entry + 2 * risk : entry - 2 * risk);
    const shares = Math.min(Math.floor(250 / risk + 1e-9), Math.floor(25_000 / entry));

    it(`${s.id}: the textbook plan gets every plan mark`, () => {
      const { marks } = scoreRound(s, { action: s.answer.kind === "pullback" ? s.answer.direction : "long", stop: shown(stop), target, shares });
      const wrong = marks.filter((m) => m.skill !== "discipline" && !m.correct);
      expect(wrong.map((m) => `${m.headline} ${m.detail}`)).toEqual([]);
    });

    it(`${s.id}: the sizing sum it prints adds up`, () => {
      const { marks } = scoreRound(s, { action: long ? "long" : "short", stop: shown(stop), target, shares });
      const detail = marks.find((m) => m.skill === "sizing")!.detail;
      const num = (x: string) => Number(x.replace(/,/g, ""));
      // One of the two sentences must be there; it used to return early, with
      // no assertion at all, whenever the risk sentence did not match.
      const byRisk = detail.match(/\$([\d,]+) of risk ÷ \$([\d.]+) a share = ([\d,]+) shares/);
      const byCash = detail.match(/\$([\d,]+) only buys ([\d,]+) at \$([\d,.]+)\./);
      expect(byRisk ?? byCash, detail).not.toBeNull();
      if (byRisk) {
        const [budget, perShare, n] = [byRisk[1], byRisk[2], byRisk[3]].map(num);
        expect(n).toBe(Math.floor(budget / perShare + 1e-9));
      } else {
        const [account, n, price] = [byCash![1], byCash![2], byCash![3]].map(num);
        expect(n).toBe(Math.floor(account / price + 1e-9));
      }
    });
  }
});

describe("numbers near a line are not rounded onto it", () => {
  const base = SCENARIOS.find((s) => s.answer.kind === "pullback" && s.answer.direction === "long")!;

  it("a hand exit a hair under the entry reads 0.0R, not −0.0R", () => {
    const s: Scenario = {
      ...base,
      future: [{ ...base.future[0], o: base.entry, h: base.entry + 0.01, l: base.entry - 0.01, c: base.entry - 0.0001 }, ...base.future.slice(1)],
    };
    const stop = Number((base.entry - 2).toFixed(2));
    const { marks } = scoreRound(s, { action: "long", stop, target: base.entry + 4, shares: 100, exitAt: 0 });
    const d = marks.find((m) => m.skill === "discipline")!.detail;
    expect(d).toMatch(/got out at 0\.0R/);
    expect(d).not.toMatch(/−0\.0R/);
  });

  it("a target just under 2× does not claim you aimed for 2 times", () => {
    const stop = Number((base.entry - 1).toFixed(2));
    const target = Number((base.entry + 1.99).toFixed(2));
    const t = scoreRound(base, { action: "long", stop, target, shares: 1 }).marks.find((m) => m.skill === "target")!;
    expect(t.correct).toBe(false);
    expect(t.detail).not.toMatch(/aimed for 2 times/);
    expect(t.detail).toMatch(/aimed for 1\.99 times/);
  });

  it("a stop just over 3 days' range away does not call it about 3", () => {
    const stop = Number((base.entry - 3.04 * base.typicalRange).toFixed(2));
    const m = scoreRound(base, { action: "long", stop, target: base.entry + 10 * base.typicalRange, shares: 1 }).marks.find((x) => x.skill === "stop")!;
    expect(m.correct).toBe(false);
    expect(m.detail).not.toMatch(/about 3 typical/);
  });
});

describe("stop marks at the exact edges", () => {
  const s = SCENARIOS.find((x) => x.id === "choppy-426")!;

  it("a stop exactly 3 typical days away is not 'a long way off'", () => {
    const stop = Number((s.entry - 3 * s.typicalRange).toFixed(2));
    expect(Math.abs((s.entry - stop) - 3 * s.typicalRange)).toBeLessThan(1e-6);
    const m = scoreRound(s, { action: "long", stop, target: s.entry + 7 * s.typicalRange, shares: 1 }).marks.find((x) => x.skill === "stop")!;
    expect(m.headline).not.toMatch(/long way off/);
  });

  it("a stop typed exactly at the recent low is described as at it, not above it", () => {
    const m = scoreRound(s, { action: "long", stop: s.recentLow, target: s.entry + 5, shares: 1 }).marks.find((x) => x.skill === "stop")!;
    expect(m.correct).toBe(false);
    expect(m.detail).not.toMatch(/sat above it/);
    expect(m.detail).toMatch(/exactly on it/);
  });

  it("prints a true cash-limited sentence", () => {
    // A tight stop on a pricey chart: the cash, not the risk, decides the size.
    const pricey = SCENARIOS.reduce((a, b) => (b.entry > a.entry ? b : a));
    const stop = Number((pricey.entry - 0.05).toFixed(2));
    const d = scoreRound(pricey, { action: "long", stop, target: pricey.entry + 1, shares: 1 }).marks.find((x) => x.skill === "sizing")!.detail;
    const m = d.match(/would be ([\d,]+) shares, but \$([\d,]+) only buys ([\d,]+) at \$([\d,]+\.\d{2})/);
    expect(m).not.toBeNull();
    const [byRisk, cash, buys, price] = m!.slice(1).map((x) => Number(x.replace(/,/g, "")));
    expect(buys).toBe(Math.floor(cash / price + 1e-9));
    expect(byRisk).toBeGreaterThan(buys);
  });
});

/*
 * Found by the independent review: a target of $100,000 on a $100 stock was
 * marked right ("90,818.2 times the risk") and then claimed you need to win 0%
 * of trades to break even. A target has to be worth the risk AND reachable.
 */
describe("a target has to be reachable, not just far", () => {
  const base = SCENARIOS.find((s) => s.answer.kind === "pullback" && s.answer.direction === "long")!;
  const hundred: Scenario = { ...base, entry: 100, recentLow: 99, recentHigh: 101, typicalRange: 1 };

  it("a $100,000 target on a $100 entry is marked wrong, and says why", () => {
    const t = scoreRound(hundred, { action: "long", stop: 98.9, target: 100_000, shares: 227 }).marks.find((m) => m.skill === "target")!;
    expect(t.correct).toBe(false);
    expect(t.detail).toMatch(/typical/);
    expect(`${t.headline} ${t.detail}`).not.toMatch(/(^|[^\d.])0%/);
  });

  it("never prints a 0% breakeven, however lopsided the ratio", () => {
    // A one-cent stop and a target a few ranges away: a real, reachable target
    // at hundreds of times the risk. The breakeven is real but under 1%.
    const t = scoreRound(hundred, { action: "long", stop: 99.99, target: 103, shares: 1 }).marks.find((m) => m.skill === "target")!;
    expect(`${t.headline} ${t.detail}`).not.toMatch(/(^|[^\d.])0%/);
    expect(t.detail).toMatch(/under 1%/);
  });
});

describe("the reach limit never fails the rule's own plan", () => {
  const every = [...SCENARIOS, ...INTRADAY_SCENARIOS, WORKED_EXAMPLE].filter((s) => s.answer.kind === "pullback");

  it(`the rule's 2:1 target is within ${MAX_TARGET_RANGES} typical ranges on every chart, daily and 5-minute`, () => {
    expect(every.length).toBeGreaterThan(40);
    for (const s of every) {
      const plan = rulePlan(s)!;
      const reach = Math.abs(plan.target! - s.entry) / s.typicalRange;
      expect(reach, s.id).toBeLessThanOrEqual(MAX_TARGET_RANGES);
      const target = Number(plan.target!.toFixed(2));
      const m = scoreRound(s, { action: plan.direction, stop: plan.stop, target, shares: 1 }).marks.find((x) => x.skill === "target")!;
      expect(m.correct, `${s.id}: ${m.detail}`).toBe(true);
    }
  });

  it("is twice the widest stop still marked right, so any good stop's 2:1 target fits", () => {
    const s = INTRADAY_SCENARIOS.find((x) => x.answer.kind === "pullback" && x.answer.direction === "long")!;
    const stop = Number((s.entry - 3 * s.typicalRange).toFixed(2));
    const target = Number((s.entry + 2 * (s.entry - stop)).toFixed(2));
    const r = scoreRound(s, { action: "long", stop: Math.min(stop, s.recentLow - 0.01), target, shares: 1 });
    expect(r.marks.find((m) => m.skill === "target")!.correct).toBe(true);
  });
});

describe("day-trade marks speak in candles, and the close ends the trade", () => {
  const five = INTRADAY_SCENARIOS.find((s) => s.answer.kind === "pullback" && s.answer.direction === "long")!;

  it("measures the stop and target against a typical 5-minute candle, never a day", () => {
    const plan = rulePlan(five)!;
    const { marks } = scoreRound(five, { action: "long", stop: plan.stop, target: Number(plan.target!.toFixed(2)), shares: 1 });
    const text = marks.map((m) => `${m.headline} ${m.detail}`).join(" ");
    expect(text).toMatch(/typical 5-minute candle's range/);
    expect(text).not.toMatch(/\bday's range|\bdays' range|20-day/);
  });

  it("a plan still open at 16:00 is closed at the bell, and letting that happen is sticking to the plan", () => {
    const quiet = INTRADAY_SCENARIOS.find((s) => s.answer.kind === "pullback" && playForward(s, rulePlan(s)!).exit.kind === "bell")!;
    const plan = rulePlan(quiet)!;
    const r = scoreRound(quiet, { action: plan.direction, stop: plan.stop, target: Number(plan.target!.toFixed(2)), shares: 1 });
    expect(r.outcome!.taken.exit.kind).toBe("bell");
    const d = r.marks.find((m) => m.skill === "discipline")!;
    expect(d.correct).toBe(true);
    expect(d.detail).toMatch(/day traders don't hold overnight/);
  });
});
