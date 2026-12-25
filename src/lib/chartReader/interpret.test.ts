import { turnWords } from "./tilt";
import { describe, expect, it } from "vitest";
import { findScale, interpret, nothingRead, parsePrice, priceAt } from "./interpret";
import type { Pixels, Word } from "./words";

/** A dark empty picture to put words on. */
function blank(width = 900, height = 480): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) data.set([19, 23, 34, 255], i * 4);
  return { data, width, height };
}
function row(px: Pixels, y: number, rgb: [number, number, number], x0 = 0, x1 = px.width - 80) {
  for (let x = x0; x < x1; x += 1) px.data.set([...rgb, 255], (y * px.width + x) * 4);
}
const word = (text: string, x: number, y: number, confidence = 0.99): Word => ({
  text, confidence, x0: x, x1: x + text.length * 7, y0: y - 7, y1: y + 7,
});
/** Labels every 100 pixels: 50.00 at 40 down to 46.00 at 440, a cent a pixel. */
const axis = () => [50, 49, 48, 47, 46].map((p, i) => word(p.toFixed(2), 840, 40 + i * 100));

describe("numbers", () => {
  it("reads plain, thousands and currency", () => {
    expect(parsePrice("47.90")).toEqual({ value: 47.9, decimals: 2 });
    expect(parsePrice("61,905.9")).toEqual({ value: 61905.9, decimals: 1 });
    expect(parsePrice("$1,200")).toEqual({ value: 1200, decimals: 0 });
  });
  it("refuses anything that is not plainly one price", () => {
    for (const t of ["145.7K", "+0.47", "12:30", "0.71%", "49,25", "1.2.3", "-5", "", "0"]) {
      expect(parsePrice(t), t).toBeNull();
    }
  });
});

describe("the price scale", () => {
  it("is worked out from the labels, ignoring one misread", () => {
    const words = [...axis().slice(0, 4), word("16.00", 840, 440)];
    const s = findScale(words, 480)!.scale;
    expect(s.labels).toBe(4);
    expect(priceAt(s, 140)).toBeCloseTo(49, 5);
  });
  it("is not invented from three rows of a small table", () => {
    const rows = [word("131.25", 700, 60), word("129.80", 700, 75), word("128.35", 700, 90)];
    expect(findScale(rows, 480)).toBeNull();
  });
  it("handles a percentage scale", () => {
    const words = [100, 80, 64, 51.2, 40.96].map((p, i) => word(p.toFixed(2), 840, 40 + i * 100));
    const s = findScale(words, 480)!.scale;
    expect(s.log).toBe(true);
    expect(priceAt(s, 240)).toBeCloseTo(64, 1);
  });
});

describe("a printed price is checked against where its line sits", () => {
  it("accepts one that agrees", () => {
    const px = blank();
    row(px, 180, [242, 54, 69]);
    const r = interpret([...axis(), word("STOP 48.60", 10, 180)], px);
    expect(r.stop).toMatchObject({ price: 48.6, source: "printed" });
    expect(r.stop!.doubt).toBeUndefined();
  });
  it("catches a blurred 48.60 that reads as 48.80, and says so", () => {
    const px = blank();
    row(px, 180, [242, 54, 69]);
    const r = interpret([...axis(), word("STOP 48.80", 10, 180, 0.55)], px);
    expect(r.stop!.price).toBeCloseTo(48.6, 1);
    expect(r.stop!.doubt).toMatch(/hard to read/i);
  });
  it("catches one that was read with confidence but is far from its line", () => {
    const px = blank();
    row(px, 180, [242, 54, 69]);
    const r = interpret([...axis(), word("STOP 46.60", 10, 180, 0.99)], px);
    expect(r.stop!.price).toBeCloseTo(48.6, 1);
    expect(r.stop!.doubt).toBeTruthy();
  });
});

describe("the green and red boxes of a planned trade", () => {
  const boxes = (greenAbove: boolean) => {
    const px = blank();
    const [a, b]: [number, number, number][] = greenAbove ? [[17, 49, 53], [64, 29, 41]] : [[64, 29, 41], [17, 49, 53]];
    for (let y = 100; y < 200; y += 1) row(px, y, a, 300, 600);
    for (let y = 200; y < 250; y += 1) row(px, y, b, 300, 600);
    return px;
  };
  it("gives entry, stop, target and side for a buy", () => {
    const r = interpret(axis(), boxes(true));
    expect(r.direction).toBe("long");
    expect(r.entry!.price).toBeCloseTo(48.4, 1);
    expect(r.target!.price).toBeCloseTo(49.4, 1);
    expect(r.stop!.price).toBeCloseTo(47.9, 1);
    expect(r.ratio).toBeCloseTo(2, 1);
  });
  it("reads the other way up as a short sale", () => {
    const r = interpret(axis(), boxes(false));
    expect(r.direction).toBe("short");
    expect(r.stop!.price).toBeGreaterThan(r.entry!.price);
  });
  it("still gives reward against risk when the scale is missing", () => {
    const r = interpret([], boxes(true));
    expect(r.entry).toBeNull();
    expect(r.ratio).toBeCloseTo(2, 1);
  });
});

