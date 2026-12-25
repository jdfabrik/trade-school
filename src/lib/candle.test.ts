import { describe, expect, it } from "vitest";
import { CHALLENGES, candleFrom, describe as say, smooth } from "./candle";

describe("candles from a drawn path", () => {
  it("keeps the first, highest, lowest and last price", () => {
    expect(candleFrom([50, 70, 20, 60])).toEqual({ o: 50, h: 70, l: 20, c: 60 });
  });
  it("names the shapes", () => {
    expect(say(candleFrom([60, 20, 64])).name).toBe("Long wick below");
    expect(say(candleFrom([40, 80, 36])).name).toBe("Long wick above");
    expect(say(candleFrom([50, 70, 30, 51])).name).toBe("Doji");
    expect(say(candleFrom([20, 80])).name).toBe("Strong up candle");
    expect(say(candleFrom([50, 50])).name).toBe("No movement");
  });
});

describe("the challenges", () => {
  it.each(CHALLENGES.map((c) => [c.id, c] as const))("%s: its own example passes, and a flat line does not", (_, c) => {
    const drawn = smooth(c.example, 61);
    expect(c.passed(drawn, candleFrom(drawn))).toBe(true);
    const flat = Array(61).fill(50);
    expect(c.passed(flat, candleFrom(flat))).toBe(false);
  });
  it("are not all passed by the same drawing", () => {
    for (const a of CHALLENGES.slice(0, 5)) {
      const drawn = smooth(a.example, 61);
      const passes = CHALLENGES.slice(0, 5).filter((c) => c.passed(drawn, candleFrom(drawn)));
      expect(passes.map((c) => c.id)).toEqual([a.id]);
    }
  });
});

describe("found by independent review", () => {
  it("does not count getting half of it back as getting it all back", () => {
    const c = (id: string) => CHALLENGES.find((x) => x.id === id)!;
    for (const [id, path] of [["wick-below", [100, 0, 50]], ["wick-above", [0, 100, 50]]] as const) {
      const drawn = smooth([...path], 61);
      expect(c(id).passed(drawn, candleFrom(drawn)), id).toBe(false);
    }
  });
});
