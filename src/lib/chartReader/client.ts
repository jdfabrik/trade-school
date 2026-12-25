/** The page's side of the reader: hands over a picture, gets back a reading. */
import type { ChartReading } from "./interpret";
import type { Pixels } from "./words";
import type { ReadReply, ReadRequest } from "./worker";

/** What the first read downloads, measured on the live site (compressed). */
export const READER_MEGABYTES = 18;
/** Bigger than this adds time and no accuracy. */
const LONGEST = 2400;

export type Stage =
  | { kind: "loading"; share: number }
  | { kind: "reading"; share: number };

export interface ReadResult {
  reading: ChartReading;
  /** The size the reading's heights are measured in. */
  width: number;
  height: number;
  /** A tilted photo, turned level. Show this one, or the lines will not fit it. */
  straightened?: Blob;
}

let worker: Worker | null = null;
let nextId = 1;

export const readerSupported = (): boolean =>
  typeof Worker !== "undefined" && typeof WebAssembly !== "undefined" && typeof createImageBitmap !== "undefined";

async function decodePicture(blob: Blob): Promise<ImageData> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new Error("That file is not a picture this browser can open.");
  }
  const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("This browser could not open the picture.");
  // A see-through picture would otherwise read as black.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

const readerBase = () =>
  new URL(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/reader`, window.location.origin).href;

const start = () =>
  (worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }));

/**
 * Fetches the reader while the trader is still choosing a picture. Skipped for
 * anyone who has asked their browser to save data; it then waits for a picture.
 */
export function warmUp(): void {
  const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  if (worker || saving || !readerSupported()) return;
  const request: ReadRequest = { id: nextId++, base: readerBase() };
  start().postMessage(request);
}

async function toBlob({ data, width, height }: Pixels): Promise<Blob | undefined> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? undefined), "image/jpeg", 0.9));
}

export async function readChart(
  blob: Blob,
  options: { signal?: AbortSignal; onStage?: (s: Stage) => void } = {},
): Promise<ReadResult> {
  const { signal, onStage } = options;
  if (!readerSupported()) throw new Error("This browser could not run the reader.");
  const picture = await decodePicture(blob);
  signal?.throwIfAborted();
  const using = start();
  const id = nextId++;
  const { width, height } = picture;

  return new Promise<ReadResult>((resolve, reject) => {
    const finish = () => {
      using.removeEventListener("message", onMessage);
      using.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
    };
    const onMessage = (e: MessageEvent<ReadReply>) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.kind === "loading") onStage?.({ kind: "loading", share: m.loaded / m.total });
      else if (m.kind === "reading") onStage?.({ kind: "reading", share: m.done / Math.max(1, m.total) });
      else {
        finish();
        if (m.kind === "done") {
          const { reading } = m;
          if (!m.straightened) resolve({ reading, width, height });
          else toBlob(m.straightened).then((b) => resolve({ reading, width, height, ...(b ? { straightened: b } : {}) }), reject);
        }
        else reject(new Error(m.message));
      }
    };
    const onError = () => {
      finish();
      using.terminate();
      if (worker === using) worker = null;
      reject(new Error("This browser could not run the reader."));
    };
    const onAbort = () => {
      finish();
      reject(signal!.reason);
    };
    using.addEventListener("message", onMessage);
    using.addEventListener("error", onError);
    signal?.addEventListener("abort", onAbort);
    const request: ReadRequest = {
      id,
      base: readerBase(),
      picture: { data: picture.data, width, height },
    };
    using.postMessage(request, [picture.data.buffer]);
  });
}
