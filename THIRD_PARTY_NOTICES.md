# Third-party notices

Limee is distributed under the GNU Affero General Public License v3.0 only (`AGPL-3.0-only`); see [`LICENSE`](LICENSE).

This file summarizes the third-party components that are bundled directly in the repository or its web/desktop builds. Their own license files are kept next to the assets they cover.

## Handwriting recognition model

- **AccuScan** — MIT License
- Files: `public/models/accuscan-model.onnx`, derived pre-processing and decoding code in `src/recognition/`
- License text: `public/models/ACCUSCAN-LICENSE.txt`

## Fonts

- **Patrick Hand** — SIL Open Font License 1.1
- Files: `src/assets/fonts/patrick-hand-latin.woff2`
- License text: `src/assets/fonts/PATRICK-HAND-OFL.txt`

## Runtime and build dependencies

- **ONNX Runtime Web** — MIT License (copied at build time into `public/ort/` and `dist/ort/`)
- **Vue 3**, **Pinia**, **Vite**, **Tailwind CSS**, **PostCSS**, **Autoprefixer**, **TypeScript** — MIT / Apache-2.0 licenses as declared in `package-lock.json`
- **Tauri 2** and Rust crates — MIT / Apache-2.0 licenses as declared in `src-tauri/Cargo.lock`

The complete dependency license metadata is available in `package-lock.json` and `src-tauri/Cargo.lock`.
