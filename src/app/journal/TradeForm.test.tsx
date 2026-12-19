// @vitest-environment happy-dom
/**
 * The form, driven the way a trader drives it.
 *
 * Every test here corresponds to a bug that actually shipped. All three lived in
 * this file, none were caught by the 143 tests covering src/lib, and each would
 * have been caught by one of these:
 *
 *   - the size hint recommended 24,999 shares on a $25,000 account
 *   - "did you decide the stop before you got in?" was shown, used, and then
 *     discarded at save, so the same trade graded differently in the journal
 *   - a failing grade rendered under "Nothing to fix" in the largest type
 *
 * That is the argument for testing this layer at all.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import TradeForm from "./TradeForm";
import { loadTrades, clearJournal } from "@/lib/journal";
import { saveShot } from "@/lib/screenshots";

// The screenshot store needs IndexedDB, which happy-dom does not provide. The
// form must work without it — someone with storage blocked can still log a trade.
vi.mock("@/lib/screenshots", () => ({
  saveShot: vi.fn(async () => {
    throw new Error("no storage here");
  }),
  getShot: vi.fn(async () => undefined),
  shotUrl: vi.fn(async () => null),
  deleteShot: vi.fn(async () => {}),
  ACCEPTED_TYPES: ["image/png"],
  MAX_SHOT_BYTES: 8 * 1024 * 1024,
}));

/** Fill the four numbers that make a gradeable trade. */
async function fillBasics(
  user: ReturnType<typeof userEvent.setup>,
  { entry = "100", stop = "99", size = "250", target = "103" } = {},
) {
  const nums = screen.getAllByRole("spinbutton");
  // order on the page: entry, stop, size, target, exit
  const set = async (el: HTMLElement, value: string) => {
    await user.clear(el);
    // typing "" throws; clearing is the whole intent in that case
    if (value !== "") await user.type(el, value);
  };
  await set(nums[0], entry);
  await set(nums[1], stop);
  await set(nums[2], size);
  await set(nums[3], target);
}

const QUESTIONS = {
  planned: /did you decide the stop before you got in/i,
  moved: /did you move your stop further away/i,
  wrote: /did you write down why, before entering/i,
  lost: /had you already lost a trade today/i,
};

/** The radio group for one of the honest questions, found by its question. */
function group(question: RegExp): HTMLElement {
  return screen.getByRole("radiogroup", { name: question });
}

/** The message attached to a question, if any. */
function messageFor(el: HTMLElement): string {
  const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
}

/**
 * Answer the questions the grade depends on. Nothing is answered for the
 * trader: every test that wants a grade says what was answered.
 */
async function answer(
  user: ReturnType<typeof userEvent.setup>,
  {
    planned = "yes",
    moved = "no",
    wrote = "no",
    note = "",
    setup = "Opening range breakout",
    otherSetup = "",
    day = true,
    tradeNumber = "2",
    lost = "no",
    minutes = "",
  }: {
    planned?: string;
    moved?: string;
    wrote?: string;
    note?: string;
    setup?: string;
    otherSetup?: string;
    /** false leaves the day-so-far questions unanswered */
    day?: boolean;
    tradeNumber?: string;
    lost?: string;
    minutes?: string;
  } = {},
) {
  const pick = async (q: RegExp, a: string) =>
    user.click(within(group(q)).getByRole("radio", { name: new RegExp(`^${a}$`, "i") }));
  await pick(QUESTIONS.planned, planned);
  await pick(QUESTIONS.moved, moved);
  await pick(QUESTIONS.wrote, wrote);
  if (note) await user.type(screen.getByLabelText(/copy in what you wrote/i), note);
  await user.selectOptions(screen.getByLabelText(/setup were you trading/i), setup);
  if (otherSetup) await user.type(screen.getByLabelText(/name the setup/i), otherSetup);
  if (!day) return;
  const n = screen.getByLabelText(/which trade of the day/i);
  await user.clear(n);
  if (tradeNumber !== "") await user.type(n, tradeNumber);
  await pick(QUESTIONS.lost, lost);
  if (minutes !== "") await user.type(screen.getByLabelText(/how many minutes after/i), minutes);
}

