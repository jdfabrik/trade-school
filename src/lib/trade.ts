/**
 * The arithmetic of a single trade.
 *
 * Everything here is built around one idea: measure a trade in R, not in
 * dollars. One R is the amount you decided to risk before you entered. A trade
 * that makes three times what you risked is "+3R" whether your account is
 * $2,000 or $2,000,000, which is what makes trades comparable to each other and
 * to everyone else's.
 *
 * A trade with no stop has no R, and so cannot be measured at all. That is not a
 * quirk of this code — it is the actual problem with trading without a stop.
 */

export type Direction = "long" | "short";

export type ExitReason = "target" | "stop" | "manual" | "open";

export interface Trade {
  id: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  symbol: string;
  direction: Direction;
  /** Total account value at the time of the trade. */
  accountSize: number;
  entry: number;
  /** Where you would admit you were wrong. Null means you never decided. */
  stop: number | null;
  /** Where you planned to take profit. Null means you had no target. */
  target: number | null;
  /** Shares or contracts. */
  size: number;
  /** Null while the trade is still open. */
  exit: number | null;
  exitReason: ExitReason;
  /** The named pattern you were trading. */
  setup: string;
  /** What you wrote down before entering. */
  planNote: string;
  /** Did you widen the stop once the trade went against you? */
  stopMovedAgainst: boolean;
  /** How many trades you had already taken that day. */
  tradesToday: number;
  /** Minutes between your last losing trade and this one. Null if not applicable. */
  minutesSincePriorLoss: number | null;
  /**
   * Was the stop decided before entering, rather than worked out afterwards?
   *
   * Part of the trade, not a screen effect. It used to be asked on the form,
   * used to lower the grade there, and then thrown away at save — so the same
   * trade graded D on the form and B in the journal. Optional so that trades
   * logged before it existed are not retroactively marked down.
   */
  stopPlannedBeforeEntry?: boolean;
  /** Key into the local screenshot store. */
  screenshotId?: string;
  /** Free-text review written after the fact. */
  reviewNote?: string;
  /**
   * Total trading costs for the round trip (commissions and fees), in account
   * currency. Undefined on trades logged before costs were asked for: their P&L
   * is gross and must be labelled so.
   */
  fees?: number;
}

const sign = (d: Direction) => (d === "long" ? 1 : -1);

/**
 * Distance from entry to stop, per share. This is 1R.
 *
 * Direction matters and is not optional. A "stop" above the entry on a long is
 * not a stop — it is an instruction to sell at a loss the moment the trade goes
 * your way. Taking Math.abs() here once made the grader award full marks to
 * exactly that trade, which is the worst thing this site could do.
 *
 * Callers that genuinely do not know the direction may omit it, and then only
 * the distance is checked.
 */
export function riskPerUnit(
  trade: Pick<Trade, "entry" | "stop"> & { direction?: Direction },
): number {
  if (trade.stop === null || !Number.isFinite(trade.stop)) return NaN;
  if (trade.direction === "long" && trade.stop >= trade.entry) return NaN;
  if (trade.direction === "short" && trade.stop <= trade.entry) return NaN;
  const distance = Math.abs(trade.entry - trade.stop);
  return distance === 0 ? NaN : distance;
}

/** True when the stop sits on the side of entry that makes it a stop. */
export function stopIsOnTheRightSide(
  trade: Pick<Trade, "entry" | "stop" | "direction">,
): boolean {
  if (trade.stop === null || !Number.isFinite(trade.stop)) return false;
  return trade.direction === "long"
    ? trade.stop < trade.entry
    : trade.stop > trade.entry;
}

/** True when the target sits on the side of entry you actually profit from. */
export function targetIsOnTheRightSide(
  trade: Pick<Trade, "entry" | "target" | "direction">,
): boolean {
  if (trade.target === null || !Number.isFinite(trade.target)) return false;
  return trade.direction === "long"
    ? trade.target > trade.entry
    : trade.target < trade.entry;
}

/** The whole dollar amount at stake if the stop is hit. */
export function riskAmount(trade: Pick<Trade, "entry" | "stop" | "size">): number {
  return riskPerUnit(trade) * trade.size;
}

/** Risk as a percentage of the account. The number that decides survival. */
export function riskPercent(
  trade: Pick<Trade, "entry" | "stop" | "size" | "accountSize">,
): number {
  if (!trade.accountSize) return NaN;
  return (riskAmount(trade) / trade.accountSize) * 100;
}

/**
 * How many times your risk you stood to make, if the target was hit.
 *
 * Direction matters here for the same reason it does for the stop: a long whose
 * target sits below its entry has no reward at all, and Math.abs() once turned
 * that into a flattering 3:1.
 */
export function plannedRR(
  trade: Pick<Trade, "entry" | "stop" | "target"> & { direction?: Direction },
): number {
  if (trade.target === null || !Number.isFinite(trade.target)) return NaN;
  if (trade.direction === "long" && trade.target <= trade.entry) return NaN;
  if (trade.direction === "short" && trade.target >= trade.entry) return NaN;
  const risk = riskPerUnit(trade);
  if (!Number.isFinite(risk)) return NaN;
  return Math.abs(trade.target - trade.entry) / risk;
}

