/**
 * The charts the replay drill shows, and the rule that decides which of them
 * hold a setup.
 *
 * The rule is "Pullback in a trend" from the setups lesson, written down
 * precisely enough for a computer to check:
 *
 *   1. The 20-day average is clearly rising (or falling, for a short).
 *   2. In the last two weeks price was well above it (below, for a short).
 *   3. Price has come back to it.
 *   4. The last candle turned in the trend's direction.
 *
 * That is a definition, not a promise. The drill trains spotting it and
 * planning around it. Whether it makes money is a different question, answered
 * by {@link ruleRecord} from this data rather than asserted.
 *
 * Half the charts hold no setup on purpose. A drill where every chart is a
 * trade teaches you to always find a trade.
 */
import { REGIMES, type Bar, type Regime } from "@/data/index";
import { replay } from "./replay";
import type { Direction } from "./trade";

/** Candles shown before the decision. */
export const VISIBLE = 60;
/** Candles available to replay after it. */
export const FUTURE = 30;
/** Charts from the same market never start closer together than this. */
const MIN_GAP = 15;

/* ------------------------------- indicators ------------------------------- */

/** Average of the `n` closes ending at index `i`. */
export function sma(closes: number[], i: number, n: number): number {
  let total = 0;
  for (let k = i - n + 1; k <= i; k++) total += closes[k];
  return total / n;
}

/**
 * Average true range over the `n` candles ending at `i`: how far price
 * typically travels in a day, counting overnight gaps.
 */
export function atr(bars: Bar[], i: number, n: number): number {
  let total = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const prev = bars[k - 1].c;
    const b = bars[k];
    total += Math.max(b.h - b.l, Math.abs(b.h - prev), Math.abs(b.l - prev));
  }
  return total / n;
}

/* --------------------------------- the rule -------------------------------- */

export type Verdict =
  | { kind: "pullback"; direction: Direction; stop: number; reasons: string[] }
  | { kind: "no-trend"; direction?: undefined; stop?: undefined; reasons: string[] }
  | { kind: "stretched"; direction: Direction; stop?: undefined; reasons: string[] }
  | { kind: "unclear"; direction?: undefined; stop?: undefined; reasons: string[] };

/** Thresholds, in average days' ranges, so they mean the same in a calm market and a wild one. */
const TREND = 1.0;
const FLAT = 0.5;
const EXTENDED = 0.8;
const STRETCHED = 1.5;

export function classify(bars: Bar[], i: number): Verdict {
  const closes = bars.map((b) => b.c);
  const range = atr(bars, i, 14);
  const avg = sma(closes, i, 20);
  const slope = (avg - sma(closes, i - 10, 20)) / range;
  const distance = (closes[i] - avg) / range;
  const prior = closes.slice(i - 10, i);
  const bar = bars[i];
  const recent = bars.slice(i - 5, i + 1);

  if (slope > TREND && Math.max(...prior) > avg + EXTENDED * range &&
      distance > -0.7 && distance < 0.5 && bar.c > bar.o) {
    return {
      kind: "pullback",
      direction: "long",
      stop: Math.min(...recent.map((b) => b.l)) - 0.2 * range,
      reasons: [
        "The 20-day average was rising steadily.",
        "In the two weeks before, price had been well above it.",
        "Price dipped back to the average, and the last candle closed higher than it opened.",
      ],
    };
  }
  if (slope < -TREND && Math.min(...prior) < avg - EXTENDED * range &&
      distance < 0.7 && distance > -0.5 && bar.c < bar.o) {
    return {
      kind: "pullback",
      direction: "short",
      stop: Math.max(...recent.map((b) => b.h)) + 0.2 * range,
      reasons: [
        "The 20-day average was falling steadily.",
        "In the two weeks before, price had been well below it.",
        "Price bounced back up to the average, and the last candle closed lower than it opened.",
      ],
    };
  }
  if (Math.abs(slope) < FLAT) {
    return {
      kind: "no-trend",
      reasons: [
        "The 20-day average was going sideways, so there was no trend to pull back in.",
        "Without a trend, a dip is just a dip. There was nothing here to join.",
      ],
    };
  }
  if (slope > TREND && distance > STRETCHED) {
    return {
      kind: "stretched",
      direction: "long",
      reasons: [
        "The trend was real, but price was far above its average, not back at it.",
        "Buying here is chasing: the stop has to go a long way down, or it sits in ordinary noise.",
      ],
    };
  }
  if (slope < -TREND && distance < -STRETCHED) {
    return {
      kind: "stretched",
      direction: "short",
      reasons: [
        "The fall was real, but price was far below its average, not back at it.",
        "Selling here is chasing: the stop has to go a long way up, or it sits in ordinary noise.",
      ],
    };
  }
  return { kind: "unclear", reasons: ["Some of the conditions were there, but not all of them."] };
}

