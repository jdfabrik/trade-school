/** Turning a stretch of price movement into one candle, and naming its shape. */
import type { Bar } from "@/data/index";

/** Prices through one candle's time, evenly spaced, first to last. */
export type Path = number[];

export function candleFrom(path: Path): Bar {
  return { o: path[0], h: Math.max(...path), l: Math.min(...path), c: path[path.length - 1] };
}

/** Each part as a share of the candle's full height; all zero when it never moved. */
export function parts(b: Bar): { body: number; upper: number; lower: number; range: number; up: boolean } {
  const range = b.h - b.l;
  const safe = range || 1;
  return {
    range,
    body: Math.abs(b.c - b.o) / safe,
    upper: (b.h - Math.max(b.o, b.c)) / safe,
    lower: (Math.min(b.o, b.c) - b.l) / safe,
    up: b.c >= b.o,
  };
}

/** What a trader would say on seeing it. */
export function describe(b: Bar): { name: string; meaning: string } {
  const p = parts(b);
  if (p.range === 0) return { name: "No movement", meaning: "Price never changed." };
  if (p.lower >= 0.5 && p.upper < 0.25) {
    return { name: "Long wick below", meaning: "Sellers pushed it down and could not keep it there. Buyers took back at least half the drop before the close." };
  }
  if (p.upper >= 0.5 && p.lower < 0.25) {
    return { name: "Long wick above", meaning: "Buyers pushed it up and could not hold it. Sellers took back at least half the rise before the close." };
  }
  if (p.body <= 0.12) {
    return { name: "Doji", meaning: "It moved both ways and closed about where it opened. Nobody won." };
  }
  if (p.body >= 0.65) {
    return p.up
      ? { name: "Strong up candle", meaning: "Buyers were in charge from open to close." }
      : { name: "Strong down candle", meaning: "Sellers were in charge from open to close." };
  }
  return p.up
    ? { name: "Up candle", meaning: "It closed higher than it opened, with some pushing back on the way." }
    : { name: "Down candle", meaning: "It closed lower than it opened, with some pushing back on the way." };
}

export interface Challenge {
  id: string;
  ask: string;
  hint: string;
  passed: (path: Path, b: Bar) => boolean;
  /** One path that passes, on a 0 to 100 price range, to show when stuck. */
  example: Path;
  /** What it teaches, shown once it is done. */
  lesson: string;
}

/** Too small a wiggle passes everything by accident. */
const moved = (b: Bar) => b.h - b.l >= 15;
/** How far short of the open still counts as "all the way back". */
const allBack = (b: Bar) => (b.h - b.l) * 0.12;

export const CHALLENGES: Challenge[] = [
  {
    id: "strong-up",
    ask: "Draw five minutes where buyers win easily.",
    hint: "Start low, finish high, and do not wander much.",
    passed: (_, b) => moved(b) && parts(b).body >= 0.65 && parts(b).up,
    example: [28, 34, 31, 42, 48, 45, 57, 63, 60, 71, 76],
    lesson: "A tall body with short wicks. The body is the distance between the open and the close.",
  },
  {
    id: "strong-down",
    ask: "Now sellers win easily.",
    hint: "The same idea, falling.",
    passed: (_, b) => moved(b) && parts(b).body >= 0.65 && !parts(b).up,
    example: [76, 70, 73, 61, 55, 58, 46, 40, 43, 32, 27],
    lesson: "Red only means it closed below its open. It can still close above the candle before.",
  },
  {
    id: "wick-below",
    ask: "Sellers push it right down, and buyers take it all back.",
    hint: "Dive in the middle and finish near where you started.",
    passed: (_, b) => moved(b) && parts(b).lower >= 0.5 && parts(b).upper < 0.25 && b.c >= b.o - allBack(b),
    example: [62, 58, 45, 33, 24, 22, 31, 44, 55, 63, 66],
    lesson: "The wick marks prices that were tried and refused. A stop placed inside it would have been hit.",
  },
  {
    id: "wick-above",
    ask: "A breakout that fails: up strongly, then all the way back.",
    hint: "Spike up in the middle and finish near where you started.",
    passed: (_, b) => moved(b) && parts(b).upper >= 0.5 && parts(b).lower < 0.25 && b.c <= b.o + allBack(b),
    example: [38, 43, 56, 68, 78, 80, 70, 57, 46, 38, 35],
    lesson: "Anyone who bought the spike is now losing. That is why traders wait for the close.",
  },
  {
    id: "doji",
    ask: "A fight nobody wins: move both ways, close where you opened.",
    hint: "Go above and below, then finish level with your start.",
    passed: (_, b) => moved(b) && parts(b).body <= 0.12 && parts(b).upper >= 0.2 && parts(b).lower >= 0.2,
    example: [50, 60, 70, 66, 52, 38, 30, 34, 45, 52, 51],
    lesson: "This is called a doji. On its own it says undecided, not reversal.",
  },
  {
    id: "hidden-story",
    ask: "The hard one: spend most of the time above the open, and still finish red.",
    hint: "Stay up for most of the five minutes, then drop hard at the very end.",
    passed: (path, b) =>
      moved(b) && b.c < b.o - 5 && path.filter((p) => p > b.o).length >= path.length * 0.6,
    example: [50, 57, 62, 60, 65, 63, 66, 62, 64, 45, 30],
    lesson: "A candle keeps four prices and forgets the order. Two very different five minutes can leave the same candle.",
  },
];

/** Fills in evenly spaced prices between a path's points. */
export function smooth(path: Path, count: number): Path {
  if (path.length < 2) return path.slice();
  return Array.from({ length: count }, (_, i) => {
    const at = (i / (count - 1)) * (path.length - 1);
    const a = Math.min(path.length - 2, Math.floor(at));
    return path[a] + (path[a + 1] - path[a]) * (at - a);
  });
}
