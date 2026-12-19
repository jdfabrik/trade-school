/**
 * Marking one round of the replay drill.
 *
 * Each skill is marked on its own, from the decisions alone. The result of the
 * trade is reported, but it never changes a mark: a good plan that loses is a
 * good plan, and the site exists to stop people learning the opposite.
 */
import { WORDS, playForward, rulePlan, type Scenario } from "./scenarios";
import type { ReplayResult, Plan } from "./replay";
import { affordableSize, breakevenWinRate, plannedRR, wholeShares } from "./trade";
import { MAX_RISK_PCT, MIN_RR } from "./grade";
import type { SkillId } from "./skills";

/** The practice account every round is sized against. */
export const ACCOUNT = 25_000;
export const RISK_PCT = MAX_RISK_PCT;
/** A stop further than this many typical candles' ranges away is too wide to size sensibly. */
export const MAX_STOP_RANGES = 3;
/**
 * A target further than this many typical candles' ranges from the entry is
 * not a plan: price almost never gets there in the time the trade is held.
 * Twice the widest stop that is still marked right, so the 2 : 1 target of any
 * good stop always fits — the tests check the rule's own target does on every
 * chart.
 */
export const MAX_TARGET_RANGES = 2 * MAX_STOP_RANGES;
/** Taking less than this share of the allowed size counts as a miscalculation. */
const MIN_SIZE_SHARE = 0.9;

export type Decision =
  | { action: "pass" }
  | {
      action: "long" | "short";
      stop: number;
      target: number;
      shares: number;
      /** The candle (index into the future) you closed it by hand, if you did. */
      exitAt?: number;
    };

export interface Mark {
  skill: SkillId;
  correct: boolean;
  headline: string;
  detail: string;
}

export interface RoundResult {
  marks: Mark[];
  /** Present when you traded: what you did, and what your plan alone would have done. */
  outcome?: { taken: ReplayResult; plan: ReplayResult; shares: number; riskDollars: number };
  /** Present when you passed on a setup: the rule's own trade, for comparison. */
  ruleTrade?: ReplayResult;
}

const usd = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const count = (n: number) => n.toLocaleString("en-US");
const times = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 });
/** Like `times`, but never rounds a number that misses `line` onto it. */
const timesBeside = (n: number, line: number) => {
  if (Math.abs(n - line) < 1e-9) return times(n);
  for (const d of [1, 2, 3]) {
    const shown = Number(n.toFixed(d));
    if (shown !== line) return shown.toLocaleString("en-US", { maximumFractionDigits: d });
  }
  return n.toFixed(4);
};

/** A breakeven win rate as words, never "0%" or "100%", which no ratio gives. */
const pctText = (p: number) => (p < 1 ? "under 1%" : p > 99 ? "over 99%" : `${p.toFixed(0)}%`);

function spottingMark(s: Scenario, d: Decision): Mark {
  const { answer } = s;
  const why = answer.reasons.join(" ");
  if (answer.kind === "pullback") {
    if (d.action === answer.direction) {
      return { skill: "spotting", correct: true, headline: "You spotted the setup.", detail: why };
    }
    if (d.action === "pass") {
      return {
        skill: "spotting",
        correct: false,
        headline: "There was a setup here, and you passed.",
        detail: `${why} Passing is never a disaster, but this one met every condition.`,
      };
    }
    return {
      skill: "spotting",
      correct: false,
      headline: "You traded against the trend.",
      detail: `${why} The setup was to ${answer.direction === "long" ? "buy" : "sell short"}, not the opposite.`,
    };
  }
  if (d.action === "pass") {
    return { skill: "spotting", correct: true, headline: "Right to pass. There was no setup here.", detail: why };
  }
  return {
    skill: "spotting",
    correct: false,
    headline: "There was no setup here.",
    detail: `${why} Trades taken without a setup are the ones that slowly empty an account, whether or not this one worked.`,
  };
}

