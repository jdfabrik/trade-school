/**
 * Play a chart forward one candle at a time against a trade's stop and target.
 *
 * This is the engine under the replay drill. It is deliberately small and pure:
 * no React, no storage, no randomness, so every number it produces can be
 * checked by hand from the candles.
 *
 * Two rules decide every fill, and both are chosen so the engine can never
 * flatter the trader:
 *
 *  - A candle that opens beyond a level fills at the open, not at the level.
 *    A stop is an instruction to get out, not a guaranteed price, and a gap
 *    through it costs more than the 1R that was planned.
 *  - A candle that touches both the stop and the target is counted as a stop.
 *    A candle does not record which came first, and assuming the better one
 *    would teach that stops are rarer than they are.
 *
 * A day trade is never held overnight: with `closeAtBell`, a trade still open
 * at the last candle of the session is closed at its close, the bell.
 */
import type { Bar } from "@/data/index";
import { stopIsOnTheRightSide, targetIsOnTheRightSide, type Direction } from "./trade";

export interface Plan {
  direction: Direction;
  entry: number;
  stop: number;
  /** Null for a trade with no target; it then runs to the stop, a hand exit, or the end. */
  target: number | null;
}

export interface Fill {
  kind: "stop" | "target";
  price: number;
  /** Opened beyond the level, so filled at the open. */
  gapped: boolean;
  /** Touched both levels in one candle; counted as the stop. */
  ambiguous: boolean;
}

export interface Exit {
  /**
   * `time`: the chart ran out with the trade still open. `bell`: the session
   * ended, and a day trader is out by the close.
   */
  kind: "stop" | "target" | "manual" | "time" | "bell";
  price: number;
  /** Index into the bars given to {@link replay}. */
  bar: number;
  gapped: boolean;
  ambiguous: boolean;
}

export interface ReplayResult {
  exit: Exit;
  /** Result in R: the move from entry to exit, divided by the planned risk. */
  r: number;
  /** R at each candle's close up to the exit, and the exit itself last. */
  closesR: number[];
  /** Best and worst R reached while the trade was open. */
  bestR: number;
  worstR: number;
}

const sideOf = (d: Direction) => (d === "long" ? 1 : -1);

/** R for a price, given the plan. */
export function rAt(plan: Plan, price: number): number {
  return ((price - plan.entry) * sideOf(plan.direction)) / Math.abs(plan.entry - plan.stop);
}

/** What one candle does to an open trade, or null if it leaves it open. */
export function stepBar(plan: Plan, bar: Bar): Fill | null {
  const long = plan.direction === "long";
  const { stop, target } = plan;

  const stopGapped = long ? bar.o <= stop : bar.o >= stop;
  if (stopGapped) return { kind: "stop", price: bar.o, gapped: true, ambiguous: false };

  const targetGapped = target !== null && (long ? bar.o >= target : bar.o <= target);
  if (targetGapped) return { kind: "target", price: bar.o, gapped: true, ambiguous: false };

  const stopTouched = long ? bar.l <= stop : bar.h >= stop;
  const targetTouched = target !== null && (long ? bar.h >= target : bar.l <= target);

  if (stopTouched) {
    return { kind: "stop", price: stop, gapped: false, ambiguous: targetTouched };
  }
  if (targetTouched) {
    return { kind: "target", price: target as number, gapped: false, ambiguous: false };
  }
  return null;
}

/**
 * Replay a plan over the candles that follow the entry.
 *
 * `exitAt` closes the trade by hand at that candle's close, if it is still open
 * by then. With no fill and no hand exit, the trade is closed at the last
 * candle's close: the drill only shows so much of the future. With
 * `closeAtBell`, the bars are the rest of one session and that last close is
 * the bell.
 */
export function replay(
  bars: Bar[],
  plan: Plan,
  options: { exitAt?: number; closeAtBell?: boolean } = {},
): ReplayResult {
  if (bars.length === 0) throw new Error("Nothing to replay.");
  if (!stopIsOnTheRightSide({ ...plan })) {
    throw new Error("The stop is on the wrong side of the entry for this direction.");
  }
  if (plan.target !== null && !targetIsOnTheRightSide({ ...plan })) {
    throw new Error("The target is on the wrong side of the entry for this direction.");
  }

  const long = plan.direction === "long";
  const closesR: number[] = [];
  let bestR = 0;
  let worstR = 0;

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const fill = stepBar(plan, bar);

    if (fill) {
      const r = rAt(plan, fill.price);
      // The extremes count only up to the fill: the part of the candle after
      // the exit is not yours. A stop caps the worst; a target caps the best.
      const favourable = rAt(plan, long ? bar.h : bar.l);
      const adverse = rAt(plan, long ? bar.l : bar.h);
      if (fill.kind === "target") {
        bestR = Math.max(bestR, r);
        if (!fill.gapped) worstR = Math.min(worstR, adverse);
      } else {
        worstR = Math.min(worstR, r);
        if (!fill.gapped && !fill.ambiguous) bestR = Math.max(bestR, favourable);
      }
      closesR.push(r);
      return {
        exit: { kind: fill.kind, price: fill.price, bar: i, gapped: fill.gapped, ambiguous: fill.ambiguous },
        r,
        closesR,
        bestR,
        worstR,
      };
    }

    bestR = Math.max(bestR, rAt(plan, long ? bar.h : bar.l));
    worstR = Math.min(worstR, rAt(plan, long ? bar.l : bar.h));
    const closeR = rAt(plan, bar.c);
    closesR.push(closeR);

    const last = i === bars.length - 1;
    if (options.exitAt === i || last) {
      return {
        exit: {
          kind: options.exitAt === i ? "manual" : options.closeAtBell ? "bell" : "time",
          price: bar.c,
          bar: i,
          gapped: false,
          ambiguous: false,
        },
        r: closeR,
        closesR,
        bestR,
        worstR,
      };
    }
  }
  /* c8 ignore next */
  throw new Error("unreachable");
}
