// @vitest-environment happy-dom
/**
 * The grade card.
 *
 * Two things it used to get wrong: it told a trader with failed checks that
 * there was "nothing here to fix" because the trade was a B that lost, and it
 * printed the uncapped percentage beside a capped letter, so the card and the
 * journal's average disagreed about the same trade.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

import GradeReport from "./GradeReport";
import { cappedScore, gradeTrade } from "@/lib/grade";
import type { Trade } from "@/lib/trade";

afterEach(cleanup);

function trade(over: Partial<Trade> = {}): Trade {
  return {
    id: "g1",
    date: "2026-09-17",
    symbol: "ABC",
    direction: "long",
    accountSize: 25_000,
    entry: 100,
    stop: 99,
    target: 103,
    size: 250,
    exit: 103,
    exitReason: "target",
    setup: "Opening range breakout",
    planNote: "Broke the opening range high on rising volume, stop under the range.",
    stopMovedAgainst: false,
    tradesToday: 2,
    minutesSincePriorLoss: null,
    stopPlannedBeforeEntry: true,
    screenshotId: "shot-1",
    ...over,
  };
}

const text = (t: Trade) => {
  const { container } = render(<GradeReport grade={gradeTrade(t)} />);
  return container.textContent ?? "";
};

describe("'nothing here to fix' is said only when nothing failed", () => {
  it("is not said to a losing A or B trade with a failed check", () => {
    const t = trade({ exit: 99, exitReason: "stop", screenshotId: undefined });
    const g = gradeTrade(t);
    expect(["A", "B"]).toContain(g.letter);
    expect(g.profitable).toBe(false);
    expect(g.failed.length).toBeGreaterThan(0);
    const shown = text(t);
    expect(shown).not.toMatch(/nothing here to fix/i);
    expect(shown).not.toMatch(/nothing to fix/i);
  });

  it("is said to a losing trade that passed every check", () => {
    const t = trade({ exit: 99, exitReason: "stop" });
    expect(gradeTrade(t).failed).toHaveLength(0);
    expect(text(t)).toMatch(/nothing here to fix/i);
  });
});

describe("the card shows the score the trade counts for", () => {
  // stop worked out after entering: 86% on points, held to a C by a hard rule
  const late = trade({ size: 100, target: 102, exit: 102, stopPlannedBeforeEntry: false });

  it("prints the capped percentage, the one the journal averages, and says it was capped", () => {
    const g = gradeTrade(late);
    expect(g.letter).toBe("C");
    expect(Math.round(g.score * 100)).toBe(86);
    const shown = text(late);
    expect(shown).toContain(`${Math.round(cappedScore(g) * 100)}%`);
    expect(shown).not.toContain("86%");
    expect(shown).toMatch(/capped because the stop was worked out after entering/i);
  });

  it("leaves an uncapped trade's percentage alone and says nothing about a cap", () => {
    const shown = text(trade({ screenshotId: undefined }));
    expect(shown).toContain("95%");
    expect(shown).not.toMatch(/capped/i);
  });
});
