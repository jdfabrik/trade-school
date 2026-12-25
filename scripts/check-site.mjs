/*
 * Last look at the built site before it is published. Each check is here
 * because the mistake it catches has reached the live site or nearly did.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const out = "out";
const problems = [];
const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
})(out);

for (const f of files) {
  if (!/\.(html|xml|txt|webmanifest)$/.test(f)) continue;
  if (readFileSync(f, "utf8").includes("localhost:3100")) problems.push(`${f} points at localhost`);
}
for (const f of ["find-text.onnx", "read-text.onnx", "characters.txt", "runtime.wasm", "runtime.mjs", "NOTICE.txt"]) {
  if (!existsSync(join(out, "reader", f))) problems.push(`the chart reader is missing ${f}`);
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`checked ${files.length} files: ready to publish`);
