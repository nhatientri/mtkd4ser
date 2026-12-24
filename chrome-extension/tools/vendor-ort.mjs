// Copies the onnxruntime-web files the extension loads into vendor/ (gitignored).
// MV3 forbids remote code, so the runtime ships inside the extension.
//   npm install --no-save onnxruntime-web@<version in package.json> && npm run vendor
import {copyFileSync, mkdirSync, readFileSync} from "node:fs";

const readVersion = (url, key) => JSON.parse(readFileSync(url, "utf8"))[key];

const dist = new URL("../node_modules/onnxruntime-web/dist/", import.meta.url);
const vendor = new URL("../vendor/", import.meta.url);
const files = ["ort.all.min.mjs", "ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"];
const pinned = readVersion(new URL("../package.json", import.meta.url), "onnxruntimeWeb");
const version = readVersion(new URL("../package.json", dist), "version");
if (version !== pinned) {
  console.error(`onnxruntime-web ${version} is installed, but ${pinned} is pinned: `
    + `npm install --no-save onnxruntime-web@${pinned}`);
  process.exit(1);
}
mkdirSync(vendor, {recursive: true});
for (const file of files) copyFileSync(new URL(file, dist), new URL(file, vendor));
console.log(`vendored onnxruntime-web ${version}: ${files.join(", ")}`);
