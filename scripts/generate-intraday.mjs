/**
 * Generates the deterministic synthetic 5-minute sessions the replay drill's
 * day-trading mode runs on.
 *
 * WHY SYNTHETIC: the same reason as scripts/generate-series.mjs — no free,
 * redistributable intraday data, and practice charts that are the same every
 * visit. They are LABELLED AS MADE UP wherever they are shown.
 *
 * WHAT A SESSION LOOKS LIKE: 78 five-minute candles, 09:30 to 16:00, the way a
 * US stock trades. To read like a real session rather than a random walk:
 *
 *  - Volatility is U-shaped: the opening half hour is the wildest, midday is
 *    quiet, and it picks up again into the close.
 *  - Each session opens with a small gap from the previous close.
 *  - Each session is one of a few day types a day trader learns to recognise:
 *    a trend day (up or down) that moves in waves with pullbacks, a choppy
 *    day that goes nowhere, and a reversal day that runs one way in the
 *    morning and the other way after.
 *  - Prices are in cents, as real prints are.
 *
 * Every number comes from a seeded PRNG, so the output never changes and the
 * tests that pin it stay valid. `--stdout` prints the JSON instead of writing
 * it, which is how a test checks the committed file is this script's output.
 *
 *   node scripts/generate-intraday.mjs
 */
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const OUT = resolve(import.meta.dirname, "../src/data/intraday.json");

