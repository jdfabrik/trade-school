/**
 * The charts the replay drill shows, and the rule that decides which of them
 * hold a setup.
 *
 * Two kinds of chart, one rule:
 *
 *  - Day trade (the default): 5-minute candles from one session. The trade is
 *    out by the close, because day traders do not hold overnight.
 *  - Multi-day: daily candles, held for up to 30 days. That is swing trading,
 *    and it is labelled as such.
 *
 * The rule is "Pullback in a trend" from the setups lesson, written down
 * precisely enough for a computer to check, on whichever candles are shown:
 *
 *   1. The 20-candle average is clearly rising (or falling, for a short).
 *   2. In the last ten candles price was well above it (below, for a short).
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
import { INTRADAY_MARKETS, SESSION_TIMES, BARS_PER_SESSION, type IntradayMarket } from "@/data/intraday";
import { replay, type Plan, type ReplayResult } from "./replay";
import type { Direction } from "./trade";

export type Timeframe = "intraday" | "daily";

/** Daily: candles shown before the decision. */
export const VISIBLE = 60;
/** Daily: candles available to replay after it. */
export const FUTURE = 30;
/** Daily charts from the same market never start closer together than this. */
const MIN_GAP = 15;

/**
 * Intraday: the earliest decision candle, 10:20 (it closes at 10:25), so the
 * wild opening half hour is on the chart and the last ten candles the rule
 * looks back over are all from today.
 */
export const FIRST_DECISION = 10;
/** Intraday: the latest, 15:00, so there is an hour left for the trade to play out. */
export const LAST_DECISION = 66;

/** The words that change with the candles, so every sentence is true of the chart shown. */
export const WORDS: Record<
  Timeframe,
  {
    average: string;
    candle: string;
    candles: string;
    /** "about 1.8 typical …" */
    typical: string;
    /** "more than 3 …" */
    ranges: string;
    lookback: string;
    step: string;
    steps: string;
  }
> = {
  daily: {
    average: "20-day average",
    candle: "daily candle",
    candles: "daily candles",
    typical: "day's range",
    ranges: "days' range",
    lookback: "two weeks",
    step: "day",
    steps: "days",
  },
  intraday: {
    average: "20-candle average",
    candle: "5-minute candle",
    candles: "5-minute candles",
    typical: "5-minute candle's range",
    ranges: "candles' range",
    lookback: "50 minutes",
    step: "candle",
    steps: "candles",
  },
};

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

/** Thresholds, in average candles' ranges, so they mean the same in a calm market and a wild one. */
const TREND = 1.0;
const FLAT = 0.5;
const EXTENDED = 0.8;
const STRETCHED = 1.5;

