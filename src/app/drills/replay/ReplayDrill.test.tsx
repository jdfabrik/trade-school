// @vitest-environment happy-dom
/**
 * The replay drill, driven the way a trader drives it.
 *
 * The properties that matter: a round can be finished end to end with clicks or
 * keys, the future is never on screen before the decision, every mark reaches
 * the skill profile, and storage being blocked breaks nothing.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import ReplayDrill from "./ReplayDrill";
import { SCENARIOS, FUTURE } from "@/lib/scenarios";
import { affordableSize } from "@/lib/trade";
import { loadSkills, clearSkills } from "@/lib/skills";
import { ACCOUNT } from "@/lib/replayDrill";
import { replay } from "@/lib/replay";

const setup = SCENARIOS.find((s) => s.answer.kind === "pullback" && s.answer.direction === "long")!;
const none = SCENARIOS.find((s) => s.answer.kind !== "pullback")!;
/** A long setup whose first day after entry reaches neither the rule's stop nor 2.5R. */
const slow = SCENARIOS.find((s) => {
  if (s.answer.kind !== "pullback" || s.answer.direction !== "long") return false;
  const stop = +s.answer.stop.toFixed(2);
  const target = +(s.entry + 2.5 * (s.entry - s.answer.stop)).toFixed(2);
  return replay(s.future.slice(0, 1), { direction: "long", entry: s.entry, stop, target }).exit.kind === "time";
})!;

beforeEach(() => {
  window.localStorage.clear();
  clearSkills();
});
afterEach(cleanup);

/** Count candles drawn: each candle is one <g> holding a wick line and a body rect. */
function candleCount() {
  const chart = screen.getAllByRole("img").find((el) => el.tagName.toLowerCase() === "svg")!;
  return chart.querySelectorAll("g > line + rect").length;
}

async function planLong(user: ReturnType<typeof userEvent.setup>, overrides: { stop?: number; target?: number; shares?: number } = {}) {
  const stop = overrides.stop ?? setup.answer.stop!;
  const risk = setup.entry - stop;
  await user.click(screen.getByRole("button", { name: /^buy/i }));
  await user.type(screen.getByLabelText(/stop price/i), stop.toFixed(2));
  await user.type(screen.getByLabelText(/target price/i), (overrides.target ?? setup.entry + 2.5 * risk).toFixed(2));
  await user.type(
    screen.getByLabelText(/^shares/i),
    String(overrides.shares ?? affordableSize(ACCOUNT, 1, setup.entry, +stop.toFixed(2))),
  );
}

describe("reading the chart", () => {
  it("shows only the candles before the decision", () => {
    render(<ReplayDrill scenarios={[setup]} />);
    expect(candleCount()).toBe(setup.visible.length);
  });

  it("passing on a chart with no setup is marked right and recorded", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[none]} />);
    await user.click(screen.getByRole("button", { name: /no trade/i }));
    expect(screen.getByRole("heading", { name: /right to pass/i })).toBeTruthy();
    expect(loadSkills().spotting).toMatchObject({ attempts: 1, correct: 1 });
    // the future is shown once you have decided
    expect(candleCount()).toBe(setup.visible.length + FUTURE);
  });

  it("passing on a setup shows what the rule's own trade did", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[setup]} />);
    await user.click(screen.getByRole("button", { name: /no trade/i }));
    expect(screen.getByText(/rule.s own trade/i)).toBeTruthy();
    expect(loadSkills().spotting).toMatchObject({ attempts: 1, correct: 0 });
  });
});

