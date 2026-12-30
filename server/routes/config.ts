import { Router } from "express";
import { DEFAULT_GEMINI_MODEL, type AppServerConfig } from "../../src/shared/types.js";
import { getFfmpegPath, getFfprobePath } from "../services/binaries.js";
import { checkBinaryAvailable } from "../services/mediaStore.js";

interface BinaryCheckCache {
  available: boolean;
  checkedAt: number;
}

const NEGATIVE_CACHE_TTL_MS = 30_000;
const binaryCache = new Map<string, BinaryCheckCache>();

async function checkBinaryCached(bin: string): Promise<boolean> {
  const cached = binaryCache.get(bin);
  if (cached) {
    // Cache positive availability indefinitely; re-probe missing binaries after 30s
    if (cached.available || Date.now() - cached.checkedAt < NEGATIVE_CACHE_TTL_MS) {
      return cached.available;
    }
  }
  const available = await checkBinaryAvailable(bin);
  binaryCache.set(bin, { available, checkedAt: Date.now() });
  return available;
}

export function createConfigRouter(): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const [ffmpegAvailable, ffprobeAvailable] = await Promise.all([
      checkBinaryCached(getFfmpegPath()),
      checkBinaryCached(getFfprobePath()),
    ]);
    const config: AppServerConfig = {
      hasEnvApiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
      defaultModel: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
      ffmpegAvailable,
      ffprobeAvailable,
    };
    res.json(config);
  });

  return router;
}
