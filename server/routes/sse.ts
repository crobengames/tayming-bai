import type { EventEmitter } from "node:events";
import type { Request, Response } from "express";

/**
 * Shared Server-Sent Events (SSE) progress streamer for long-running background jobs
 * (Gemini lyrics alignment & FFmpeg MP4 export).
 */
export function streamJobProgress<T extends { status: string }>(params: {
  req: Request;
  res: Response;
  emitter: EventEmitter;
  initialPayload: T;
  eventName?: string;
}): void {
  const { req, res, emitter, initialPayload, eventName = "progress" } = params;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const send = (payload: T) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  send(initialPayload);

  if (initialPayload.status !== "running") {
    res.end();
    return;
  }

  const keepAlive = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      clearInterval(keepAlive);
      return;
    }
    res.write(": keepalive\n\n");
  }, 10_000);
  keepAlive.unref();

  const cleanup = () => {
    clearInterval(keepAlive);
    emitter.off(eventName, onProgress);
  };

  const onProgress = (payload: T) => {
    send(payload);
    if (payload.status !== "running") {
      cleanup();
      if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
    }
  };

  emitter.on(eventName, onProgress);
  req.on("close", cleanup);
}
