/**
 * The worked example a first-time visitor sees before their first round: one
 * real day-trade setup from the practice data, walked through step by step.
 *
 * Every figure is computed here from the chart itself, the same way the drill
 * computes and marks it — nothing is typed in by hand — and the tests check
 * that a plan made of these numbers gets every plan mark.
 */
import { WORKED_EXAMPLE, type Scenario } from "./scenarios";
import { ACCOUNT, RISK_PCT } from "./replayDrill";
import { affordableSize, wholeShares } from "./trade";

const cents = (n: number) => Math.round(n * 100) / 100;

export interface WorkedExample {
  scenario: Scenario;
  /** Time of the decision candle, and of the candle ten before it. */
  time: string;
  earlierTime: string;
  /** The 20-candle average then and now, and how far it rose in typical candles' ranges. */
  averageEarlier: number;
  averageNow: number;
  rise: number;
  riseInRanges: number;
  typicalRange: number;
  /** The close furthest above the average in the ten candles before, and when. */
  peakTime: string;
  peakClose: number;
  peakAverage: number;
  /** The decision candle. */
  open: number;
  entry: number;
  recentFrom: string;
  recentLow: number;
  stop: number;
  /** How far beyond the recent low the stop sits. */
  buffer: number;
  risk: number;
  reward: number;
  target: number;
  budget: number;
  byRisk: number;
  byCash: number;
  shares: number;
  limitedByCash: boolean;
}

export function workedExample(s: Scenario = WORKED_EXAMPLE): WorkedExample {
  if (s.timeframe !== "intraday" || s.answer.kind !== "pullback" || s.answer.direction !== "long") {
    throw new Error("The worked example is a day-trade buy.");
  }
  const k = s.visible.length - 1;
  let peak = k - 10;
  for (let j = k - 10; j < k; j++) {
    if (s.visible[j].c - s.average[j] > s.visible[peak].c - s.average[peak]) peak = j;
  }
  const averageEarlier = cents(s.average[k - 10]);
  const averageNow = cents(s.average[k]);
  const rise = cents(averageNow - averageEarlier);
  const stop = s.answer.stop;
  const risk = cents(s.entry - stop);
  const reward = cents(2 * risk);
  const budget = (ACCOUNT * RISK_PCT) / 100;
  const sized = affordableSize(ACCOUNT, RISK_PCT, s.entry, stop, { explain: true });
  return {
    scenario: s,
    time: s.dates[k],
    earlierTime: s.dates[k - 10],
    averageEarlier,
    averageNow,
    rise,
    riseInRanges: rise / s.typicalRange,
    typicalRange: s.typicalRange,
    peakTime: s.dates[peak],
    peakClose: s.visible[peak].c,
    peakAverage: cents(s.average[peak]),
    open: s.visible[k].o,
    entry: s.entry,
    recentFrom: s.dates[k - 5],
    recentLow: s.recentLow,
    stop,
    buffer: cents(s.recentLow - stop),
    risk,
    reward,
    target: cents(s.entry + reward),
    budget,
    byRisk: wholeShares(budget / risk),
    byCash: wholeShares(ACCOUNT / s.entry),
    shares: sized.size,
    limitedByCash: sized.limitedByCash,
  };
}
