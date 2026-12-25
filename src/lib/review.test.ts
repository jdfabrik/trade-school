import { describe, expect, it } from "vitest";
import { QUESTIONS } from "@/content/questions";
import { today, weakest, type Progress } from "./progress";
import { daysUntilDue, doneToday, dueCount, lastWeek, todaysFive } from "./review";

const D = "2026-12-25";
const rec = (last: string, run: number, attempts = 1, correct = 1) => ({ last, run, attempts, correct });

describe("when a question comes back", () => {
  it("waits longer after each right answer in a row, and returns tomorrow after a wrong one", () => {
    expect([0, 1, 2, 3].map((run) => daysUntilDue(rec(D, run), D))).toEqual([1, 2, 5, 12]);
  });
  it("copes with records saved before runs were counted, and with a damaged date", () => {
    expect(daysUntilDue({ attempts: 2, correct: 1, last: "2026-12-20" }, D)).toBeLessThanOrEqual(0);
    expect(daysUntilDue(rec("", 3), D)).toBe(0);
  });
});

describe("today's five", () => {
  it("starts a new trader on five questions from different topics", () => {
    const five = todaysFive({}, QUESTIONS, D);
    expect(five).toHaveLength(5);
    expect(new Set(five.map((q) => q.topic)).size).toBe(5);
  });
  it("puts what is due before anything new", () => {
    const old = QUESTIONS.slice(10, 13).map((q) => q.id);
    const progress: Progress = Object.fromEntries(old.map((id) => [id, rec("2026-12-01", 1)]));
    expect(todaysFive(progress, QUESTIONS, D).map((q) => q.id)).toEqual(expect.arrayContaining(old));
    expect(dueCount(progress, QUESTIONS, D)).toBe(3);
  });
  it("does not repeat a question answered today", () => {
    const first = todaysFive({}, QUESTIONS, D);
    const progress: Progress = Object.fromEntries(first.map((q) => [q.id, rec(D, 1)]));
    const again = todaysFive(progress, QUESTIONS, D).map((q) => q.id);
    expect(again.filter((id) => progress[id])).toEqual([]);
    expect(doneToday(progress, D)).toBe(true);
  });
  it("shows the last seven days ending today", () => {
    const week = lastWeek({ a: rec("2026-12-23", 1) }, D);
    expect(week[0].date).toBe("2026-12-19");
    expect(week[6].date).toBe(D);
    expect(week.filter((d) => d.practised).map((d) => d.date)).toEqual(["2026-12-23"]);
  });
});

describe("dates and weak spots", () => {
  it("uses the trader's own date, not London's", () => {
    expect(today(new Date(2026, 11, 25, 23, 30))).toBe("2026-12-25");
  });
  it("takes a question off the weak list once it is right more often than wrong", () => {
    const p: Progress = { a: rec(D, 2, 3, 2), b: rec(D, 0, 2, 1) };
    expect(weakest(p)).toEqual(["b"]);
  });
});