describe("a full trade", () => {
  it("will not start until the plan makes sense, and says why", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[setup]} />);
    await user.click(screen.getByRole("button", { name: /^buy/i }));
    await user.type(screen.getByLabelText(/stop price/i), (setup.entry + 1).toFixed(2));
    expect(screen.getByText(/stop goes below the entry/i)).toBeTruthy();
    expect((screen.getByRole("button", { name: /place the trade/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("plays one day per press and reveals nothing ahead of it", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[setup]} />);
    await planLong(user);
    await user.click(screen.getByRole("button", { name: /place the trade/i }));
    expect(candleCount()).toBe(setup.visible.length);
    await user.click(screen.getByRole("button", { name: /next day/i }));
    expect(candleCount()).toBe(setup.visible.length + 1);
    await user.keyboard("{ArrowRight}");
    // Exactly two days, unless the plan really did finish within them (then the
    // review shows everything). Which one is worked out, not accepted either way.
    const stop = +setup.answer.stop!.toFixed(2);
    const target = +(setup.entry + 2.5 * (setup.entry - setup.answer.stop!)).toFixed(2);
    const endedEarly =
      replay(setup.future.slice(0, 2), { direction: "long", entry: setup.entry, stop, target }).exit.kind !== "time";
    expect(candleCount()).toBe(endedEarly ? setup.visible.length + FUTURE : setup.visible.length + 2);
  });

  it("runs to the end and marks all five skills, without marking the result", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[setup]} />);
    await planLong(user);
    await user.click(screen.getByRole("button", { name: /place the trade/i }));
    for (let i = 0; i < FUTURE && screen.queryByRole("button", { name: /next day/i }); i++) {
      await user.click(screen.getByRole("button", { name: /next day/i }));
    }
    expect(screen.getByText(/result is shown, not marked/i)).toBeTruthy();
    const skills = loadSkills();
    for (const id of ["spotting", "stop", "target", "sizing", "discipline"] as const) {
      expect(skills[id]?.attempts, id).toBe(1);
    }
    expect(skills.spotting?.correct).toBe(1);
    expect(skills.sizing?.correct).toBe(1);
    expect(skills.discipline?.correct).toBe(1);
  });

  it("closing by hand is marked against sticking to the plan", async () => {
    expect(slow).toBeDefined();
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[slow]} />);
    await user.click(screen.getByRole("button", { name: /^buy/i }));
    await user.type(screen.getByLabelText(/stop price/i), slow.answer.stop!.toFixed(2));
    await user.type(screen.getByLabelText(/target price/i), (slow.entry + 2.5 * (slow.entry - slow.answer.stop!)).toFixed(2));
    await user.type(screen.getByLabelText(/^shares/i), String(affordableSize(ACCOUNT, 1, slow.entry, +slow.answer.stop!.toFixed(2))));
    await user.click(screen.getByRole("button", { name: /place the trade/i }));
    const close = () => screen.getByRole("button", { name: /close the trade now/i }) as HTMLButtonElement;
    expect(close().disabled).toBe(true); // nothing to close on before the first day
    await user.click(screen.getByRole("button", { name: /next day/i }));
    await user.click(close());
    expect(screen.getByText(/you closed it by hand/i)).toBeTruthy();
    expect(loadSkills().discipline).toMatchObject({ attempts: 1, correct: 0 });
  });

  it("one share too many is marked as too many", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[setup]} />);
    const allowed = affordableSize(ACCOUNT, 1, setup.entry, +setup.answer.stop!.toFixed(2));
    await planLong(user, { shares: allowed + 1 });
    await user.click(screen.getByRole("button", { name: /place the trade/i }));
    for (let i = 0; i < FUTURE && screen.queryByRole("button", { name: /next day/i }); i++) {
      await user.click(screen.getByRole("button", { name: /next day/i }));
    }
    const list = screen.getAllByRole("listitem").find((li) => /too many shares/i.test(li.textContent ?? ""));
    expect(list).toBeTruthy();
    expect(within(list!).getByText(/wrong:/i)).toBeTruthy();
  });
});

describe("quick-fire", () => {
  it("marks only the decision and moves on", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[setup, none]} />);
    await user.click(screen.getByRole("button", { name: /quick-fire/i }));
    await user.click(screen.getByRole("button", { name: /^buy/i }));
    expect(screen.getByRole("heading", { name: /spotted the setup/i })).toBeTruthy();
    expect(Object.keys(loadSkills())).toEqual(["spotting"]);
    await user.click(screen.getByRole("button", { name: /next chart/i }));
    expect(screen.getByText(/chart 2 of 2/i)).toBeTruthy();
  });
});

