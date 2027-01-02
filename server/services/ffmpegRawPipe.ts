import { spawn, type ChildProcess } from "node:child_process";
import { getFfmpegPath } from "./binaries.js";

/**
 * Creates a reusable drain waiter for a Node.js Writable stream (FFmpeg stdin).
 * Resolves immediately if the stream is already closed or destroyed.
 */
export function createDrainWaiter(
  stdin: NodeJS.WritableStream,
  isClosed: () => boolean
): () => Promise<void> {
  return () =>
    new Promise<void>((resolve) => {
      if (
        isClosed() ||
        ("destroyed" in stdin && Boolean((stdin as { destroyed?: boolean }).destroyed))
      ) {
        resolve();
        return;
      }
      const cleanup = () => {
        stdin.off("drain", onDone);
        stdin.off("close", onDone);
        stdin.off("error", onDone);
      };
      const onDone = () => {
        cleanup();
        resolve();
      };
      stdin.once("drain", onDone);
      stdin.once("close", onDone);
      stdin.once("error", onDone);
    });
}

/** Safely closes an FFmpeg stdin pipe without throwing on already-closed streams. */
export function endStdinSafely(stdin: NodeJS.WritableStream | null | undefined): void {
  if (!stdin) return;
  const s = stdin as { destroyed?: boolean; writableEnded?: boolean; end: () => void };
  if (s.destroyed || s.writableEnded) return;
  try {
    s.end();
  } catch {
    // Ignore end errors on closing/cancelled pipe
  }
}

export interface SpawnedRawPipeEncoder {
  proc: ChildProcess;
  done: Promise<void>;
  isClosed: () => boolean;
  waitForDrain: () => Promise<void>;
}

/**
 * Spawns an FFmpeg raw-frame stdin encoder writing a lossless `qtrle` overlay movie
 * inside `jobDir`, with standardized stderr tail capture, closed-pipe tracking, and drain handling.
 */
export function spawnRawPipeEncoder(params: {
  jobDir: string;
  fileName: string;
  width: number;
  height: number;
  fps: number;
  inputPixFmt: "rgba" | "gray";
  outputPixFmt: "argb" | "gray";
  errorLabel?: string;
  onProcess?: (proc: ChildProcess) => void;
}): SpawnedRawPipeEncoder {
  const {
    jobDir,
    fileName,
    width,
    height,
    fps,
    inputPixFmt,
    outputPixFmt,
    errorLabel = "FFmpeg overlay encode",
    onProcess,
  } = params;
  const ffmpegBin = getFfmpegPath();
  const args = [
    "-y",
    "-f",
    "rawvideo",
    "-pix_fmt",
    inputPixFmt,
    "-s",
    `${width}x${height}`,
    "-r",
    String(fps),
    "-i",
    "pipe:0",
    "-c:v",
    "qtrle",
    "-pix_fmt",
    outputPixFmt,
    fileName,
  ];

  const proc = spawn(ffmpegBin, args, { cwd: jobDir, stdio: ["pipe", "ignore", "pipe"] });
  onProcess?.(proc);

  let stderrTail = "";
  proc.stderr?.on("data", (chunk) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-1500);
  });

  let closed = false;
  const stdin = proc.stdin;
  if (stdin) {
    stdin.on("error", () => {
      closed = true;
    });
    stdin.on("close", () => {
      closed = true;
    });
  } else {
    closed = true;
  }

  const done = new Promise<void>((resolve, reject) => {
    proc.on("error", (err) => {
      closed = true;
      reject(err);
    });
    proc.on("close", (code) => {
      closed = true;
      if (code === 0) resolve();
      else reject(new Error(stderrTail.trim() || `${errorLabel} failed (${code}).`));
    });
  });
  // Prevent premature UnhandledRejection while caller is still pumping stdin before awaiting `done`
  done.catch(() => {});

  const waitForDrain = stdin ? createDrainWaiter(stdin, () => closed) : () => Promise.resolve();

  return { proc, done, isClosed: () => closed, waitForDrain };
}
