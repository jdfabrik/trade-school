// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadProgress, recordAnswer } from "./progress";
import { daysUntilDue, lastWeek } from "./review";

const on = (day: string) => vi.setSystemTime(new Date(`${day}T12:00:00`));
beforeEach(() => { window.localStorage.clear(); vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

describe("found by independent review", () => {
  it("repeating a question on the same day does not push it further out", () => {
    on("2026-12-21");
    for (let i = 0; i < 5; i += 1) recordAnswer("q", true);
    expect(daysUntilDue(loadProgress().q, "2026-12-21")).toBe(2);
    on("2026-12-23");
    recordAnswer("q", true);
    expect(daysUntilDue(loadProgress().q, "2026-12-23")).toBe(5);
  });
  it("a miss still comes back tomorrow after getting it right the same day", () => {
    on("2026-12-21");
    recordAnswer("q", false);
    recordAnswer("q", true);
    expect(daysUntilDue(loadProgress().q, "2026-12-21")).toBe(1);
  });
  it("practising the same questions today does not erase yesterday", () => {
    on("2026-12-21");
    recordAnswer("q", true);
    on("2026-12-22");
    recordAnswer("q", true);
    expect(lastWeek(loadProgress(), "2026-12-22").filter((d) => d.practised).map((d) => d.date)).toEqual(["2026-12-21", "2026-12-22"]);
  });
});