describe("without storage", () => {
  it("still plays a round", async () => {
    const original = window.localStorage;
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new Error("blocked");
      },
    });
    try {
      const user = userEvent.setup();
      render(<ReplayDrill scenarios={[none]} />);
      await user.click(screen.getByRole("button", { name: /no trade/i }));
      expect(screen.getByRole("heading", { name: /right to pass/i })).toBeTruthy();
    } finally {
      Object.defineProperty(window, "localStorage", { configurable: true, value: original });
    }
  });
});


describe("found by the independent check", () => {
  const short = SCENARIOS.find((s) => s.answer.kind === "pullback" && s.answer.direction === "short")!;

  it("describes the rule's stop on a short as above the bounce, not under a dip", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[short]} />);
    await user.click(screen.getByRole("button", { name: /no trade/i }));
    const line = screen.getByText(/rule.s own trade/i).textContent!;
    expect(line).not.toMatch(/under the dip/);
    expect(line).toMatch(/above the bounce/);
  });

  it("Space on the focused close button closes the trade instead of playing a day", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[slow]} />);
    await planLong(user);
    await user.click(screen.getByRole("button", { name: /place the trade/i }));
    await user.keyboard("{ArrowRight}");
    const shown = candleCount();
    screen.getByRole("button", { name: /close the trade now/i }).focus();
    await user.keyboard(" ");
    expect(screen.getByText(/closed by hand/i)).toBeTruthy();
    expect(candleCount()).toBe(slow.visible.length + FUTURE); // review reveals the rest
    expect(shown).toBe(slow.visible.length + 1);
  });

  it("moves focus to the new step instead of dropping it on the page", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[setup]} />);
    await user.click(screen.getByRole("button", { name: /^buy/i }));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(document.activeElement?.textContent).toMatch(/plan the buy/i);

    cleanup();
    render(<ReplayDrill scenarios={[none]} />);
    await user.click(screen.getByRole("button", { name: /no trade/i }));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(document.activeElement?.id).toBe("review-heading");
  });

  it("states the rule's record as one trade at a time", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[none]} />);
    await user.click(screen.getByRole("button", { name: /no trade/i }));
    expect(screen.getByText(/one trade at a time/i)).toBeTruthy();
  });
});

describe("second check", () => {
  it("does not move focus on first load, even in StrictMode", async () => {
    const { StrictMode } = await import("react");
    render(
      <StrictMode>
        <ReplayDrill scenarios={[setup]} />
      </StrictMode>,
    );
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(document.activeElement).toBe(document.body);
  });

  it("shows a hair-below-zero open result as a plain 0.00R, not red", async () => {
    const user = userEvent.setup();
    const flat = { ...slow, future: slow.future.map((b, i) => (i === 0 ? { ...b, o: slow.entry, h: slow.entry + 0.01, l: slow.entry - 0.01, c: slow.entry - 0.0001 } : b)) };
    render(<ReplayDrill scenarios={[flat]} />);
    await user.click(screen.getByRole("button", { name: /^buy/i }));
    await user.type(screen.getByLabelText(/stop price/i), (slow.entry - 2).toFixed(2));
    await user.type(screen.getByLabelText(/target price/i), (slow.entry + 4).toFixed(2));
    await user.type(screen.getByLabelText(/^shares/i), "100");
    await user.click(screen.getByRole("button", { name: /place the trade/i }));
    await user.click(screen.getByRole("button", { name: /next day/i }));
    const value = screen.getByText("Open result").nextElementSibling!;
    expect(value.textContent).toBe("0.00R");
    expect(value.className).not.toMatch(/text-sell/);
  });

  it("does not show a just-under-2 ratio as a red 2.00 : 1", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[setup]} />);
    await user.click(screen.getByRole("button", { name: /^buy/i }));
    await user.type(screen.getByLabelText(/stop price/i), (setup.entry - 3).toFixed(2));
    await user.type(screen.getByLabelText(/target price/i), (setup.entry + 5.99).toFixed(2));
    const value = screen.getByText(/reward : risk/i).nextElementSibling!;
    expect(value.textContent).not.toBe("2.00 : 1");
    expect(value.textContent).toBe("1.996 : 1"); // 5.99 / 3 = 1.9967, cut (not rounded) so it can never read 2
  });
});

