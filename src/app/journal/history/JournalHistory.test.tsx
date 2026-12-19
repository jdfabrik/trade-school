// @vitest-environment happy-dom
/**
 * The journal, driven the way a trader reads it.
 *
 * The bug this layer actually shipped: a trade graded D on the form and B here,
 * because the stop-timing answer was never saved. So the first thing these check
 * is that a trade grades the same in both places — the property that makes a
 * journal worth keeping at all.
 *
 * Also covered: the statistics stay hidden until there are enough trades to mean
 * anything, which is the whole argument of the site applied to its own numbers.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import JournalHistory from "./JournalHistory";
import { clearJournal, loadTrades, blankTrade } from "@/lib/journal";
import { within } from "@testing-library/react";
import { journalStore } from "@/lib/clientStore";
import { deleteShot } from "@/lib/screenshots";
import { gradeTrade } from "@/lib/grade";
import { MIN_TRADES_FOR_STATS } from "@/lib/rules";
import type { Trade } from "@/lib/trade";

vi.mock("@/lib/screenshots", () => ({
  getShot: vi.fn(async () => undefined),
  shotUrl: vi.fn(async () => null),
  deleteShot: vi.fn(async () => {}),
  saveShot: vi.fn(async () => "x"),
  ACCEPTED_TYPES: ["image/png"],
  MAX_SHOT_BYTES: 1,
}));

function trade(i: number, over: Partial<Trade> = {}): Trade {
  return {
    ...blankTrade(),
    id: `t${i}`,
    date: `2026-09-${String(10 + (i % 18)).padStart(2, "0")}`,
    symbol: `SYM${i}`,
    direction: "long",
    accountSize: 25_000,
    entry: 100,
    stop: 99,
    target: 103,
    size: 250,
    exit: 103,
    exitReason: "target",
    setup: "Opening range breakout",
    planNote: "Broke the range high on volume and I took the retest.",
    stopMovedAgainst: false,
    tradesToday: 2,
    minutesSincePriorLoss: null,
    screenshotId: undefined,
    stopPlannedBeforeEntry: true,
    ...over,
  };
}

function seed(trades: Trade[]) {
  window.localStorage.setItem("ts:journal:v1", JSON.stringify(trades));
  journalStore.refresh(trades);
}

beforeEach(() => {
  clearJournal();
  window.localStorage.clear();
  journalStore.refresh([]);
});
afterEach(cleanup);

describe("an empty journal", () => {
  it("sends the trader to log their first trade rather than showing zeros", () => {
    render(<JournalHistory />);
    expect(screen.getAllByText(/first trade/i).length).toBeGreaterThan(0);
  });
});

describe("a trade grades the same here as it did on the form", () => {
  it("honours the saved stop-timing answer instead of regrading it away", () => {
    const t = trade(1, { stopPlannedBeforeEntry: false });
    seed([t]);
    render(<JournalHistory />);

    // whatever the form computed for this trade is what the journal must show
    const expected = gradeTrade(t);
    expect(expected.letter).not.toBe("A");
    expect(screen.getAllByLabelText(`Grade ${expected.letter}`).length).toBeGreaterThan(0);
  });

  it("shows an A for a trade that deserves one", () => {
    const t = trade(1);
    seed([t]);
    render(<JournalHistory />);
    expect(gradeTrade(t).letter).toBe("A");
    expect(screen.getAllByLabelText("Grade A").length).toBeGreaterThan(0);
  });
});

describe("statistics stay hidden until they mean something", () => {
  it("does not print a win rate off a handful of trades", () => {
    seed([trade(1), trade(2, { exit: 99, exitReason: "stop" })]);
    render(<JournalHistory />);
    expect(screen.getByText(/stay hidden until/i)).toBeTruthy();
    // the suppressed tiles render an em dash rather than a flattering number
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("shows them once there are enough closed trades", () => {
    seed(Array.from({ length: MIN_TRADES_FOR_STATS }, (_, i) => trade(i + 1)));
    render(<JournalHistory />);
    expect(screen.queryByText(/stay hidden until/i)).toBeNull();
  });

  it("counts the trades from the first one, since that is not a statistic", () => {
    seed([trade(1)]);
    render(<JournalHistory />);
    // the label and the value are siblings inside the Stat tile
    const tile = screen.getByText(/trades logged/i).parentElement!;
    expect(tile.textContent).toMatch(/1/);
  });
});

describe("correcting a trade", () => {
  it("can fix a mistyped price without deleting the trade", async () => {
    const user = userEvent.setup();
    seed([trade(1, { entry: 1000 })]); // fat-fingered
    render(<JournalHistory />);

    await user.click(screen.getByRole("button", { name: /SYM1|expand|show/i }));
    await user.click(screen.getByRole("button", { name: /fix the numbers/i }));

    const entry = screen.getByLabelText(/got in at/i);
    await user.clear(entry);
    await user.type(entry, "100");
    await user.click(screen.getByRole("button", { name: /save the corrections/i }));

    const saved = loadTrades();
    expect(saved).toHaveLength(1);
    expect(saved[0].entry).toBe(100);
  });
});

describe("removing a trade", () => {
  it("asks before deleting, and deletes on confirmation", async () => {
    const user = userEvent.setup();
    seed([trade(1), trade(2)]);
    render(<JournalHistory />);

    await user.click(screen.getAllByRole("button", { name: /SYM1|expand|show/i })[0]);
    await user.click(screen.getByRole("button", { name: /delete this trade/i }));
    // a confirmation step exists rather than deleting on the first click
    expect(screen.getByRole("button", { name: /yes, delete/i })).toBeTruthy();
    expect(loadTrades()).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: /yes, delete/i }));
    expect(loadTrades()).toHaveLength(1);
  });
});

describe("what to work on", () => {
  it("names the habit missed most often, not the most recent one", () => {
    seed([
      trade(1, { stop: null }),
      trade(2, { stop: null }),
      trade(3, { setup: "" }),
    ]);
    render(<JournalHistory />);
    const panel = screen.getByText(/what to work on/i).closest("section") ?? document.body;
    expect(panel.textContent).toMatch(/stop/i);
  });
});

describe("what to work on leads somewhere", () => {
  it("links an oversized trade's habit to the replay drill with ?skill=sizing in the URL", () => {
    seed([trade(1, { size: 1_000 }), trade(2, { size: 1_000 })]);
    render(<JournalHistory />);
    const link = screen.getByRole("link", { name: /practise sizing the position/i });
    // This checks the link's URL only. Whether the drill then opens on that
    // skill is the drill's behaviour, and is not tested here.
    expect(link.getAttribute("href")).toMatch(/\/drills\/replay\/?\?skill=sizing$/);
  });
});


describe("restoring a backup into an empty journal", () => {
  it("offers the CSV import and says what it is for", () => {
    render(<JournalHistory />);
    expect(screen.getByLabelText(/import a csv/i)).toBeTruthy();
    expect(screen.getByText(/restore a backup/i)).toBeTruthy();
  });

  it("imports a file into a fresh browser and then shows the trades", async () => {
    const user = userEvent.setup();
    const { toCsv } = await import("@/lib/journal");
    const file = new File([toCsv([trade(7)])], "backup.csv", { type: "text/csv" });
    render(<JournalHistory />);
    await user.upload(screen.getByLabelText(/import a csv/i), file);
    expect(await screen.findByText(/SYM7/)).toBeTruthy();
    expect(loadTrades()).toHaveLength(1);
  });
});

describe("costs in history", () => {
  it("shows profit after costs when the trade recorded them", () => {
    // 3 x 250 = $750 gross, $10 costs
    seed([trade(1, { fees: 10 })]);
    render(<JournalHistory />);
    expect(screen.getAllByText(/\$740\.00/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/\$750\.00/)).toBeNull();
    expect(screen.getAllByText(/after costs/i).length).toBeGreaterThan(0);
  });

  it("calls a trade with no recorded costs 'before costs'", () => {
    seed([trade(1)]);
    render(<JournalHistory />);
    expect(screen.getAllByText(/before costs/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/after costs/i)).toBeNull();
  });

  it("says how many trades in the total have no costs recorded", () => {
    seed([trade(1, { fees: 10 }), trade(2), trade(3)]);
    render(<JournalHistory />);
    expect(screen.getByText(/includes 2 trades without costs recorded/i)).toBeTruthy();
  });
});

describe("reviewing a trade afterwards", () => {
  it("saves a review note and changed behavioural answers, keeping the plan as logged", async () => {
    const user = userEvent.setup();
    seed([trade(1, { stopMovedAgainst: false, tradesToday: 2 })]);
    render(<JournalHistory />);

    await user.click(screen.getByRole("button", { name: /SYM1/ }));
    await user.click(screen.getByRole("button", { name: /review this trade/i }));
    // the plan stays on screen as it was logged
    expect(screen.getAllByText(/Broke the range high on volume/).length).toBeGreaterThan(0);

    await user.type(
      screen.getByLabelText(/review — what you'd do differently/i),
      "Wait for the retest, don't chase.",
    );
    await user.click(screen.getByLabelText(/moved my stop away/i));
    const count = screen.getByLabelText(/which trade of the day/i);
    await user.clear(count);
    await user.type(count, "5");
    await user.click(screen.getByRole("button", { name: /save the review/i }));

    const saved = loadTrades()[0];
    expect(saved.reviewNote).toBe("Wait for the retest, don't chase.");
    expect(saved.stopMovedAgainst).toBe(true);
    expect(saved.tradesToday).toBe(5);
    expect(saved.planNote).toBe("Broke the range high on volume and I took the retest.");
    expect(saved.entry).toBe(100);
  });
});

describe("a failed save is reported", () => {
  it("tells the trader when the browser refuses a correction", async () => {
    const user = userEvent.setup();
    seed([trade(1)]);
    render(<JournalHistory />);
    await user.click(screen.getByRole("button", { name: /SYM1/ }));
    await user.click(screen.getByRole("button", { name: /fix the numbers/i }));
    const spy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    await user.click(screen.getByRole("button", { name: /save the corrections/i }));
    spy.mockRestore();
    expect(within(screen.getByRole("alert")).getByText(/could not save/i)).toBeTruthy();
  });
});

describe("R is measured after costs", () => {
  /*
   * The bug: R ignored fees. Out a cent above entry on 100 shares with $2 of
   * costs is a $1 loss, but the journal showed +0.01R and added it up as one.
   */
  const scratch = (i: number) =>
    trade(i, { exit: 100.01, size: 100, fees: 2, exitReason: "manual" });

  it("shows a trade that lost money after costs as a negative R", () => {
    seed([scratch(1)]);
    render(<JournalHistory />);
    const row = screen.getByRole("button", { name: /SYM1/ });
    expect(row.textContent).toMatch(/−0\.01R/);
    expect(row.textContent).not.toMatch(/\+0\.01R/);
    expect(row.textContent).toMatch(/after costs/i);
  });

  it("adds up the net R: average result, drawdown and win rate all see the loss", () => {
    seed(Array.from({ length: MIN_TRADES_FOR_STATS }, (_, i) => scratch(i + 1)));
    render(<JournalHistory />);
    const tile = (label: RegExp) => screen.getByText(label).parentElement!.textContent ?? "";
    expect(tile(/average result/i)).toMatch(/−0\.01R/);
    expect(tile(/worst drawdown/i)).toMatch(/0\.20R/);
    expect(tile(/win rate/i)).toMatch(/0%/);
    expect(screen.getByText(/average result/i).textContent).toMatch(/after costs/i);
  });

  it("labels R as before costs when no costs were recorded", () => {
    seed(Array.from({ length: MIN_TRADES_FOR_STATS }, (_, i) => trade(i + 1)));
    render(<JournalHistory />);
    expect(screen.getByText(/average result/i).textContent).toMatch(/before costs/i);
    expect(screen.getByText(/running total, in r/i).textContent).toMatch(/before costs/i);
  });
});