function stopMark(s: Scenario, d: Extract<Decision, { action: "long" | "short" }>): Mark {
  const long = d.action === "long";
  const distance = Math.abs(s.entry - d.stop);
  const days = distance / s.typicalRange;
  const words = WORDS[s.timeframe];
  const extreme = long ? s.recentLow : s.recentHigh;
  const beyond = long ? d.stop < extreme : d.stop > extreme;
  const where = `Your stop was ${usd(distance)} ${long ? "under" : "over"} the entry, about ${timesBeside(days, MAX_STOP_RANGES)} typical ${words.typical}.`;

  if (!beyond) {
    return {
      skill: "stop",
      correct: false,
      headline: "The stop was inside the move that just happened.",
      detail: `${where} The recent ${long ? "low" : "high"} was ${usd(extreme)}, and your stop sat ${Math.abs(d.stop - extreme) < 1e-9 ? "exactly on it" : long ? "above it" : "below it"}, so ordinary back-and-forth can take you out before the idea is wrong. Put it beyond that ${long ? "low" : "high"}.`,
    };
  }
  if (days > MAX_STOP_RANGES + 1e-9) {
    return {
      skill: "stop",
      correct: false,
      headline: "The stop was a long way off.",
      detail: `${where} More than ${MAX_STOP_RANGES} ${words.ranges} away means a tiny position for the same 1% risk, and a target that has to travel very far. Just beyond the recent ${long ? "low" : "high"} (${usd(extreme)}) is enough.`,
    };
  }
  return {
    skill: "stop",
    correct: true,
    headline: "Good stop.",
    detail: `${where} It sat beyond the recent ${long ? "low" : "high"} of ${usd(extreme)}, where the idea is proved wrong.`,
  };
}

function targetMark(s: Scenario, d: Extract<Decision, { action: "long" | "short" }>): Mark {
  const rr = plannedRR({ direction: d.action, entry: s.entry, stop: d.stop, target: d.target });
  if (!(rr >= MIN_RR - 1e-9)) {
    return {
      skill: "target",
      correct: false,
      headline: `The target was under ${MIN_RR} times the risk.`,
      detail: `You aimed for ${timesBeside(rr, MIN_RR)} times what you risked. At that ratio you need to win ${pctText(breakevenWinRate(rr))} of trades just to break even. At ${MIN_RR}:1 it is ${pctText(breakevenWinRate(MIN_RR))}.`,
    };
  }
  const words = WORDS[s.timeframe];
  const distance = Math.abs(d.target - s.entry);
  const reach = distance / s.typicalRange;
  if (reach > MAX_TARGET_RANGES + 1e-9) {
    const ends = s.timeframe === "intraday" ? "at the stop or at the close" : "at the stop or whenever you give up on it";
    return {
      skill: "target",
      correct: false,
      headline: "The target was too far away to be a plan.",
      detail: `Your target was ${usd(distance)} ${d.action === "long" ? "above" : "below"} the entry, about ${timesBeside(reach, MAX_TARGET_RANGES)} times a typical ${words.typical}. Price almost never travels that far while you hold the trade, so it would really end ${ends}, and the ratio on paper means nothing. A target is somewhere price can realistically reach: at least ${MIN_RR} times the risk, and within ${MAX_TARGET_RANGES} typical ${words.ranges} of the entry. With a stop just beyond the recent ${d.action === "long" ? "low" : "high"}, ${MIN_RR}:1 always fits.`,
    };
  }
  return {
    skill: "target",
    correct: true,
    headline: `Target ${times(rr)} times the risk.`,
    detail: `At ${times(rr)}:1 you only need to win ${pctText(breakevenWinRate(rr))} of trades like this to break even, and the target is within reach: about ${times(reach)} times a typical ${words.typical} away.`,
  };
}

