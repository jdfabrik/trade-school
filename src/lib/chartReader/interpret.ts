/**
 * What the text, the price scale and the drawn boxes say about a trade.
 *
 * The rule here: never pass off a doubtful number as a read one. A chart checks
 * itself — its price scale says what price every height is — so a printed price
 * is compared with where its line sits, and when the two disagree the reading
 * says so. A blurred "48.60" that looks like "48.80" is caught that way.
 */
import type { Pixels, Word } from "./words";

export type Source =
  /** Printed next to its name on the picture. */
  | "printed"
  /** Measured from a line or box against the price scale. */
  | "measured";

export interface ReadPrice {
  price: number;
  /** Where it sits on the picture, in pixels from the top; null with no scale. */
  y: number | null;
  source: Source;
  /** The text it came from, when there was some. */
  saw?: string;
  /** Set when the trader should look twice, and why. */
  doubt?: string;
}

/** The price at every height, worked out from the labels down the side. */
export interface Scale {
  slope: number;
  offset: number;
  /** True for a chart drawn on a percentage (log) scale. */
  log: boolean;
  /** How many printed labels agree with it. */
  labels: number;
  decimals: number;
  /** False when too few of its labels were read clearly to rely on it alone. */
  sure: boolean;
}

export interface ChartReading {
  scale: Scale | null;
  entry: ReadPrice | null;
  stop: ReadPrice | null;
  target: ReadPrice | null;
  /** Only when the picture says so: a word, or which side the profit box is on. */
  direction: "long" | "short" | null;
  size: number | null;
  symbol: string | null;
  /** Reward over risk from the two boxes' heights; needs no price scale. */
  ratio: number | null;
}

export const NOTHING_READ: ChartReading = {
  scale: null, entry: null, stop: null, target: null,
  direction: null, size: null, symbol: null, ratio: null,
};

export const priceAt = (s: Scale, y: number): number => {
  const v = s.slope * y + s.offset;
  return s.log ? Math.exp(v) : v;
};
export const heightOf = (s: Scale, price: number): number =>
  ((s.log ? Math.log(price) : price) - s.offset) / s.slope;
export const roundTo = (value: number, decimals: number): number =>
  Number(value.toFixed(decimals));

/** Below this, some character was a guess. */
const SURE = 0.8;

/* --------------------------------- numbers -------------------------------- */

