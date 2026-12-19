// @vitest-environment happy-dom
/**
 * The skill panel only says what it is built from. Only the replay drill
 * records skills; the journal links to the drill but does not feed this panel.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

import SkillPanel from "./SkillPanel";
import { recordMarks, clearSkills } from "@/lib/skills";

beforeEach(() => {
  window.localStorage.clear();
  clearSkills();
});
afterEach(cleanup);

describe("SkillPanel", () => {
  it("does not claim the journal feeds it", async () => {
    recordMarks([{ skill: "stop", correct: true }]);
    render(<SkillPanel />);
    const region = await screen.findByRole("region", { name: /your five skills/i });
    expect(region.textContent).toMatch(/replay rounds/i);
    expect(region.textContent).not.toMatch(/journal/i);
  });
});
