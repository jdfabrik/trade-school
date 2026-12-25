/**
 * Finding and reading the printed text on a chart picture, on the device.
 *
 * Two small open-source models do the work: one marks where text is, the other
 * reads each marked strip. This file is only arithmetic around them, and it is
 * handed the models as functions, so the same code runs in the browser and in
 * the tests that measure it.
 */

/** A decoded picture: four bytes a pixel, red green blue alpha. */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** One piece of text and where it sits, in picture pixels. */
export interface Word {
  text: string;
  /** The least certain character's score, 0 to 1. */
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Set on a second reading of several neighbours as one label: what it would replace. */
  parts?: Word[];
}

export type RunModel = (
  data: Float32Array,
  dims: number[],
) => Promise<{ data: Float32Array; dims: readonly number[] }>;

export interface Models {
  detect: RunModel;
  recognise: RunModel;
  /** The recogniser's characters, in its own order, without the leading blank. */
  characters: string[];
}

const STRIP_HEIGHT = 48;
const MEAN = [0.485, 0.456, 0.406];
const SPREAD = [0.229, 0.224, 0.225];

/** Charts print Latin letters, digits and a few signs; nothing else is considered. */
const ALLOWED = /^[A-Za-z0-9 .,:;+\-−–%$€£@#&/()!'|·=]$/;

/** Part of a picture, resized with straight-line blending between pixels. */
export function resample(
  src: Pixels,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Float32Array {
  const out = new Float32Array(dw * dh * 3);
  const { data, width, height } = src;
  for (let y = 0; y < dh; y += 1) {
    const fy = sy + Math.min(sh - 1, Math.max(0, ((y + 0.5) * sh) / dh - 0.5));
    const y0 = Math.max(0, Math.min(height - 1, Math.floor(fy)));
    const y1 = Math.min(height - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < dw; x += 1) {
      const fx = sx + Math.min(sw - 1, Math.max(0, ((x + 0.5) * sw) / dw - 0.5));
      const x0 = Math.max(0, Math.min(width - 1, Math.floor(fx)));
      const x1 = Math.min(width - 1, x0 + 1);
      const tx = fx - x0;
      const a = (y0 * width + x0) * 4;
      const b = (y0 * width + x1) * 4;
      const c = (y1 * width + x0) * 4;
      const d = (y1 * width + x1) * 4;
      const at = (y * dw + x) * 3;
      for (let k = 0; k < 3; k += 1) {
        const top = data[a + k] * (1 - tx) + data[b + k] * tx;
        const low = data[c + k] * (1 - tx) + data[d + k] * tx;
        out[at + k] = top * (1 - ty) + low * ty;
      }
    }
  }
  return out;
}

/** How much to shrink or enlarge a picture before looking for text in it. */
export function detectionSize(width: number, height: number): [number, number] {
  const longest = Math.max(width, height);
  // Two-letter tags such as "TP" vanish when a small picture is searched as it is.
  const goal = Math.max(1280, Math.min(1600, longest));
  const scale = goal / longest;
  const snap = (n: number) => Math.max(32, Math.round((n * scale) / 32) * 32);
  return [snap(width), snap(height)];
}

type Box = [number, number, number, number];

/** Joined-up patches of "this is text", grown back to the size of the letters. */
export function boxesFrom(map: Float32Array, w: number, h: number): Box[] {
  const seen = new Uint8Array(w * h);
  const boxes: Box[] = [];
  const stack: number[] = [];
  for (let i = 0; i < w * h; i += 1) {
    if (seen[i] || map[i] < 0.3) continue;
    let x0 = w, x1 = 0, y0 = h, y1 = 0, count = 0, sum = 0;
    stack.push(i);
    seen[i] = 1;
    while (stack.length > 0) {
      const at = stack.pop()!;
      const x = at % w;
      const y = (at / w) | 0;
      count += 1;
      sum += map[at];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      const near = [x > 0 ? at - 1 : -1, x < w - 1 ? at + 1 : -1, at - w, at + w];
      for (const n of near) {
        if (n >= 0 && n < w * h && !seen[n] && map[n] >= 0.3) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    if (count < 16 || sum / count < 0.5) continue;
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    const grow = (bw * bh * 1.6) / (2 * (bw + bh));
    boxes.push([
      Math.max(0, x0 - grow),
      Math.max(0, y0 - grow),
      Math.min(w, x1 + 1 + grow),
      Math.min(h, y1 + 1 + grow),
    ]);
  }
  return boxes;
}

/** The recogniser's scores turned into text, skipping blanks and repeats. */
export function decode(
  scores: Float32Array,
  steps: number,
  classes: number,
  allowed: { index: number; char: string }[],
): { text: string; confidence: number } {
  let last = 0;
  let text = "";
  let confidence = 1;
  for (let t = 0; t < steps; t += 1) {
    const row = t * classes;
    let best = 0;
    let bestScore = scores[row];
    let bestChar = "";
    for (const { index, char } of allowed) {
      if (scores[row + index] > bestScore) {
        bestScore = scores[row + index];
        best = index;
        bestChar = char;
      }
    }
    if (best !== 0 && best !== last) {
      text += bestChar;
      if (bestScore < confidence) confidence = bestScore;
    }
    last = best;
  }
  return { text: text.trim(), confidence: text ? confidence : 0 };
}

/**
 * Runs of words almost touching on one row. A candle or a gridline behind a
 * label can cut it up, and a decimal point on a cut belongs to neither side.
 */
export function neighbours(words: Word[]): Word[][] {
  const left = [...words].sort((a, b) => a.x0 - b.x0);
  const runs: Word[][] = [];
  const used = new Set<Word>();
  for (const first of left) {
    if (used.has(first)) continue;
    const run = [first];
    for (const w of left) {
      const last = run[run.length - 1];
      if (w === last || used.has(w) || w.x0 <= last.x0) continue;
      const height = Math.max(w.y1 - w.y0, last.y1 - last.y0);
      const apart = Math.abs((w.y0 + w.y1) / 2 - (last.y0 + last.y1) / 2);
      if (w.x0 - last.x1 < height * 0.8 && apart < height * 0.4) run.push(w);
    }
    if (run.length < 2) continue;
    run.forEach((w) => used.add(w));
    runs.push(run);
  }
  return runs;
}

export async function readWords(
  picture: Pixels,
  models: Models,
  onProgress?: (done: number, total: number) => void,
): Promise<Word[]> {
  const [w, h] = detectionSize(picture.width, picture.height);
  const small = resample(picture, 0, 0, picture.width, picture.height, w, h);
  const input = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i += 1) {
    for (let k = 0; k < 3; k += 1) {
      input[k * w * h + i] = (small[i * 3 + k] / 255 - MEAN[k]) / SPREAD[k];
    }
  }
  const found = await models.detect(input, [1, 3, h, w]);
  const boxes = boxesFrom(found.data, w, h);

  // Position 0 is the recogniser's "nothing here"; the space comes last.
  const allowed = [...models.characters, " "]
    .map((char, i) => ({ index: i + 1, char }))
    .filter(({ char }) => ALLOWED.test(char));

  const kx = picture.width / w;
  const ky = picture.height / h;
  const words: Word[] = [];
  const read = async (x0: number, y0: number, x1: number, y1: number): Promise<Word | null> => {
    const bw = x1 - x0;
    const bh = y1 - y0;
    // Text on a chart runs across; a tall thin patch is a candle or a wick.
    if (bh > bw * 1.6 || bh < 5) return null;
    const rw = Math.max(16, Math.min(1200, Math.round((STRIP_HEIGHT * bw) / bh)));
    const strip = resample(picture, x0, y0, bw, bh, rw, STRIP_HEIGHT);
    const n = rw * STRIP_HEIGHT;
    const data = new Float32Array(n * 3);
    for (let p = 0; p < n; p += 1) {
      for (let k = 0; k < 3; k += 1) data[k * n + p] = strip[p * 3 + k] / 127.5 - 1;
    }
    const out = await models.recognise(data, [1, 3, STRIP_HEIGHT, rw]);
    const { text, confidence } = decode(out.data, out.dims[1], out.dims[2], allowed);
    return text ? { text, confidence, x0, y0, x1, y1 } : null;
  };
  for (let i = 0; i < boxes.length; i += 1) {
    const [x0, y0, x1, y1] = boxes[i];
    const word = await read(x0 * kx, y0 * ky, x1 * kx, y1 * ky);
    if (word) words.push(word);
    onProgress?.(i + 1, boxes.length);
  }
  for (const parts of neighbours(words)) {
    const whole = await read(
      Math.min(...parts.map((p) => p.x0)), Math.min(...parts.map((p) => p.y0)),
      Math.max(...parts.map((p) => p.x1)), Math.max(...parts.map((p) => p.y1)),
    );
    if (whole) words.push({ ...whole, parts });
  }
  return words;
}
