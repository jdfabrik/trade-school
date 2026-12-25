import { describe, expect, it } from "vitest";
import { rotate, tiltOf, turnWords } from "./tilt";
import type { Pixels } from "./words";

/** A dark chart with gridlines and a rising line of candles. */
function chart(): Pixels {
  const width = 800, height = 480;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const grid = y % 60 === 30;
      const candle = x % 14 < 8 && Math.abs(y - (400 - x * 0.4)) < 14;
      data.set(candle ? [38, 166, 154, 255] : grid ? [70, 76, 90, 255] : [19, 23, 34, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

describe("straightening a photo of a screen", () => {
  it("leaves a straight chart alone, even one that trends", () => {
    expect(tiltOf(chart())).toBe(0);
  });
  it.each([2, -3, 1])("measures a %s degree tilt and undoes it", (angle) => {
    const tilted = rotate(chart(), angle);
    const found = tiltOf(tilted);
    expect(found).toBeCloseTo(angle, 0);
    expect(Math.abs(found - angle)).toBeLessThan(0.3);
    expect(tiltOf(rotate(tilted, -found))).toBe(0);
  });
});

describe("turning word positions instead of the picture", () => {
  it("puts a word where the straightened picture has it", () => {
    // A bright dot stands in for a word: find it after turning the picture.
    const px = chart();
    px.data.fill(0);
    for (let y = 98; y < 103; y += 1) for (let x = 698; x < 703; x += 1) px.data.set([255, 255, 255, 255], (y * px.width + x) * 4);
    const turned = rotate(px, -3);
    let sx = 0, sy = 0, n = 0;
    for (let y = 0; y < px.height; y += 1) for (let x = 0; x < px.width; x += 1) if (turned.data[(y * px.width + x) * 4] > 128) { sx += x; sy += y; n += 1; }
    const [w] = turnWords([{ text: "x", confidence: 1, x0: 690, x1: 710, y0: 94, y1: 106 }], px, -3);
    expect((w.x0 + w.x1) / 2).toBeCloseTo(sx / n, 0);
    expect((w.y0 + w.y1) / 2).toBeCloseTo(sy / n, 0);
  });
});
