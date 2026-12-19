/**
 * Journal storage. These run in Node with no localStorage, which is exactly the
 * situation of a trader in a private window with site data blocked — so the
 * first thing worth proving is that nothing throws.
 */
import { describe, it, expect, vi, afterEach } from "vitest";

import {
  blankTrade,
  newTradeId,
  sortTrades,
  toCsv,
  loadTrades,
  addTrade,
  deleteTrade,
  fromCsv,
  mergeTrades,
  updateTrade,
} from "./journal";
import type { Trade } from "./trade";

function trade(overrides: Partial<Trade> = {}): Trade {
  return { ...blankTrade(), symbol: "ABC", entry: 10, size: 100, ...overrides };
}

describe("storage degrades quietly when the browser will not cooperate", () => {
  it("reading with no storage available returns an empty journal", () => {
    expect(loadTrades()).toEqual([]);
  });

  it("writing with no storage available does not throw", () => {
    expect(() => addTrade(trade())).not.toThrow();
    expect(() => deleteTrade("nope")).not.toThrow();
  });
});

describe("trade identity", () => {
  it("ids are unique across rapid creation", () => {
    const ids = new Set(Array.from({ length: 200 }, () => newTradeId()));
    expect(ids.size).toBe(200);
  });

  it("a blank trade is safe to grade immediately", () => {
    const t = blankTrade();
    expect(t.stop).toBeNull();
    expect(t.exit).toBeNull();
    expect(t.exitReason).toBe("open");
    expect(t.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("sorting", () => {
  it("puts the newest trade first", () => {
    const sorted = sortTrades([
      trade({ date: "2026-01-02", symbol: "MID" }),
      trade({ date: "2026-01-03", symbol: "NEW" }),
      trade({ date: "2026-01-01", symbol: "OLD" }),
    ]);
    expect(sorted.map((t) => t.symbol)).toEqual(["NEW", "MID", "OLD"]);
  });

  it("does not mutate the array it was given", () => {
    const input = [trade({ date: "2026-01-01" }), trade({ date: "2026-01-09" })];
    const copy = [...input];
    sortTrades(input);
    expect(input).toEqual(copy);
  });
});

describe("csv export", () => {
  it("writes a header plus one row per trade", () => {
    const csv = toCsv([trade({ symbol: "AAA" }), trade({ symbol: "BBB" })]);
    const lines = csv.split("\n");
    // id leads the row so that re-importing a file updates the trades it
    // already knows about instead of duplicating every one of them
    expect(lines[0].startsWith("id,Date,Symbol,Direction")).toBe(true);
    // the headings a trader reads, never the field names underneath
    expect(csv).not.toMatch(/planNote|stopMovedAgainst|minutesSincePriorLoss/);
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("AAA");
  });

  it("quotes a note containing commas, quotes or newlines", () => {
    const csv = toCsv([
      trade({ planNote: 'broke out, then retested "the" high\nheld above' }),
    ]);
    // the quoted field survives as one field, with doubled inner quotes
    expect(csv).toContain('"broke out, then retested ""the"" high');
  });

  it("writes an empty cell for a missing stop rather than the word null", () => {
    const csv = toCsv([trade({ stop: null, target: null })]);
    expect(csv).not.toContain("null");
  });

  it("handles an empty journal", () => {
    const csv = toCsv([]);
    expect(csv.split("\n")).toHaveLength(1);
  });
});


function fakeStorage(opts: { failWrites?: boolean } = {}) {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (opts.failWrites) throw new DOMException("full", "QuotaExceededError");
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
  };
  vi.stubGlobal("window", { localStorage: storage });
  return storage;
}

afterEach(() => vi.unstubAllGlobals());

describe("a save that did not happen must not look like one", () => {
  it("addTrade throws a plain-English error when the browser refuses the write", () => {
    fakeStorage({ failWrites: true });
    expect(() => addTrade(trade())).toThrow(/could not save/i);
  });

  it("updateTrade and deleteTrade also say so instead of pretending", () => {
    fakeStorage({ failWrites: true });
    expect(() => updateTrade(trade())).toThrow(/could not save/i);
    expect(() => deleteTrade("x")).toThrow(/could not save/i);
  });

  it("still returns the new list when the write works", () => {
    fakeStorage();
    const next = addTrade(trade({ symbol: "OK" }));
    expect(next.map((t) => t.symbol)).toEqual(["OK"]);
    expect(loadTrades()).toHaveLength(1);
  });
});

describe("csv round trip", () => {
  it("keeps the screenshot link when a re-import replaces the same trade", () => {
    fakeStorage();
    const t = trade({ id: "a1", screenshotId: "shot-a" });
    addTrade(t);
    const { trades, columns } = fromCsv(toCsv(loadTrades()));
    const merged = mergeTrades(trades, columns);
    expect(merged.replaced).toBe(1);
    expect(merged.trades.find((x) => x.id === "a1")?.screenshotId).toBe("shot-a");
  });

  it("carries costs and the review note both ways, even with commas, quotes and newlines", () => {
    const note = 'Sold early, "scared" of the dip\nnext time wait for the retest';
    const csv = toCsv([trade({ id: "n1", fees: 4.5, reviewNote: note })]);
    const { trades, errors } = fromCsv(csv);
    expect(errors).toEqual([]);
    expect(trades[0].fees).toBe(4.5);
    expect(trades[0].reviewNote).toBe(note);
  });

  it("leaves fees unset (not zero) when the file has no cost for a trade", () => {
    const { trades } = fromCsv(toCsv([trade({ id: "n2" })]));
    expect(trades[0].fees).toBeUndefined();
  });
});

describe("a re-import replaces what the file says, and keeps what it does not", () => {
  /*
   * The bug: importing a row with blank Costs and Review note over a trade that
   * had them left the old values in place, so a trader could not clear them.
   * Rule: a column present in the file is authoritative (blank clears it); a
   * column absent from the file leaves the stored value alone.
   */
  it("a blank cell in a present column clears the stored value", () => {
    fakeStorage();
    addTrade(trade({ id: "r1", fees: 2, reviewNote: "old", screenshotId: "shot-r1" }));
    const csv = toCsv([trade({ id: "r1" })]); // Costs and Review note columns, both blank
    const { trades, errors } = fromCsv(csv);
    expect(errors).toEqual([]);
    const merged = mergeTrades(trades, fromCsv(csv).columns);
    const t = merged.trades.find((x) => x.id === "r1")!;
    expect(t.fees).toBeUndefined();
    expect(t.reviewNote).toBeUndefined();
    // never in a CSV, so always kept
    expect(t.screenshotId).toBe("shot-r1");
  });

  it("a column missing from an older file leaves the stored value alone", () => {
    fakeStorage();
    addTrade(trade({ id: "r2", fees: 2, reviewNote: "old", planNote: "My plan in full." }));
    const csv = ["id,Symbol,Entry,Size", "r2,ABC,10,100"].join("\n");
    const result = fromCsv(csv);
    expect(result.errors).toEqual([]);
    const t = mergeTrades(result.trades, result.columns).trades.find((x) => x.id === "r2")!;
    expect(t.fees).toBe(2);
    expect(t.reviewNote).toBe("old");
    expect(t.planNote).toBe("My plan in full.");
  });
});

describe("Astra round 6: a CSV that leaves a column out", () => {
  it("can update one field of a stored trade without the file having a Size column", () => {
    fakeStorage();
    addTrade(trade({ id: "t", entry: 100, stop: 99, size: 50 }));
    const result = fromCsv("id,Symbol,Entry\nt,ABC,102");
    expect(result.errors).toEqual([]);
    const { trades } = mergeTrades(result.trades, result.columns);
    expect(trades[0]).toMatchObject({ id: "t", entry: 102, size: 50, stop: 99 });
  });

  it("still refuses a row whose Size column is there but wrong", () => {
    const result = fromCsv("id,Symbol,Entry,Size\nt,ABC,102,0");
    expect(result.trades).toEqual([]);
    expect(result.errors[0]).toMatch(/shares/i);
  });

  it("does not add a brand-new trade that the file gave no size for", () => {
    fakeStorage();
    const result = fromCsv("id,Symbol,Entry\nnew-one,ABC,102");
    const merged = mergeTrades(result.trades, result.columns);
    expect(merged.trades).toEqual([]);
    expect(merged.added).toBe(0);
    expect(merged.refused[0]).toMatch(/new-one.*shares/i);
  });
});