beforeEach(() => {
  clearJournal();
  window.localStorage.clear();
});
afterEach(cleanup);

describe("the form works at all", () => {
  it("renders without a screenshot store and without crashing", () => {
    render(<TradeForm />);
    expect(screen.getAllByText(/the numbers/i).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("spinbutton").length).toBeGreaterThan(3);
  });

  it("shows no grade until there is something to grade", () => {
    render(<TradeForm />);
    expect(screen.getByText(/your grade appears here/i)).toBeTruthy();
  });

  it("grades once the numbers are in and the questions are answered", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user);
    expect(screen.getByText(/your grade so far/i)).toBeTruthy();
  });
});

describe("the size hint cannot recommend more than the account can buy", () => {
  /*
   * The bug: a 1-cent stop made the risk rule ask for 24,999 shares — $2.5m of
   * stock on a $25,000 account — and the button filled it in.
   */
  it("caps the suggestion at what the cash allows, and says so", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user, { entry: "100", stop: "99.99", size: "1" });

    const hint = screen.getByText(/only buys/i);
    expect(hint.textContent).toMatch(/250/);
    expect(hint.textContent).not.toMatch(/24,?999\s*$/);
    expect(hint.textContent?.toLowerCase()).toContain("too tight");
  });

  it("quotes the rule's own number without losing a share to floating point", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    // $250 over a 20-cent stop is exactly 1,250 shares; the cash buys 1,228
    await fillBasics(user, { entry: "20.35", stop: "20.15", size: "1" });
    const hint = screen.getByText(/only buys/i);
    expect(hint.textContent).toMatch(/would allow\s*1,250/);
  });

  it("leaves an ordinary trade's suggestion alone", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user, { entry: "100", stop: "99", size: "1" });
    expect(screen.getByText(/limit allows/i).textContent).toMatch(/250/);
  });

  it("the use-that button fills in the capped number, not the raw one", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user, { entry: "100", stop: "99.99", size: "1" });
    await user.click(screen.getByRole("button", { name: /use that/i }));
    expect((screen.getAllByRole("spinbutton")[2] as HTMLInputElement).value).toBe("250");
  });
});

describe("the honest answers reach the saved trade", () => {
  /*
   * The bug: answering "no" lowered the grade on screen, then vanished at save,
   * so the journal regraded the trade as though the stop had been planned.
   */
  it("saves whether the stop was decided before entering", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user, { planned: "no" });

    await user.click(screen.getByRole("button", { name: /save this trade/i }));

    const saved = loadTrades();
    expect(saved).toHaveLength(1);
    expect(saved[0].stopPlannedBeforeEntry).toBe(false);
  });

  it("saves the stop-moved answer too", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user, { moved: "yes" });
    await user.click(screen.getByRole("button", { name: /save this trade/i }));

    expect(loadTrades()[0].stopMovedAgainst).toBe(true);
  });

  it("a trade saved with a clean answer still grades clean", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user, { planned: "yes" });
    await user.click(screen.getByRole("button", { name: /save this trade/i }));

    const saved = loadTrades()[0];
    expect(saved.stopPlannedBeforeEntry).toBe(true);
    expect(saved.entry).toBe(100);
    expect(saved.stop).toBe(99);
    expect(saved.size).toBe(250);
  });
});