export function classify(bars: Bar[], i: number, timeframe: Timeframe = "daily"): Verdict {
  const { average: avgName, lookback } = WORDS[timeframe];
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
        `The ${avgName} was rising steadily.`,
        `In the ${lookback} before, price had been well above it.`,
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
        `The ${avgName} was falling steadily.`,
        `In the ${lookback} before, price had been well below it.`,
        "Price bounced back up to the average, and the last candle closed lower than it opened.",
      ],
    };
  }
  if (Math.abs(slope) < FLAT) {
    return {
      kind: "no-trend",
      reasons: [
        `The ${avgName} was going sideways, so there was no trend to pull back in.`,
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
  /** 5-minute candles from one session, or daily candles. */
  timeframe: Timeframe;
  /** The market (daily) or the session (intraday) the chart comes from. */
  regimeId: string;
  /** Market or day type, shown only after the decision so it is not a hint. */
  regimeLabel: string;
  /** Index of the last visible candle in the market's whole series. */
  decisionIndex: number;
  visible: Bar[];
  /** Daily: the next 30 days. Intraday: the rest of the session, to the close. */
  future: Bar[];
  /** One axis label per candle, visible then future: a date, or a time such as "10:35". */
  dates: string[];
  /** The 20-candle average for every candle shown, visible then future. */
  average: number[];
  /** You get in at the last visible close. */
  entry: number;
  /** Lowest low and highest high of the last six visible candles. */
  recentLow: number;
  recentHigh: number;
  /** Typical range of one candle at the decision (a day's, or five minutes'), for judging how wide a stop is. */
  typicalRange: number;
  answer: Verdict;
}

/*
 * Prices are stored to four decimals, but the screen shows cents and a trader
 * can only type cents. Everything the drill shows AND marks is rounded here, once,
 * so the numbers being judged are the numbers on the screen. The recent low
 * rounds down and the recent high up, so "beyond it" is still true of the
 * real candles; the rule's stop rounds away from the entry for the same reason.
 * Daily and intraday charts go through the same rounding.
 */
const toCent = (n: number) => Math.round(n * 100) / 100;
const centDown = (n: number) => Math.floor(Math.round(n * 1e6) / 1e4) / 100;
const centUp = (n: number) => Math.ceil(Math.round(n * 1e6) / 1e4) / 100;

function build(args: {
  id: string;
  timeframe: Timeframe;
  regimeId: string;
  regimeLabel: string;
  bars: Bar[];
  /** Decision candle, first candle shown and last candle shown, in `bars`. */
  i: number;
  from: number;
  to: number;
  labels: string[];
  raw: Verdict;
}): Scenario {
  const { bars, i, from, to, raw } = args;
  const answer: Verdict =
    raw.kind === "pullback"
      ? { ...raw, stop: raw.direction === "long" ? centDown(raw.stop) : centUp(raw.stop) }
      : raw;
  const closes = bars.map((b) => b.c);
  const recent = bars.slice(i - 5, i + 1);
  return {
    id: args.id,
    timeframe: args.timeframe,
    regimeId: args.regimeId,
    regimeLabel: args.regimeLabel,
    decisionIndex: i,
    visible: bars.slice(from, i + 1),
    future: bars.slice(i + 1, to + 1),
    dates: args.labels,
    average: Array.from({ length: to - from + 1 }, (_, k) => sma(closes, from + k, 20)),
    entry: toCent(bars[i].c),
    recentLow: centDown(Math.min(...recent.map((b) => b.l))),
    recentHigh: centUp(Math.max(...recent.map((b) => b.h))),
    typicalRange: toCent(atr(bars, i, 14)),
    answer,
  };
}

function buildDaily(regime: Regime, i: number, raw: Verdict): Scenario {
  const from = i - VISIBLE + 1;
  const to = i + FUTURE;
  return build({
    id: `${regime.id}-${i}`,
    timeframe: "daily",
    regimeId: regime.id,
    regimeLabel: regime.label,
    bars: regime.bars,
    i,
    from,
    to,
    labels: regime.dates.slice(from, to + 1),
    raw,
  });
}

/** mulberry32: a fixed sequence, so every "random" pick is the same on every visit. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A fixed shuffle, so the order is mixed but the same on every visit. */
function seededOrder<T>(items: T[], seed: number): T[] {
  const out = items.slice();
  const next = seeded(seed);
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

    for (const i of [...setups, ...without]) all.push(buildDaily(regime, i, verdicts[i]));
  }
  return seededOrder(all, 20261218);
}

/** Multi-day charts: daily candles, a trade held for up to 30 days. */
export const SCENARIOS: Scenario[] = chooseScenarios();

/* ------------------------------ intraday charts ---------------------------- */

/** Where one session sits in its market's end-to-end candles. */
const sessionStart = (d: number) => d * BARS_PER_SESSION;

function buildIntraday(market: IntradayMarket, d: number, k: number, raw: Verdict): Scenario {
  const session = market.sessions[d];
  const start = sessionStart(d);
  return build({
    id: `${session.id}-${SESSION_TIMES[k].replace(":", "")}`,
    timeframe: "intraday",
    regimeId: session.id,
    regimeLabel: session.label,
    bars: market.bars,
    i: start + k,
    from: start,
    to: start + BARS_PER_SESSION - 1,
    labels: SESSION_TIMES,
    raw,
  });
}

/**
 * One chart per session at most: two decisions in the same session would share
 * a chart, and the second would show the first one's future.
 *
 * Every session with a setup in the decision window gives one setup chart, at a
 * fixed-random signal. As many sessions without one give a chart at a
 * fixed-random point where the rule says no, alternating "no trend" and
 * "chasing", so time of day is no clue either way. The first long setup is
 * kept back for the worked example and never appears in the drill.
 */
function chooseIntraday(): { scenarios: Scenario[]; example: Scenario } {
  const pick = seeded(20261219);
  const choose = <T,>(xs: T[]) => xs[Math.floor(pick() * xs.length)];

  type Spot = { market: IntradayMarket; d: number; k: number; v: Verdict };
  type Day = { signals: Spot[]; noTrend: Spot[]; stretched: Spot[] };
  const days: Day[] = [];

  for (const market of INTRADAY_MARKETS) {
    market.sessions.forEach((session, d) => {
      if (session.warmUp) return;
      const day: Day = { signals: [], noTrend: [], stretched: [] };
      for (let k = FIRST_DECISION; k <= LAST_DECISION; k++) {
        const spot = { market, d, k, v: classify(market.bars, sessionStart(d) + k, "intraday") };
        if (spot.v.kind === "pullback") day.signals.push(spot);
        else if (spot.v.kind === "no-trend") day.noTrend.push(spot);
        else if (spot.v.kind === "stretched") day.stretched.push(spot);
      }
      days.push(day);
    });
  }

  // The worked example, kept out of the drill: of all the buy setups, the one
  // with the widest stop for its price, so its numbers are the easiest to read.
  const longs = days.flatMap((x) => x.signals.filter((s) => s.v.direction === "long").map((s) => ({ day: x, s })));
  const width = ({ s }: (typeof longs)[number]) => {
    const entry = s.market.bars[sessionStart(s.d) + s.k].c;
    return Math.abs(entry - (s.v.stop as number)) / entry;
  };
  const { day: exampleDay, s: ex } = longs.reduce((a, b) => (width(b) > width(a) ? b : a));
  const example = buildIntraday(ex.market, ex.d, ex.k, ex.v);

  const usable = days.filter((x) => x !== exampleDay);
  const withSetup = usable.filter((x) => x.signals.length);
  const without = usable.filter((x) => !x.signals.length && (x.noTrend.length || x.stretched.length));
  // Trend days outnumber quiet ones, so some sessions with a setup later in the
  // day give a "no" chart instead, until the two piles are level.
  const convertible = seededOrder(
    withSetup.filter((x) => x.noTrend.length || x.stretched.length),
    20261220,
  );
  while (withSetup.length - without.length > 1 && convertible.length) {
    const day = convertible.pop()!;
    withSetup.splice(withSetup.indexOf(day), 1);
    without.push(day);
  }

  const setupSpots = withSetup.map((x) => choose(x.signals));
  let turn: "noTrend" | "stretched" = "noTrend";
  const withoutSpots = without.map((x) => {
    const pool = x[turn].length ? x[turn] : x[turn === "noTrend" ? "stretched" : "noTrend"];
    turn = turn === "noTrend" ? "stretched" : "noTrend";
    return choose(pool);
  });
  // Never more of one kind than the other, give or take one.
  const n = Math.min(setupSpots.length, withoutSpots.length) + 1;

  const scenarios = seededOrder(
    [...setupSpots.slice(0, n), ...withoutSpots.slice(0, n)].map((s) => buildIntraday(s.market, s.d, s.k, s.v)),
    20261219,
  );
  return { scenarios, example };
}

const intraday = chooseIntraday();

/** Day-trade charts: 5-minute candles, the trade closed by the bell. The default. */
export const INTRADAY_SCENARIOS: Scenario[] = intraday.scenarios;

/** The one setup walked through step by step before a first round. Not in the drill. */
export const WORKED_EXAMPLE: Scenario = intraday.example;

export function scenariosFor(timeframe: Timeframe): Scenario[] {
  return timeframe === "intraday" ? INTRADAY_SCENARIOS : SCENARIOS;
}

/** Play a plan forward over a chart's future. A day trade is closed at the bell. */
export function playForward(s: Scenario, plan: Plan, options: { exitAt?: number } = {}): ReplayResult {
  return replay(s.future, plan, { ...options, closeAtBell: s.timeframe === "intraday" });
}

/** The rule's own plan on a setup: its stop, and a target at twice the risk. */
export function rulePlan(s: Scenario): Plan | null {
  if (s.answer.kind !== "pullback") return null;
  const risk = Math.abs(s.entry - s.answer.stop);
  return {
    direction: s.answer.direction,
    entry: s.entry,
    stop: s.answer.stop,
    target: s.answer.direction === "long" ? s.entry + 2 * risk : s.entry - 2 * risk,
  };
}

/* --------------------------- the rule's real record ------------------------ */

export interface RuleTrade {
  /** Daily: the market. Intraday: the market, with `session` for the day. */
  regimeId: string;
  session?: string;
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

const cachedRecord: Partial<Record<Timeframe, RuleRecord>> = {};

function tally(list: RuleTrade[]): RuleRecord {
  const trades = list.length;
  const wins = list.filter((t) => t.r > 0).length;
  const total = list.reduce((a, t) => a + t.r, 0);
  return { trades, wins, averageR: trades ? total / trades : NaN, list };
}

function rulePlanAt(bars: Bar[], i: number, v: Extract<Verdict, { kind: "pullback" }>): Plan {
  const entry = bars[i].c;
  const risk = Math.abs(entry - v.stop);
  return { direction: v.direction, entry, stop: v.stop, target: v.direction === "long" ? entry + 2 * risk : entry - 2 * risk };
}

/**
 * The rule traded its own way through all of the data for one timeframe: its
 * own stop, a target at twice the risk. One trade at a time — a signal that
 * arrives while a trade is still open is not taken, since the same dip often
 * fires again on the next candle and counting it twice would multiply one
 * outcome.
 *
 * Daily: over the same 30 candles the drill replays. Intraday: over the same
 * decision window as the drill, closed at the bell at the latest, so no trade
 * ever runs from one session into the next.
 */
export function ruleRecord(timeframe: Timeframe = "daily"): RuleRecord {
  const cached = cachedRecord[timeframe];
  if (cached) return cached;
  const list: RuleTrade[] = [];

  if (timeframe === "daily") {
    for (const regime of REGIMES) {
      let flatFrom = VISIBLE - 1;
      for (let i = VISIBLE - 1; i < regime.bars.length - FUTURE; i++) {
        if (i < flatFrom) continue;
        const v = classify(regime.bars, i);
        if (v.kind !== "pullback") continue;
        const result = replay(regime.bars.slice(i + 1, i + 1 + FUTURE), rulePlanAt(regime.bars, i, v));
        const exitIndex = i + 1 + result.exit.bar;
        list.push({ regimeId: regime.id, index: i, exitIndex, r: result.r });
        flatFrom = exitIndex + 1;
      }
    }
  } else {
    for (const market of INTRADAY_MARKETS) {
      market.sessions.forEach((session, d) => {
        if (session.warmUp) return;
        const start = sessionStart(d);
        const end = start + BARS_PER_SESSION - 1;
        let flatFrom = start + FIRST_DECISION;
        for (let i = start + FIRST_DECISION; i <= start + LAST_DECISION; i++) {
          if (i < flatFrom) continue;
          const v = classify(market.bars, i, "intraday");
          if (v.kind !== "pullback") continue;
          const result = replay(market.bars.slice(i + 1, end + 1), rulePlanAt(market.bars, i, v), { closeAtBell: true });
          const exitIndex = i + 1 + result.exit.bar;
          list.push({ regimeId: market.id, session: session.id, index: i, exitIndex, r: result.r });
          flatFrom = exitIndex + 1;
        }
      });
    }
  }

  const record = tally(list);
  cachedRecord[timeframe] = record;
  return record;
}