function sizingMark(s: Scenario, d: Extract<Decision, { action: "long" | "short" }>): Mark {
  const perShare = Math.abs(s.entry - d.stop);
  const sized = affordableSize(ACCOUNT, RISK_PCT, s.entry, d.stop, { explain: true });
  const allowed = sized.size;
  const budget = (ACCOUNT * RISK_PCT) / 100;
  const sum = sized.limitedByCash
    ? `Risking ${RISK_PCT}% (${usd0(budget)}) at ${usd(perShare)} a share would be ${count(wholeShares(sized.byRisk))} shares, but ${usd0(ACCOUNT)} only buys ${count(allowed)} at ${usd(s.entry)}.`
    : `${usd0(budget)} of risk ÷ ${usd(perShare)} a share = ${count(allowed)} shares.`;
  const risked = d.shares * perShare;
  const took = `You took ${count(d.shares)}, risking ${usd0(risked)} (${((risked / ACCOUNT) * 100).toFixed(2)}% of the account).`;

  if (d.shares > allowed) {
    return { skill: "sizing", correct: false, headline: "Too many shares.", detail: `${sum} ${took}` };
  }
  if (d.shares < Math.ceil(MIN_SIZE_SHARE * allowed - 1e-9)) {
    return {
      skill: "sizing",
      correct: false,
      headline: "Smaller than the rule allows.",
      detail: `${sum} ${took} Too small is safe, but it means the sum went wrong somewhere, and the same slip the other way is the dangerous one.`,
    };
  }
  return { skill: "sizing", correct: true, headline: "Right size.", detail: `${sum} ${took}` };
}

const rText = (r: number) => {
  const shown = Math.abs(r).toFixed(1);
  return Number(shown) === 0 ? "0.0R" : `${r > 0 ? "+" : "−"}${shown}R`;
};

function disciplineMark(taken: ReplayResult, plan: ReplayResult): Mark {
  if (taken.exit.kind !== "manual") {
    return {
      skill: "discipline",
      correct: true,
      headline: "You let the plan finish the trade.",
      detail:
        taken.exit.kind === "time"
          ? `Neither level was reached in the ${taken.closesR.length} candles shown, so it was closed at the last one at ${rText(taken.r)}.`
          : taken.exit.kind === "bell"
            ? `Neither level was reached by the close, so it was closed at the 16:00 bell at ${rText(taken.r)} — day traders don't hold overnight.`
            : `The ${taken.exit.kind} ended it at ${rText(taken.r)}.`,
    };
  }
  const diff = plan.r - taken.r;
  const comparison =
    Math.abs(diff) < 0.05
      ? "It made no difference this time."
      : diff > 0
        ? `Closing early cost you ${diff.toFixed(1)}R this time.`
        : `Closing early saved ${(-diff).toFixed(1)}R this time — which is exactly how the habit gets learned, and why it is still marked.`;
  return {
    skill: "discipline",
    correct: false,
    headline: "You closed it by hand.",
    detail: `You got out at ${rText(taken.r)}. Left alone, the plan would have finished at ${rText(plan.r)}. ${comparison} The plan you made before you were in the trade is the one to trust.`,
  };
}

export function scoreRound(s: Scenario, d: Decision): RoundResult {
  const marks: Mark[] = [spottingMark(s, d)];

  if (d.action === "pass") {
    const rule = rulePlan(s);
    if (!rule) return { marks };
    return { marks, ruleTrade: playForward(s, rule) };
  }

  const plan: Plan = { direction: d.action, entry: s.entry, stop: d.stop, target: d.target };
  const taken = playForward(s, plan, { exitAt: d.exitAt });
  const planOnly = playForward(s, plan);

  marks.push(stopMark(s, d), targetMark(s, d), sizingMark(s, d), disciplineMark(taken, planOnly));
  return {
    marks,
    outcome: { taken, plan: planOnly, shares: d.shares, riskDollars: d.shares * Math.abs(s.entry - d.stop) },
  };
}

/** Just the spotting mark, for quick-fire rounds that stop at the decision. */
export function markSpotting(s: Scenario, action: "pass" | "long" | "short"): Mark {
  return spottingMark(
    s,
    action === "pass" ? { action } : { action, stop: NaN, target: NaN, shares: 0 },
  );
}