/* ------------------------------- the scenarios ----------------------------- */

export interface Scenario {
  id: string;
  regimeId: string;
  /** Market type, shown only after the decision so it is not a hint. */
  regimeLabel: string;
  /** Index of the last visible candle in the regime's series. */
  decisionIndex: number;
  visible: Bar[];
  future: Bar[];
  dates: string[];
  /** The 20-day average for every candle shown, visible then future. */
  average: number[];
  /** You get in at the last visible close. */
  entry: number;
  /** Lowest low and highest high of the last six visible candles. */
  recentLow: number;
  recentHigh: number;
  /** Typical daily range at the decision, for judging how wide a stop is. */
  dailyRange: number;
  answer: Verdict;
}

/*
 * Prices are stored to four decimals, but the screen shows cents and a trader
 * can only type cents. Everything the drill shows AND marks is rounded here, once,
 * so the numbers being judged are the numbers on the screen. The recent low
 * rounds down and the recent high up, so "beyond it" is still true of the
 * real candles; the rule's stop rounds away from the entry for the same reason.
 */
const toCent = (n: number) => Math.round(n * 100) / 100;
const centDown = (n: number) => Math.floor(Math.round(n * 1e6) / 1e4) / 100;
const centUp = (n: number) => Math.ceil(Math.round(n * 1e6) / 1e4) / 100;

function build(regime: Regime, i: number, raw: Verdict): Scenario {
  const answer: Verdict =
    raw.kind === "pullback"
      ? { ...raw, stop: raw.direction === "long" ? centDown(raw.stop) : centUp(raw.stop) }
      : raw;
  const closes = regime.bars.map((b) => b.c);
  const from = i - VISIBLE + 1;
  const to = i + FUTURE;
  const recent = regime.bars.slice(i - 5, i + 1);
  return {
    id: `${regime.id}-${i}`,
    regimeId: regime.id,
    regimeLabel: regime.label,
    decisionIndex: i,
    visible: regime.bars.slice(from, i + 1),
    future: regime.bars.slice(i + 1, to + 1),
    dates: regime.dates.slice(from, to + 1),
    average: Array.from({ length: to - from + 1 }, (_, k) => sma(closes, from + k, 20)),
    entry: toCent(regime.bars[i].c),
    recentLow: centDown(Math.min(...recent.map((b) => b.l))),
    recentHigh: centUp(Math.max(...recent.map((b) => b.h))),
    dailyRange: toCent(atr(regime.bars, i, 14)),
    answer,
  };
}

/** A fixed shuffle, so the order is mixed but the same on every visit. */
function seededOrder<T>(items: T[], seed: number): T[] {
  const out = items.slice();
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let k = out.length - 1; k > 0; k--) {
    const j = Math.floor(next() * (k + 1));
    [out[k], out[j]] = [out[j], out[k]];
  }
  return out;
}

