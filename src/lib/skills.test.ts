/**
 * The skill profile: which part of a trade you get wrong most in the replay
 * drill, so the site can send you to practise that part.
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  SKILLS, recordMarks, loadSkills, clearSkills, weakestSkill, skillForCheck, summary,
} from "./skills";

class MemoryStorage {
  store = new Map<string, string>();
  getItem(k: string) { return this.store.get(k) ?? null; }
  setItem(k: string, v: string) { this.store.set(k, v); }
  removeItem(k: string) { this.store.delete(k); }
}

beforeEach(() => {
  (globalThis as unknown as { window: unknown }).window = { localStorage: new MemoryStorage() };
});

const marks = (skill: string, ...results: boolean[]) =>
  results.map((correct) => ({ skill: skill as never, correct }));

describe("recording", () => {
  it("counts attempts and correct answers per skill", () => {
    recordMarks(marks("stop", true, false, true));
    expect(loadSkills().stop).toMatchObject({ attempts: 3, correct: 2 });
  });

  it("keeps only the most recent twenty for the recent rate", () => {
    recordMarks(marks("sizing", ...Array(30).fill(false), ...Array(20).fill(true)));
    expect(summary(loadSkills()).find((s) => s.id === "sizing")!.recentRate).toBe(1);
  });

  it("survives a browser with storage switched off", () => {
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } },
    };
    expect(() => recordMarks(marks("stop", true))).not.toThrow();
    expect(loadSkills()).toEqual({});
  });

  it("ignores a corrupted record rather than crashing", () => {
    window.localStorage.setItem("ts:skills:v1", "{not json");
    expect(loadSkills()).toEqual({});
  });

  it("can be cleared", () => {
    recordMarks(marks("stop", true));
    clearSkills();
    expect(loadSkills()).toEqual({});
  });
});

describe("what to work on", () => {
  it("is nothing until there is enough to go on", () => {
    recordMarks(marks("stop", false, false));
    expect(weakestSkill(loadSkills())).toBeNull();
  });

  it("is the skill with the worst recent record", () => {
    recordMarks([...marks("stop", true, true, true, false), ...marks("sizing", false, false, true), ...marks("target", true, true, true)]);
    expect(weakestSkill(loadSkills())?.id).toBe("sizing");
  });

  it("is nothing when every practised skill is solid", () => {
    recordMarks([...marks("stop", true, true, true, true), ...marks("sizing", true, true, true)]);
    expect(weakestSkill(loadSkills())).toBeNull();
  });
});

describe("the journal's checks map onto the same skills, for linking to the drill", () => {
  it("maps every grade check the journal can fail to a skill", () => {
    for (const id of ["stop-set", "risk-size", "size-matches-stop", "reward-risk", "setup-named", "reason-written", "stop-held", "composure", "affordable"]) {
      expect(SKILLS.map((s) => s.id), id).toContain(skillForCheck(id));
    }
  });
  it("has nothing to say about checks it does not know", () => {
    expect(skillForCheck("evidence")).toBeNull();
  });
});
