import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "./app.js";
import { sweepOrphanedJobDirs } from "./services/ffmpegExporter.js";
import { pruneOrphanedTempAssets } from "./services/mediaStore.js";

export interface StartServerOptions {
  /** Exact port to bind. Takes precedence over `preferredPort`. Pass `0` for OS-assigned ephemeral port. */
  port?: number;
  /** Preferred port to try first; automatically falls back to OS-assigned port `0` if busy (`EADDRINUSE`). */
  preferredPort?: number;
  host?: string;
  clientDistDir?: string;
  extraAllowedOrigins?: string[];
  /** Allow any `http://127.0.0.1:<port>` origin (useful when binding an ephemeral desktop port). */
  allowAnyLoopbackOrigin?: boolean;
  /** Suppress startup console banner. */
  quiet?: boolean;
}

export interface RunningServer {
  server: Server;
  host: string;
  port: number;
  url: string;
  close: () => Promise<void>;
}

function listenOnce(
  app: ReturnType<typeof createApp>,
  port: number,
  host: string
): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host);
    const onError = (err: NodeJS.ErrnoException) => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve(server);
    };
    server.once("error", onError);
    server.once("listening", onListening);
  });
}

export async function startServer(options: StartServerOptions = {}): Promise<RunningServer> {
  const host = options.host?.trim() || process.env.HOST?.trim() || "127.0.0.1";

  // Best-effort startup housekeeping (non-blocking)
  void sweepOrphanedJobDirs().catch(() => {});
  void pruneOrphanedTempAssets().catch(() => {});

  const app = createApp({
    clientDistDir: options.clientDistDir,
    extraAllowedOrigins: options.extraAllowedOrigins,
    allowAnyLoopbackOrigin: options.allowAnyLoopbackOrigin ?? options.preferredPort !== undefined,
  });

  let server: Server;
  if (options.port !== undefined) {
    server = await listenOnce(app, options.port, host);
  } else if (options.preferredPort !== undefined) {
    try {
      server = await listenOnce(app, options.preferredPort, host);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "EADDRINUSE" || code === "EACCES") {
        server = await listenOnce(app, 0, host);
      } else {
        throw err;
      }
    }
  } else {
    const envPort = Number.parseInt(process.env.PORT || "3001", 10);
    server = await listenOnce(app, Number.isFinite(envPort) ? envPort : 3001, host);
  }

  // Prevent Node's 5-minute default requestTimeout from dropping long FFmpeg/Gemini SSE streams
  server.requestTimeout = 0;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  const addr = server.address() as AddressInfo;
  const actualPort = addr.port;
  const url = `http://${host}:${actualPort}`;

  if (!options.quiet) {
    console.log(`Tayming Bai server running at ${url}`);
  }

  const close = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
      // Proactively drop idle keep-alive sockets so Electron exits immediately
      if (typeof server.closeIdleConnections === "function") {
        server.closeIdleConnections();
      }
    });

  return { server, host, port: actualPort, url, close };
}
