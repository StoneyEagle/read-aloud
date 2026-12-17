# Read aloud

A web page that reads a Markdown file out loud. Open a file, drop it, or paste text, then press Read.
Select any paragraph to start there. The page saves your place and reopens the last file after a reload.

## Voices
- Kokoro: a neural voice that runs on this computer (WebGPU, or WASM without a graphics card). Downloads once.
- Microsoft neural voices: the Edge read-aloud service. Works only in Microsoft Edge.
- The browser's own voices: the fallback in every other browser.

## Run
- `npm run dev` starts the dev server.
- `npm run check` runs ESLint (strict-typescript rules) and the type check. Both must PASS.
- `npm run build` builds into `dist/`. `npm run preview` serves it over http.

## Deploy
`.github/workflows/pages.yml` publishes to https://stoneyeagle.github.io/read-aloud/ on a push to master.

## Engines
Node 22 or newer. TypeScript is pinned to ~6.0 (typescript-eslint does not support 7 yet).

## Open items
- Tauri desktop wrapper (next).
- Not a git repository yet.
