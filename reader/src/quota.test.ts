/**
 * The daily cap's counter, run against real SQLite (node:sqlite) through the
 * same synchronous exec shape a Durable Object's storage.sql provides.
 */
import { describe, it, expect } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { reserveRead, type Sql } from "./quota";

function sqlite(): Sql {
  const db = new DatabaseSync(":memory:");
  return {
    exec: (query: string, ...bindings: (string | number)[]) => {
      const stmt = db.prepare(query);
      if (/^\s*select/i.test(query)) {
        const rows = stmt.all(...bindings) as Record<string, unknown>[];
        return { toArray: () => rows };
      }
      stmt.run(...bindings);
      return { toArray: () => [] };
    },
  };
}

describe("the daily read counter", () => {
  it("allows exactly the limit, then refuses", () => {
    const sql = sqlite();
    const results = Array.from({ length: 7 }, () => reserveRead(sql, "2026-12-19", 5));
    expect(results).toEqual([true, true, true, true, true, false, false]);
  });

  it("at 299 of 300, five requests at once let exactly one through", async () => {
    const sql = sqlite();
    for (let i = 0; i < 299; i++) reserveRead(sql, "2026-12-19", 300);
    const settled = await Promise.all(
      Array.from({ length: 5 }, () => Promise.resolve().then(() => reserveRead(sql, "2026-12-19", 300))),
    );
    expect(settled.filter(Boolean)).toHaveLength(1);
  });

  it("starts each UTC day afresh", () => {
    const sql = sqlite();
    expect(reserveRead(sql, "2026-12-19", 1)).toBe(true);
    expect(reserveRead(sql, "2026-12-19", 1)).toBe(false);
    expect(reserveRead(sql, "2026-12-20", 1)).toBe(true);
  });
});

describe("the counter across midnight", () => {
  it("a late request for yesterday cannot reopen yesterday's spent allowance", () => {
    const sql = sqlite();
    expect(reserveRead(sql, "2026-12-19", 1)).toBe(true);
    expect(reserveRead(sql, "2026-12-20", 1)).toBe(true);
    expect(reserveRead(sql, "2026-12-19", 1)).toBe(false);
  });
});
