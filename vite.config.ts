import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "./",
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        // Explicit IPv4 loopback matches server/index.ts (avoids Windows localhost -> ::1 stalls)
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
        timeout: 0,
        proxyTimeout: 0,
        // Disable pooled proxy keep-alive so idle dev sessions never reuse half-closed sockets
        headers: {
          Connection: "close",
        },
      },
    },
  },
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
  },
});
