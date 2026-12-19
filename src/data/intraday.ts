/**
 * Typed access to the bundled 5-minute sessions.
 *
 * SYNTHETIC and deterministic, like the daily series: see
 * scripts/generate-intraday.mjs for how a session is built and why. Anything
 * showing it must say so on screen ({@link DATA_NOTICE} in ./index).
 */
import json from "./intraday.json";
import type { Bar } from "./index";

/** 09:30 to 16:00 in 5-minute candles. */
export const BARS_PER_SESSION = 78;

/** The start time of each candle of a session, "09:30" … "15:55". */
export const SESSION_TIMES: string[] = json.times;

export interface IntradaySession {
  id: string;
  /** Made-up trading date, for telling sessions apart. */
  date: string;
  /** What kind of day it was, shown only after a decision. */
  type: string;
  label: string;
  /** Yesterday for the first real session: there for the average, never shown. */
  warmUp: boolean;
  bars: Bar[];
}

export interface IntradayMarket {
  id: string;
  sessions: IntradaySession[];
  /** Every session's candles end to end, so averages can run on from yesterday. */
  bars: Bar[];
}

const toBar = ([o, h, l, c]: number[]): Bar => ({ o, h, l, c });

export const INTRADAY_MARKETS: IntradayMarket[] = json.markets.map((m) => {
  const sessions = m.sessions.map((s) => ({ ...s, bars: s.bars.map(toBar) }));
  return { id: m.id, sessions, bars: sessions.flatMap((s) => s.bars) };
});
