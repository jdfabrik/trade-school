/**
 * A grade for the plan alone: where you got in, where you would admit you were
 * wrong, and what you were aiming for. It is everything a chart picture can
 * show. How the trade was handled — size, timing, sticking to it — is the rest
 * of the form's job, and `gradeTrade` marks the whole thing.
 */
import type { Letter } from "./grade";
import type { TradingRules } from "./rules";
import { plannedRR, stopIsOnTheRightSide, targetIsOnTheRightSide, type Direction } from "./trade";

export interface Plan {
  direction: Direction;
  entry: number;
  stop: number | null;
  target: number | null;
}

export interface PlanGrade {
  letter: Letter;
  headline: string;
  points: { ok: boolean; text: string }[];
  /** Planned reward over risk, or null when there is not enough to say. */
  rr: number | null;
}

const times = (n: number) => `${(Math.floor(n * 100 + 1e-6) / 100).toFixed(2)}×`;

export function gradePlan(plan: Plan, rules: TradingRules): PlanGrade {
  const { direction, entry, stop, target } = plan;
  const side = direction === "long" ? "below" : "above";
  const points: PlanGrade["points"] = [];

  if ([entry, stop, target].some((p) => p !== null && !(p > 0))) {
    return {
      letter: "F",
      headline: "A price has to be more than zero.",
      points: [{ ok: false, text: "One of these prices cannot exist. Check the entry, stop and target." }],
      rr: null,
    };
  }
  if (stop === null) {
    return {
      letter: "F",
      headline: "No stop, so there is no plan to grade.",
      points: [{ ok: false, text: `Without a stop the loss is whatever the market decides. Put one ${side} your entry, where the idea is proved wrong.` }],
      rr: null,
    };
  }
  if (!stopIsOnTheRightSide({ direction, entry, stop })) {
    return {
      letter: "F",
      headline: "The stop is on the wrong side.",
      points: [{ ok: false, text: `You ${direction === "long" ? "bought" : "sold short"}, so the stop has to be ${side} your entry to limit a loss.` }],
      rr: null,
    };
  }
  points.push({ ok: true, text: "There is a stop, on the right side of your entry." });

  if (target === null) {
    points.push({ ok: false, text: `No target, so nobody can say whether the risk was worth taking. Aim for at least ${rules.minRR}× what you risk.` });
    return { letter: "C", headline: "A stop, but nothing to aim for.", points, rr: null };
  }
  if (!targetIsOnTheRightSide({ direction, entry, target })) {
    points.push({ ok: false, text: `The target is on the losing side of your entry. For a ${direction === "long" ? "buy" : "short sale"} it belongs ${direction === "long" ? "above" : "below"}.` });
    return { letter: "F", headline: "The target is on the wrong side.", points, rr: null };
  }

  const rr = plannedRR({ direction, entry, stop, target });
  const share = rr / rules.minRR;
  // The sliver is for computer arithmetic (0.34 / 0.17), not for near misses.
  const letter: Letter = share >= 1 - 1e-9 ? "A" : share >= 0.75 ? "B" : share >= 0.5 ? "C" : share >= 0.35 ? "D" : "F";
  const enough = letter === "A";
  points.push({
    ok: enough,
    text: enough
      ? `The target is ${times(rr)} the risk, which meets your ${rules.minRR}× rule.`
      : `The target is only ${times(rr)} the risk, and your rule asks for ${rules.minRR}×.${rr < 1 ? " You stood to lose more than you could make." : ""}`,
  });
  return {
    letter,
    rr,
    points,
    headline: enough
      ? "A sound plan."
      : letter === "B"
        ? "Close. The target is a little near."
        : rr < 1
          ? "Risking more than you could make."
          : "The reward is too small for the risk.",
  };
}
