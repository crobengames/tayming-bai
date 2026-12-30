import { accessSync, constants, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { app, BrowserWindow, Menu, shell } from "electron";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PREFERRED_DESKTOP_PORT = 47831;

interface RunningServerHandle {
  url: string;
  port: number;
  close: () => Promise<void>;
}

function isDirWritable(dirPath: string): boolean {
  try {
    mkdirSync(dirPath, { recursive: true });
    accessSync(dirPath, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves portable data storage right beside the executable (e.g. `TaymingBai-Data/`),
 * falling back to `<Documents>/Tayming Bai` if launched from a read-only directory.
 */
function configurePortableStorage(): { dataDir: string; isPortable: boolean } {
  const portableExeDir = process.env.PORTABLE_EXECUTABLE_DIR?.trim();
  const exeDir = path.dirname(process.execPath);

  if (app.isPackaged) {
    const candidateRoot = portableExeDir || exeDir;
    const candidateDataDir = path.join(candidateRoot, "TaymingBai-Data");
    if (isDirWritable(candidateDataDir)) {
      const electronStateDir = path.join(candidateDataDir, "app-state");
      mkdirSync(electronStateDir, { recursive: true });
      app.setPath("userData", electronStateDir);
      process.env.TAYMING_DATA_DIR = candidateDataDir;
      process.env.TAYMING_TMP_DIR = path.join(candidateDataDir, "tmp");
      process.env.TAYMING_IS_PORTABLE = "true";
      return { dataDir: candidateDataDir, isPortable: true };
    }

    const fallbackDataDir = path.join(app.getPath("documents"), "Tayming Bai");
    mkdirSync(fallbackDataDir, { recursive: true });
    process.env.TAYMING_DATA_DIR = fallbackDataDir;
    process.env.TAYMING_TMP_DIR = path.join(app.getPath("userData"), "tmp");
    process.env.TAYMING_IS_PORTABLE = "false";
    return { dataDir: fallbackDataDir, isPortable: false };
  }

  // Dev mode (`npm run desktop:dev`): keep workspace folders untouched
  process.env.TAYMING_IS_PORTABLE = "false";
  return { dataDir: process.cwd(), isPortable: false };
}

function getElectronOsKey(): string {
  if (process.platform === "win32") return "win";
  if (process.platform === "darwin") return "mac";
  return process.platform;
}

function configureBundledFfmpeg(): void {
  const ext = process.platform === "win32" ? ".exe" : "";
  const candidateDirs = app.isPackaged
    ? [path.join(process.resourcesPath, "ffmpeg")]
    : [
        path.resolve(__dirname, "..", "vendor", "ffmpeg", `${getElectronOsKey()}-${process.arch}`),
        path.resolve(__dirname, "..", "vendor", "ffmpeg"),
      ];

  for (const dir of candidateDirs) {
    const ffmpegBin = path.join(dir, `ffmpeg${ext}`);
    const ffprobeBin = path.join(dir, `ffprobe${ext}`);
    if (existsSync(ffmpegBin) && !process.env.TAYMING_FFMPEG_PATH) {
      process.env.TAYMING_FFMPEG_PATH = ffmpegBin;
    }
    if (existsSync(ffprobeBin) && !process.env.TAYMING_FFPROBE_PATH) {
      process.env.TAYMING_FFPROBE_PATH = ffprobeBin;
    }
  }
}

function configureBundledFonts(): void {
  const candidateDirs = app.isPackaged
    ? [path.join(process.resourcesPath, "fonts")]
    : [path.resolve(__dirname, "..", "assets", "fonts")];

  for (const dir of candidateDirs) {
    if (existsSync(dir) && !process.env.TAYMING_FONTS_DIR) {
      process.env.TAYMING_FONTS_DIR = dir;
      break;
    }
  }
}

// Configure portable paths BEFORE app.whenReady() so Chromium uses the portable userData directory
configurePortableStorage();
configureBundledFfmpeg();
configureBundledFonts();

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let serverHandle: RunningServerHandle | null = null;
let isShuttingDown = false;

async function startEmbeddedBackend(): Promise<RunningServerHandle> {
  const serverModulePath = path.resolve(__dirname, "..", "dist", "server", "server.js");
  const clientDistDir = path.resolve(__dirname, "..", "dist", "client");
  const serverMod = (await import(
    /* @vite-ignore */ pathToFileURL(serverModulePath).href
  )) as {
    startServer: (opts: {
      host: string;
      preferredPort: number;
      clientDistDir: string;
      allowAnyLoopbackOrigin: boolean;
      quiet: boolean;
    }) => Promise<RunningServerHandle>;
  };

  return serverMod.startServer({
    host: "127.0.0.1",
    preferredPort: PREFERRED_DESKTOP_PORT,
    clientDistDir,
    allowAnyLoopbackOrigin: true,
    quiet: true,
  });
}

function resolveWindowIcon(): string | undefined {
  const candidates = [
    path.resolve(__dirname, "..", "build", "icon.ico"),
    path.resolve(__dirname, "..", "build", "icon.png"),
    path.resolve(__dirname, "..", "public", "logo.webp"),
  ];
  return candidates.find((p) => existsSync(p));
}

async function createMainWindow(): Promise<void> {
  if (!serverHandle) {
    serverHandle = await startEmbeddedBackend();
  }

  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: "Tayming Bai — Lyric & Subtitle Video Studio",
    backgroundColor: "#161616",
    icon: resolveWindowIcon(),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (process.platform !== "darwin") {
    Menu.setApplicationMenu(null);
  }

  // Open external links (e.g. Google AI Studio, GitHub Releases) in the user's real web browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      if (!url.startsWith(serverHandle?.url || "http://127.0.0.1:")) {
        void shell.openExternal(url);
        return { action: "deny" };
      }
    }
    return { action: "allow" };
  });

  win.once("ready-to-show", () => {
    win.show();
  });

  win.on("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  mainWindow = win;
  await win.loadURL(serverHandle.url);
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createMainWindow();
  }
});

app.on("before-quit", (event) => {
  if (serverHandle && !isShuttingDown) {
    event.preventDefault();
    isShuttingDown = true;
    void serverHandle
      .close()
      .catch(() => {})
      .finally(() => {
        serverHandle = null;
        app.quit();
      });
  }
});

if (gotSingleInstanceLock) {
  app
    .whenReady()
    .then(() => createMainWindow())
    .catch((err) => {
      console.error("Failed to start Tayming Bai Desktop:", err);
      app.quit();
    });
}
