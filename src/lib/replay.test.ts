/**
 * The replay engine: a chart played forward one candle at a time against a
 * trade's stop and target.
 *
 * Every expectation here is worked out by hand from the bars in the test, not
 * read back from the code. The cases that matter most are the ones a naive
 * engine gets wrong: a candle that touches both the stop and the target, and a
 * candle that opens beyond the stop, where the loss is bigger than planned.
 */
import { describe, it, expect } from "vitest";
import { stepBar, replay, type Plan } from "./replay";
import type { Bar } from "@/data/index";

const bar = (o: number, h: number, l: number, c: number): Bar => ({ o, h, l, c });
const long: Plan = { direction: "long", entry: 100, stop: 98, target: 104 };
const short: Plan = { direction: "short", entry: 100, stop: 102, target: 96 };

describe("one candle against a long", () => {
  it("does nothing when the candle stays between stop and target", () => {
    expect(stepBar(long, bar(100, 103, 99, 101))).toBeNull();
  });

  it("fills the stop at the stop price when the low reaches it", () => {
    expect(stepBar(long, bar(100, 101, 98, 99))).toEqual({
      kind: "stop", price: 98, gapped: false, ambiguous: false,
    });
  });

  it("fills the target at the target price when the high reaches it", () => {
    expect(stepBar(long, bar(101, 104, 100.5, 103))).toEqual({
      kind: "target", price: 104, gapped: false, ambiguous: false,
    });
  });

  it("fills at the open, not the stop, when the candle opens below the stop", () => {
    expect(stepBar(long, bar(97, 97.5, 96, 96.5))).toEqual({
      kind: "stop", price: 97, gapped: true, ambiguous: false,
    });
  });

  it("fills at the open when the candle opens above the target", () => {
    expect(stepBar(long, bar(105, 106, 104.5, 105.5))).toEqual({
      kind: "target", price: 105, gapped: true, ambiguous: false,
    });
  });

  it("assumes the stop came first when one candle touches both", () => {
    // A daily candle does not say which happened first. Assuming the worse one
    // is the only assumption that cannot flatter the trader.
    expect(stepBar(long, bar(100, 104.5, 97.5, 101))).toEqual({
      kind: "stop", price: 98, gapped: false, ambiguous: true,
    });
  });
});

describe("one candle against a short", () => {
  it("is stopped when the high reaches the stop", () => {
    expect(stepBar(short, bar(100, 102, 99, 101))?.kind).toBe("stop");
  });
  it("hits the target when the low reaches it", () => {
    expect(stepBar(short, bar(99, 99.5, 96, 97))?.price).toBe(96);
  });
  it("fills at the open when it gaps above the stop", () => {
    expect(stepBar(short, bar(103, 104, 102.5, 103.5))).toMatchObject({ price: 103, gapped: true });
  });
});

describe("a whole replay", () => {
  const bars = [
    bar(100, 101, 99.5, 100.5), // +0.25R at close
    bar(100.5, 102, 99, 101.5), // +0.75R; worst so far 99 = −0.5R
    bar(101.5, 104.2, 101, 104), // target at 104 = +2R
    bar(104, 110, 103, 109), // never reached
  ];

  it("stops at the first fill and reports R, bars held and the extremes", () => {
    const r = replay(bars, long);
    expect(r.exit).toMatchObject({ kind: "target", price: 104, bar: 2 });
    expect(r.r).toBeCloseTo(2, 10);
    expect(r.closesR.map((x) => +x.toFixed(4))).toEqual([0.25, 0.75, 2]);
    expect(r.bestR).toBeCloseTo(2, 10); // capped at the fill: what came after is not yours
    expect(r.worstR).toBeCloseTo(-0.5, 10);
  });

  it("a gap through the stop costs more than 1R, and says so", () => {
    const r = replay([bar(100, 100.5, 99, 99.5), bar(96, 96.5, 95, 95.5)], long);
    expect(r.exit).toMatchObject({ kind: "stop", price: 96, gapped: true, bar: 1 });
    expect(r.r).toBeCloseTo(-2, 10);
  });

  it("closes at the last candle when neither level is reached", () => {
    const r = replay([bar(100, 101, 99, 100.5), bar(100.5, 102, 100, 101)], long);
    expect(r.exit).toMatchObject({ kind: "time", price: 101, bar: 1 });
    expect(r.r).toBeCloseTo(0.5, 10);
  });

  it("can be exited by hand at a candle's close", () => {
    const r = replay(bars, long, { exitAt: 1 });
    expect(r.exit).toMatchObject({ kind: "manual", price: 101.5, bar: 1 });
    expect(r.r).toBeCloseTo(0.75, 10);
  });

  it("a hand exit after the trade already closed changes nothing", () => {
    expect(replay(bars, long, { exitAt: 3 }).exit.kind).toBe("target");
  });

  it("refuses a plan whose stop is on the wrong side", () => {
    expect(() => replay(bars, { ...long, stop: 101 })).toThrow(/stop/i);
  });
});

describe("a day trade is out by the close", () => {
  const day = [bar(100, 101, 99.5, 100.5), bar(100.5, 102, 100, 101.5)];

  it("closes at the last candle's close and calls it the bell, not running out of chart", () => {
    const r = replay(day, long, { closeAtBell: true });
    expect(r.exit).toEqual({ kind: "bell", price: 101.5, bar: 1, gapped: false, ambiguous: false });
    expect(r.r).toBeCloseTo(0.75, 10); // (101.5 − 100) / 2
  });

  it("still lets a stop, a target or a hand exit end it first", () => {
    expect(replay([bar(100, 100, 97.5, 98), ...day], long, { closeAtBell: true }).exit.kind).toBe("stop");
    expect(replay(day, long, { closeAtBell: true, exitAt: 0 }).exit.kind).toBe("manual");
  });
});