describe("what it will not guess", () => {
  it("does not work out buy or sell from the stop", () => {
    const px = blank();
    const r = interpret([...axis(), word("ENTRY 49.00", 10, 140), word("STOP 48.00", 10, 240)], px);
    expect(r.direction).toBeNull();
  });
  it("does not take a platform's BUY and SELL buttons for a side", () => {
    const r = interpret([...axis(), word("SELL", 70, 90), word("BUY", 190, 90)], blank());
    expect(r.direction).toBeNull();
  });
  it("finds nothing on an empty picture", () => {
    expect(nothingRead(interpret([], blank()))).toBe(true);
  });
});

describe("found by independent review", () => {
  it("does not pair a STOP label with a number on the far side of the chart", () => {
    const r = interpret([...axis(), word("STOP", 10, 140)], blank());
    expect(r.stop).toBeNull();
  });
  it("measures a STOP label that has a line but no price, and says it did", () => {
    const px = blank();
    row(px, 180, [242, 54, 69]);
    const r = interpret([...axis(), word("STOP", 10, 180)], px);
    expect(r.stop!.price).toBeCloseTo(48.6, 1);
    expect(r.stop!.source).toBe("measured");
    expect(r.stop!.doubt).toMatch(/no price/i);
  });
  it("keeps the cents when the scale only prints whole dollars", () => {
    const whole = [50, 49, 48, 47, 46].map((p, i) => word(String(p), 840, 40 + i * 100));
    const px = blank();
    for (let y = 100; y < 200; y += 1) row(px, y, [17, 49, 53], 300, 600);
    for (let y = 200; y < 250; y += 1) row(px, y, [64, 29, 41], 300, 600);
    const r = interpret(whole, px);
    expect(r.scale!.decimals).toBe(2);
    expect(r.entry!.price).toBeCloseTo(48.4, 1);
    expect(r.stop!.price).toBeCloseTo(47.9, 1);
  });
  it("does not let a line near by vouch for digits it could barely read", () => {
    const px = blank();
    row(px, 180, [242, 54, 69]);
    const r = interpret([...axis(), word("STOP 48.58", 10, 180, 0.1)], px);
    expect(r.stop!.doubt).toBeTruthy();
  });
});

describe("found on the second review", () => {
  it("does not reach across the chart for a number when there is no scale either", () => {
    const r = interpret([word("50.00", 840, 40), word("49.00", 840, 140), word("STOP", 10, 140)], blank());
    expect(r.stop).toBeNull();
  });
  it("passes a shaky scale's doubt on to everything measured with it", () => {
    const shaky = axis().map((w) => ({ ...w, confidence: 0.55 }));
    const px = blank();
    for (let y = 100; y < 200; y += 1) row(px, y, [17, 49, 53], 300, 600);
    for (let y = 200; y < 250; y += 1) row(px, y, [64, 29, 41], 300, 600);
    const r = interpret(shaky, px);
    expect(r.scale!.sure).toBe(false);
    for (const p of [r.entry, r.stop, r.target]) expect(p!.doubt).toMatch(/scale/i);
  });
  it("questions a confident price that no line sits at", () => {
    const px = blank();
    row(px, 180, [242, 54, 69]);
    expect(interpret([...axis(), word("STOP 48.70", 10, 180)], px).stop!.doubt).toBeTruthy();
  });
  it("accepts a label nudged away from its line, because the line is where the price says", () => {
    const px = blank();
    row(px, 180, [242, 54, 69]);
    const r = interpret([...axis(), word("STOP 48.60", 10, 192)], px);
    expect(r.stop).toMatchObject({ price: 48.6, source: "printed" });
    expect(r.stop!.doubt).toBeUndefined();
  });
});

describe("the ways different platforms write an order", () => {
  const read = (...tags: [string, number][]) => {
    const px = blank();
    for (const [, y] of tags) row(px, y + 8, [200, 60, 60]);
    return interpret([...axis(), ...tags.map(([t, y]) => word(t, 8, y))], px);
  };
  // prices sit 8 pixels under their text here: 48.92 is at 148, 47.92 at 248, 49.92 at 48
  it("+100 @48.92, with STP and LMT orders around it", () => {
    const r = read(["+100 @48.92", 140], ["-100 47.92 STP", 240], ["-100 49.92 LMT", 40]);
    expect([r.entry?.price, r.stop?.price, r.target?.price, r.direction, r.size]).toEqual([48.92, 47.92, 49.92, "long", 100]);
  });
  it("-100 @ is a short sale", () => {
    expect(read(["-100 @48.92", 140]).direction).toBe("short");
  });
  it("buy 0.50 at 48.92: a side and an entry, and lots are not shares", () => {
    const r = read(["buy 0.50 at 48.92", 140]);
    expect([r.entry?.price, r.direction, r.size]).toEqual([48.92, "long", null]);
  });
  it("Avg cost $48.92, and Position 100 48.92", () => {
    expect(read(["Avg cost $48.92", 140]).entry?.price).toBe(48.92);
    const r = read(["Position 100 48.92", 140]);
    expect([r.entry?.price, r.size]).toEqual([48.92, 100]);
  });
  it("does not take a limit order on the same side for a target", () => {
    expect(read(["+100 @48.92", 140], ["+100 47.92 LMT", 240]).target).toBeNull();
  });
  it("takes unnamed lines either side of a known buy as its stop and target, and says so", () => {
    const px = blank();
    for (const y of [48, 148, 248]) row(px, y, [240, 50, 50]);
    const r = interpret([...axis(), word("buy 0.50 at 48.92", 8, 140)], px);
    expect(r.stop!.price).toBeCloseTo(47.92, 1);
    expect(r.target!.price).toBeCloseTo(49.92, 1);
    expect(r.stop!.doubt && r.target!.doubt).toBeTruthy();
  });
  it("leaves them alone when it cannot tell which is which", () => {
    const px = blank();
    for (const y of [148, 248, 300]) row(px, y, [240, 50, 50]);
    const r = interpret([...axis(), word("buy 0.50 at 48.92", 8, 140)], px);
    expect(r.stop).toBeNull();
  });
});

