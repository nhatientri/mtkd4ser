// Downloads the pinned Silero VAD v6.3 ONNX model and MIT license into vendor/ (gitignored).
// MV3 forbids remote code, so the model ships inside the extension.
//   npm run vendor:vad
import {createHash} from "node:crypto";
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";

export const SILERO_VAD_VERSION = "v6.3";
export const SILERO_VAD_COMMIT = "63d4a2a7bfce8cd9bb39ed8fa0afcb5236d73e01";
export const SILERO_VAD_MODEL_URL =
  "https://raw.githubusercontent.com/snakers4/silero-vad/v6.3/src/silero_vad/data/silero_vad.onnx";
export const SILERO_VAD_LICENSE_URL =
  "https://raw.githubusercontent.com/snakers4/silero-vad/v6.3/LICENSE";
export const SILERO_VAD_BYTES = 2_204_103;
export const SILERO_VAD_SHA256 = "f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31";

export function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

export function verifyModelBuffer(buffer) {
  if (buffer.byteLength !== SILERO_VAD_BYTES) {
    throw new Error(`silero_vad.onnx size mismatch: expected ${SILERO_VAD_BYTES} bytes, got ${buffer.byteLength}`);
  }
  const actual = sha256Hex(buffer);
  if (actual !== SILERO_VAD_SHA256) {
    throw new Error(`silero_vad.onnx SHA-256 mismatch: expected ${SILERO_VAD_SHA256}, got ${actual}`);
  }
  return {bytes: buffer.byteLength, sha256: actual};
}

async function fetchBuffer(url, fetchImpl) {
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${response.status} ${response.statusText}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function writeAtomic(targetUrl, data) {
  const tempUrl = new URL(`${targetUrl.href}.tmp-${process.pid}-${Date.now()}`);
  try {
    writeFileSync(tempUrl, data);
    renameSync(tempUrl, targetUrl);
  } catch (error) {
    rmSync(tempUrl, {force: true});
    throw error;
  }
}

export async function ensureSileroVad({
  vendorDir = new URL("../vendor/", import.meta.url),
  fetchImpl = globalThis.fetch,
} = {}) {
  mkdirSync(vendorDir, {recursive: true});
  const modelUrl = new URL("silero_vad.onnx", vendorDir);
  const licenseUrl = new URL("SILERO_VAD_LICENSE.txt", vendorDir);

  let modelValid = false;
  if (existsSync(modelUrl)) {
    try {
      verifyModelBuffer(readFileSync(modelUrl));
      modelValid = true;
    } catch {
      modelValid = false;
    }
  }

  const licenseValid = existsSync(licenseUrl) && readFileSync(licenseUrl, "utf8").trim().length > 0;

  if (!modelValid) {
    const modelBuf = await fetchBuffer(SILERO_VAD_MODEL_URL, fetchImpl);
    verifyModelBuffer(modelBuf);
    writeAtomic(modelUrl, modelBuf);
  }

  if (!licenseValid) {
    const licenseBuf = await fetchBuffer(SILERO_VAD_LICENSE_URL, fetchImpl);
    const licenseText = licenseBuf.toString("utf8");
    if (!licenseText.includes("MIT License")) {
      throw new Error("SILERO_VAD_LICENSE.txt validation failed: expected MIT License text");
    }
    writeAtomic(licenseUrl, licenseBuf);
  }

  return {
    modelPath: fileURLToPath(modelUrl),
    licensePath: fileURLToPath(licenseUrl),
    bytes: SILERO_VAD_BYTES,
    sha256: SILERO_VAD_SHA256,
    cached: modelValid && licenseValid,
  };
}

const isCli = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  ensureSileroVad()
    .then(result => {
      const status = result.cached ? "verified existing" : "vendored";
      console.log(`${status} silero_vad.onnx (${SILERO_VAD_VERSION}, ${result.bytes} bytes, sha256=${result.sha256})`);
    })
    .catch(error => {
      console.error(error?.stack || error?.message || String(error));
      process.exitCode = 1;
    });
}
