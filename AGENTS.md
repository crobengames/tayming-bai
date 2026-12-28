# Tayming Bai — Agent Rules & Guardrails

These rules apply to all AI coding agents working in this repository.

## Git & Repository Safety (Mandatory)

1. **Local commits on `main` only**: All commits must be made locally on the `main` branch.
2. **Never push or mutate remotes**: Do NOT run `git push`, `git remote remove`, `git remote set-url`, `gh pr`, `gh release`, or `gh repo` commands. Remote publishing is strictly performed by the human maintainer.
3. **Never delete the repository or `.git`**: Do NOT delete `.git/`, the project root directory, or invoke `gh repo delete`.
4. **No destructive git history rewrites**: Do NOT run `git reset --hard`, `git clean -f` / `-fd`, `git branch -D`, `git filter-branch`, or `git filter-repo`.
5. **Protect secrets and local media**: Never stage or commit `.env`, API keys, `sample/`, `projects/`, `server/tmp/`, `exports/`, or rendered `.mp4` files.
6. **Commit style**: Use clear Conventional Commits (`feat:`, `fix:`, `chore:`, `test:`, `docs:`, `refactor:`).

These git safety rules are also enforced automatically by `.agents/hooks.json` (`PreToolUse` hook running `.agents/hooks/git-guard.mjs`).

## Project Architecture & Conventions

- **Stack**: React + TypeScript + Vite + Tailwind CSS v4 frontend; Node.js + Express + TypeScript backend; local FFmpeg (`libx264` + `libass` + `aac`) for MP4 export.
- **Brand palette** (`assets/color/brand-colors.txt`): `#3771C8` (blue primary), `#00AA00` (green ready/success), `#FF6600` (orange active playhead/accent), `#434343` (charcoal surface base).
- **Gemini API**: Use the official `@google/genai` SDK (`>= 3.8.0`) and the Interactions API (`ai.interactions.create`). Always default the lyrics language dropdown to **Cebuano** (`ceb`). Always delete uploaded files from the Gemini Files API in a `finally` block. Never use deprecated `gemini-2.5-*`, `gemini-2.0-*`, `gemini-1.5-*` models or `@google/generative-ai`.
- **FFmpeg safety on Windows**: Always run FFmpeg inside an isolated per-job working directory using relative subtitle filenames (`ass=subtitles.ass`) to avoid Windows drive-letter colon escaping bugs. Always map audio explicitly (`-map 0:a:0`) so audio files with embedded cover art (`mjpeg` streams) never break video stream mapping.
- **Verification**: Run `npm test` and `npm run build` before committing major milestones.
