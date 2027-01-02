import {
  analyzePcmForVisualizer,
  type VisualizerTrackData,
} from "../shared/visualizerEngine";

interface AnalyzeRequest {
  id: number;
  left: Float32Array;
  right?: Float32Array;
  sampleRate: number;
  fps: number;
}

interface AnalyzeResponse {
  id: number;
  track?: VisualizerTrackData;
  error?: string;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<AnalyzeRequest>) => void) | null;
  postMessage: (message: AnalyzeResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = (event: MessageEvent<AnalyzeRequest>) => {
  const { id, left, right, sampleRate, fps } = event.data;
  try {
    const track = analyzePcmForVisualizer(left, sampleRate, fps, right);
    workerScope.postMessage({ id, track }, [track.frames.buffer as ArrayBuffer]);
  } catch (err) {
    workerScope.postMessage({
      id,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
