/**
 * The trade journal, kept in this browser.
 *
 * Every read and write is wrapped, because localStorage throws in private
 * windows and where site data is blocked. Someone with storage disabled can
 * still log a trade and read the grade — they just will not get a history.
 */
import { numberProblems, tradeNumberProblems, type NumberField, type Trade } from "./trade";

const KEY = "ts:journal:v1";

export function loadTrades(): Trade[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Trade[]) : [];
  } catch {
    return [];
  }
}

/**
 * Thrown when the browser refuses to store the journal (full, private window,
 * site data blocked). Callers must show `message` instead of a "Saved" notice.
 */
export class StorageBlockedError extends Error {
  constructor() {
    super(
      "Could not save — this browser is blocking storage (it may be full, or you may be in a private window). Nothing was stored. Export your journal or free up space, then try again.",
    );
    this.name = "StorageBlockedError";
  }
}

function persist(trades: Trade[]): void {
  // No browser at all (server render, tests in Node): nothing to save to, and
  // nobody is being told it was saved.
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(trades));
  } catch {
    throw new StorageBlockedError();
  }
}

/** Newest first, which is how the journal reads. */
export function sortTrades(trades: Trade[]): Trade[] {
  return [...trades].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export function addTrade(trade: Trade): Trade[] {
  const next = sortTrades([trade, ...loadTrades().filter((t) => t.id !== trade.id)]);
  persist(next);
  return next;
}

export function updateTrade(trade: Trade): Trade[] {
  const next = sortTrades(loadTrades().map((t) => (t.id === trade.id ? trade : t)));
  persist(next);
  return next;
}

export function deleteTrade(id: string): Trade[] {
  const next = loadTrades().filter((t) => t.id !== id);
  persist(next);
  return next;
}

export function clearJournal(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function newTradeId(): string {
  return `trade-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/** A blank trade, dated today, for the form to start from. */
export function blankTrade(): Trade {
  return {
    id: newTradeId(),
    date: new Date().toISOString().slice(0, 10),
    symbol: "",
    direction: "long",
    accountSize: 25_000,
    entry: 0,
    stop: null,
    target: null,
    size: 0,
    exit: null,
    exitReason: "open",
    setup: "",
    planNote: "",
    stopMovedAgainst: false,
    tradesToday: 1,
    minutesSincePriorLoss: null,
    stopPlannedBeforeEntry: true,
  };
}

/**
 * Everything needed to export a journal as a spreadsheet-friendly file.
 *
 * The column headings are the words the site uses on screen, not the field
 * names underneath, because the person opening this file is a trader reading
 * their own journal in a spreadsheet.
 */
const CSV_COLUMNS: { key: keyof Trade; heading: string }[] = [
  // The id travels with the row so that re-importing a file updates the trades
  // it already knows about instead of duplicating every one of them.
  { key: "id", heading: "id" },
  { key: "date", heading: "Date" },
  { key: "symbol", heading: "Symbol" },
  { key: "direction", heading: "Direction" },
  { key: "accountSize", heading: "Account size" },
  { key: "entry", heading: "Entry" },
  { key: "stop", heading: "Stop" },
  { key: "target", heading: "Target" },
  { key: "size", heading: "Size" },
  { key: "exit", heading: "Exit" },
  { key: "exitReason", heading: "How it ended" },
  { key: "setup", heading: "Setup" },
  { key: "planNote", heading: "Why you took it" },
  { key: "stopMovedAgainst", heading: "Stop moved against you" },
  { key: "tradesToday", heading: "Trades that day" },
  { key: "minutesSincePriorLoss", heading: "Minutes since the last loss" },
  { key: "stopPlannedBeforeEntry", heading: "Stop planned before entry" },
  { key: "fees", heading: "Costs" },
  { key: "reviewNote", heading: "Review note" },
];

export function toCsv(trades: Trade[]): string {
  const escape = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = trades.map((t) =>
    CSV_COLUMNS.map((c) => escape(t[c.key])).join(","),
  );
  return [CSV_COLUMNS.map((c) => escape(c.heading)).join(","), ...rows].join("\n");
}

/* --------------------------------- import --------------------------------- */

const DIRECTIONS = new Set(["long", "short"]);
const EXIT_REASONS = new Set(["target", "stop", "manual", "open"]);

/**
 * Split one CSV line into fields, honouring the quoting `toCsv` writes: a field
 * may contain commas, newlines and doubled quotes.
 */
function splitRow(text: string, start: number): { fields: string[]; next: number } {
  const fields: string[] = [];
  let field = "";
  let i = start;
  let quoted = false;

  while (i < text.length) {
    const ch = text[i];

    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      quoted = true;
      i += 1;
      continue;
    }
    if (ch === ",") {
      fields.push(field);
      field = "";
      i += 1;
      continue;
    }
    if (ch === "\n") {
      i += 1;
      break;
    }
    if (ch === "\r") {
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }

  fields.push(field);
  return { fields, next: i };
}

function parseRows(text: string): string[][] {
  const rows: string[][] = [];
  let i = 0;
  while (i < text.length) {
    const { fields, next } = splitRow(text, i);
    // a single empty field is a blank line, not a row
    if (!(fields.length === 1 && fields[0].trim() === "")) rows.push(fields);
    if (next === i) break;
    i = next;
  }
  return rows;
}

function optionalNumber(raw: string): number | null | undefined {
  const value = raw.trim();
  if (value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export interface ImportResult {
  trades: Trade[];
  /** One plain-English line per row that could not be used. */
  errors: string[];
  /**
   * The journal columns the file actually had. Pass to `mergeTrades`: a column
   * the file has is authoritative (a blank cell clears the stored value); one
   * it lacks, as in an older export, leaves the stored value alone.
   */
  columns: (keyof Trade)[];
}

/**
 * Read a journal back from a CSV this site exported.
 *
 * Treats the file as untrusted: a row that cannot be understood is reported and
 * skipped rather than imported as something half-formed, and the good rows still
 * come through. Screenshot references are not in the file (the images live in
 * this browser's storage); `mergeTrades` keeps the existing link when it replaces
 * a trade this browser already has.
 */
export function fromCsv(text: string): ImportResult {
  const errors: string[] = [];
  const rows = parseRows(text ?? "");

  if (rows.length === 0) {
    return { trades: [], errors: ["That file is empty."], columns: [] };
  }

  const header = rows[0].map((h) => h.trim());

  // Accept either the friendly headings this site writes ("Account size") or the
  // plain field names, so a file someone has tidied up in a spreadsheet still
  // imports.
  const byHeading = new Map(
    CSV_COLUMNS.map((c) => [c.heading.toLowerCase(), c.key as string]),
  );
  const index = new Map<string, number>();
  header.forEach((h, i) => {
    const key = byHeading.get(h.toLowerCase()) ?? h;
    if (!index.has(key)) index.set(key, i);
  });

  if (!index.has("symbol") || !index.has("entry")) {
    return {
      trades: [],
      errors: [
        "This does not look like a trade journal file. It needs at least a symbol and an entry column — export one from this page to see the format.",
      ],
      columns: [],
    };
  }
  const columns = CSV_COLUMNS.map((c) => c.key).filter((k) => index.has(k));
  const headingOf = (k: keyof Trade) => CSV_COLUMNS.find((c) => c.key === k)?.heading ?? k;

  const cell = (row: string[], name: string) => (row[index.get(name) ?? -1] ?? "").trim();
  // free text keeps its own spacing and line breaks
  const raw = (row: string[], name: string) => row[index.get(name) ?? -1] ?? "";
  const trades: Trade[] = [];

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const line = r + 1;
    const base = blankTrade();

    const entry = Number(cell(row, "entry"));
    if (!Number.isFinite(entry)) {
      errors.push(`Row ${line}: the entry price "${cell(row, "entry")}" is not a number.`);
      continue;
    }

    const size = cell(row, "size") === "" ? base.size : Number(cell(row, "size"));
    if (!Number.isFinite(size)) {
      errors.push(`Row ${line}: the size "${cell(row, "size")}" is not a number.`);
      continue;
    }

    const stop = optionalNumber(cell(row, "stop"));
    const target = optionalNumber(cell(row, "target"));
    const exit = optionalNumber(cell(row, "exit"));
    if (stop === undefined || target === undefined || exit === undefined) {
      errors.push(`Row ${line}: a stop, target or exit price is not a number.`);
      continue;
    }

    const accountRaw = cell(row, "accountSize");
    const account = accountRaw === "" ? base.accountSize : Number(accountRaw);
    if (!Number.isFinite(account)) {
      errors.push(`Row ${line}: the account size "${accountRaw}" is not a number.`);
      continue;
    }

    const direction = cell(row, "direction").toLowerCase();
    const exitReason = cell(row, "exitReason").toLowerCase();
    const fees = optionalNumber(cell(row, "fees"));
    if (fees === undefined) {
      errors.push(`Row ${line}: the costs "${cell(row, "fees")}" are not a number.`);
      continue;
    }
    const minutes = optionalNumber(cell(row, "minutesSincePriorLoss"));
    if (minutes === undefined) {
      errors.push(
        `Row ${line}: the minutes since the last loss "${cell(row, "minutesSincePriorLoss")}" are not a number.`,
      );
      continue;
    }
    // A file without the column says nothing about it; a file with it must
    // give a real count — a blank or "−3" is not one.
    const tradesToday = index.has("tradesToday")
      ? cell(row, "tradesToday") === ""
        ? NaN
        : Number(cell(row, "tradesToday"))
      : base.tradesToday;

    // Numbers that parse but cannot be real: a stop at −1, a size of 0, costs
    // of −1000 (which would add $1,000 of made-up profit). The row is refused
    // with the reason rather than imported and graded.
    // Only what the file gave: a column it does not have says nothing, and an
    // update of a stored trade keeps that field (mergeTrades). A new trade
    // missing something it needs is refused there instead.
    const given = {
      entry, stop, target, exit, size, accountSize: account, fees, tradesToday,
      minutesSincePriorLoss: minutes,
    };
    const problems = numberProblems(
      Object.fromEntries(
        Object.entries(given).filter(([k]) => k === "entry" || index.has(k)),
      ) as typeof given,
    );
    const bad = Object.keys(problems) as NumberField[];
    if (bad.length > 0) {
      const key = bad[0];
      const shown = key === "accountSize" && accountRaw === "" ? "" : cell(row, key);
      errors.push(`Row ${line}, ${headingOf(key)}${shown === "" ? "" : ` "${shown}"`}: ${problems[key]}`);
      continue;
    }

    trades.push({
      ...base,
      id: cell(row, "id") || newTradeId(),
      date: cell(row, "date") || base.date,
      symbol: cell(row, "symbol"),
      direction: DIRECTIONS.has(direction) ? (direction as Trade["direction"]) : "long",
      accountSize: account,
      entry,
      stop,
      target,
      size,
      exit,
      exitReason: EXIT_REASONS.has(exitReason)
        ? (exitReason as Trade["exitReason"])
        : exit === null
          ? "open"
          : "manual",
      setup: cell(row, "setup"),
      planNote: raw(row, "planNote"),
      stopMovedAgainst: cell(row, "stopMovedAgainst").toLowerCase() === "true",
      // absent means "not asked", which must not read as an admission
      stopPlannedBeforeEntry:
        cell(row, "stopPlannedBeforeEntry").trim() === ""
          ? undefined
          : cell(row, "stopPlannedBeforeEntry").toLowerCase() === "true",
      tradesToday,
      minutesSincePriorLoss: minutes,
      ...(fees !== null ? { fees } : {}),
      ...(raw(row, "reviewNote").trim() !== "" ? { reviewNote: raw(row, "reviewNote") } : {}),
    });
  }

  if (trades.length === 0 && errors.length === 0) {
    errors.push("That file has a header but no trades in it.");
  }

  return { trades, errors, columns };
}

/**
 * Merge imported trades into the journal, replacing any with the same id and
 * keeping the rest. Returns the new journal and how it changed.
 *
 * `columns` says which fields the file actually had (`fromCsv` reports them).
 * For a trade this browser already holds, each of those fields is taken from
 * the file — a blank cell clears it, so a cost or review can be removed by
 * blanking it — and every other field is kept as stored: the screenshot link,
 * which no CSV carries, and anything an older export had no column for. It
 * used to keep any old value the file left blank, so nothing could be cleared.
 *
 * `columns` is required. It once defaulted to every column, and the import
 * page called this without it, so an older file with only a few columns
 * erased the costs, review notes and plans it had no column for.
 */
export function mergeTrades(
  incoming: Trade[],
  columns: readonly (keyof Trade)[],
): {
  trades: Trade[];
  added: number;
  replaced: number;
  /** New trades left out, each with the reason. */
  refused: string[];
} {
  const existing = loadTrades();
  const byId = new Map(existing.map((t) => [t.id, t]));
  let added = 0;
  let replaced = 0;
  const refused: string[] = [];

  for (const t of incoming) {
    const kept = byId.get(t.id);
    if (!kept) {
      // A new trade has nothing stored to fill a missing column from.
      const problems = tradeNumberProblems(t);
      const first = Object.values(problems)[0];
      if (first) {
        refused.push(`Trade ${t.id} (${t.symbol || "no symbol"}) was not added: ${first}`);
        continue;
      }
      added += 1;
      byId.set(
        t.id,
        Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)) as Trade,
      );
      continue;
    }
    replaced += 1;
    const next: Record<string, unknown> = { ...kept };
    for (const key of columns) {
      if (key === "id") continue;
      if (t[key] === undefined) delete next[key];
      else next[key] = t[key];
    }
    byId.set(t.id, next as unknown as Trade);
  }

  const next = sortTrades([...byId.values()]);
  persist(next);
  return { trades: next, added, replaced, refused };
}
