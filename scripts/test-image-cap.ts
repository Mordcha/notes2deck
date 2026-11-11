// Preview fitting is async (inflate, then a smaller PNG). The unit runner is CJS, so this file is its own process.
import assert from "node:assert/strict";
import { randomFillSync } from "node:crypto";
import { deflateSync } from "node:zlib";
import { localFigureSrcs, MAX_IMAGE_BYTES } from "../lib/card-image";

function pngChunk(tag: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(tag), data]);
  let c = ~0;
  for (const b of body) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((~c) >>> 0, 8 + data.length);
  return out;
}

async function main() {
  const jpegBytes = Buffer.from([0xff, 0xd8, ...Array(40).fill(7)]);
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(8)]);
  const jpegB64 = jpegBytes.toString("base64");
  const pngB64 = pngBytes.toString("base64");
  const named = await localFigureSrcs("Pump diagram. data:image/jpeg;base64," + jpegB64 + " end", [{ mime: "image/png", data_base64: pngB64 }]);
  assert.deepEqual([...named.keys()], ["n2d-0.jpg", "n2d-1.png"]);
  assert.equal(named.get("n2d-0.jpg"), "data:image/jpeg;base64," + jpegB64);
  const tooMany = Array.from({ length: 16 }, () => " data:image/jpeg;base64," + jpegB64).join("");
  assert.equal((await localFigureSrcs(tooMany, [])).size, 15);

  const w = 360, h = 360, channels = 3;
  const raw = Buffer.alloc(h * (w * channels + 1));
  randomFillSync(raw);
  for (let y = 0; y < h; y++) raw[y * (w * channels + 1)] = 0;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  assert.ok(png.length > MAX_IMAGE_BYTES);
  const shown = await localFigureSrcs("notes", [{ mime: "image/png", data_base64: png.toString("base64") }]);
  assert.equal(shown.size, 1, "large image is not skipped");
  const preview = shown.get("n2d-0.png") || "";
  const previewBytes = Buffer.from(preview.replace(/^data:image\/png;base64,/, ""), "base64");
  assert.ok(previewBytes.length > 32 && previewBytes.length <= MAX_IMAGE_BYTES, "large image is shrunk, not skipped: " + previewBytes.length);
  console.log("image cap ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
