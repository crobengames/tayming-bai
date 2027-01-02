# Tayming Bai

A free, open-source (MIT) lyric & subtitle video studio for turning audio tracks into cleanly timed, styled MP4 videos — available both **instantly in your web browser** and as a **zero-setup Portable Desktop App**.

---

## Use Tayming Bai (No Coding Required)

### Option 1: Use Online in Your Browser (Instant — No Download)

Open **[Tayming Bai Web Studio](https://crobengames.github.io/tayming-bai/)** on GitHub Pages.

- **Works best in**: Chrome, Edge, Brave, Opera, or Safari 16.4+ (required for in-browser hardware H.264/AAC MP4 export via WebCodecs).
- **Unsupported browser?** In Firefox or older browsers, you can still edit lyrics, use Gemini AI timing, preview, and export `.SRT` / `.LRC` files — Tayming Bai will show a compatibility notice and offer the Portable Desktop App for MP4 export.
- **Private by default**: Audio, images, and MP4 rendering stay 100% on your device (projects save in browser IndexedDB, and you can export/import `.tayming.json` backups anytime).

### Option 2: Download the Portable Desktop App *(Recommended for Long Songs & Offline Use)*

Download the latest release from **[GitHub Releases](https://github.com/crobengames/tayming-bai/releases/latest)**:

- **Windows**:
  - `Tayming-Bai-*-Portable.exe` — single portable executable (double-click to run, no installer needed).
  - `Tayming-Bai-*-win-x64.zip` — unzip anywhere (even a USB drive) and double-click `Tayming Bai.exe`.
- **macOS & Linux**: Desktop builds are currently paused while focusing on Windows; use the Web Studio on macOS/Linux in the meantime.
- **Zero setup**: Multi-threaded **FFmpeg** (`libx264` + `libass` + `aac`) is bundled inside — no terminal, no Node.js install, no FFmpeg setup.
- **Portable data folder**: Your saved projects, exported MP4s, presets, and settings are kept together in a `TaymingBai-Data/` folder right beside the app.
- **Windows SmartScreen note**: Because this open-source app is unsigned, Windows Defender may show *"Windows protected your PC"* on the first launch. Click **More info → Run anyway** to launch.

### Optional: Get a Free Gemini API Key (For AI Lyrics & Timing)

AI lyric transcription and forced alignment are **optional** — importing `.srt`/`.lrc`, manual cue timing, styling, visualizer, and MP4 export work completely without an API key.

To enable AI lyrics generation & alignment:
1. Visit [Google AI Studio](https://aistudio.google.com/apikey) and sign in with your Google account.
2. Click **Create API key** and copy your key (`AIza...`).
3. Click **Settings** inside Tayming Bai, paste your key, and click **Save Settings**. Your key stays locally on your device.

---

## Features

- **Audio Input**: Supports `.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`, and `.aac`.
- **Custom Background & Effects**: Solid color or background image with **Cover**, **Contain**, and **Blur-Fill** fit modes, rotation/scale/position, 12 visual effects (duotone, tint, blur, mosaic, mirror, posterize, etc.), and dim/vignette overlays.
- **Audio Visualizer**: 9 customizable styles (default **Detailed LED Bars**, Bars, Mirror Bars, Wave, Line, Spectrum, Mirror Spectrum, Mirror LED, Radial Ring) with Smooth & Detailed stereo modes and gradient fills.
- **Title Cards, End Cards & Logo Overlay**: Drag-and-drop positioning with snap guides, transitions, and custom layer ordering.
- **AI Lyrics Generation & Forced Alignment**: Powered by the Gemini API (`@google/genai` Interactions API) with a language dropdown defaulting to **Cebuano** (plus Auto-detect, English, Tagalog / Filipino, Hiligaynon, Ilokano, Spanish, Japanese, Korean, Chinese, and custom).
  - Generate timed lyrics directly from audio.
  - Paste lyrics (section headers like `[Verse]`, `[Chorus]`, `[Bridge]` are automatically stripped) and align them to the audio.
  - Import/export `.srt` and `.lrc` files with no API call required.
- **Synced Cue Editor, Trim & Fades**: Waveform scrubber, trim start/end range, audio & video fade-in/out, global millisecond offset (`+/- ms`), and full undo/redo history.
- **Multi-Aspect-Ratio Views & Batch Export**: Customize independent **16:9**, **9:16**, and **1:1** layouts and export **720p** or **1080p** H.264 + AAC `.mp4` videos with live progress notifications and reusable studio presets.

---

## Running from Source (Developers)

### Prerequisites

- **Node.js** 20+ (24 LTS recommended)
- **FFmpeg** & **FFprobe** installed on your `PATH` (compiled with `libx264`, `libass`, and `aac`)
- *(Optional)* A **Gemini API Key** in `.env` or in the in-app **Settings** modal

### Quick Start

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment (optional)**

   ```bash
   cp .env.example .env
   ```

3. **Start the local studio**

   ```bash
   npm run dev
   ```

   Open `http://localhost:5173` in your browser. Vite proxies `/api` requests to the local Express backend on `127.0.0.1:3001`.

### Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Run Vite frontend and Express backend together |
| `npm run build` | Type-check and build production frontend + server |
| `npm run build:pages` | Build the static GitHub Pages Web Studio bundle (`dist/client`) |
| `npm run build:electron` | Compile the Electron desktop main & preload scripts |
| `npm run desktop:dev` | Build and launch Tayming Bai inside Electron locally |
| `npm run package:win` | Stage verified FFmpeg, generate icons, and build Windows Portable `.exe` + `.zip` in `release/` |
| `npm start` | Start the built local Express server |
| `npm test` | Run automated Vitest unit tests |

### Deploying GitHub Pages & Desktop Releases

- **GitHub Pages**: In your GitHub repo settings (**Settings → Pages → Source**), choose **GitHub Actions**. Every push to `main` runs `.github/workflows/deploy-pages.yml` automatically.
- **Portable Desktop Releases**: Push a version tag (e.g., `git tag v1.0.0 && git push origin v1.0.0`) or trigger `.github/workflows/release-desktop.yml` manually to build Windows portable artifacts (`.exe` + `.zip`) into a GitHub Release (macOS/Linux builds are currently paused).

## Brand Colors

Defined in `assets/color/brand-colors.txt`:

- `#3771C8` — Primary blue actions
- `#00AA00` — Ready / success states
- `#FF6600` — Active playhead & highlights
- `#434343` — Charcoal studio surfaces

## License

Released under the [MIT License](./LICENSE). The Portable Desktop App additionally bundles GPL FFmpeg/FFprobe binaries (see `FFMPEG-LICENSE.txt` inside the packaged app).
