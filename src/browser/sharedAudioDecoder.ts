import {
  VIZ_ANALYSIS_FPS,
  VIZ_ANALYSIS_SAMPLE_RATE,
  analyzePcmForVisualizer,
  type VisualizerTrackData,
} from "../shared/visualizerEngine";
import { getAudioContextCtor } from "../utils/formatters";
import { resampleChannel } from "../utils/mediaUtils";

const MAX_CLIENT_VIZ_CACHE = 8;
const visualizerTrackCache = new Map<string, VisualizerTrackData>();

// Keep at most 1 decoded AudioBuffer (~80 MiB for a 4-min stereo track) in memory at a time
// so concurrent waveform + visualizer + export share a single decode without hoarding old tracks.
let cachedDecodedId: string | null = null;
let cachedDecodedPromise: Promise<AudioBuffer> | null = null;

export function getCachedVisualizerTrack(assetId: string): VisualizerTrackData | null {
  return visualizerTrackCache.get(assetId) ?? null;
}

export function setCachedVisualizerTrack(assetId: string, track: VisualizerTrackData): void {
  if (visualizerTrackCache.has(assetId)) {
    visualizerTrackCache.delete(assetId);
  } else if (visualizerTrackCache.size >= MAX_CLIENT_VIZ_CACHE) {
    const oldest = visualizerTrackCache.keys().next().value;
    if (oldest !== undefined) visualizerTrackCache.delete(oldest);
  }
  visualizerTrackCache.set(assetId, track);
}

/**
 * Decodes an audio asset once in the browser and shares the in-flight/resolved AudioBuffer
 * across waveform peak extraction, visualizer FFT analysis, and browser MP4 export.
 */
export function decodeBrowserAudioShared(
  assetId: string,
  source: string | Blob,
  signal?: AbortSignal
): Promise<AudioBuffer> {
  if (cachedDecodedId === assetId && cachedDecodedPromise) {
    return cachedDecodedPromise;
  }

  const run = (async (): Promise<AudioBuffer> => {
    let arrayBuf: ArrayBuffer;
    if (typeof source === "string") {
      const res = await fetch(source, { signal });
      if (!res.ok) {
        throw new Error(`Failed to fetch audio (${res.status})`);
      }
      arrayBuf = await res.arrayBuffer();
    } else {
      arrayBuf = await source.arrayBuffer();
    }

    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    const Ctx = getAudioContextCtor();
    const ctx = new Ctx();
    try {
      return await ctx.decodeAudioData(arrayBuf);
    } finally {
      await ctx.close().catch(() => {});
    }
  })();

  cachedDecodedId = assetId;
  cachedDecodedPromise = run;

  run.catch(() => {
    if (cachedDecodedPromise === run) {
      cachedDecodedId = null;
      cachedDecodedPromise = null;
    }
  });

  return run;
}

let workerInstance: Worker | null = null;
let workerFailed = false;
let nextWorkerReqId = 1;
const pendingWorkerRequests = new Map<
  number,
  {
    resolve: (track: VisualizerTrackData) => void;
    reject: (err: Error) => void;
  }
>();

function getVisualizerWorker(): Worker | null {
  if (workerFailed || typeof Worker === "undefined") return null;
  if (workerInstance) return workerInstance;
  try {
    const worker = new Worker(new URL("./visualizerWorker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (
      event: MessageEvent<{ id: number; track?: VisualizerTrackData; error?: string }>
    ) => {
      const { id, track, error } = event.data;
      const pending = pendingWorkerRequests.get(id);
      if (!pending) return;
      pendingWorkerRequests.delete(id);
      if (track) {
        pending.resolve(track);
      } else {
        pending.reject(new Error(error || "Visualizer worker failed."));
      }
    };
    worker.onerror = () => {
      workerFailed = true;
      workerInstance = null;
      for (const [, p] of pendingWorkerRequests) {
        p.reject(new Error("Visualizer worker crashed."));
      }
      pendingWorkerRequests.clear();
    };
    workerInstance = worker;
    return worker;
  } catch {
    workerFailed = true;
    return null;
  }
}

/**
 * Resamples a decoded AudioBuffer to 16 kHz and computes the VisualizerTrackData
 * off the main UI thread in a Web Worker when available, with automatic fallback.
 */
export async function analyzeAudioBufferForVisualizer(
  audioBuf: AudioBuffer,
  signal?: AbortSignal
): Promise<VisualizerTrackData> {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const srcSr = audioBuf.sampleRate;
  const left = resampleChannel(audioBuf.getChannelData(0), srcSr, VIZ_ANALYSIS_SAMPLE_RATE);
  const right =
    audioBuf.numberOfChannels > 1
      ? resampleChannel(audioBuf.getChannelData(1), srcSr, VIZ_ANALYSIS_SAMPLE_RATE)
      : undefined;

  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const worker = getVisualizerWorker();
  if (!worker) {
    return analyzePcmForVisualizer(left, VIZ_ANALYSIS_SAMPLE_RATE, VIZ_ANALYSIS_FPS, right);
  }

  try {
    return await new Promise<VisualizerTrackData>((resolve, reject) => {
      const id = nextWorkerReqId++;
      const onAbort = () => {
        pendingWorkerRequests.delete(id);
        reject(new DOMException("Aborted", "AbortError"));
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }

      pendingWorkerRequests.set(id, {
        resolve: (track) => {
          signal?.removeEventListener("abort", onAbort);
          resolve(track);
        },
        reject: (err) => {
          signal?.removeEventListener("abort", onAbort);
          reject(err);
        },
      });

      const transfers: Transferable[] = [left.buffer as ArrayBuffer];
      if (right) transfers.push(right.buffer as ArrayBuffer);
      worker.postMessage(
        {
          id,
          left,
          right,
          sampleRate: VIZ_ANALYSIS_SAMPLE_RATE,
          fps: VIZ_ANALYSIS_FPS,
        },
        transfers
      );
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw err;
    // Fallback if worker failed to load in bundled environment (re-resample since buffers transferred)
    const fallbackLeft = resampleChannel(
      audioBuf.getChannelData(0),
      srcSr,
      VIZ_ANALYSIS_SAMPLE_RATE
    );
    const fallbackRight =
      audioBuf.numberOfChannels > 1
        ? resampleChannel(audioBuf.getChannelData(1), srcSr, VIZ_ANALYSIS_SAMPLE_RATE)
        : undefined;
    return analyzePcmForVisualizer(
      fallbackLeft,
      VIZ_ANALYSIS_SAMPLE_RATE,
      VIZ_ANALYSIS_FPS,
      fallbackRight
    );
  }
}
