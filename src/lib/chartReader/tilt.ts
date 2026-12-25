/**
 * Straightening a photo of a screen.
 *
 * A chart is full of level lines: its grid, its scale, its rows of text. Held
 * straight, they make some rows of the picture very different from the next.
 * The angle that makes that difference largest is how far the photo is tilted.
 */
import type { Pixels, Word } from "./words";

const WIDE = 480;
const MOST = 7;

function greyscale(px: Pixels): { g: Float32Array; w: number; h: number } {
  const k = Math.max(1, px.width / WIDE);
  const w = Math.floor(px.width / k);
  const h = Math.floor(px.height / k);
  const g = new Float32Array(w * h);
  const reach = Math.max(1, Math.floor(k));
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      for (let j = 0; j < reach; j += 1) {
        for (let i = 0; i < reach; i += 1) {
          const at = (Math.floor(y * k + j) * px.width + Math.floor(x * k + i)) * 4;
          sum += px.data[at] + px.data[at + 1] + px.data[at + 2];
        }
      }
      g[y * w + x] = sum / (3 * reach * reach);
    }
  }
  return { g, w, h };
}

/** Degrees the picture is turned clockwise, or 0 when it is straight enough. */
export function tiltOf(px: Pixels): number {
  const { g, w, h } = greyscale(px);
  // the middle only, so the corners of the frame around a photo do not count
  const x0 = Math.floor(w * 0.08), x1 = Math.floor(w * 0.92);
  const levels = (degrees: number): number => {
    const slope = Math.tan((degrees * Math.PI) / 180);
    const top = Math.ceil(h * 0.1), low = Math.floor(h * 0.9);
    const sums = new Float32Array(low - top);
    for (let r = top; r < low; r += 1) {
      let sum = 0, n = 0;
      for (let x = x0; x < x1; x += 1) {
        const y = r + (x - w / 2) * slope;
        const y0 = Math.floor(y);
        if (y0 < 0 || y0 + 1 >= h) continue;
        const t = y - y0;
        sum += g[y0 * w + x] * (1 - t) + g[(y0 + 1) * w + x] * t;
        n += 1;
      }
      sums[r - top] = n ? sum / n : 0;
    }
    let score = 0;
    for (let i = 1; i < sums.length; i += 1) score += (sums[i] - sums[i - 1]) ** 2;
    return score;
  };
  const straight = levels(0);
  let best = 0, most = straight;
  const tryAngle = (a: number) => {
    const s = levels(a);
    if (s > most) { most = s; best = a; }
  };
  for (let a = -MOST; a <= MOST; a += 0.5) tryAngle(a);
  const near = best;
  for (let a = near - 0.4; a <= near + 0.4; a += 0.1) tryAngle(a);
  // Has to be clearly better than straight: turning a good picture costs detail.
  return Math.abs(best) >= 0.35 && most > straight * 1.3 ? Math.round(best * 10) / 10 : 0;
}

/** The picture turned clockwise about its middle, same size, edges carried out. */
export function rotate(px: Pixels, degrees: number): Pixels {
  const { width, height, data } = px;
  const out = new Uint8ClampedArray(width * height * 4);
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  const cx = (width - 1) / 2, cy = (height - 1) / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(width - 1, Math.max(0, cx + (x - cx) * cos + (y - cy) * sin));
      const sy = Math.min(height - 1, Math.max(0, cy - (x - cx) * sin + (y - cy) * cos));
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      const x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
      const tx = sx - x0, ty = sy - y0;
      const at = (y * width + x) * 4;
      for (let k = 0; k < 3; k += 1) {
        const top = data[(y0 * width + x0) * 4 + k] * (1 - tx) + data[(y0 * width + x1) * 4 + k] * tx;
        const low = data[(y1 * width + x0) * 4 + k] * (1 - tx) + data[(y1 * width + x1) * 4 + k] * tx;
        out[at + k] = top * (1 - ty) + low * ty;
      }
      out[at + 3] = 255;
    }
  }
  return { data: out, width, height };
}

/** Where each word is once the picture has been turned by the same amount. */
export function turnWords(words: Word[], px: Pick<Pixels, "width" | "height">, degrees: number): Word[] {
  if (degrees === 0) return words;
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  const cx = (px.width - 1) / 2, cy = (px.height - 1) / 2;
  const turn = (w: Word): Word => {
    const dx = (w.x0 + w.x1) / 2 - cx, dy = (w.y0 + w.y1) / 2 - cy;
    const x = cx + dx * cos - dy * sin, y = cy + dx * sin + dy * cos;
    const half = (w.x1 - w.x0) / 2;
    // The box around a slanted word is taller than the word.
    const box = (w.y1 - w.y0) / 2;
    const up = Math.max(box * 0.6, box - half * Math.abs(sin));
    return {
      ...w, x0: x - half, x1: x + half, y0: y - up, y1: y + up,
      ...(w.parts ? { parts: w.parts.map(turn) } : {}),
    };
  };
  return words.map(turn);
}
