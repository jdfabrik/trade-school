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