describe("the headline never contradicts the grade beside it", () => {
  /*
   * The bug: the headline came from a pre-penalty letter, so a D could render
   * under "Nothing to fix" in the largest type on the card.
   */
  it("does not say nothing to fix when checks have failed", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user, { target: "" }); // no target -> a check fails
    await answer(user);

    const panel = screen.getByText(/your grade so far/i).closest("div")!.parentElement!;
    expect(panel.textContent?.toLowerCase()).not.toContain("nothing to fix");
    expect(panel.textContent).toMatch(/need work/i);
  });

  it("says nothing to fix only when the checklist is clean", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user, {
      wrote: "yes",
      note: "Broke the opening range high on volume, stop under the range.",
    });
    // a clean, closed, losing trade is the case that should say it
    const nums = screen.getAllByRole("spinbutton");
    await user.clear(nums[4]);
    await user.type(nums[4], "99");

    const panel = screen.getByText(/your grade so far/i).closest("div")!.parentElement!;
    expect(panel.textContent).toMatch(/nothing to fix|normal loss/i);
  });
});

describe("what the form refuses to do", () => {
  it("will not save without an entry and a size", () => {
    render(<TradeForm />);
    const save = screen.getByRole("button", { name: /save this trade/i });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(loadTrades()).toHaveLength(0);
  });

  it("warns plainly when there is no stop rather than hiding it", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user, { stop: "" });
    await answer(user);
    await user.click(screen.getByRole("button", { name: /did not have a stop/i }));
    // it appears both beside the field and in the grade panel
    expect(screen.getAllByText(/no defined risk/i).length).toBeGreaterThan(0);
  });

  it("remembers the account size for the next trade", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user);
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(window.localStorage.getItem("ts:account:v1")).toBeTruthy();
  });
});

describe("what the form says about the screenshot", () => {
  it("does not claim the picture never leaves the computer, since the AI reader sends it", () => {
    render(<TradeForm />);
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/never leaves your computer/i);
    expect(text).not.toMatch(/reading happens on your\s+own device/i);
    expect(text).toMatch(/only if you ask/i);
  });
  it("does not say the picture goes straight to a provider on the trader's own key", () => {
    // The site now reads screenshots through its own hosted reader, so the old
    // sentence about "the provider you chose, on your own key" is no longer true.
    render(<TradeForm />);
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/straight to the provider you chose/i);
    expect(text).toMatch(/only if you ask/i);
    expect(text).toMatch(/trade school keeps no copy/i);
  });
});

describe("the honest questions are asked, not assumed", () => {
  /*
   * The bug: every question started on the flattering answer, so a trader who
   * skipped them was graded as though they had followed the plan.
   */
  it("starts with no answer chosen on any of them", () => {
    render(<TradeForm />);
    for (const q of Object.values(QUESTIONS)) {
      const radios = within(group(q)).getAllByRole("radio");
      expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "false"]);
      // still reachable by Tab with nothing chosen
      expect(radios[0].tabIndex).toBe(0);
    }
  });

  it("will not grade until each is answered, and says which", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    expect(screen.queryByText(/your grade so far/i)).toBeNull();

    // answer only the middle one
    await user.click(within(group(QUESTIONS.moved)).getByRole("radio", { name: /^no$/i }));
    await user.click(screen.getByRole("button", { name: /save this trade/i }));

    expect(loadTrades()).toHaveLength(0);
    expect(messageFor(group(QUESTIONS.planned))).toMatch(/answer this/i);
    expect(messageFor(group(QUESTIONS.wrote))).toMatch(/answer this/i);
    expect(messageFor(group(QUESTIONS.moved))).toBe("");
    // focus goes to the first unanswered question
    expect(document.activeElement).toBe(
      within(group(QUESTIONS.planned)).getAllByRole("radio")[0],
    );
  });

  it("moves and selects with the arrow keys, like any radio group", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    const radios = within(group(QUESTIONS.planned)).getAllByRole("radio");
    radios[0].focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(radios[1]);
    expect(radios[1].getAttribute("aria-checked")).toBe("true");
    expect(radios[0].tabIndex).toBe(-1);
    await user.keyboard("{ArrowRight}"); // wraps
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
  });
});

