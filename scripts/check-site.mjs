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
// A link preview at the wrong address fails without a sound: the link just looks bare.
const site = process.env.NEXT_PUBLIC_SITE_URL;
if (!site) problems.push("no site address: run this through npm run build:site");
else {
  for (const f of files.filter((f) => f.endsWith(".html"))) {
    const image = /<meta property="og:image" content="([^"]+)"/.exec(readFileSync(f, "utf8"))?.[1];
    const path = image?.startsWith(`${site}/`) ? image.slice(site.length + 1).split("?")[0] : null;
    if (!path || !existsSync(join(out, path))) problems.push(`${f} has a link preview that will not load: ${image}`);
  }
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`checked ${files.length} files: ready to publish`);
