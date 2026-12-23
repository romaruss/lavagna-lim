# Limee

[![CI](https://github.com/romaruss/limee/actions/workflows/ci.yml/badge.svg)](https://github.com/romaruss/limee/actions/workflows/ci.yml)
[![License: AGPL-3.0-only](https://img.shields.io/badge/license-AGPL--3.0--only-7c3aed.svg)](LICENSE)

**Limee** is a lightweight interactive whiteboard for classrooms, tablets, and desktop computers. One codebase — Vue 3, Vite, Pinia, and Tauri 2 — powers a browser app, a multilingual landing page, and native desktop builds for Windows, Linux, and macOS.

- **Web app:** https://limee.pages.dev/app/
- **Project site & downloads:** https://limee.pages.dev/ · https://limee.pages.dev/download/
- **Standalone web app (GitHub Pages):** https://romaruss.github.io/limee/
- **Desktop app:** transparent, always-on-top, click-through window with global shortcuts.
- **Source:** https://github.com/romaruss/limee
- **License:** [GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`)

## Explore Strumenti Didattici

Limee is part of the **Strumenti Didattici** ecosystem: games, worksheets, and classroom tools for primary school. Visit the project website to discover all the activities:

**https://strumenti-matematica.vercel.app**

## Features

- **Complete drawing kit:** pen, highlighter, eraser, shapes, text, images, backgrounds, and multiple pages on an infinite canvas.
- **Geometry tools:** interactive ruler, set square, protractor, and compass with multiple instances.
- **Handwriting recognition:** local, experimental recognition to straighten handwritten notes or convert selected strokes into editable text. The model runs on-device with ONNX Runtime Web; nothing is uploaded.
- **Classroom utilities:** dice, random number, curtain, and timer.
- **Desktop/LIM mode:** real transparent background, always-on-top window, click-through, borderless window with drag handle, minimize and close controls.
- **Lessons and saves:** local IndexedDB profiles, autosave, daily saves, history, PNG export, print/PDF, and `.lavagna.json` lesson files.
- **Two-user mode:** two independent whiteboards side by side.
- **Multilingual UI:** Italian, English, French, and German.
- **Offline-first:** the web app, model, and runtime are served from the same origin; the desktop app needs no network connection.

### Handwriting recognition notes

- The bundled model is [AccuScan](public/models/ACCUSCAN-LICENSE.txt) (MIT, ~4.8 MB) and is trained on English/ASCII handwriting. It does not support accented letters and may confuse similar characters; always review the text in the correction prompt.
- The model and ONNX Runtime assets are loaded lazily on first use, so normal drawing stays fast and the main bundle stays small.
- Recognition is processed entirely on the device.

## Repository layout

```text
limee/
├─ src/                      shared Vue app (store, rendering, geometry, storage, recognition)
├─ public/                   app assets, OCR model, generated ORT runtime
├─ site/                     static multilingual landing page source
├─ scripts/
│  ├─ build-site.mjs         builds site-dist/ and embeds the web app at /app/
│  ├─ copy-ort-runtime.mjs   copies the ONNX Runtime wasm before dev/build
│  └─ set-version.mjs        keeps package, Cargo, lockfile and Tauri versions in sync
├─ src-tauri/                Tauri 2 desktop shell
├─ LICENSE                   GNU Affero General Public License v3.0
├─ THIRD_PARTY_NOTICES.md    bundled model, font and dependency license notes
├─ wrangler.toml             Cloudflare Pages configuration
└─ .github/workflows/
   ├─ ci.yml                 type-check, web build, landing build, cargo check
   ├─ release.yml            desktop installers, web zip, GitHub Release
   ├─ android.yml            manual Android feasibility/debug APK build
   ├─ deploy-web.yml         standalone web app on GitHub Pages
   └─ deploy-site.yml        landing + online app on Cloudflare Pages
```

The school website repository can consume the same source as a git submodule at `packages/lavagna`; its submodule URL should point to `https://github.com/romaruss/limee.git`.

## Development

Requirements: Node.js 22+, npm, and for desktop builds the Tauri 2 prerequisites (Rust stable; Windows: Visual Studio C++ Build Tools and WebView2; Linux: `webkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`, `patchelf`; macOS: Xcode Command Line Tools).

```sh
npm install

# web app
npm run dev                 # Vite dev server on port 5175
npm run build               # type-check + production build in dist/

# multilingual landing page
npm run site:build          # builds the app, then creates site-dist/
npm run site:preview        # previews site-dist/ on port 4175

# desktop app
npm run desktop:dev
npm run desktop:build

# android (experimental, requires Android SDK/NDK and JDK 17)
npm run android:init
npm run android:build

# maintenance
npm run type-check
npm run version:set -- 1.2.3
```

The Vite dev server listens on all interfaces (`0.0.0.0`) so it can be opened from a tablet or another device on the local network.

## Landing page and Cloudflare Pages

`npm run site:build` runs the web app build and generates `site-dist/`:

- `/` — Italian landing page with the live embedded whiteboard
- `/en/`, `/fr/`, `/de/` — localized landing pages
- `/download/`, `/en/download/`, `/fr/download/`, `/de/download/` — download pages that load the latest GitHub Release assets automatically
- `/app/` — the complete Limee web app, including the OCR model and runtime
- `/assets/`, `/styles.css`, `/app.js` — landing page assets

### Cloudflare Pages

The project is configured in `wrangler.toml` with `pages_build_output_dir = "site-dist"` and uses Node 22 (`.node-version`).

If you connect the repository manually from the Cloudflare dashboard, use these settings:

- **Build command:** `npm run site:build`
- **Build output directory:** `site-dist`
- **Production branch:** `main`
- **Node version:** `22` (read from `.node-version`)

Do not use `npm run build` alone: it only creates the web app in `dist/`. `npm run site:build` builds the app, generates the localized landing and download pages, and puts everything (including `/app/`) inside `site-dist/`.

The `deploy-site` workflow builds `site-dist/` on every push to `main` and on published releases, uploads it as an artifact, and deploys it to the `limee` Pages project when these repository secrets are configured:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

Without the secrets the workflow stays green and skips the deploy step. To publish manually:

```sh
npm run site:build
npx wrangler pages project create limee --production-branch=main
npx wrangler pages deploy site-dist --project-name=limee --branch=main
```

The landing and download pages read the latest GitHub Release from the browser (`/releases/latest`), so new desktop installers appear automatically without rebuilding the site.

## Releases

Current release: **v2.0.0**.

```sh
npm run version:set -- 2.0.0
git commit -am "Release v2.0.0"
git tag v2.0.0
git push origin main --follow-tags
```

The `release` workflow verifies that the tag matches `package.json` and publishes:

- Windows MSI, setup EXE, and portable executable
- Linux DEB, RPM, AppImage, and Pacman packages
- macOS DMG
- `limee-web-vX.Y.Z.zip` standalone web build

Desktop builds are unsigned. On first launch Windows SmartScreen or macOS Gatekeeper may ask for confirmation; code signing can be added to the release workflow once a certificate or signing service is configured. Release files and the landing page always point to the latest published GitHub Release.

## Android

Android support is experimental. The manual `android.yml` workflow builds a debug-signed ARM64 APK on Ubuntu with JDK 17, Android SDK 36 and NDK 27, then uploads it as the `limee-android-debug-arm64` artifact. It is intended to verify that the shared Tauri codebase builds for Android; the APK is not attached to the desktop release and is not ready for Google Play until a release keystore and store metadata are configured.

## License

Limee is free software: you can redistribute it and/or modify it under the terms of the **GNU Affero General Public License as published by the Free Software Foundation, version 3 only** (`AGPL-3.0-only`). See [`LICENSE`](LICENSE) for the full text.

The web app and landing page expose links to the corresponding source code on GitHub, satisfying the AGPL network-use source offer. Third-party components bundled with Limee are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## Notes and limitations

- Transparency and click-through rely on the native compositor: DWM on Windows, a running compositor on Linux, and native window APIs on macOS. Behaviour may vary on Wayland.
- Global shortcuts stay registered while the app is running.
- Saves remain local in IndexedDB; no data leaves the device.
- If click-through is enabled and global shortcuts are unavailable, restart the app.
- The handwriting model is English/ASCII and experimental; the correction prompt lets you fix the result before applying it.
- Cloudflare Pages publishing requires the Cloudflare secrets above; the build and deploy workflow are already included in the repository.