/** Actual profit or loss in dollars. */
export function profitLoss(
  trade: Pick<Trade, "entry" | "exit" | "size" | "direction">,
): number {
  if (trade.exit === null || !Number.isFinite(trade.exit)) return NaN;
  return (trade.exit - trade.entry) * sign(trade.direction) * trade.size;
}

/**
 * Profit or loss after costs. NaN when there is no exit. When the trade has no
 * recorded costs this equals the gross figure; use `hasCosts` to say which.
 */
export function netPnl(
  trade: Pick<Trade, "entry" | "exit" | "size" | "direction" | "fees">,
): number {
  const gross = profitLoss(trade);
  if (!Number.isFinite(gross)) return NaN;
  return gross - (trade.fees !== undefined && Number.isFinite(trade.fees) ? trade.fees : 0);
}

/** Whether a trade recorded its costs, so its P&L can be called net. */
export const hasCosts = (trade: Pick<Trade, "fees">): boolean =>
  trade.fees !== undefined && Number.isFinite(trade.fees);

/** Result in R. Hitting a 3:1 target is +3R; getting stopped out is −1R. */
export function realisedR(
  trade: Pick<Trade, "entry" | "exit" | "stop" | "size" | "direction">,
): number {
  const risked = riskAmount(trade);
  if (!Number.isFinite(risked) || risked === 0) return NaN;
  const pnl = profitLoss(trade);
  if (!Number.isFinite(pnl)) return NaN;
  return pnl / risked;
}

/**
 * Result in R after recorded costs: net profit or loss divided by what was
 * risked. This is the R the journal shows and adds up.
 *
 * Gross R ignored fees, so getting out a cent above entry on 100 shares with $2
 * of costs read +0.01R — a "win" on a trade that lost a dollar. When the trade
 * recorded no costs this equals `realisedR`, and callers label it "before
 * costs" just as they do the dollar figure.
 */
export function netR(
  trade: Pick<Trade, "entry" | "exit" | "stop" | "size" | "direction" | "fees">,
): number {
  const risked = riskAmount(trade);
  if (!Number.isFinite(risked) || risked === 0) return NaN;
  const pnl = netPnl(trade);
  if (!Number.isFinite(pnl)) return NaN;
  return pnl / risked;
}

/** The numbers on a trade that a trader types, any of which can be nonsense. */
export interface NumberInputs {
  entry?: number | null;
  stop?: number | null;
  target?: number | null;
  exit?: number | null;
  size?: number | null;
  accountSize?: number | null;
  fees?: number | null;
  tradesToday?: number | null;
  minutesSincePriorLoss?: number | null;
}
export type NumberField = keyof NumberInputs;

/** What each field must be, in the words shown beside it. */
export const NUMBER_RULES: Record<NumberField, string> = {
  entry: "The entry price has to be more than zero.",
  stop: "A stop price has to be more than zero.",
  target: "A target price has to be more than zero.",
  exit: "An exit price has to be more than zero.",
  size: "The number of shares has to be more than zero.",
  accountSize: "The account size has to be more than zero.",
  fees: "Fees can't be negative. Enter the total you paid, like 2.50, or leave it blank.",
  tradesToday: "Enter a whole number, 1 or more: 1 if this was your first trade of the day.",
  minutesSincePriorLoss: "Minutes can't be negative. Enter 0 or more.",
};

/**
 * Which of the given numbers cannot be real, each with a plain message.
 *
 * Prices, sizes and the account must be above zero; fees and minutes can be
 * zero but not negative; a trade count is a whole number from 1. A field that
 * is missing (null or undefined) is not judged here — whether it was required
 * is the caller's question. Without this a long with entry 1, stop −1 and
 * target 5 graded an A, and "trade −3 of the day" was "taken calmly".
 */
export function numberProblems(
  values: NumberInputs,
): Partial<Record<NumberField, string>> {
  const out: Partial<Record<NumberField, string>> = {};
  const positive: NumberField[] = ["entry", "stop", "target", "exit", "size", "accountSize"];
  const nonNegative: NumberField[] = ["fees", "minutesSincePriorLoss"];
  for (const key of Object.keys(values) as NumberField[]) {
    const v = values[key];
    if (v === null || v === undefined) continue;
    const ok = !Number.isFinite(v)
      ? false
      : positive.includes(key)
        ? v > 0
        : nonNegative.includes(key)
          ? v >= 0
          : Number.isInteger(v) && v >= 1; // tradesToday
    if (!ok) out[key] = NUMBER_RULES[key];
  }
  return out;
}

/**
 * `numberProblems` for every number a stored trade carries. The form refuses
 * these, but a trade saved before it did can still hold a stop of −1.
 */
