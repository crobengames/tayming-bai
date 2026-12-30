import { copyFileSync, chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const args = new Set(process.argv.slice(2));
const fromPathOnly = args.has("--from-path");
const osKey =
  process.platform === "win32"
    ? "win"
    : process.platform === "darwin"
      ? "mac"
      : process.platform;
const platformKey = `${osKey}-${process.arch}`;
const ext = process.platform === "win32" ? ".exe" : "";
const targetDir = path.resolve(process.cwd(), "vendor", "ffmpeg", platformKey);
const targetFfmpeg = path.join(targetDir, `ffmpeg${ext}`);
const targetFfprobe = path.join(targetDir, `ffprobe${ext}`);

function findBinaryOnPath(name) {
  const cmd = process.platform === "win32" ? "where.exe" : "which";
  const res = spawnSync(cmd, [name], { encoding: "utf8" });
  if (res.status !== 0) return null;
  const first = (res.stdout || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  return first && existsSync(first) ? first : null;
}

function verifyFfmpegCapabilities(ffmpegBin) {
  const encoders = spawnSync(ffmpegBin, ["-hide_banner", "-encoders"], { encoding: "utf8" });
  if (encoders.status !== 0) {
    throw new Error(`Failed to execute ${ffmpegBin}: ${encoders.stderr || encoders.error?.message}`);
  }
  const filters = spawnSync(ffmpegBin, ["-hide_banner", "-filters"], { encoding: "utf8" });
  if (filters.status !== 0) {
    throw new Error(`Failed to inspect filters in ${ffmpegBin}`);
  }

  const encText = encoders.stdout || "";
  const fltText = filters.stdout || "";
  const missing = [];
  if (!/\blibx264\b/.test(encText)) missing.push("libx264");
  if (!/\baac\b/.test(encText)) missing.push("aac");
  if (!/\bass\b/.test(fltText)) missing.push("libass (ass filter)");

  if (missing.length > 0) {
    throw new Error(
      `FFmpeg binary at "${ffmpegBin}" is missing required capabilities: ${missing.join(", ")}. ` +
        `Please install or provide a GPL static FFmpeg build with libx264, aac, and libass.`
    );
  }
}

function writeLicenseNotice() {
  const notice = [
    "Tayming Bai Desktop bundles FFmpeg and FFprobe binaries compiled with GPL components",
    "(including libx264 and libass) for local multi-threaded MP4 video rendering.",
    "",
    "FFmpeg is a trademark of Fabrice Bellard, originator of the FFmpeg project.",
    "FFmpeg source code and GPLv3 license terms are available at:",
    "  https://ffmpeg.org/download.html",
    "  https://www.gnu.org/licenses/gpl-3.0.html",
    "",
    "Pre-built static Windows/Linux GPL releases: https://github.com/BtbN/FFmpeg-Builds",
    "",
  ].join("\n");
  writeFileSync(path.join(targetDir, "FFMPEG-LICENSE.txt"), notice, "utf8");
}

mkdirSync(targetDir, { recursive: true });

// If binaries are already staged in vendor/ffmpeg/<platform>, validate and reuse them
if (existsSync(targetFfmpeg) && existsSync(targetFfprobe)) {
  verifyFfmpegCapabilities(targetFfmpeg);
  writeLicenseNotice();
  console.log(`Verified existing staged FFmpeg/FFprobe in ${targetDir}`);
  process.exit(0);
}

const sourceFfmpeg = process.env.TAYMING_SOURCE_FFMPEG || findBinaryOnPath(`ffmpeg${ext}`);
const sourceFfprobe = process.env.TAYMING_SOURCE_FFPROBE || findBinaryOnPath(`ffprobe${ext}`);

if (sourceFfmpeg && sourceFfprobe) {
  console.log(`Staging FFmpeg from ${sourceFfmpeg}`);
  console.log(`Staging FFprobe from ${sourceFfprobe}`);
  verifyFfmpegCapabilities(sourceFfmpeg);
  copyFileSync(sourceFfmpeg, targetFfmpeg);
  copyFileSync(sourceFfprobe, targetFfprobe);
  if (process.platform !== "win32") {
    chmodSync(targetFfmpeg, 0o755);
    chmodSync(targetFfprobe, 0o755);
  }
  writeLicenseNotice();
  console.log(`Verified & staged FFmpeg (libx264 + libass + aac) into ${targetDir}`);
  process.exit(0);
}

if (fromPathOnly) {
  console.error(
    `Could not find ffmpeg${ext} and ffprobe${ext} on PATH (or via TAYMING_SOURCE_FFMPEG / TAYMING_SOURCE_FFPROBE).`
  );
  process.exit(1);
}

console.error(
  `FFmpeg binaries not found in ${targetDir} or system PATH.\n` +
    `Place verified GPL ffmpeg${ext} and ffprobe${ext} (with libx264, libass, and aac) in ${targetDir}, or install FFmpeg on PATH.`
);
process.exit(1);
