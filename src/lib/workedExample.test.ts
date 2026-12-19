/**
 * The worked example's numbers come from a real chart and add up the way the
 * drill marks them. Nothing in it is typed in by hand.
 */
import { describe, it, expect } from "vitest";
import { workedExample } from "./workedExample";
import { WORKED_EXAMPLE, classify } from "./scenarios";
import { scoreRound, ACCOUNT } from "./replayDrill";
import { affordableSize } from "./trade";
import { INTRADAY_MARKETS } from "@/data/intraday";

const ex = workedExample();
const cents = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

describe("the worked example", () => {
  it("is a real day-trade buy setup from the practice data, by the rule's own verdict", () => {
    const market = INTRADAY_MARKETS.find((m) => m.sessions.some((s) => s.id === WORKED_EXAMPLE.regimeId))!;
    const verdict = classify(market.bars, WORKED_EXAMPLE.decisionIndex, "intraday");
    expect(verdict.kind).toBe("pullback");
    expect(verdict.direction).toBe("long");
    expect(ex.scenario).toBe(WORKED_EXAMPLE);
    expect(ex.entry).toBe(WORKED_EXAMPLE.entry);
    expect(ex.stop).toBe(WORKED_EXAMPLE.answer.stop);
    expect(ex.recentLow).toBe(WORKED_EXAMPLE.recentLow);
  });

  it("says only true things about its chart", () => {
    expect(ex.riseInRanges).toBeGreaterThanOrEqual(1); // "clearly rising"
    expect(ex.peakClose).toBeGreaterThan(ex.peakAverage); // "well above the average"
    expect(ex.peakClose).toBeGreaterThan(ex.entry); // "come back down to"
    expect(ex.open).toBeLessThan(ex.entry); // "turned back up"
    expect(ex.buffer).toBeGreaterThan(0); // "just beyond it"
    expect(ex.time >= "10:15").toBe(true);
  });

  it("does its sums in cents, and they add up", () => {
    for (const n of [ex.entry, ex.stop, ex.recentLow, ex.risk, ex.target, ex.buffer, ex.averageNow, ex.averageEarlier, ex.rise]) {
      expect(cents(n), String(n)).toBe(true);
    }
    expect(Math.round((ex.entry - ex.stop) * 100)).toBe(Math.round(ex.risk * 100));
    expect(Math.round((ex.entry + 2 * ex.risk) * 100)).toBe(Math.round(ex.target * 100));
    expect(Math.round((ex.recentLow - ex.buffer) * 100)).toBe(Math.round(ex.stop * 100));
    expect(ex.byRisk).toBe(Math.floor(ex.budget / ex.risk + 1e-9));
    expect(ex.byCash).toBe(Math.floor(ACCOUNT / ex.entry + 1e-9));
    expect(ex.shares).toBe(Math.min(ex.byRisk, ex.byCash));
    expect(ex.shares).toBe(affordableSize(ACCOUNT, 1, ex.entry, ex.stop));
  });

  it("is a plan the drill marks right on every count", () => {
    const { marks } = scoreRound(WORKED_EXAMPLE, { action: "long", stop: ex.stop, target: ex.target, shares: ex.shares });
    expect(marks.filter((m) => m.skill !== "discipline" && !m.correct).map((m) => m.detail)).toEqual([]);
  });
});
