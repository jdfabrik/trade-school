/**
 * The four practice trades on the home page.
 *
 * Chosen by hand so that a sound plan wins on two of them and loses on two: a
 * front page where good plans always paid would be a lie. The test holds it to
 * that.
 */
import type { HeroChart } from "@/components/HeroTrade";
import { INTRADAY_SCENARIOS } from "./scenarios";

export const HERO_IDS = [
  "m3-2025-03-10-1215",
  "m2-2025-03-04-1300",
  "m5-2025-03-07-1205",
  "m6-2025-03-13-1410",
];

export const HERO_CHARTS: HeroChart[] = HERO_IDS.flatMap((id) => {
  const s = INTRADAY_SCENARIOS.find((x) => x.id === id);
  if (!s || s.answer.kind !== "pullback") return [];
  return [{ id, direction: s.answer.direction, entry: s.entry, bars: s.visible.slice(-34), future: s.future }];
});
