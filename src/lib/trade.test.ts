/**
 * Share counts, which every sizing number on the site comes from.
 *
 * The bug these pin: dividing by a price difference is never exact in floating
 * point. $125 of risk over a $0.20 stop is 625 shares, but 10.3 − 10.1 is
 * 0.20000000000000107, so the division gives 624.9999999999967 and flooring it
 * quietly takes a share away. The sizing lesson then printed "625.0 shares,
 * which you round down to 624" — a sentence that argues with itself.
 */
import { describe, it, expect } from "vitest";
import { affordableSize, wholeShares } from "./trade";

describe("a whole number of shares survives floating point", () => {
  it("does not lose a share to a division that should be exact", () => {
    // $25,000 at 0.5% is $125; the stop is 20 cents; that is 625 shares
    expect(affordableSize(25_000, 0.5, 10.3, 10.1)).toBe(625);
  });

  it("still rounds a genuinely fractional answer down", () => {
    expect(wholeShares(624.6)).toBe(624);
    expect(wholeShares(624.9999)).toBe(624);
  });

  it("treats a hair under a whole number as that number", () => {
    expect(wholeShares(624.9999999999967)).toBe(625);
    expect(wholeShares(249.99999999999645)).toBe(250);
  });

  it("passes non-numbers through rather than inventing a size", () => {
    expect(Number.isNaN(wholeShares(NaN))).toBe(true);
  });
});

describe("the size the site suggests is one the cash can buy", () => {
  it("caps a tight stop at what the account can pay for", () => {
    // 3% of $25,000 over a 20-cent stop asks for 3,750 shares of a $100 stock
    const r = affordableSize(25_000, 3, 100, 99.8, { explain: true });
    expect(r.size).toBe(250);
    expect(r.limitedByCash).toBe(true);
    expect(r.size * 100).toBeLessThanOrEqual(25_000);
  });

  it("leaves an ordinary trade at the risk rule's size", () => {
    const r = affordableSize(25_000, 1, 100, 98, { explain: true });
    expect(r.size).toBe(125);
    expect(r.limitedByCash).toBe(false);
  });
});

describe("net P&L", () => {
  it("subtracts recorded costs from the gross result", async () => {
    const { netPnl, hasCosts } = await import("./trade");
    const t = { entry: 50, exit: 51, size: 100, direction: "long" as const, fees: 2.5 };
    expect(netPnl(t)).toBeCloseTo(97.5, 10);
    expect(hasCosts(t)).toBe(true);
    expect(netPnl({ ...t, fees: undefined })).toBeCloseTo(100, 10);
    expect(hasCosts({ fees: undefined })).toBe(false);
    expect(netPnl({ ...t, exit: null })).toBeNaN();
  });
});

describe("R after costs", () => {
  /*
   * The bug: R ignored fees. Entry 100, out at 100.01, stop 99, 100 shares and
   * $2 of costs is a $1 loss, but it was reported as +0.01R — a win in R terms
   * on a trade that lost money.
   */
  it("measures the result after recorded costs", async () => {
    const { netR } = await import("./trade");
    const t = {
      entry: 100, exit: 100.01, stop: 99, size: 100, direction: "long" as const, fees: 2,
    };
    expect(netR(t)).toBeCloseTo(-0.01, 10);
    expect(netR(t)).toBeLessThan(0);
  });

  it("equals the gross R when no costs were recorded, and has no R without a stop", async () => {
    const { netR, realisedR } = await import("./trade");
    const t = { entry: 100, exit: 103, stop: 99, size: 250, direction: "long" as const };
    expect(netR(t)).toBeCloseTo(realisedR(t), 10);
    expect(netR({ ...t, stop: null })).toBeNaN();
    expect(netR({ ...t, exit: null })).toBeNaN();
  });
});

describe("numbers that cannot be real are named, not graded", () => {
  it("names a price at or below zero, a size of zero, and negative fees", async () => {
    const { numberProblems } = await import("./trade");
    const p = numberProblems({ entry: 1, stop: -1, target: 5, size: 0, fees: -2, exit: 0 });
    expect(p.stop).toMatch(/more than zero/i);
    expect(p.size).toMatch(/more than zero/i);
    expect(p.exit).toMatch(/more than zero/i);
    expect(p.fees).toMatch(/negative/i);
    expect(p.entry).toBeUndefined();
    expect(p.target).toBeUndefined();
  });

  it("wants a whole trade count of 1 or more, and minutes of 0 or more", async () => {
    const { numberProblems } = await import("./trade");
    expect(numberProblems({ tradesToday: -3 }).tradesToday).toMatch(/whole number/i);
    expect(numberProblems({ tradesToday: 0 }).tradesToday).toMatch(/whole number/i);
    expect(numberProblems({ tradesToday: 2.5 }).tradesToday).toMatch(/whole number/i);
    expect(numberProblems({ tradesToday: 1 }).tradesToday).toBeUndefined();
    expect(numberProblems({ minutesSincePriorLoss: -1 }).minutesSincePriorLoss).toMatch(/negative/i);
    expect(numberProblems({ minutesSincePriorLoss: 0 }).minutesSincePriorLoss).toBeUndefined();
  });

  it("does not complain about what was not given", async () => {
    const { numberProblems } = await import("./trade");
    expect(numberProblems({ stop: null, target: null, exit: null, fees: null })).toEqual({});
  });
});