/** "61,905.9" → 61905.9. Null for anything that is not plainly one number. */
export function parsePrice(text: string): { value: number; decimals: number } | null {
  const t = text.trim().replace(/^S(?=\d)/, "").replace(/[\s$€£]/g, "");
  if (!/^\d+(\.\d+)?$/.test(t) && !/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return null;
  const plain = t.replace(/,/g, "");
  const value = Number(plain);
  if (!Number.isFinite(value) || value <= 0) return null;
  return { value, decimals: plain.includes(".") ? plain.split(".")[1].length : 0 };
}

const midY = (w: Word) => (w.y0 + w.y1) / 2;
const tall = (w: Word) => w.y1 - w.y0;

/* ---------------------------------- scale --------------------------------- */

interface Label { value: number; decimals: number; y: number; h: number; word: Word }

function bestLine(labels: Label[], log: boolean): { slope: number; offset: number; fits: Label[] } | null {
  const v = (l: Label) => (log ? Math.log(l.value) : l.value);
  let best: Label[] = [];
  for (let i = 0; i < labels.length; i += 1) {
    for (let j = i + 1; j < labels.length; j += 1) {
      const a = labels[i], b = labels[j];
      if (Math.abs(a.y - b.y) < a.h) continue;
      const slope = (v(b) - v(a)) / (b.y - a.y);
      if (!(slope < 0)) continue; // prices rise up the picture
      const offset = v(a) - slope * a.y;
      const fits = labels.filter(
        (l) => Math.abs((v(l) - offset) / slope - l.y) <= Math.max(1.5, l.h * 0.17),
      );
      if (fits.length > best.length) best = fits;
    }
  }
  if (best.length < 3) return null;
  const n = best.length;
  const my = best.reduce((s, l) => s + l.y, 0) / n;
  const mv = best.reduce((s, l) => s + v(l), 0) / n;
  const top = best.reduce((s, l) => s + (l.y - my) * (v(l) - mv), 0);
  const low = best.reduce((s, l) => s + (l.y - my) ** 2, 0);
  const slope = top / low;
  return { slope, offset: mv - slope * my, fits: best };
}

export function findScale(words: Word[], height: number): { scale: Scale; labels: Word[] } | null {
  const numbers: Label[] = [];
  for (const word of words) {
    const p = parsePrice(word.text);
    if (p && word.confidence >= 0.5) {
      numbers.push({ ...p, y: midY(word), h: tall(word), word });
    }
  }
  let found: { slope: number; offset: number; fits: Label[]; log: boolean } | null = null;
  for (const seed of numbers) {
    // One column of numbers: they share most of their width with this one.
    const column = numbers.filter((n) => {
      const shared = Math.min(n.word.x1, seed.word.x1) - Math.max(n.word.x0, seed.word.x0);
      return shared > 0.5 * Math.min(n.word.x1 - n.word.x0, seed.word.x1 - seed.word.x0);
    });
    if (column.length < 3) continue;
    const straight = bestLine(column, false);
    if (straight && straight.fits.length > (found?.fits.length ?? 0)) found = { ...straight, log: false };
    const curved = column.length >= 5 ? bestLine(column, true) : null;
    // A short stretch of a log scale looks straight, so it has to win clearly.
    if (curved && curved.fits.length > (found?.fits.length ?? 0) + 1) found = { ...curved, log: true };
  }
  if (!found) return null;
  const ys = found.fits.map((l) => l.y);
  // A panel's few rows can line up by luck; a scale runs down the picture.
  if (Math.max(...ys) - Math.min(...ys) < height * 0.25) return null;
  // A scale marked 50, 49, 48 still has cents between its labels. Show as many
  // places as one pixel can tell apart, up to cents, or as many as are printed.
  const middle = (Math.max(...ys) + Math.min(...ys)) / 2;
  const at = (y: number) => {
    const v = found.slope * y + found.offset;
    return found.log ? Math.exp(v) : v;
  };
  const perPixel = Math.abs(at(middle) - at(middle + 1));
  const visible = Math.min(2, Math.max(0, Math.ceil(-Math.log10(perPixel * 2))));
  const sure = found.fits.filter((l) => l.word.confidence >= SURE).length >= 3;
  const decimals = Math.max(visible, ...found.fits.map((l) => l.decimals));
  return {
    scale: { slope: found.slope, offset: found.offset, log: found.log, labels: found.fits.length, decimals, sure },
    labels: found.fits.map((l) => l.word),
  };
}

/* ------------------------------- named prices ------------------------------ */

type Named = "entry" | "stop" | "target" | "size" | "side";

const NAMES: [Named, RegExp][] = [
  ["stop", /^(STOP ?LOSS|STOP|S\/L|SL)$/],
  ["target", /^(TAKE ?PROFIT|TARGET|TGT|T\/P|TP|PT)$/],
  ["entry", /^(ENTRY ?PRICE|ENTRY|ENTR|AVG\.? ?PRICE|AVG\.? ?ENTRY|AVG\.? ?C[O0]ST|AVERAGE ?PRICE|AVERAGE ?C[O0]ST|C[O0]ST ?BASIS|FILL ?PRICE|FILLED)$/],
  ["size", /^(QTY|QUANTITY|SHARES|SIZE|POSITION ?SIZE)$/],
  ["side", /^(SIDE|DIRECTION)$/],
];

function nameOf(raw: string): Named | null {
  // The reader mixes up 0 and O; no name here contains a digit.
  const t = raw.toUpperCase().replace(/0/g, "O").replace(/[:=\-–−.]+$/g, "").trim();
  for (const [name, pattern] of NAMES) if (pattern.test(t)) return name;
  return null;
}

/** Splits "STOP47.90" or "Stop: 47.90" into its name and the rest. */
function split(text: string): { name: Named; rest: string } | null {
  const whole = nameOf(text);
  if (whole) return { name: whole, rest: "" };
  const m = /^(.*?[A-Za-z0/][.:=\-–−]*)\s*([$€£S]?\d[\d.,]*)$/.exec(text.trim());
  if (!m) return null;
  // "ST0P 47.90": take the longest name that leaves a number behind.
  for (let cut = text.length - 1; cut > 0; cut -= 1) {
    const name = nameOf(text.slice(0, cut));
    if (name && parsePrice(text.slice(cut).replace(/^[\s:=\-–−]+/, ""))) {
      return { name, rest: text.slice(cut).replace(/^[\s:=\-–−]+/, "") };
    }
  }
  return null;
}

/**
 * An order written out in full, the way different platforms put it on the line:
 * "+100 @48.92", "-100 47.92 STP", "buy 0.50 at 48.92", "Position 100 48.92".
 */
interface Order { name: "entry" | "stop" | "limit"; price: string; side: "long" | "short" | null; size: number | null }

function orderIn(raw: string): Order | null {
  const t = raw.trim().replace(/−|–/g, "-").replace(/@/g, " @ ").replace(/\s+/g, " ");
  // Whole shares only: 0.50 or 1.00 is a number of lots, which is not a share count.
  const count = (n: string) => {
    const v = Number(n.replace(/,/g, ""));
    return !n.includes(".") && Number.isInteger(v) && v > 0 ? v : null;
  };
  let m = /^(buy|bought|long|sell|sold|short) ([\d.,]+) (?:@|at) \$?([\d.,]+)$/i.exec(t);
  if (m) return { name: "entry", price: m[3], size: count(m[2]), side: /^(b|l)/i.test(m[1]) ? "long" : "short" };
  m = /^([+-]) ?([\d,]+) @ \$?([\d.,]+)$/.exec(t);
  if (m) return { name: "entry", price: m[3], size: count(m[2]), side: m[1] === "+" ? "long" : "short" };
  m = /^([+-]?) ?[\d,]+ @? ?\$?([\d.,]+) ?(ST0P|STOP|ST[A-Z]?|LMT|LIMIT)( LMT)?$/i.exec(t);
  if (m) {
    return {
      name: /^S/i.test(m[3]) ? "stop" : "limit", price: m[2], size: null,
      side: m[1] === "+" ? "long" : m[1] === "-" ? "short" : null,
    };
  }
  m = /^(?:position|pos) ([\d,]+) @? ?\$?([\d.,]+)$/i.exec(t);
  if (m) return { name: "entry", price: m[2], size: count(m[1]), side: null };
  return null;
}

/** The word to the right on the same row, for "Stop      47.90". */
function rightOf(label: Word, words: Word[]): Word | null {
  let best: Word | null = null;
  for (const w of words) {
    if (w === label || w.x0 < label.x1 - tall(label) * 0.5) continue;
    if (Math.abs(midY(w) - midY(label)) > 0.45 * Math.max(tall(w), tall(label))) continue;
    if (!best || w.x0 < best.x0) best = w;
  }
  return best;
}

/* ------------------------------- drawn lines ------------------------------- */

/**
 * The height of a long thin line across the chart near `y`, or null.
 * Counts columns whose pixel differs from the ones just above and below, which
 * finds solid, dashed and dotted lines in any colour.
 */
export function lineNear(px: Pixels, y: number, within: number, x0: number, x1: number): number | null {
  const { data, width, height } = px;
  const gap = Math.max(2, Math.round(height / 300));
  let best = 0;
  const scores: [number, number][] = [];
  const step = Math.max(1, Math.floor((x1 - x0) / 700));
  for (let r = Math.max(gap, Math.floor(y - within)); r <= Math.min(height - 1 - gap, Math.ceil(y + within)); r += 1) {
    let hit = 0, total = 0;
    for (let x = Math.floor(x0); x < x1; x += step) {
      const at = (r * width + x) * 4;
      const up = at - gap * width * 4;
      const dn = at + gap * width * 4;
      let a = 0, b = 0;
      for (let k = 0; k < 3; k += 1) {
        a += Math.abs(data[at + k] - data[up + k]);
        b += Math.abs(data[at + k] - data[dn + k]);
      }
      total += 1;
      if (a > 45 && b > 45) hit += 1;
    }
    const s = hit / Math.max(1, total);
    scores.push([r, s]);
    if (s > best) best = s;
  }
  if (best < 0.18) return null;
  // A line two or three pixels thick: take its middle.
  const rows = scores.filter(([, s]) => s > best * 0.6);
  const peak = scores.find(([, s]) => s === best)![0];
  const near = rows.filter(([r]) => Math.abs(r - peak) <= gap + 1);
  return near.reduce((s, [r]) => s + r, 0) / near.length + 0.5;
}

/** Every long coloured line across the chart. Grey ones are the grid. */
export function strongLines(px: Pixels, x0: number, x1: number): number[] {
  const { data, width, height } = px;
  const gap = Math.max(2, Math.round(height / 300));
  const step = Math.max(1, Math.floor((x1 - x0) / 500));
  const found: number[] = [];
  for (let y = gap; y < height - gap; y += 1) {
    let hit = 0, n = 0;
    for (let x = Math.floor(x0); x < x1; x += step) {
      const at = (y * width + x) * 4;
      const [r, g, b] = [data[at], data[at + 1], data[at + 2]];
      n += 1;
      if (Math.max(r, g, b) - Math.min(r, g, b) < 60) continue;
      let differs = true;
      for (const other of [at - gap * width * 4, at + gap * width * 4]) {
        const d = Math.abs(r - data[other]) + Math.abs(g - data[other + 1]) + Math.abs(b - data[other + 2]);
        if (d < 60) differs = false;
      }
      if (differs) hit += 1;
    }
    if (hit / Math.max(1, n) < 0.35) continue;
    const last = found[found.length - 1];
    if (last !== undefined && y - last <= gap + 1) found[found.length - 1] = (last + y) / 2;
    else found.push(y + 0.5);
  }
  return found;
}

/* ------------------------------ profit/loss boxes ------------------------------ */

export interface Zones { entryY: number; targetY: number; stopY: number; profitAbove: boolean }

/**
 * The see-through green and red boxes a charting tool draws for a planned
 * trade: they share an edge, and that edge is the entry.
 */
export function findZones(px: Pixels): Zones | null {
  const { data, width, height } = px;
  // the commonest colour is the background
  const tally = new Map<number, number>();
  const hop = Math.max(1, Math.floor(Math.sqrt((width * height) / 60000)));
  for (let y = 0; y < height; y += hop) {
    for (let x = 0; x < width; x += hop) {
      const i = (y * width + x) * 4;
      const key = ((data[i] >> 2) << 12) | ((data[i + 1] >> 2) << 6) | (data[i + 2] >> 2);
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
  }
  let key = 0, most = 0;
  for (const [k, n] of tally) if (n > most) { most = n; key = k; }
  const lean = (((key >> 12) & 63) - ((key >> 6) & 63)) * 4;
  /** 1 for a red tint, 2 for a green one, 0 for neither. Solid candles are far stronger. */
  const tint = (x: number, y: number): 0 | 1 | 2 => {
    const i = (y * width + x) * 4;
    const d = data[i] - data[i + 1] - lean;
    return d > 14 && d < 95 ? 1 : d < -12 && d > -95 ? 2 : 0;
  };

  const cell = Math.max(2, Math.round(Math.max(width, height) / 320));
  const gw = Math.floor(width / cell), gh = Math.floor(height / cell);
  const grid = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy += 1) {
    for (let gx = 0; gx < gw; gx += 1) {
      let red = 0, green = 0, n = 0;
      for (let y = 0; y < cell; y += Math.max(1, cell >> 2)) {
        for (let x = 0; x < cell; x += Math.max(1, cell >> 2)) {
          const t = tint(gx * cell + x, gy * cell + y);
          if (t === 1) red += 1;
          else if (t === 2) green += 1;
          n += 1;
        }
      }
      grid[gy * gw + gx] = red > n * 0.6 ? 1 : green > n * 0.6 ? 2 : 0;
    }
  }
  interface Patch { kind: number; x0: number; x1: number; y0: number; y1: number; n: number }
  /**
   * Candles crossing the edge of a box are tinted too, and would stretch its
   * outline. Rows and columns that are mostly empty are not part of the box.
   */
  const trimmed = (kind: number, cells: number[]): Patch | null => {
    const cols = new Map<number, number>();
    const rows = new Map<number, number>();
    for (const at of cells) {
      cols.set(at % gw, (cols.get(at % gw) ?? 0) + 1);
      rows.set((at / gw) | 0, (rows.get((at / gw) | 0) ?? 0) + 1);
    }
    const solid = (m: Map<number, number>) => {
      const need = 0.4 * Math.max(...m.values());
      return [...m].filter(([, n]) => n >= need).map(([k]) => k);
    };
    const xs = solid(cols), ys = solid(rows);
    const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    const n = cells.filter((at) => {
      const x = at % gw, y = (at / gw) | 0;
      return x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
    }).length;
    return n >= 12 ? { kind, ...box, n } : null;
  };
  const seen = new Uint8Array(gw * gh);
  const patches: Patch[] = [];
  for (let i = 0; i < gw * gh; i += 1) {
    if (seen[i] || grid[i] === 0) continue;
    const kind = grid[i];
    const cells: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length > 0) {
      const at = stack.pop()!;
      const x = at % gw;
      cells.push(at);
      for (const q of [x > 0 ? at - 1 : -1, x < gw - 1 ? at + 1 : -1, at - gw, at + gw]) {
        if (q >= 0 && q < gw * gh && !seen[q] && grid[q] === kind) { seen[q] = 1; stack.push(q); }
      }
    }
    const p = cells.length >= 12 ? trimmed(kind, cells) : null;
    if (p) patches.push(p);
  }
  // Candles drawn over a box can cut it into pieces; pieces of one box share rows.
  const merge = (kind: number, like: Patch): Patch => {
    const out = { ...like };
    for (const p of patches) {
      if (p.kind !== kind || p === like) continue;
      const rows = Math.min(p.y1, like.y1) - Math.max(p.y0, like.y0) + 1;
      if (rows >= 0.7 * (p.y1 - p.y0 + 1) && p.x0 - out.x1 < 12 && out.x0 - p.x1 < 12) {
        out.x0 = Math.min(out.x0, p.x0); out.x1 = Math.max(out.x1, p.x1); out.n += p.n;
      }
    }
    return out;
  };
  const biggest = (kind: number) =>
    patches.filter((p) => p.kind === kind).sort((a, b) => b.n - a.n).slice(0, 4).map((p) => merge(kind, p));
  let pair: [Patch, Patch] | null = null;
  for (const red of biggest(1)) {
    for (const green of biggest(2)) {
      const shared = Math.min(red.x1, green.x1) - Math.max(red.x0, green.x0) + 1;
      const wide = Math.max(red.x1 - red.x0, green.x1 - green.x0) + 1;
      const apart = Math.max(red.y0 - green.y1, green.y0 - red.y1);
      const full = (p: Patch) => p.n / ((p.x1 - p.x0 + 1) * (p.y1 - p.y0 + 1));
      if (shared < 0.8 * wide || wide < gw * 0.03 || apart > 4 || apart < -3) continue;
      if (full(red) < 0.35 || full(green) < 0.35) continue;
      if (!pair || red.n + green.n > pair[0].n + pair[1].n) pair = [red, green];
    }
  }
  if (!pair) return null;
  const [red, green] = pair;
  const x0 = Math.max(red.x0, green.x0) * cell + cell;
  const x1 = (Math.min(red.x1, green.x1) + 1) * cell - cell;
  const profitAbove = green.y0 < red.y0;

  // Back at full size, each edge is the row where most columns change.
  const share = (y: number, kind: number) => {
    let hit = 0, n = 0;
    for (let x = x0; x < x1; x += Math.max(1, Math.floor((x1 - x0) / 200))) {
      n += 1;
      if (tint(x, y) === kind) hit += 1;
    }
    return hit / Math.max(1, n);
  };
  const edge = (from: number, dir: 1 | -1, kind: number): number => {
    // start inside the box and walk outwards until the tint stops for good
    let last = from;
    for (let y = from; y >= 0 && y < height; y += dir) {
      if (share(y, kind) > 0.35) last = y;
      else if (Math.abs(y - last) > Math.max(3, cell)) break;
    }
    return dir === 1 ? last + 1 : last;
  };
  const mid = (p: Patch) => Math.round(((p.y0 + p.y1 + 1) / 2) * cell);
  const [upper, lower, uk, lk] = profitAbove ? [green, red, 2, 1] : [red, green, 1, 2];
  const topY = edge(mid(upper), -1, uk);
  const joinA = edge(mid(upper), 1, uk);
  const joinB = edge(mid(lower), -1, lk);
  const lowY = edge(mid(lower), 1, lk);
  const entryY = (joinA + joinB) / 2;
  if (entryY - topY < 3 || lowY - entryY < 3) return null;
  return {
    entryY,
    targetY: profitAbove ? topY : lowY,
    stopY: profitAbove ? lowY : topY,
    profitAbove,
  };
}