describe("saying you wrote a reason is not penalised by words the site wrote", () => {
  /*
   * The bug: "yes" with the note left blank saved the site's own sentence,
   * "Written down before entering.", which the grader then failed as four words.
   */
  it("asks for the note when the answer is yes, and saves nothing it was not given", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user, { wrote: "yes" }); // note left blank
    await user.click(screen.getByRole("button", { name: /save this trade/i }));

    expect(loadTrades()).toHaveLength(0);
    const field = screen.getByLabelText(/copy in what you wrote/i);
    expect(messageFor(field)).toMatch(/copy/i);
    expect(document.activeElement).toBe(field);
    expect(document.body.textContent).not.toMatch(/written down before entering\./i);
  });

  it("saves exactly what the trader wrote", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    const note = "Retest of the opening range high, wrong below 99.";
    await answer(user, { wrote: "yes", note });
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()[0].planNote).toBe(note);
  });

  it("saves no reason when the answer is no", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user, { wrote: "no" });
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()[0].planNote).toBe("");
  });
});

describe("the setup question is graded, so it is asked", () => {
  it("is not tucked away as optional, and must be answered", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    // visible without opening the extras
    const setup = screen.getByLabelText(/setup were you trading/i) as HTMLSelectElement;
    expect(setup.value).toBe("");
    expect(document.body.textContent).not.toMatch(/setup and notes \(optional\)/i);

    await fillBasics(user);
    await user.click(within(group(QUESTIONS.planned)).getByRole("radio", { name: /^yes$/i }));
    await user.click(within(group(QUESTIONS.moved)).getByRole("radio", { name: /^no$/i }));
    await user.click(within(group(QUESTIONS.wrote)).getByRole("radio", { name: /^no$/i }));
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()).toHaveLength(0);
    expect(messageFor(setup)).toMatch(/answer this/i);
  });

  it("an honest 'no named setup' is saved blank and graded as a miss", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user, { setup: "No named setup" });
    expect(screen.getByText(/no setup recorded/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()[0].setup).toBe("");
  });
});

