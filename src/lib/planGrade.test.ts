import { describe, expect, it } from "vitest";
import { gradePlan } from "./planGrade";

const rules = { maxRiskPct: 1, minRR: 2 };
const buy = (stop: number | null, target: number | null) =>
  gradePlan({ direction: "long", entry: 100, stop, target }, rules);

describe("grading a plan", () => {
  it.each([[104, "A"], [103.2, "B"], [102.2, "C"], [101.5, "D"], [101, "F"]] as const)(
    "stop 98, target %s is a %s", (target, letter) => {
      expect(buy(98, target).letter).toBe(letter);
    });
  it("fails a plan with no stop, or a stop that cannot limit a loss", () => {
    expect(buy(null, 110).letter).toBe("F");
    expect(buy(101, 110).letter).toBe("F");
    expect(gradePlan({ direction: "short", entry: 100, stop: 99, target: 90 }, rules).letter).toBe("F");
  });
  it("never gives a plan with no target better than a C", () => {
    expect(buy(98, null)).toMatchObject({ letter: "C", rr: null });
  });
  it("fails a target on the losing side", () => {
    expect(buy(98, 99).headline).toMatch(/wrong side/i);
  });
  it("does not mark down a 2× plan for rounding to cents", () => {
    expect(gradePlan({ direction: "long", entry: 10.01, stop: 9.84, target: 10.35 }, rules).letter).toBe("A");
  });
  it("uses the trader's own rule", () => {
    expect(gradePlan({ direction: "long", entry: 100, stop: 98, target: 104 }, { ...rules, minRR: 3 }).letter).toBe("C");
  });
  it("never rounds a miss up to the rule in words", () => {
    const g = buy(98, 103.97);
    expect(g.points.some((p) => !p.ok && /2\.00×/.test(p.text))).toBe(false);
  });
});

describe("found by independent review", () => {
  it("does not call 1.99× a 2× plan", () => {
    expect(buy(98, 103.98).letter).toBe("B");
    expect(gradePlan({ direction: "short", entry: 100, stop: 102, target: 96.02 }, rules).letter).toBe("B");
  });
  it("fails a plan with a price that cannot exist", () => {
    expect(gradePlan({ direction: "short", entry: 1, stop: 2, target: -1 }, rules).letter).toBe("F");
  });
});