/* ------------------------------- all together ------------------------------ */

const PRICES = ["entry", "stop", "target"] as const;


/** Keeps a joined-up reading only when it is a whole order, and then in place of its pieces. */
function settle(read: Word[]): Word[] {
  const whole = read.filter((w) => {
    const o = w.parts && orderIn(w.text);
    return o && parsePrice(o.price);
  });
  const inside = (w: Word) => whole.some((o) => o.parts!.some((p) => p.x0 === w.x0 && p.y0 === w.y0));
  return [...read.filter((w) => !w.parts && !inside(w)), ...whole];
}

export function interpret(read: Word[], px: Pixels): ChartReading {
  const words = settle(read);
  const out: ChartReading = { ...NOTHING_READ };
  const found = findScale(words, px.height);
  const scale = found?.scale ?? null;
  out.scale = scale;
  const labels = new Set(found?.labels ?? []);
  const scaleLeft = labels.size ? Math.min(...[...labels].map((w) => w.x0)) : px.width;
  const scaleOnRight = scaleLeft > px.width / 2;
  const plot: [number, number] = scaleOnRight ? [0, scaleLeft - 4] : [px.width * 0.15, px.width];

  const orders = new Map<Word, Order>();
  for (const w of words) {
    const o = orderIn(w.text);
    if (o && parsePrice(o.price)) orders.set(w, o);
  }
  // "buy" and "0.50 at 48.92" can be read as two pieces of one label.
  for (const w of words) {
    if (orders.has(w) || !/^(buy|bought|long|sell|sold|short|position|pos)$/i.test(w.text.trim())) continue;
    const next = rightOf(w, words);
    if (!next || next.x0 - w.x1 > 1.5 * tall(w)) continue;
    const o = orderIn(`${w.text} ${next.text}`);
    if (o && parsePrice(o.price)) orders.set(next, o);
  }
  const opened = [...orders.values()].find((o) => o.name === "entry");
  if (opened?.side) out.direction = opened.side;
  if (opened?.size) out.size = opened.size;

  for (const word of words) {
    const order = orders.get(word);
    // A limit order closes the trade, and so is its target, only when it is for
    // the other side. One for the same side would add to it.
    // An order for the same side adds to the trade instead of closing it.
    if (order && order.name !== "entry" && opened?.side && order.side === opened.side) continue;
    if (order?.name === "limit") {
      if (!opened?.side) continue;
      // Its sign was not read. Nobody waits to buy more above the price they
      // could have had, so a limit on the profit side is the way out.
      const gain = (parsePrice(order.price)?.value ?? 0) - (parsePrice(opened.price)?.value ?? 0);
      if (!order.side && (opened.side === "long" ? gain <= 0 : gain >= 0)) continue;
    }
    const part = order
      ? { name: order.name === "limit" ? ("target" as const) : order.name, rest: order.price }
      : split(word.text);
    if (!part) continue;
    const next = part.rest ? null : rightOf(word, words);
    // A label belongs to a scale number only when it is right up against it;
    // otherwise any gridline's label across the chart would do.
    // Even in a table, a name and its number are never most of a chart apart.
    const reach = next && next.x0 >= scaleLeft - 4 ? 2 : 20;
    const beside = next && next.x0 - word.x1 <= reach * tall(word) ? next : null;
    const text = part.rest || beside?.text || "";
    const sure = Math.min(word.confidence, beside?.confidence ?? 1);

    if (part.name === "side") {
      if (/^(BUY|LONG)$/i.test(text)) out.direction = "long";
      if (/^(SELL|SHORT)$/i.test(text)) out.direction = "short";
      continue;
    }
    const number = parsePrice(text);
    if (!number) {
      const isPrice = part.name === "entry" || part.name === "stop" || part.name === "target";
      const y = isPrice && scale && !text ? lineNear(px, midY(word), tall(word) * 0.9, plot[0], plot[1]) : null;
      if (isPrice && scale && y !== null && !out[part.name as "entry" | "stop" | "target"]) {
        const price = roundTo(priceAt(scale, y), scale.decimals);
        out[part.name as "entry" | "stop" | "target"] = {
          price, y, source: "measured", saw: word.text,
          doubt: "There is no price printed by this label, so it was measured from the line next to it.",
        };
      }
      continue;
    }
    if (part.name === "size") {
      if (sure >= 0.8) out.size = number.value;
      continue;
    }
    const name = part.name;
    if (out[name]) continue; // the first one wins; a second is another order

    const saw = `${word.text}${beside ? ` ${beside.text}` : ""}`;
    const h = Math.max(tall(word), beside ? tall(beside) : 0);
    const at = beside && labels.has(beside) ? midY(beside) : midY(word);
    // Some platforms write along the line, others just above or below it.
    const line =
      lineNear(px, at, h * 0.9, plot[0], plot[1]) ??
      (part.rest ? lineNear(px, at, h * 1.1, plot[0], plot[1]) : null);
    // Its own label on the scale also ties it to a height.
    const onScale = beside !== null && beside.x0 >= scaleLeft - 4;
    // Rows of names with their numbers beside them are a table, whatever
    // gridline happens to pass behind; a line's tag stands alone.
    const table = !order && beside !== null && !onScale && words.some(
      (w) => w !== word && split(w.text) !== null &&
        Math.abs(w.x0 - word.x0) < h && Math.abs(midY(w) - midY(word)) < h * 2.2,
    );
    const onChart = !table && (line !== null || onScale);

    if (scale && onChart) {
      const y = line ?? at;
      const off = Math.abs(heightOf(scale, number.value) - y);
      // Platforms nudge crowded labels apart, so a cleanly read one may sit up to
      // about a label's height from its line. A shaky one gets no such slack.
      const allowed = sure >= 0.9 ? h * 1.3 : Math.max(3, h * 0.3);
      if (off <= allowed) {
        // The line vouches for roughly where the price is, not its last digit.
        const y0 = heightOf(scale, number.value);
        const lined = off <= Math.max(3, h * 0.3) || lineNear(px, y0, Math.max(2.5, h * 0.2), plot[0], plot[1]) !== null;
        const doubt =
          sure < SURE
            ? "The last digits were hard to read, so check them."
            : order && order.name !== "entry" && !order.side
              ? "The chart did not show clearly whether this order buys or sells, so check it."
            : !lined
              ? "This label sits a little away from that price on the scale, so check it."
              : undefined;
        out[name] = { price: number.value, y: y0, source: "printed", saw, ...(doubt ? { doubt } : {}) };
      } else {
        const price = roundTo(priceAt(scale, y), scale.decimals);
        out[name] = {
          price, y, source: "measured", saw,
          doubt: `The label is hard to read — it looks like ${text} — but the price scale puts that line at about ${price}.`,
        };
      }
      continue;
    }
    // A table of numbers rather than a line on the chart.
    const inside = !scale || (() => {
      const y = heightOf(scale, number.value);
      return y > -px.height && y < px.height * 2;
    })();
    const doubt = !inside
      ? "This is a long way from the prices on the scale, so check it."
      : sure < SURE
        ? "This was hard to read, so check it."
        : undefined;
    out[name] = {
      price: number.value,
      y: scale && inside ? heightOf(scale, number.value) : null,
      source: "printed", saw, ...(doubt ? { doubt } : {}),
    };
  }

  // The trade's side is known and there is one unnamed line on each side of it:
  // those are its stop and target. Any more than that and it would be a guess.
  if (scale && out.entry?.y && opened?.side && !out.stop && !out.target) {
    const taken = [...labels].map(midY);
    const lines = strongLines(px, plot[0], plot[1]).filter(
      (y) => Math.abs(y - out.entry!.y!) > 6 && !taken.some((t) => Math.abs(t - y) < 2.5),
    );
    const above = lines.filter((y) => y < out.entry!.y!);
    const below = lines.filter((y) => y > out.entry!.y!);
    if (above.length <= 1 && below.length <= 1) {
      const long = opened.side === "long";
      const doubt = "This line has no name on your chart. It was taken from which side of your entry it is on.";
      const put = (name: "stop" | "target", y: number | undefined) => {
        if (y !== undefined) out[name] = { price: roundTo(priceAt(scale, y), scale.decimals), y, source: "measured", doubt };
      };
      put("stop", (long ? below : above)[0]);
      put("target", (long ? above : below)[0]);
    }
  }

  // A printed price can carry more places than the scale does.
  if (scale) {
    for (const name of PRICES) {
      const got = out[name];
      if (got?.source !== "printed") continue;
      const places = String(got.price).split(".")[1]?.length ?? 0;
      if (places > scale.decimals) scale.decimals = places;
    }
  }

  // Boxes drawn on the chart fill in whatever was not printed.
  const zones = findZones(px);
  if (zones) {
    out.ratio = Math.abs(zones.targetY - zones.entryY) / Math.abs(zones.stopY - zones.entryY);
    if (!out.direction) out.direction = zones.profitAbove ? "long" : "short";
    if (scale) {
      const at = { entry: zones.entryY, stop: zones.stopY, target: zones.targetY };
      for (const name of PRICES) {
        if (!out[name]) {
          out[name] = {
            price: roundTo(priceAt(scale, at[name]), scale.decimals),
            y: at[name],
            source: "measured",
            ...(scale.sure ? {} : { doubt: "The price scale was hard to read, so check this against your chart." }),
          };
        }
      }
    }
  }

  const heading = words.find(
    (w) => w.y0 < px.height * 0.12 && w.x0 < px.width * 0.2 && w.confidence >= 0.75,
  );
  const ticker = heading && /^([A-Z][A-Z0-9]{0,7}!?)(?=\s*[·.:,\- ]|$)/.exec(heading.text);
  if (ticker && !nameOf(ticker[1]) && !/^(NASDAQ|NYSE|AMEX|ARCA|CME|LSE|BUY|SELL)$/.test(ticker[1])) out.symbol = ticker[1];
  return out;
}

/** True when the picture gave nothing at all to work with. */
export const nothingRead = (r: ChartReading): boolean =>
  !r.scale && !r.entry && !r.stop && !r.target && r.ratio === null && r.size === null;
