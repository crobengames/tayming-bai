import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const sourceLogo = path.resolve(process.cwd(), "assets", "logo", "logo.webp");
const outDir = path.resolve(process.cwd(), "build");
const outPng = path.join(outDir, "icon.png");
const outIco = path.join(outDir, "icon.ico");

if (!existsSync(sourceLogo)) {
  console.error(`Missing source logo at ${sourceLogo}`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });

const ffmpegBin = process.env.TAYMING_FFMPEG_PATH || "ffmpeg";

function renderPng(size, dest) {
  const res = spawnSync(
    ffmpegBin,
    [
      "-y",
      "-v",
      "error",
      "-i",
      sourceLogo,
      "-vf",
      `scale=${size}:${size}:force_original_aspect_ratio=decrease,pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`,
      "-frames:v",
      "1",
      dest,
    ],
    { encoding: "utf8" }
  );
  if (res.status !== 0) {
    throw new Error(`FFmpeg icon generation failed for ${size}x${size}: ${res.stderr}`);
  }
}

/**
 * Packs multiple PNG buffers into a valid modern Windows ICO file (PNG-in-ICO format,
 * supported natively since Windows Vista and by electron-builder).
 */
function buildIcoFromPngs(entries) {
  const count = entries.length;
  const headerSize = 6 + count * 16;
  let offset = headerSize;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (ICO)
  header.writeUInt16LE(count, 4);

  const chunks = [header];
  for (let i = 0; i < count; i++) {
    const { size, data } = entries[i];
    const base = 6 + i * 16;
    header.writeUInt8(size >= 256 ? 0 : size, base + 0); // width (0 means 256)
    header.writeUInt8(size >= 256 ? 0 : size, base + 1); // height (0 means 256)
    header.writeUInt8(0, base + 2); // color palette
    header.writeUInt8(0, base + 3); // reserved
    header.writeUInt16LE(1, base + 4); // planes
    header.writeUInt16LE(32, base + 6); // bpp
    header.writeUInt32LE(data.length, base + 8); // byte size
    header.writeUInt32LE(offset, base + 12); // data offset
    offset += data.length;
    chunks.push(data);
  }
  return Buffer.concat(chunks);
}

renderPng(512, outPng);

const icoSizes = [16, 32, 48, 64, 128, 256];
const icoEntries = [];
for (const sz of icoSizes) {
  const tmpPng = path.join(outDir, `icon-${sz}.png`);
  renderPng(sz, tmpPng);
  icoEntries.push({ size: sz, data: readFileSync(tmpPng) });
}

writeFileSync(outIco, buildIcoFromPngs(icoEntries));
console.log(`Generated ${outPng} and ${outIco}`);