export function tradeNumberProblems(trade: Trade): Partial<Record<NumberField, string>> {
  // These three every trade must have; a stored one can still lack them.
  const missing: Partial<Record<NumberField, string>> = {};
  for (const key of ["entry", "size", "accountSize"] as const) {
    if (typeof trade[key] !== "number") missing[key] = NUMBER_RULES[key];
  }
  return { ...missing, ...numberProblems({
    entry: trade.entry,
    stop: trade.stop,
    target: trade.target,
    exit: trade.exit,
    size: trade.size,
    accountSize: trade.accountSize,
    fees: trade.fees,
    tradesToday: trade.tradesToday,
    minutesSincePriorLoss: trade.minutesSincePriorLoss,
  }) };
}

/**
 * The size that risks exactly `riskPct` of the account given your stop.
 *
 * This is the formula that should decide every position you ever take. Note
 * which way it runs: the stop comes first and the size follows. A wider stop
 * means a smaller position, not more risk.
 */
export function positionSize(
  accountSize: number,
  riskPct: number,
  entry: number,
  stop: number,
): number {
  const perUnit = Math.abs(entry - stop);
  if (perUnit === 0 || !Number.isFinite(perUnit)) return NaN;
  return (accountSize * (riskPct / 100)) / perUnit;
}

/** Average R across a set of closed trades. Above zero is an edge. */
export function expectancy(rs: number[]): number {
  const clean = rs.filter(Number.isFinite);
  if (clean.length === 0) return NaN;
  return clean.reduce((a, b) => a + b, 0) / clean.length;
}

/**
 * The win rate you need just to break even at a given reward:risk.
 *
 * At 1:1 you need 50%. At 3:1 you need only 25% — which is why traders who
 * insist on being right most of the time tend to lose money.
 */
export function breakevenWinRate(rewardToRisk: number): number {
  if (!Number.isFinite(rewardToRisk) || rewardToRisk <= 0) return NaN;
  return (1 / (1 + rewardToRisk)) * 100;
}

/** Proportion of closed trades that made money. */
export function winRate(rs: number[]): number {
  const clean = rs.filter(Number.isFinite);
  if (clean.length === 0) return NaN;
  return (clean.filter((r) => r > 0).length / clean.length) * 100;
}

/** Largest peak-to-trough fall of the running R total. */
export function maxDrawdownR(rs: number[]): number {
  let peak = 0;
  let running = 0;
  let worst = 0;
  for (const r of rs) {
    if (!Number.isFinite(r)) continue;
    running += r;
    peak = Math.max(peak, running);
    worst = Math.min(worst, running - peak);
  }
  return Math.abs(worst);
}

/** Running cumulative R, for the equity curve. Starts at zero. */
export function cumulativeR(rs: number[]): number[] {
  const out: number[] = [0];
  let running = 0;
  for (const r of rs) {
    if (Number.isFinite(r)) running += r;
    out.push(running);
  }
  return out;
}

export function isClosed(trade: Trade): boolean {
  return trade.exit !== null && Number.isFinite(trade.exit);
}

/**
 * Round a share count down to a whole number without losing one to floating
 * point.
 *
 * Dividing by a price difference is never exact: 10.3 − 10.1 is
 * 0.20000000000000107, so $125 over that stop comes out as 624.9999999999967
 * and a plain floor gives 624. Anything within a billionth of the next whole
 * number is treated as that number; a genuine fraction still rounds down.
 */
export function wholeShares(raw: number): number {
  if (!Number.isFinite(raw)) return NaN;
  const nearest = Math.round(raw);
  return Math.abs(raw - nearest) < 1e-9 * Math.max(1, Math.abs(raw))
    ? nearest
    : Math.floor(raw);
}

/**
 * The size the risk rule allows, capped by what the account can actually buy.
 *
 * Without the cap a very tight stop makes the risk formula recommend a position
 * far larger than the account: a 1-cent stop on a $100 share told a $25,000
 * account to buy 24,999 shares, which is $2.5m of stock. No broker fills that
 * and no cash account holds it, and the site was the thing recommending it.
 *
 * This is deliberately the plain cash limit. A margin account can exceed it,
 * and a trader who knows that can type their own number — but the suggestion
 * the site volunteers should be one that can actually be executed.
 */
export function affordableSize(
  accountSize: number,
  riskPct: number,
  entry: number,
  stop: number,
): number;
export function affordableSize(
  accountSize: number,
  riskPct: number,
  entry: number,
  stop: number,
  options: { explain: true },
): { size: number; limitedByCash: boolean; byRisk: number; byCash: number };
export function affordableSize(
  accountSize: number,
  riskPct: number,
  entry: number,
  stop: number,
  options?: { explain: true },
) {
  const byRisk = positionSize(accountSize, riskPct, entry, stop);
  const byCash = entry > 0 ? accountSize / entry : NaN;
  const size = wholeShares(Math.min(byRisk, byCash));
  const limitedByCash = Number.isFinite(byRisk) && Number.isFinite(byCash) && byCash < byRisk;
  return options?.explain
    ? { size, limitedByCash, byRisk, byCash }
    : size;
}

/** What the position is worth, which is not the same as what it risks. */
export function notional(trade: Pick<Trade, "entry" | "size">): number {
  return trade.entry * trade.size;
}
