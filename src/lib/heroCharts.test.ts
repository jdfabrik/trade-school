import { describe, expect, it } from "vitest";
import { HERO_CHARTS, HERO_IDS } from "./heroCharts";
import { INTRADAY_SCENARIOS, playForward, rulePlan } from "./scenarios";

describe("the trades on the home page", () => {
  it("all exist, with buys and shorts", () => {
    expect(HERO_CHARTS.map((c) => c.id)).toEqual(HERO_IDS);
    expect(new Set(HERO_CHARTS.map((c) => c.direction)).size).toBe(2);
  });
  it("lose as often as they win with a sound plan", () => {
    const wins = HERO_IDS.filter((id) => {
      const s = INTRADAY_SCENARIOS.find((x) => x.id === id)!;
      return playForward(s, rulePlan(s)!).r > 0;
    });
    expect(wins).toHaveLength(2);
  });
});