describe("fixing the numbers includes the fees", () => {
  it("can add, correct and clear the recorded fees", async () => {
    const user = userEvent.setup();
    seed([trade(1, { fees: 2 })]);
    render(<JournalHistory />);
    await user.click(screen.getByRole("button", { name: /SYM1/ }));
    await user.click(screen.getByRole("button", { name: /fix the numbers/i }));
    const fees = screen.getByLabelText(/fees and commissions/i) as HTMLInputElement;
    expect(fees.value).toBe("2");
    await user.clear(fees);
    await user.type(fees, "3.5");
    await user.click(screen.getByRole("button", { name: /save the corrections/i }));
    expect(loadTrades()[0].fees).toBe(3.5);

    await user.click(screen.getByRole("button", { name: /fix the numbers/i }));
    await user.clear(screen.getByLabelText(/fees and commissions/i));
    await user.click(screen.getByRole("button", { name: /save the corrections/i }));
    expect(loadTrades()[0].fees).toBeUndefined();
  });

  it("will not save negative fees or a stop below zero, and says why at the field", async () => {
    const user = userEvent.setup();
    seed([trade(1)]);
    render(<JournalHistory />);
    await user.click(screen.getByRole("button", { name: /SYM1/ }));
    await user.click(screen.getByRole("button", { name: /fix the numbers/i }));
    const save = screen.getByRole("button", { name: /save the corrections/i }) as HTMLButtonElement;

    await user.type(screen.getByLabelText(/fees and commissions/i), "-2");
    expect(save.disabled).toBe(true);
    expect(screen.getByText(/fees can't be negative/i)).toBeTruthy();
    await user.clear(screen.getByLabelText(/fees and commissions/i));

    const stop = screen.getByLabelText(/^stop$/i);
    await user.clear(stop);
    await user.type(stop, "-1");
    expect(save.disabled).toBe(true);
    expect(screen.getByText(/stop price has to be more than zero/i)).toBeTruthy();
  });

  it("the review will not take a trade count below one", async () => {
    const user = userEvent.setup();
    seed([trade(1)]);
    render(<JournalHistory />);
    await user.click(screen.getByRole("button", { name: /SYM1/ }));
    await user.click(screen.getByRole("button", { name: /review this trade/i }));
    const count = screen.getByLabelText(/which trade of the day/i);
    await user.clear(count);
    await user.type(count, "0");
    expect((screen.getByRole("button", { name: /save the review/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/whole number, 1 or more/i)).toBeTruthy();
  });
});

describe("a failed save keeps what was typed", () => {
  /*
   * The bug: when the browser refused the write, the editor closed anyway and
   * the corrections the trader had typed were thrown away.
   */
  it("keeps the number editor open with the typed values", async () => {
    const user = userEvent.setup();
    seed([trade(1)]);
    render(<JournalHistory />);
    await user.click(screen.getByRole("button", { name: /SYM1/ }));
    await user.click(screen.getByRole("button", { name: /fix the numbers/i }));
    const entry = screen.getByLabelText(/got in at/i);
    await user.clear(entry);
    await user.type(entry, "101");
    const spy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    try {
      await user.click(screen.getByRole("button", { name: /save the corrections/i }));
    } finally {
      spy.mockRestore();
    }
    expect(within(screen.getByRole("alert")).getByText(/could not save/i)).toBeTruthy();
    expect((screen.getByLabelText(/got in at/i) as HTMLInputElement).value).toBe("101");
    expect(loadTrades()[0].entry).toBe(100);
    // once storage works again the same click saves it
    await user.click(screen.getByRole("button", { name: /save the corrections/i }));
    expect(loadTrades()[0].entry).toBe(101);
    expect(screen.queryByLabelText(/got in at/i)).toBeNull();
  });

  it("keeps the review editor open with the typed review", async () => {
    const user = userEvent.setup();
    seed([trade(1)]);
    render(<JournalHistory />);
    await user.click(screen.getByRole("button", { name: /SYM1/ }));
    await user.click(screen.getByRole("button", { name: /review this trade/i }));
    await user.type(screen.getByLabelText(/review — what you'd do differently/i), "Chased it.");
    const spy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    try {
      await user.click(screen.getByRole("button", { name: /save the review/i }));
    } finally {
      spy.mockRestore();
    }
    expect(within(screen.getByRole("alert")).getByText(/could not save/i)).toBeTruthy();
    expect(
      (screen.getByLabelText(/review — what you'd do differently/i) as HTMLTextAreaElement).value,
    ).toBe("Chased it.");
  });
});

describe("importing an older CSV keeps what the file has no column for", () => {
  it("says why a new trade with no size was not added, rather than adding a broken one", async () => {
    const user = userEvent.setup();
    seed([trade(1)]);
    render(<JournalHistory />);
    const csv = ["id,Symbol,Entry", "brand-new,XYZ,100"].join("\n");
    await user.upload(
      screen.getByLabelText(/import a csv/i),
      new File([csv], "partial.csv", { type: "text/csv" }),
    );
    expect(await screen.findByText(/1 skipped/i)).toBeTruthy();
    expect(screen.getByText(/brand-new \(XYZ\) was not added: .*shares/i)).toBeTruthy();
    expect(loadTrades().map((t) => t.id)).toEqual(["t1"]);
  });

  /*
   * The bug: the page threw away the columns the file had and merged as if it
   * had every column, so a file with only id, Symbol, Entry and Size erased the
   * stored costs, review note and plan.
   */
  it("leaves costs, review note and plan alone when the file has no column for them", async () => {
    const user = userEvent.setup();
    seed([
      trade(1, {
        fees: 7.5,
        reviewNote: "Took profit too early.",
        planNote: "Broke the range high on volume and I took the retest.",
      }),
    ]);
    render(<JournalHistory />);
    const csv = ["id,Symbol,Entry,Size", "t1,SYM1,100,250"].join("\n");
    await user.upload(
      screen.getByLabelText(/import a csv/i),
      new File([csv], "old.csv", { type: "text/csv" }),
    );
    expect(await screen.findByText(/1 updated/i)).toBeTruthy();
    const saved = loadTrades();
    expect(saved).toHaveLength(1);
    expect(saved[0].fees).toBe(7.5);
    expect(saved[0].reviewNote).toBe("Took profit too early.");
    expect(saved[0].planNote).toBe("Broke the range high on volume and I took the retest.");
  });
});

describe("a deletion the browser refuses keeps the screenshot", () => {
  /*
   * The bug: the picture was deleted before the journal write. When the write
   * failed the trade stayed, but its screenshot was already gone for good.
   */
  it("does not delete the picture when the trade could not be deleted", async () => {
    const user = userEvent.setup();
    vi.mocked(deleteShot).mockClear();
    seed([trade(1, { screenshotId: "shot-1" })]);
    render(<JournalHistory />);
    await user.click(screen.getByRole("button", { name: /SYM1/ }));
    await user.click(screen.getByRole("button", { name: /delete this trade/i }));
    const spy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    try {
      await user.click(screen.getByRole("button", { name: /yes, delete/i }));
    } finally {
      spy.mockRestore();
    }
    expect(within(screen.getByRole("alert")).getByText(/could not save/i)).toBeTruthy();
    expect(loadTrades()).toHaveLength(1);
    expect(deleteShot).not.toHaveBeenCalled();
  });

  it("deletes the picture once the trade is gone", async () => {
    const user = userEvent.setup();
    vi.mocked(deleteShot).mockClear();
    seed([trade(1, { screenshotId: "shot-1" })]);
    render(<JournalHistory />);
    await user.click(screen.getByRole("button", { name: /SYM1/ }));
    await user.click(screen.getByRole("button", { name: /delete this trade/i }));
    await user.click(screen.getByRole("button", { name: /yes, delete/i }));
    expect(loadTrades()).toHaveLength(0);
    expect(deleteShot).toHaveBeenCalledWith("shot-1");
  });
});

describe("a stored trade with impossible numbers", () => {
  // stored before the form refused these: a long with a stop below zero
  const bad = () =>
    trade(1, { entry: 1, stop: -1, target: 5, size: 100, exit: null, exitReason: "open" });

  it("renders, graded F, when a stored trade has no size at all", async () => {
    seed([{ ...trade(1), size: null } as unknown as ReturnType<typeof trade>]);
    render(<JournalHistory />);
    expect(screen.getAllByLabelText("Grade F").length).toBeGreaterThan(0);
    expect(screen.getByRole("note", { name: /numbers on this trade/i }).textContent).toMatch(/shares/i);
  });

  it("is graded F, not A", () => {
    seed([bad()]);
    render(<JournalHistory />);
    expect(screen.getAllByLabelText("Grade F").length).toBeGreaterThan(0);
    expect(screen.queryAllByLabelText("Grade A")).toHaveLength(0);
  });

  it("asks the trader to fix the numbers, says which, and the prompt opens the editor", async () => {
    const user = userEvent.setup();
    seed([bad()]);
    render(<JournalHistory />);
    const prompt = screen.getByRole("note", { name: /numbers on this trade/i });
    expect(prompt.textContent).toMatch(/a stop price has to be more than zero/i);
    await user.click(within(prompt).getByRole("button", { name: /fix the numbers/i }));
    expect(screen.getByLabelText(/got in at/i)).toBeTruthy();
  });

  it("is not shown for a trade whose numbers are fine", () => {
    seed([trade(1)]);
    render(<JournalHistory />);
    expect(screen.queryByRole("note", { name: /numbers on this trade/i })).toBeNull();
  });
});
