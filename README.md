# Tayming Bai

A simple, open-source (MIT) local web app for turning audio tracks into cleanly timed, styled MP4 lyric and subtitle videos.

## Features

- **Audio Input**: Supports `.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`, and `.aac`.
- **Custom Background**: Solid color picker (defaults to `#000000` black) or optional background image with **Cover**, **Contain**, and **Blur-Fill** fit modes plus a dim overlay slider.
- **Optional Logo Overlay**: Drag, resize, and adjust opacity of your logo anywhere on the preview canvas (omitted completely when not added).
- **AI Lyrics Generation & Forced Alignment**: Powered by the Gemini API (`@google/genai` Interactions API) with a language dropdown defaulting to **Cebuano** (plus Auto-detect, English, Tagalog / Filipino, Hiligaynon, Ilokano, Spanish, Japanese, Korean, Chinese, and custom).
  - Generate timed lyrics directly from audio.
  - Paste lyrics (section headers like `[Verse]`, `[Pre-Chorus]`, `[Chorus]`, `[Bridge]` are automatically stripped) and align them to the audio.
  - Import existing `.srt` or `.lrc` subtitle files with no API call required.
- **Synced Cue Editor & Global Offset**: Click any cue to seek, edit text inline to fix typos, tweak start/end times or capture the current playhead, add/split/delete lines, and shift all timing globally in milliseconds (`+/- ms`).
- **Two Display Modes**: Classic **Single line** subtitle or **3-line focus** (highlighted active line with dimmed previous/next lines) with smooth fade transitions.
- **WYSIWYG Styling**: Drag-and-drop lyrics block with snap guides, font family, size, bold, color, alignment, outline, shadow, and optional background box.
- **Local FFmpeg MP4 Export**: Export **720p** or **1080p** in **16:9** or **9:16** (default `1080p 16:9`) as H.264 + AAC `.mp4` with live progress, cancel support, and one-click `.srt` / `.lrc` downloads.
- **Auto-Saved Draft**: Automatically restores lyrics, timing, offset, layout, and style settings across browser refreshes.

## Prerequisites

- **Node.js** 20+ (LTS recommended)
- **FFmpeg** installed and available on your `PATH` (with `libx264`, `libass`, and `aac`)
- *(Optional)* A **Gemini API Key** for AI lyrics generation and alignment (not required for `.srt`/`.lrc` import, manual editing, styling, or MP4 export)

## Quick Start

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment (optional)**

   Copy `.env.example` to `.env` and add your Gemini API key:

   ```bash
   cp .env.example .env
   ```

   You can also enter or override your API key directly inside the app's **Settings** modal (stored locally in your browser's `localStorage`).

3. **Start the local studio**

   ```bash
   npm run dev
   ```

   Open `http://localhost:5173` in your browser. The Vite dev server automatically proxies `/api` requests to the local Express backend on port `3001`.

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Run Vite frontend and Express backend together |
| `npm run build` | Type-check and build production frontend + server |
| `npm start` | Start the built backend server |
| `npm test` | Run automated Vitest unit tests |

## Brand Colors

Defined in `assets/color/brand-colors.txt`:

- `#3771C8` — Primary blue actions
- `#00AA00` — Ready / success states
- `#FF6600` — Active playhead & highlights
- `#434343` — Charcoal studio surfaces

## License

Released under the [MIT License](./LICENSE).
