import "dotenv/config";
import { createApp } from "./app.js";
import { sweepOrphanedJobDirs } from "./services/ffmpegExporter.js";
import { pruneOrphanedTempAssets } from "./services/mediaStore.js";

const PORT = Number.parseInt(process.env.PORT || "3001", 10);
const HOST = process.env.HOST?.trim() || "127.0.0.1";

// Best-effort startup housekeeping (non-blocking)
void sweepOrphanedJobDirs().catch(() => {});
void pruneOrphanedTempAssets().catch(() => {});

const app = createApp();

const server = app.listen(PORT, HOST, () => {
  console.log(`Tayming Bai server running at http://${HOST}:${PORT}`);
});

// Prevent Node's 5-minute default requestTimeout from dropping long FFmpeg SSE streams
server.requestTimeout = 0;
server.headersTimeout = 60_000;
server.keepAliveTimeout = 120_000;
