import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startServer } from "../../server.js";
import {
  getDataRoot,
  getDefaultPrefsPath,
  getFfmpegPath,
  getFfprobePath,
  getTmpJobsDir,
  getTmpMediaDir,
  getTmpRoot,
} from "../binaries.js";

const ENV_KEYS = [
  "TAYMING_FFMPEG_PATH",
  "TAYMING_FFPROBE_PATH",
  "TAYMING_DATA_DIR",
  "TAYMING_TMP_DIR",
] as const;

const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
for (const k of ENV_KEYS) savedEnv[k] = process.env[k];

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

describe("server binary & portable path resolution", () => {
  it("falls back to PATH binaries and cwd when env overrides are unset", () => {
    delete process.env.TAYMING_FFMPEG_PATH;
    delete process.env.TAYMING_FFPROBE_PATH;
    delete process.env.TAYMING_DATA_DIR;
    delete process.env.TAYMING_TMP_DIR;

    expect(getFfmpegPath()).toBe("ffmpeg");
    expect(getFfprobePath()).toBe("ffprobe");
    expect(getDataRoot()).toBe(process.cwd());
    expect(getTmpRoot()).toBe(path.resolve(process.cwd(), "server", "tmp"));
  });

  it("honors TAYMING_FFMPEG_PATH, TAYMING_FFPROBE_PATH, and TAYMING_DATA_DIR for portable builds", () => {
    const customDir = path.resolve("C:\\PortableApp\\TaymingBai-Data");
    process.env.TAYMING_FFMPEG_PATH = "C:\\PortableApp\\resources\\ffmpeg\\ffmpeg.exe";
    process.env.TAYMING_FFPROBE_PATH = "C:\\PortableApp\\resources\\ffmpeg\\ffprobe.exe";
    process.env.TAYMING_DATA_DIR = customDir;
    delete process.env.TAYMING_TMP_DIR;

    expect(getFfmpegPath()).toBe(path.resolve("C:\\PortableApp\\resources\\ffmpeg\\ffmpeg.exe"));
    expect(getFfprobePath()).toBe(path.resolve("C:\\PortableApp\\resources\\ffmpeg\\ffprobe.exe"));
    expect(getDataRoot()).toBe(customDir);
    expect(getTmpRoot()).toBe(path.join(customDir, "tmp"));
    expect(getTmpMediaDir()).toBe(path.join(customDir, "tmp", "media"));
    expect(getTmpJobsDir()).toBe(path.join(customDir, "tmp", "jobs"));
    expect(getDefaultPrefsPath()).toBe(path.join(customDir, "tmp", "preferences.json"));
  });

  it("falls back automatically to an ephemeral port when preferredPort is already occupied", async () => {
    // Isolate tmp dir so startup sweep never interferes with parallel integration tests
    const isolatedTmp = await mkdtemp(path.join(os.tmpdir(), "tayming-binaries-test-"));
    process.env.TAYMING_TMP_DIR = isolatedTmp;

    // Occupy a random port on 127.0.0.1 first
    const blocker = net.createServer();
    const busyPort = await new Promise<number>((resolve, reject) => {
      blocker.once("error", reject);
      blocker.listen(0, "127.0.0.1", () => {
        const addr = blocker.address();
        resolve(typeof addr === "object" && addr ? addr.port : 0);
      });
    });

    const running = await startServer({
      host: "127.0.0.1",
      preferredPort: busyPort,
      quiet: true,
    });

    try {
      expect(running.port).toBeGreaterThan(0);
      expect(running.port).not.toBe(busyPort);

      const res = await fetch(`${running.url}/api/config`, {
        headers: { Origin: running.url },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBe(running.url);
    } finally {
      await running.close();
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
      await rm(isolatedTmp, { recursive: true, force: true }).catch(() => {});
    }
  });
});