/** mulberry32 — small, fast, and identical on every machine. */
function rng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(next) {
  let u = 0;
  let v = 0;
  while (u === 0) u = next();
  while (v === 0) v = next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const BARS_PER_SESSION = 78;
const TICKS = 8; // price steps inside one candle, for a believable high and low

const cents = (n) => Math.round(n * 100) / 100;

/** "09:30" … "15:55": the start of each 5-minute candle. */
const TIMES = Array.from({ length: BARS_PER_SESSION }, (_, i) => {
  const m = 9 * 60 + 30 + 5 * i;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});

/** Weekdays from a start date, for labelling sessions. */
function weekdays(count, startISO) {
  const out = [];
  const d = new Date(startISO + "T00:00:00Z");
  while (out.length < count) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

const DAY_TYPES = [
  { id: "trend-up", label: "Trend day, up", weight: 0.26 },
  { id: "trend-down", label: "Trend day, down", weight: 0.22 },
  { id: "chop", label: "Choppy day", weight: 0.24 },
  { id: "reversal-up", label: "Reversal day: down in the morning, up after", weight: 0.14 },
  { id: "reversal-down", label: "Reversal day: up in the morning, down after", weight: 0.14 },
];

function pickType(next) {
  let x = next();
  for (const t of DAY_TYPES) {
    if ((x -= t.weight) < 0) return t;
  }
  return DAY_TYPES[DAY_TYPES.length - 1];
}

/** How wild each candle of the day is, relative to midday: the intraday U. */
const volShape = (t) => 1 + 1.6 * Math.exp(-t / 5) + 0.45 * Math.exp(-(BARS_PER_SESSION - 1 - t) / 7);

/**
 * One session. `sigma` is a quiet midday candle's move, in log terms.
 * Returns candles in cents and the session's closing price.
 */
function session(next, prevClose, sigma, type) {
  const bars = [];
  // A small overnight gap; trend and reversal days gap a little more.
  const gapSigma = type.id === "chop" ? 0.003 : 0.006;
  let x = Math.log(prevClose) + gapSigma * gaussian(next);
  const anchor = x;

  // Trend strength and wave shape for the day, so no two trend days match.
  const strength = 0.22 + 0.16 * next(); // drift per candle, in sigmas
  const period = 16 + Math.floor(next() * 12); // candles per wave
  const phase = next() * 2 * Math.PI;
  const turn = 22 + Math.floor(next() * 18); // reversal candle

  let open = cents(Math.exp(x));
  for (let t = 0; t < BARS_PER_SESSION; t++) {
    const s = sigma * volShape(t);
    // A trend moves in waves: strong pushes, then pullbacks against it.
    const wave = 1 + 1.35 * Math.sin((2 * Math.PI * t) / period + phase);
    let drift = 0;
    let pull = 0;
    switch (type.id) {
      case "trend-up":
        drift = strength * sigma * wave;
        break;
      case "trend-down":
        drift = -strength * sigma * wave;
        break;
      case "chop":
        pull = 0.12;
        break;
      case "reversal-up":
        drift = (t < turn ? -1 : 1.15) * strength * sigma * wave;
        break;
      case "reversal-down":
        drift = (t < turn ? 1 : -1.15) * strength * sigma * wave;
        break;
    }

    let hi = open;
    let lo = open;
    let p = x;
    for (let k = 0; k < TICKS; k++) {
      p += drift / TICKS + (pull * (anchor - p)) / TICKS + (s / Math.sqrt(TICKS)) * gaussian(next);
      const price = Math.exp(p);
      hi = Math.max(hi, price);
      lo = Math.min(lo, price);
    }
    x = p;
    const close = cents(Math.exp(x));
    // A wick pokes a little past the last tick most of the time.
    const high = cents(Math.max(hi, open, close) + Math.exp(x) * s * 0.25 * Math.abs(gaussian(next)));
    const low = cents(Math.min(lo, open, close) - Math.exp(x) * s * 0.25 * Math.abs(gaussian(next)));
    bars.push({ o: open, h: Math.max(high, open, close), l: Math.min(low, open, close), c: close });
    open = close; // inside a session, each candle opens where the last one closed
  }
  return { bars, close: Math.exp(x) };
}

/*
 * Six practice markets at different price levels and temperaments, each with
 * consecutive sessions. A 5-minute candle moves around a tenth to a quarter of
 * a percent, as it does in an ordinary listed stock, so a trend day travels a
 * few percent and a choppy day about one.
 *
 * A market's first session is warm-up only: it gives the 20-candle average
 * something to start from on the next morning, as a real chart would have
 * yesterday's candles.
 */
const MARKETS = [
  { id: "m1", start: 24.6, sigma: 0.0014, seed: 5101 },
  { id: "m2", start: 48.3, sigma: 0.0011, seed: 5202 },
  { id: "m3", start: 87.9, sigma: 0.0009, seed: 5303 },
  { id: "m4", start: 142.5, sigma: 0.0008, seed: 5404 },
  { id: "m5", start: 63.1, sigma: 0.0012, seed: 5505 },
  { id: "m6", start: 211.4, sigma: 0.0008, seed: 5606 },
];
const SESSIONS = 11; // per market, the first of them warm-up
const DAYS = weekdays(SESSIONS, "2025-03-03");

const markets = MARKETS.map((m) => {
  const next = rng(m.seed);
  let price = m.start;
  const sessions = [];
  for (let d = 0; d < SESSIONS; d++) {
    const type = d === 0 ? DAY_TYPES[2] : pickType(next);
    const { bars, close } = session(next, price, m.sigma, type);
    sessions.push({
      id: `${m.id}-${DAYS[d]}`,
      date: DAYS[d],
      type: type.id,
      label: type.label,
      warmUp: d === 0,
      // [open, high, low, close], to keep the file small enough to ship to a browser
      bars: bars.map((b) => [b.o, b.h, b.l, b.c]),
    });
    price = close;
  }
  return { id: m.id, sessions };
});

const json =
  JSON.stringify({
    kind: "synthetic",
    generatedBy: "scripts/generate-intraday.mjs",
    note: "Made-up 5-minute prices for practice, not a real market. The same every time, so a chart can be compared with an earlier attempt.",
    times: TIMES,
    markets,
  }) + "\n";

if (process.argv.includes("--stdout")) {
  process.stdout.write(json);
} else {
  await writeFile(OUT, json, "utf8");
  const n = markets.reduce((a, m) => a + m.sessions.length, 0);
  console.log(`wrote intraday.json — ${markets.length} markets, ${n} sessions × ${BARS_PER_SESSION} candles`);
}
