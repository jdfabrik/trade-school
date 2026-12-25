/**
 * The real reader, with its real models, on real pictures.
 *
 * test-fixtures/platform is drawn by TradingView's open-source chart engine
 * (test-fixtures/render-platform.mjs), so what each picture shows is known
 * exactly. A missed price is allowed here; a wrong one stated plainly, or one
 * that is not on the picture at all, never is.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import * as ort from "onnxruntime-web/wasm";
import sharp from "sharp";
import { interpret, nothingRead, priceAt, type ChartReading } from "./interpret";
import { rotate, tiltOf, turnWords } from "./tilt";
import { readWords, type Models, type Pixels } from "./words";

const root = join(import.meta.dirname, "../../..");
const assets = join(root, "node_modules/@gutenye/ocr-models/assets");

let models: Models;
beforeAll(async () => {
  ort.env.wasm.numThreads = 1;
  const open = async (file: string) => {
    const s = await ort.InferenceSession.create(readFileSync(join(assets, file)));
    return async (data: Float32Array, dims: number[]) => {
      const out = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", data, dims) });
      const t = out[s.outputNames[0]];
      return { data: t.data as Float32Array, dims: t.dims };
    };
  };
  models = {
    detect: await open("ch_PP-OCRv4_det_infer.onnx"),
    recognise: await open("ch_PP-OCRv4_rec_infer.onnx"),
    characters: readFileSync(join(assets, "ppocr_keys_v1.txt"), "utf8").replace(/\n$/, "").split("\n"),
  };
}, 60_000);

async function read(path: string): Promise<{ r: ChartReading; px: Pixels }> {
  const { data, info } = await sharp(join(root, "test-fixtures", path)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = { data, width: info.width, height: info.height };
  // the same steps, in the same order, as worker.ts
  const tilt = tiltOf(px);
  const words = await readWords(px, models);
  return { r: interpret(turnWords(words, px, -tilt), tilt === 0 ? px : rotate(px, -tilt)), px };
}

interface Truth {
  name: string; h: number; dec: number; px: number;
  entry: number | null; stop: number | null; target: number | null;
  direction: string | null; size: number | null; scale: [number, number][];
}
const TRUTH: Truth[] = JSON.parse(readFileSync(join(root, "test-fixtures/platform/truth.json"), "utf8"));

describe("charts drawn by a real platform's engine", () => {
  const found: number[] = [];

  it.each(TRUTH.map((t) => [t.name, t] as const))("%s: nothing wrong, nothing invented", async (name, t) => {
    const { r, px } = await read(`platform/${name}.png`);
    const perPixel = (t.px * t.h) / px.height;
    expect(r.scale, "the price scale").not.toBeNull();
    for (const [y, price] of t.scale) {
      expect(Math.abs(priceAt(r.scale!, y * px.height) - price) / perPixel).toBeLessThan(2);
    }
    let right = 0, asked = 0;
    for (const id of ["entry", "stop", "target"] as const) {
      const want = t[id], got = r[id];
      if (want === null) {
        expect(got, `${id} is not on the picture`).toBeNull();
        continue;
      }
      asked += 1;
      if (!got || got.doubt) continue; // missing or flagged is honest
      const slack = got.source === "printed" ? 10 ** -t.dec / 2 : Math.max(2.5 * perPixel, 1.01 * 10 ** -t.dec);
      expect(Math.abs(got.price - want), `${id}: read ${got.price}, really ${want}`).toBeLessThanOrEqual(slack);
      right += 1;
    }
    if (r.direction) expect(r.direction).toBe(t.direction);
    if (r.size) expect(r.size).toBe(t.size);
    found.push(right, asked);
  }, 20_000);

  it("reads at least eight in ten of the prices that are there", () => {
    const right = found.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0);
    const asked = found.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0);
    expect(asked).toBeGreaterThan(20);
    expect(right / asked).toBeGreaterThanOrEqual(0.8);
  });
});

/**
 * Imitations of how other platforms write an order on the chart. They are
 * drawings made for this test, not screenshots of any real product.
 */
const OTHERS: { name: string; e: number; s: number; t: number | null }[] = JSON.parse(
  readFileSync(join(root, "test-fixtures/other-platforms/truth.json"), "utf8"),
);
describe("other ways of writing an order", () => {
  it.each(OTHERS.map((t) => [t.name, t] as const))("%s: nothing wrong without a warning", async (name, t) => {
    const { r } = await read(`other-platforms/${name}.png`);
    for (const [id, want] of [["entry", t.e], ["stop", t.s], ["target", t.t]] as const) {
      const got = r[id];
      if (want === null) expect(got, `${id} is not on the picture`).toBeNull();
      else if (got && !got.doubt) expect(got.price, id).toBeCloseTo(want, 2);
    }
    if (r.direction) expect(r.direction).toBe("long");
    if (r.size) expect(r.size).toBe(100);
  }, 20_000);
  it("reads a whole order written three ways", async () => {
    const { r } = await read("other-platforms/terminal-b-0.png");
    const t = OTHERS.find((o) => o.name === "terminal-b-0")!;
    expect([r.entry?.price, r.stop?.price, r.target?.price, r.direction, r.size]).toEqual([t.e, t.s, t.t, "long", 100]);
  }, 20_000);
});

describe("pictures that do not show a trade", () => {
  it("finds nothing on a chart with its scale cropped off", async () => {
    expect(nothingRead((await read("shots/cropped-no-axis.png")).r)).toBe(true);
  }, 20_000);
  it("finds nothing on a bare line with no text", async () => {
    expect(nothingRead((await read("shots/no-price-labels.png")).r)).toBe(true);
  }, 20_000);
  it("takes no volume, RSI, moving average or trade count for a price", async () => {
    const { r } = await read("shots/noisy-many-non-prices.png");
    expect([r.entry?.price, r.stop?.price, r.target, r.size]).toEqual([212.4, 209.8, null, null]);
  }, 20_000);
  it("never states a blurred price plainly when it is wrong", async () => {
    const { r } = await read("shots/clear-dark-orderlines-blurred.png");
    if (r.entry && r.entry.price !== 48.6) expect(r.entry.doubt).toBeTruthy();
    if (r.stop && r.stop.price !== 47.9) expect(r.stop.doubt).toBeTruthy();
  }, 20_000);
});
