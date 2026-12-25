/*
 * Put the picture reader's files where the site can serve them itself.
 *
 * They come from two npm packages pinned in package-lock.json, are far too big
 * to commit, and must be served from this site so that reading a chart never
 * contacts anyone else.
 */
import { copyFileSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "reader");
mkdirSync(out, { recursive: true });

const models = join(root, "node_modules/@gutenye/ocr-models/assets");
const runtime = join(root, "node_modules/onnxruntime-web/dist");
const files = [
  [join(models, "ch_PP-OCRv4_det_infer.onnx"), "find-text.onnx"],
  [join(models, "ch_PP-OCRv4_rec_infer.onnx"), "read-text.onnx"],
  [join(models, "ppocr_keys_v1.txt"), "characters.txt"],
  [join(runtime, "ort-wasm-simd-threaded.wasm"), "runtime.wasm"],
  [join(runtime, "ort-wasm-simd-threaded.mjs"), "runtime.mjs"],
];
let total = 0;
for (const [from, to] of files) {
  copyFileSync(from, join(out, to));
  total += statSync(from).size;
}
writeFileSync(
  join(out, "NOTICE.txt"),
  `The chart reader on this site runs in your browser and uses:

PP-OCRv4 text models (find-text.onnx, read-text.onnx, characters.txt)
  Copyright PaddlePaddle Authors. Apache License 2.0.
  https://github.com/PaddlePaddle/PaddleOCR
  Converted files from @gutenye/ocr-models (MIT).

ONNX Runtime Web (runtime.wasm, runtime.mjs)
  Copyright Microsoft Corporation. MIT License.
  https://github.com/microsoft/onnxruntime
`,
);
console.log(`chart reader files: ${(total / 1e6).toFixed(1)} MB in public/reader`);