describe("grade another trade starts from a clean form", () => {
  /*
   * The bug: direction, symbol, setup, the honest answers, loss timing and the
   * screenshot all carried over from the trade just saved. This test attaches a
   * screenshot and changes the account first, so it can tell "cleared" from
   * "never set" and "kept" from "back to the default".
   */
  it("clears every answer and the screenshot from the last trade, keeping only the account size", async () => {
    vi.mocked(saveShot).mockResolvedValueOnce("shot-first");
    const user = userEvent.setup();
    render(<TradeForm />);

    await user.upload(
      screen.getByLabelText(/choose a chart image/i),
      new File(["png"], "chart.png", { type: "image/png" }),
    );
    expect(await screen.findByAltText(/your chart screenshot, chart\.png/i)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /^change$/i }));
    const acct = screen.getByLabelText(/^account size$/i);
    await user.clear(acct);
    await user.type(acct, "30000");
    await user.click(screen.getByRole("button", { name: /^save$/i }));
    expect(document.body.textContent).toMatch(/account size:\s*\$30,000\.00/i);

    await user.click(screen.getByRole("radio", { name: /^sold$/i }));
    await fillBasics(user, { entry: "100", stop: "101", size: "250", target: "97" });
    await answer(user, {
      planned: "no",
      moved: "yes",
      wrote: "yes",
      note: "Fading the gap up into resistance from yesterday.",
      setup: "Something else",
      otherSetup: "Gap fade",
      tradeNumber: "6",
      lost: "yes",
      minutes: "3",
    });
    await user.click(screen.getByRole("button", { name: /add symbol/i }));
    await user.type(screen.getByLabelText(/^symbol$/i), "XYZ");
    await user.type(screen.getByLabelText(/fees and commissions/i), "4.5");
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()).toHaveLength(1);
    expect(loadTrades()[0].screenshotId).toBe("shot-first");
    expect(loadTrades()[0].accountSize).toBe(30_000);

    await user.click(screen.getByRole("button", { name: /grade another trade/i }));

    // the screenshot is gone from the new form
    expect(screen.queryByAltText(/your chart screenshot/i)).toBeNull();
    expect(screen.getByText(/^choose a chart image$/i)).toBeTruthy();
    expect(screen.getByRole("radio", { name: /^bought$/i }).getAttribute("aria-checked")).toBe("true");
    for (const q of Object.values(QUESTIONS)) {
      for (const r of within(group(q)).getAllByRole("radio")) {
        expect(r.getAttribute("aria-checked")).toBe("false");
      }
    }
    expect(screen.queryByLabelText(/copy in what you wrote/i)).toBeNull();
    expect(screen.queryByLabelText(/name the setup/i)).toBeNull();
    expect((screen.getByLabelText(/setup were you trading/i) as HTMLSelectElement).value).toBe("");
    expect((screen.getByLabelText(/fees and commissions/i) as HTMLInputElement).value).toBe("");
    for (const n of screen.getAllByRole("spinbutton").slice(0, 5)) {
      expect((n as HTMLInputElement).value).toBe("");
    }
    expect((screen.getByLabelText(/which trade of the day/i) as HTMLInputElement).value).toBe("");
    expect(screen.queryByLabelText(/how many minutes after/i)).toBeNull();
    await user.click(screen.getByRole("button", { name: /add symbol/i }));
    expect((screen.getByLabelText(/^symbol$/i) as HTMLInputElement).value).toBe("");
    // the account the trader set is kept, not the default
    expect(document.body.textContent).toMatch(/account size:\s*\$30,000\.00/i);

    // and a trade saved from the new form carries no screenshot
    await fillBasics(user, { entry: "50", stop: "49", size: "100", target: "53" });
    await answer(user);
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    const second = loadTrades().find((t) => t.entry === 50)!;
    expect(second.screenshotId).toBeUndefined();
    expect(second.accountSize).toBe(30_000);
  });
});

describe("fees and commissions", () => {
  it("are saved with the trade and the money result is shown after them", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user);
    const nums = screen.getAllByRole("spinbutton");
    await user.type(nums[4], "101"); // exit: +$250 before costs
    const before = screen.getByText(/your grade so far/i).textContent;

    await user.type(screen.getByLabelText(/fees and commissions/i), "12.50");
    expect(screen.getByText(/your grade so far/i).textContent).toBe(before); // same % grade
    expect(screen.getByText("$237.50")).toBeTruthy();
    expect(screen.getByText(/after \$12\.50 in fees/i)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()[0].fees).toBe(12.5);
    expect(screen.getByText("$237.50")).toBeTruthy();
  });

  it("are left off the trade when blank", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user);
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()[0].fees).toBeUndefined();
  });
});

describe("when the browser refuses to store the trade", () => {
  /*
   * The bug: addTrade throws when storage is blocked or full, and the form
   * called it unguarded, so the click failed with no word to the trader.
   */
  it("says so plainly, keeps every value, and does not claim it saved", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user);
    // On the instance, not Storage.prototype: happy-dom binds setItem onto the
    // instance the first time it is used, after which a prototype spy is skipped.
    const setItem = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    try {
      await user.click(screen.getByRole("button", { name: /save this trade/i }));
      expect(setItem).toHaveBeenCalled();
      expect(loadTrades()).toHaveLength(0);
      expect(screen.getByRole("alert").textContent).toMatch(/^could not save/i);
      expect(screen.queryByText(/saved to your journal/i)).toBeNull();
      expect((screen.getAllByRole("spinbutton")[0] as HTMLInputElement).value).toBe("100");
      expect(
        within(group(QUESTIONS.planned)).getByRole("radio", { name: /^yes$/i }).getAttribute("aria-checked"),
      ).toBe("true");
    } finally {
      setItem.mockRestore();
    }
    // and once storage works again, the same click saves it
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(screen.getByText(/saved to your journal/i)).toBeTruthy();
    expect(loadTrades()).toHaveLength(1);
  });
});