/* ---------------------------------------------------------------------------
 * Day trading: 5-minute charts by default, every trade out by the close.
 * ------------------------------------------------------------------------- */

import { INTRADAY_SCENARIOS, playForward, rulePlan } from "@/lib/scenarios";

/** A day-trade setup whose rule plan is still open at 16:00. */
const quietDay = INTRADAY_SCENARIOS.find(
  (s) => s.answer.kind === "pullback" && playForward(s, rulePlan(s)!).exit.kind === "bell",
)!;
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
const chartText = () => screen.getAllByRole("img").find((el) => el.tagName.toLowerCase() === "svg")!.textContent ?? "";

/** Press Tab until the focused element's accessible text matches, as a keyboard user would. */
async function tabTo(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  for (let i = 0; i < 40; i++) {
    await user.tab();
    const el = document.activeElement as HTMLElement | null;
    const label = el?.tagName === "INPUT" ? el.closest("label")?.textContent : el?.textContent;
    if (label && name.test(label)) return el!;
  }
  throw new Error(`could not tab to ${name}`);
}

describe("day trading is the default", () => {
  it("opens on a 5-minute chart labelled with times of day, not dates", () => {
    render(<ReplayDrill />);
    expect(screen.getByRole("button", { name: "Day trade (5-minute)" }).getAttribute("aria-pressed")).toBe("true");
    const text = chartText();
    expect(text).toMatch(/09:30/);
    expect(text).toMatch(/1[0-5]:[0-5][05]/);
    expect(text).not.toMatch(/\d{4}-\d\d-\d\d/);
    expect(document.body.textContent).toMatch(/20-candle average/);
    expect(document.body.textContent).not.toMatch(/20-day average/);
  });

  it("labels multi-day honestly as holding overnight, which day traders don't do", async () => {
    const user = userEvent.setup();
    render(<ReplayDrill />);
    expect(screen.queryByText(/held overnight/i)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Multi-day (daily)" }));
    expect(screen.getByText(/held overnight.*day traders don.t hold overnight/i)).toBeTruthy();
    expect(chartText()).toMatch(/\d{4}-\d\d-\d\d/);
    expect(window.localStorage.getItem("ts:replay:timeframe:v1")).toBe("daily");
  });

  it("shows only the session up to the decision: the future stays hidden", () => {
    render(<ReplayDrill scenarios={[quietDay]} />);
    expect(candleCount()).toBe(quietDay.visible.length);
    expect(chartText()).toContain(quietDay.dates[quietDay.visible.length - 1]);
    expect(chartText()).not.toContain(quietDay.dates[quietDay.visible.length]);
  });

  it("plays a whole round from the keyboard, moving focus to each step, and closes the trade at the bell", async () => {
    const user = userEvent.setup();
    const plan = rulePlan(quietDay)!;
    const long = plan.direction === "long";
    render(<ReplayDrill scenarios={[quietDay]} />);

    await tabTo(user, long ? /^buy/i : /^sell short/i);
    await user.keyboard("{Enter}");
    await frame();
    expect(document.activeElement?.id).toBe("plan-heading");

    await tabTo(user, /stop price/i);
    await user.keyboard(plan.stop.toFixed(2));
    await tabTo(user, /target price/i);
    await user.keyboard(plan.target!.toFixed(2));
    await tabTo(user, /^shares/i);
    await user.keyboard(String(affordableSize(ACCOUNT, 1, quietDay.entry, plan.stop)));
    await tabTo(user, /place the trade/i);
    await user.keyboard("{Enter}");
    await frame();
    expect(document.activeElement?.id).toBe("replay-heading");
    expect(screen.getByRole("button", { name: /next candle/i })).toBeTruthy();

    for (let i = 0; i < quietDay.future.length && screen.queryByRole("button", { name: /next candle/i }); i++) {
      await user.keyboard("{ArrowRight}");
    }
    await frame();
    expect(document.activeElement?.id).toBe("review-heading");
    expect(screen.getByText(/closed at the close — day traders don't hold overnight/)).toBeTruthy();
    expect(chartText()).toContain("15:55"); // the last candle before the bell is on the chart now
    const skills = loadSkills();
    for (const id of ["spotting", "stop", "target", "sizing", "discipline"] as const) {
      expect(skills[id], id).toMatchObject({ attempts: 1, correct: 1 });
    }
  });

  it("speaks in candles and times while replaying, not days", async () => {
    const user = userEvent.setup();
    const plan = rulePlan(quietDay)!;
    render(<ReplayDrill scenarios={[quietDay]} />);
    await user.click(screen.getByRole("button", { name: plan.direction === "long" ? /^buy/i : /^sell short/i }));
    expect(screen.getByText(/typical 5-minute candle moves/i)).toBeTruthy();
    expect(screen.queryByText(/typical day/i)).toBeNull();
    await user.type(screen.getByLabelText(/stop price/i), plan.stop.toFixed(2));
    await user.type(screen.getByLabelText(/target price/i), plan.target!.toFixed(2));
    await user.type(screen.getByLabelText(/^shares/i), "10");
    await user.click(screen.getByRole("button", { name: /place the trade/i }));
    expect(screen.getByRole("region", { name: /you.re in/i }).textContent).toMatch(/16:00 bell will/);
    await user.click(screen.getByRole("button", { name: /next candle/i }));
    const candle = screen.getByText("Candle").nextElementSibling!;
    expect(candle.textContent).toBe(`${quietDay.dates[quietDay.visible.length]} · 1 of ${quietDay.future.length}`);
    expect(screen.queryByText(/next day/i)).toBeNull();
  });
});

describe("practising one skill", () => {
  it("spotting runs quick-fire", () => {
    render(<ReplayDrill scenarios={[setup]} focus="spotting" />);
    expect(screen.getByRole("button", { name: /quick-fire/i }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/practising: spotting the setup/i)).toBeTruthy();
  });

  it("any other skill runs full trades, says what to do, and shows that mark first", async () => {
    window.localStorage.setItem("ts:replay:mode:v1", "quick");
    const user = userEvent.setup();
    render(<ReplayDrill scenarios={[setup]} focus="sizing" />);
    expect(screen.getByRole("button", { name: /full trade/i }).getAttribute("aria-pressed")).toBe("true");
    const banner = screen.getByText(/practising: sizing the position/i).closest("p")!;
    expect(banner.textContent).toMatch(/\$250/);
    await planLong(user);
    await user.click(screen.getByRole("button", { name: /place the trade/i }));
    for (let i = 0; i < FUTURE && screen.queryByRole("button", { name: /next day/i }); i++) {
      await user.click(screen.getByRole("button", { name: /next day/i }));
    }
    expect(screen.getByRole("heading", { level: 2, name: /right size/i })).toBeTruthy();
    const first = screen.getAllByRole("listitem")[0];
    expect(first.textContent).toMatch(/right size/i);
    // The remembered mode is left alone for the next ordinary visit.
    expect(window.localStorage.getItem("ts:replay:mode:v1")).toBe("quick");
  });

  it("without a skill, keeps the remembered mode", async () => {
    window.localStorage.setItem("ts:replay:mode:v1", "quick");
    render(<ReplayDrill scenarios={[setup]} />);
    await frame();
    expect(screen.getByRole("button", { name: /quick-fire/i }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText(/practising:/i)).toBeNull();
  });
});