function chooseScenarios(): Scenario[] {
  const all: Scenario[] = [];
  for (const regime of REGIMES) {
    const first = VISIBLE - 1;
    const last = regime.bars.length - FUTURE - 1;
    const verdicts: Verdict[] = [];
    for (let i = 0; i <= last; i++) {
      verdicts.push(i >= first ? classify(regime.bars, i) : { kind: "unclear", reasons: [] });
    }

    const taken: number[] = [];
    const clear = (i: number) => taken.every((t) => Math.abs(t - i) >= MIN_GAP);

    for (let i = first; i <= last; i++) {
      if (verdicts[i].kind === "pullback" && clear(i)) taken.push(i);
    }
    const setups = taken.slice();

    // As many charts without a setup, alternating the two ways a chart can
    // fail the rule, spread across the whole series rather than bunched.
    const pools = { "no-trend": [] as number[], stretched: [] as number[] };
    for (let i = first; i <= last; i++) {
      const k = verdicts[i].kind;
      if (k === "no-trend" || k === "stretched") pools[k].push(i);
    }
    const without: number[] = [];
    let turn: "no-trend" | "stretched" = "no-trend";
    let guard = 0;
    while (without.length < setups.length && guard++ < 1000) {
      const pool = pools[turn].length ? pools[turn] : pools[turn === "no-trend" ? "stretched" : "no-trend"];
      if (!pool.length) break;
      // Take the candidate furthest from everything already chosen.
      let best = -1;
      let bestGap = -1;
      for (const i of pool) {
        if (!clear(i)) continue;
        const gap = Math.min(...taken.map((t) => Math.abs(t - i)), Infinity);
        if (gap > bestGap) {
          bestGap = gap;
          best = i;
        }
      }
      if (best === -1) {
        pools[turn] = [];
        if (!pools["no-trend"].length && !pools.stretched.length) break;
      } else {
        taken.push(best);
        without.push(best);
      }
      turn = turn === "no-trend" ? "stretched" : "no-trend";
    }

    for (const i of [...setups, ...without]) all.push(build(regime, i, verdicts[i]));
  }
  return seededOrder(all, 20261218);
}

export const SCENARIOS: Scenario[] = chooseScenarios();

/* --------------------------- the rule's real record ------------------------ */

export interface RuleTrade {
  regimeId: string;
  /** Candle the rule fired on; the trade enters at its close. */
  index: number;
  /** Candle the trade ended on. */
  exitIndex: number;
  r: number;
}

export interface RuleRecord {
  trades: number;
  wins: number;
  averageR: number;
  list: RuleTrade[];
}

let cachedRecord: RuleRecord | null = null;

/**
 * The rule traded its own way through all of this data: its own stop, a target
 * at twice the risk, over the same 30 candles the drill replays. One trade at a
 * time — a signal that arrives while a trade is still open is not taken, since
 * the same dip often fires again the next day and counting it twice would
 * multiply one outcome.
 */
export function ruleRecord(): RuleRecord {
  if (cachedRecord) return cachedRecord;
  const list: RuleTrade[] = [];
  for (const regime of REGIMES) {
    let flatFrom = VISIBLE - 1;
    for (let i = VISIBLE - 1; i < regime.bars.length - FUTURE; i++) {
      if (i < flatFrom) continue;
      const v = classify(regime.bars, i);
      if (v.kind !== "pullback") continue;
      const entry = regime.bars[i].c;
      const risk = Math.abs(entry - v.stop);
      const target = v.direction === "long" ? entry + 2 * risk : entry - 2 * risk;
      const result = replay(regime.bars.slice(i + 1, i + 1 + FUTURE), {
        direction: v.direction,
        entry,
        stop: v.stop,
        target,
      });
      const exitIndex = i + 1 + result.exit.bar;
      list.push({ regimeId: regime.id, index: i, exitIndex, r: result.r });
      flatFrom = exitIndex + 1;
    }
  }
  const trades = list.length;
  const wins = list.filter((t) => t.r > 0).length;
  const total = list.reduce((a, t) => a + t.r, 0);
  cachedRecord = { trades, wins, averageR: trades ? total / trades : NaN, list };
  return cachedRecord;
}
