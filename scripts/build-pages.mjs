import { spawnSync } from "node:child_process";

const basePath = process.env.VITE_BASE_PATH || "/tayming-bai/";
const outDir = process.env.VITE_OUT_DIR || "dist/pages";
const env = {
  ...process.env,
  VITE_STATIC_MODE: "true",
  VITE_BASE_PATH: basePath,
  VITE_OUT_DIR: outDir,
};

function runNpmStep(cmd, args) {
  const result = spawnSync(cmd, args, {
    stdio: "inherit",
    env,
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log(`Building static GitHub Pages bundle (base: ${basePath}, outDir: ${outDir})...`);
runNpmStep("npx", ["tsc", "-p", "tsconfig.json"]);
runNpmStep("npx", ["vite", "build"]);
console.log(`Static GitHub Pages bundle built cleanly in ${outDir}/`);