describe("orders that were read in pieces", () => {
  const read = (words: ReturnType<typeof word>[], rows: number[]) => {
    const px = blank();
    for (const y of rows) row(px, y, [200, 60, 60]);
    return interpret([...axis(), ...words], px);
  };
  it("joins buy and 0.50 at 48.92 when they sit side by side", () => {
    const side = word("buy", 8, 140);
    const r = read([side, word("0.50 at 48.92", side.x1 + 2, 140)], [148]);
    expect([r.entry?.price, r.direction]).toEqual([48.92, "long"]);
  });
  it("reads a dollar sign that came out as an S", () => {
    expect(read([word("Avg cost S48.92", 8, 140)], [148]).entry?.price).toBe(48.92);
  });
  it("takes an unsigned limit order on the profit side as the target, never one on the other side", () => {
    expect(read([word("+100 @48.92", 8, 140), word("100 49.92 LMT", 8, 40)], [148, 48]).target?.price).toBe(49.92);
    expect(read([word("+100 @48.92", 8, 140), word("100 47.92 LMT", 8, 240)], [148, 248]).target).toBeNull();
  });
});

describe("a label cut into pieces by the chart behind it", () => {
  const pieces = [word("+100", 8, 140), word("@48", 45, 140), word("92", 75, 140)];
  const px = blank();
  row(px, 148, [200, 60, 60]);
  it("uses the whole label read again, in place of its pieces", () => {
    const whole = { ...word("+100 @48.92", 8, 140), parts: pieces };
    const r = interpret([...axis(), ...pieces, whole], px);
    expect([r.entry?.price, r.direction, r.size]).toEqual([48.92, "long", 100]);
  });
  it("ignores a joined reading that is not an order", () => {
    const stop = word("STOP", 8, 140), price = word("48.92", 45, 140);
    const r = interpret([...axis(), stop, price, { ...word("ST0 48.42", 8, 140), parts: [stop, price] }], px);
    expect(r.stop?.price).toBe(48.92);
  });
  it("reads STF as a stop order, which is how small print often comes out", () => {
    expect(interpret([...axis(), word("-100 48.92 STF", 8, 140)], px).stop?.price).toBe(48.92);
  });
});

describe("which line belongs to a label", () => {
  it("prefers the line through the label to a nearer-priced one just past it", () => {
    const px = blank();
    row(px, 180, [242, 54, 69]);
    row(px, 191, [242, 54, 69]);
    const r = interpret([...axis(), word("STOP 48.60", 10, 180)], px);
    expect(r.stop).toMatchObject({ price: 48.6, source: "printed" });
    expect(r.stop!.doubt).toBeUndefined();
  });
});

describe("found on the third review", () => {
  const read = (...tags: [string, number][]) => {
    const px = blank();
    for (const [, y] of tags) row(px, y + 8, [200, 60, 60]);
    return interpret([...axis(), ...tags.map(([t, y]) => word(t, 8, y))], px);
  };
  it("drops the pieces of a label on a tilted photo too", () => {
    const parts = [word("+100 @48", 8, 140), word(".92", 70, 140)];
    const all = [...parts, { ...word("+100 @48.92", 8, 140), parts }];
    expect(interpret(turnWords(all, blank(), -3), blank()).entry?.price).toBe(48.92);
  });
  it("does not take a stop order that would add to the trade for its stop", () => {
    expect(read(["+100 @48.92", 140], ["+100 49.92 STP", 40]).stop).toBeNull();
  });
  it("asks about any order whose side could not be read", () => {
    expect(read(["+100 @48.92", 140], ["100 49.92 LMT", 40]).target!.doubt).toBeTruthy();
    expect(read(["+100 @48.92", 140], ["100 49.92 STP", 40]).stop!.doubt).toBeTruthy();
    expect(read(["+100 @48.92", 140], ["-100 47.92 STP", 240]).stop!.doubt).toBeUndefined();
  });
  it("does not call 1.00 lots one share", () => {
    expect(read(["buy 1.00 at 48.92", 140]).size).toBeNull();
  });
});