describe("the day so far is asked, not assumed", () => {
  /*
   * The bug: left collapsed, "trade number today" defaulted to 1 and minutes
   * since a loss to blank, so every skipped answer earned "Trade 1 of the day,
   * taken calmly" — full composure marks on values the trader never gave.
   */
  it("will not grade until the trade number and the loss question are answered", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user, { day: false });

    expect(screen.queryByText(/your grade so far/i)).toBeNull();
    const count = screen.getByLabelText(/which trade of the day/i) as HTMLInputElement;
    expect(count.value).toBe("");
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()).toHaveLength(0);
    expect(messageFor(count)).toMatch(/answer this/i);
    expect(messageFor(group(QUESTIONS.lost))).toMatch(/answer this/i);
  });

  it("asks how long after the loss only when there was one, and saves the answers", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user, { tradeNumber: "3", lost: "yes", minutes: "2" });
    expect(screen.getByText(/2 minutes after a loss/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()[0].tradesToday).toBe(3);
    expect(loadTrades()[0].minutesSincePriorLoss).toBe(2);
  });

  it("a 'no' to the loss question saves no loss time", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user, { lost: "no" });
    expect(screen.queryByLabelText(/how many minutes after/i)).toBeNull();
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()[0].minutesSincePriorLoss).toBeNull();
  });
});

describe("numbers that cannot be real are refused at the field", () => {
  /*
   * The bug: a long with entry 1, stop −1 and target 5 earned an A, and trade
   * −3 of the day was "taken calmly".
   */
  it("a stop below zero gets a message at the stop and no grade", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user, { entry: "1", stop: "-1", size: "100", target: "5" });
    await answer(user);
    const stop = screen.getByRole("spinbutton", { name: /where was your stop/i });
    expect(messageFor(stop)).toMatch(/more than zero/i);
    expect(stop.getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByText(/your grade so far/i)).toBeNull();
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()).toHaveLength(0);
  });

  it("a trade count below one gets a message and no grade", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user, { tradeNumber: "-3" });
    expect(messageFor(screen.getByLabelText(/which trade of the day/i))).toMatch(/whole number/i);
    expect(screen.queryByText(/taken calmly/i)).toBeNull();
    expect(screen.queryByText(/your grade so far/i)).toBeNull();
  });

  it("negative fees block the save instead of being dropped silently", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user);
    const fees = screen.getByLabelText(/fees and commissions/i);
    await user.type(fees, "-2");
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()).toHaveLength(0);
    expect(messageFor(fees)).toMatch(/negative/i);
    expect(document.activeElement).toBe(fees);

    await user.clear(fees);
    await user.type(fees, "2");
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()[0].fees).toBe(2);
  });
});

describe("'Something else' has to be named", () => {
  /* The bug: choosing it earned full setup credit without naming anything. */
  it("asks for the name, and saves and grades what was typed", async () => {
    const user = userEvent.setup();
    render(<TradeForm />);
    await fillBasics(user);
    await answer(user, { setup: "Something else" });
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()).toHaveLength(0);
    const name = screen.getByLabelText(/name the setup/i);
    expect(messageFor(name)).toMatch(/name/i);

    await user.type(name, "ab");
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()).toHaveLength(0);

    await user.type(name, "cd fade");
    expect(screen.getByText(/traded as: abcd fade/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /save this trade/i }));
    expect(loadTrades()[0].setup).toBe("abcd fade");
  });
});

describe("what the form says about the reader", () => {
  it("does not say the reader needs the trader's own AI account", () => {
    render(<TradeForm />);
    expect(document.body.textContent).not.toMatch(/uses your own AI account/i);
  });
});
