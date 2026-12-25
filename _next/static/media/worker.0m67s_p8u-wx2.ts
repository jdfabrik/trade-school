/**
 * Runs the reader off the main thread, so the page never freezes while a
 * chart is being read. The files it needs come from this site and are kept in
 * the browser's cache after the first time.
 */
import * as ort from "onnxruntime-web/wasm";
import { interpret, type ChartReading } from "./interpret";
import { rotate, tiltOf, turnWords } from "./tilt";
import { readWords, type Models, type Pixels } from "./words";

export interface ReadRequest {
  id: number;
  base: string;
  /** Left out to get the reader ready before there is a picture. */
  picture?: Pixels;
}

export type ReadReply =
  | { id: number; kind: "loading"; loaded: number; total: number }
  | { id: number; kind: "reading"; done: number; total: number }
  /** `straightened` is the picture the reading's heights refer to, when it was turned. */
  | { id: number; kind: "done"; reading: ChartReading; straightened?: Pixels }
  | { id: number; kind: "failed"; message: string };

const CACHE = "ts-chart-reader-v1";
/** Close enough for a progress bar; the server may not say. */
const SIZES = { "find-text.onnx": 4_745_517, "read-text.onnx": 10_822_323, "runtime.wasm": 14_848_852 };
const TOTAL = Object.values(SIZES).reduce((a, b) => a + b, 0);

/** Whoever is waiting is told how the download is going, even if it began early. */
let waiting = 0;
let share = { loaded: 0, total: TOTAL };

const post = (m: ReadReply) => (self as unknown as Worker).postMessage(m);

async function fetchFile(url: string, onBytes: (n: number) => void): Promise<Uint8Array> {
  const cache = await caches.open(CACHE).catch(() => null);
  let response = await cache?.match(url);
  const fresh = !response;
  if (!response) response = await fetch(url);
  if (!response.ok || !response.body) throw new Error("download");
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
    onBytes(value.length);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  if (fresh && cache) {
    // Being unable to keep it only means downloading it again next time.
    await cache.put(url, new Response(all)).catch(() => undefined);
  }
  return all;
}

let ready: Promise<Models> | null = null;

async function load(base: string): Promise<Models> {
  let loaded = 0;
  const onBytes = (n: number) => {
    loaded += n;
    share = { loaded: Math.min(loaded, TOTAL), total: TOTAL };
    post({ id: waiting, kind: "loading", ...share });
  };
  const [find, read, wasm, characters] = await Promise.all([
    fetchFile(`${base}/find-text.onnx`, onBytes),
    fetchFile(`${base}/read-text.onnx`, onBytes),
    fetchFile(`${base}/runtime.wasm`, onBytes),
    fetchFile(`${base}/characters.txt`, () => undefined),
  ]);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = wasm.buffer as ArrayBuffer;
  ort.env.wasm.wasmPaths = { mjs: `${base}/runtime.mjs` };
  const session = async (bytes: Uint8Array) => {
    const s = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] });
    return async (data: Float32Array, dims: number[]) => {
      const out = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", data, dims) });
      const t = out[s.outputNames[0]];
      return { data: t.data as Float32Array, dims: t.dims };
    };
  };
  return {
    detect: await session(find),
    recognise: await session(read),
    characters: new TextDecoder().decode(characters).replace(/\n$/, "").split("\n"),
  };
}

self.onmessage = async (event: MessageEvent<ReadRequest>) => {
  const { id, base, picture } = event.data;
  try {
    waiting = id;
    if (ready) post({ id, kind: "loading", ...share });
    ready ??= load(base);
    const models = await ready;
    if (!picture) return;
    // The text is read from the picture as it came, because turning it blurs small
    // digits; only the lines and boxes are looked for in the level one.
    const tilt = tiltOf(picture);
    const straight = tilt === 0 ? picture : rotate(picture, -tilt);
    const words = await readWords(picture, models, (done, total) =>
      post({ id, kind: "reading", done, total }),
    );
    post({
      id,
      kind: "done",
      reading: interpret(turnWords(words, picture, -tilt), straight),
      ...(tilt === 0 ? {} : { straightened: straight }),
    });
  } catch (error) {
    ready = null; // so another try starts clean
    post({
      id,
      kind: "failed",
      message:
        error instanceof Error && (error.message === "download" || error.name === "TypeError")
          ? "The reader could not be downloaded. Check your connection and try again."
          : "This browser could not run the reader.",
    });
  }
};
