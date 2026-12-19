// @vitest-environment happy-dom
/**
 * The front door: a first-time visitor sees one worked example before the
 * drill, and a link from the journal can name one skill to practise.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import ReplayPractice, { parseSkill } from "./ReplayPractice";
import ReplayFromUrl from "./ReplayFromUrl";
import { recordMarks, clearSkills } from "@/lib/skills";
import { workedExample } from "@/lib/workedExample";

const params = { value: "" };
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(params.value) }));

beforeEach(() => {
  window.localStorage.clear();
  clearSkills();
  params.value = "";
});
afterEach(cleanup);

const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

describe("the worked example", () => {
  it("comes first when this browser has never played a round, with the real numbers of a real chart", async () => {
    render(<ReplayPractice />);
    const heading = await screen.findByRole("heading", { level: 2, name: /worked example/i });
    const region = heading.closest("section")!;
    const ex = workedExample();
    const text = region.textContent!;
    for (const n of [ex.entry, ex.stop, ex.recentLow, ex.risk, ex.target, ex.averageEarlier, ex.averageNow]) {
      expect(text, String(n)).toContain(usd(n));
    }
    expect(text).toContain(`${usd(ex.entry)} \u2212 ${usd(ex.stop)} = ${usd(ex.risk)}`);
    expect(text).toContain(`${usd(ex.entry)} + 2 \u00d7 ${usd(ex.risk)} = ${usd(ex.target)}`);
    expect(text).toContain(`\u00f7 ${usd(ex.risk)} a share = ${ex.byRisk.toLocaleString("en-US")} shares`);
    expect(text).toContain(ex.time);
    // its chart is a 5-minute chart labelled with times
    expect(region.querySelector("svg")!.textContent).toContain("09:30");
  });

  it("\u201cYour turn\u201d starts the drill, puts focus on the question, and is remembered", async () => {
    const user = userEvent.setup();
    render(<ReplayPractice />);
    await user.click(await screen.findByRole("button", { name: /your turn/i }));
    await frame();
    expect(document.activeElement?.id).toBe("q-heading");
    expect(screen.queryByRole("heading", { name: /worked example/i })).toBeNull();

    cleanup();
    render(<ReplayPractice />);
    await frame();
    expect(screen.queryByRole("heading", { name: /worked example/i })).toBeNull();
    expect(screen.getByRole("heading", { name: /pullback in a trend/i })).toBeTruthy();
  });

  it("a small link brings it back, and focus goes to it", async () => {
    const user = userEvent.setup();
    render(<ReplayPractice />);
    await user.click(await screen.findByRole("button", { name: /your turn/i }));
    await user.click(screen.getByRole("button", { name: /see the worked example/i }));
    await frame();
    expect(document.activeElement?.id).toBe("example-heading");
  });

  it("is skipped once a replay round has been played", async () => {
    recordMarks([{ skill: "spotting", correct: true }]);
    render(<ReplayPractice />);
    await frame();
    expect(screen.queryByRole("heading", { name: /worked example/i })).toBeNull();
    expect(document.activeElement).toBe(document.body); // no focus moved on first load
  });

  it("can be got through by keyboard alone", async () => {
    const user = userEvent.setup();
    render(<ReplayPractice />);
    await screen.findByRole("button", { name: /your turn/i });
    const onYourTurn = () => document.activeElement?.tagName === "BUTTON" && /your turn/i.test(document.activeElement.textContent ?? "");
    for (let i = 0; i < 20 && !onYourTurn(); i++) await user.tab();
    expect(onYourTurn()).toBe(true);
    await user.keyboard("{Enter}");
    await frame();
    expect(document.activeElement?.id).toBe("q-heading");
  });
});

describe("a link that names a skill", () => {
  it("reads only the five skills", () => {
    expect(parseSkill("stop")).toBe("stop");
    expect(parseSkill("spotting")).toBe("spotting");
    expect(parseSkill("bogus")).toBeNull();
    expect(parseSkill(null)).toBeNull();
  });

  it("?skill=stop runs full trades with a one-line tip", async () => {
    recordMarks([{ skill: "stop", correct: false }]);
    params.value = "skill=stop";
    render(<ReplayFromUrl />);
    await frame();
    expect(screen.getByText(/practising: placing the stop/i).closest("p")!.textContent).toMatch(/beyond it/);
    expect(screen.getByRole("button", { name: /full trade/i }).getAttribute("aria-pressed")).toBe("true");
  });

  it("?skill=spotting runs quick-fire", async () => {
    recordMarks([{ skill: "spotting", correct: false }]);
    params.value = "skill=spotting";
    render(<ReplayFromUrl />);
    await frame();
    expect(screen.getByRole("button", { name: /quick-fire/i }).getAttribute("aria-pressed")).toBe("true");
  });

  it("no skill: the drill as it always was", async () => {
    recordMarks([{ skill: "spotting", correct: true }]);
    render(<ReplayFromUrl />);
    await frame();
    expect(screen.queryByText(/practising:/i)).toBeNull();
    expect(screen.getByRole("button", { name: /full trade/i }).getAttribute("aria-pressed")).toBe("true");
  });
});
