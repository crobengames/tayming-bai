import { spawnSync } from "node:child_process";

const basePath = process.env.VITE_BASE_PATH || "/tayming-bai/";
const env = {
  ...process.env,
  VITE_STATIC_MODE: "true",
  VITE_BASE_PATH: basePath,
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

console.log(`Building static GitHub Pages bundle (base: ${basePath})...`);
runNpmStep("npx", ["tsc", "-p", "tsconfig.json"]);
runNpmStep("npx", ["vite", "build"]);
console.log("Static GitHub Pages bundle built cleanly in dist/client/");
