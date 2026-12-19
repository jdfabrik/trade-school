/**
 * The daily cap's counter.
 *
 * Runs inside one Durable Object instance. The read and the write below are
 * synchronous SQLite calls with no `await` between them, so no other request can
 * run in between: at 299 of 300, five requests at once let exactly one through.
 * (A KV counter could not promise that; it is eventually consistent.)
 */
export interface Sql {
  exec(query: string, ...bindings: (string | number)[]): { toArray(): Record<string, unknown>[] };
}

export function ensureTable(sql: Sql): void {
  sql.exec("CREATE TABLE IF NOT EXISTS reads (day TEXT PRIMARY KEY, n INTEGER NOT NULL)");
}

/** Reserve one read for `day`. False once `limit` reads have been reserved that day. */
export function reserveRead(sql: Sql, day: string, limit: number): boolean {
  ensureTable(sql);
  const row = sql.exec("SELECT n FROM reads WHERE day = ?", day).toArray()[0];
  const used = row ? Number(row.n) : 0;
  if (used >= limit) return false;
  sql.exec(
    "INSERT INTO reads (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1",
    day,
  );
  // Keep a week, so a request that arrives late for yesterday still finds
  // yesterday's count instead of a fresh allowance.
  sql.exec("DELETE FROM reads WHERE day < date(?, '-7 days')", day);
  return true;
}
