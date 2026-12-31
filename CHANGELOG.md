# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- **Fixed** Playwright browser installation in CI to avoid `--with-deps` on `self-hosted` runners
  - Uses `npx playwright install chromium` on self-hosted runners to avoid `apt/dpkg` lock failures during test setup
  - Keeps `--with-deps` for GitHub-hosted runners and limits install scope to Chromium only

## [0.0.14] - 2026-12-31

- **Fixed** function signature for toPortraitPageSpec

## [0.0.13] - 2026-12-31

- **Changed** PDF export to produce portrait pages only
  - Landscape page images are now rotated automatically during export so every generated PDF page is portrait
- **Updated** transitive dependencies via `npm audit fix` to address Dependabot security alerts
  - Updated vulnerable `minimatch` tree to patched versions (`11.0.31`, including `@isaacs/nonrecursive-glob-match@1.1.14`)
  - Verified resolved versions for reported advisories (`smol-toml@1.9.1`, `js-yaml@5.5.1`, `katex@0.19.1`)
- **Updated** documentation in README for portrait-only PDF export behavior

## [0.0.12] - 2026-12-08

- **Added** missing script [verify-deployment.sh](scripts/verify-deployment.sh)
- **Added** restrictive [.htaccess](.htaccess)
- **Fixed** security issues found by `npm audit`

## [0.0.11] - 2026-12-08

- **Added** missing .rsyncignore
- **Removed** lines copied from another project from .gitignore

## [0.0.10] - 2026-12-08

- **Removed** tsconfig.typecheck.json dependency

## [0.0.9] - 2026-12-08

- **Removed** unnecessary debug steps from CI pipeline

## [0.0.8] - 2026-12-08

- **Fixed** code readability by formatting conditional and simplifying array
  initialization

## [0.0.7] - 2026-12-07

- **Added** necessary libs in 'src/lib'

## [0.0.6] - 2026-12-07

- **Updated** .gitgnore, so src/lib is not ignored anymore

## [0.0.5] - 2026-12-07

- **Fixed CI typecheck failure (take 2)** — The `tsconfig.typecheck.json` with `moduleResolution: "node"` requires `baseUrl` to be set for path aliases (`@/*`) to resolve. Without `baseUrl`, TypeScript's Node resolution strategy ignores the `paths` mapping.
  - **Root cause**: `tsconfig.typecheck.json` extended the base config (which has `paths: { "@/*": ["./src/*"] }`) but didn't set `baseUrl: "."`, so path aliases were not resolved during type-checking in CI.

- **Added debug instrumentation in CI** to trace TypeScript module resolution
  to hopefully reveal the exact difference between local and CI environments:
  - TypeScript version check
  - `tsconfig.typecheck.json` content dump
  - `--traceResolution` output for `@/lib/grouping` import

- **Added** `baseUrl: "."` to `tsconfig.typecheck.json` compiler options

## [0.0.4] - 2026-12-07

### Fixed

- **Fixed CI typecheck failure** — The `tsc --noEmit` command with `moduleResolution: "bundler"` (required by Next.js) cannot resolve TypeScript path aliases (`@/*`). The previous fix using `tsc-alias` ran after `tsc --noEmit`, so it never executed when type-checking failed.
- **Root cause**: In CI, the workflow checks out a clean tag (e.g., `v0.0.3`) with no cached build artifacts, so `tsc --noEmit` fails immediately on unresolved imports before `tsc-alias` can run.

### Changed

- Created `tsconfig.typecheck.json` extending the main config but using `moduleResolution: "node"` which properly resolves path aliases during type-checking
- Updated `typecheck` script to use `tsc --noEmit -p tsconfig.typecheck.json` (no longer requires `tsc-alias`)
- Removed `tsc-alias` dependency (no longer needed)

## [0.0.3] - 2026-12-07

### Fixed

- **Fixed CI workflow tag checkout** — The `deploy.yml` workflow was using a stale tag `v0.1.2` for the reusable CI workflow call. Updated to reference the workflow file directly without a tag to always use the latest version.
- **Fixed artifact name mismatch** — `.github/workflows/ci.yml` uploads artifact as `fina-pwa-build` but `.github/workflows/deploy.yml` downloads `heic2pdf-pwa-build`. Standardized both to use `heic2pdf-pwa-build`.

### Changed

- Updated `deploy.yml` to call CI workflow without a specific tag: `uses: ./.github/workflows/ci.yml` instead of `uses: ./.github/workflows/ci.yml@refs/tags/v0.1.2`

## [0.0.2] - 2026-12-07

- **Added** `tsc-alias` to resolve path aliases after type checking

- **Fixed** CI pipeline typecheck failures caused by TypeScript path aliases (`@/*`) not being resolved by `tsc --noEmit`
- **Fixed** implicit `any` type errors in `DocScannerApp.tsx`:
  - Added explicit `string` type for `msg` parameter in `loadOpenCvScript` callback
  - Added explicit `DocumentGroup` type for `g` parameter in `autoGroupPages` filter callback

- **Updated** CI typecheck script to use `tsc --noEmit && tsc-alias` for proper path alias resolution

## [0.0.1] - 2026-12-07

- **Fixed** PHP upload endpoint (`public/api/upload.php`) hardened with:
  - Bearer token authentication (configurable via `UPLOAD_API_KEY`)
  - File size limits (configurable via `UPLOAD_MAX_SIZE_MB`, default 50 MB)
  - MIME type verification using `finfo` (PDF only)
  - Extension allowlist (`.pdf` only)
  - Secure random filename generation (prevents collisions and traversal)
  - In-memory rate limiting per IP (configurable via `UPLOAD_RATE_LIMIT`,
    default 30 RPM)
  - Security headers (CSP, HSTS, X-Frame-Options, etc.)
  - CORS support (configurable via `UPLOAD_ALLOWED_ORIGIN`)
  - Structured JSON logging to PHP error log
  - Comprehensive error responses with appropriate HTTP status codes
- Improved upload endpoint security posture (previously minimal validation)
- Added new SVG icon created by Bing Image Creator
- Added self-generated [AGENTS.md](AGENTS.md)

## [0.0.0] - 2026-12-05

- **Added Core Document Scanning Pipeline**
  - HEIC/HEIF decoding via `heic2any` with native `createImageBitmap` fallback
  - EXIF timestamp extraction via `exifr` for chronological grouping
  - OpenCV.js 4.8.0 powered document detection (Canny + dilation, Otsu threshold fallback)
  - Perspective correction via `cv.warpPerspective` at full resolution
  - 32-dim L2-normalized visual signatures for layout similarity grouping

- **Added Smart Multi-Page Auto-Grouping**
  - Filename sequence detection (`page_1`, `page_2`, `doc-01`, etc.)
  - Aspect ratio compatibility scoring
  - EXIF/file capture timing proximity
  - Visual paper/layout similarity (perceptual hash)
  - Sequential camera numbering (`IMG_0001`, `IMG_0002`)

- **Interactive UI (`DocScannerApp`)**
  - Drag-and-drop multi-file upload (`.heic`, `.heif`, `.jpg`, `.png`, `.webp`)
  - Real-time processing status with per-file progress
  - Document groups with editable PDF filenames
  - Per-page actions: Adjust Corners (4-corner drag modal), Rotate 90°, Move Left/Right, Split Out, Remove
  - Document-level actions: Merge with previous, Download PDF
  - Toolbar: Download All PDFs, Auto-Group Pages, Clear All

- **PDF Generation**
  - Multi-page PDF export via `jsPDF` (A4, auto portrait/landscape)
  - Single-document and bulk download

- **PWA / Offline Support**
  - Service Worker (`public/sw.js`) caching app shell + OpenCV.js CDN asset
  - Web App Manifest (`manifest.webmanifest`) with SVG icons (192×192, 512×512)
  - Standalone display mode, theme color `#1e293b`
  - Works 100% offline after first load

- **Developer Experience**
  - TypeScript strict mode across codebase
  - ESLint + Prettier + markdownlint + secretlint
  - Playwright E2E test suite (auto-cropping, grouping, manual adjustment, PDF export)
  - Zero-dependency static server (`scripts/serve-dist.mjs`) for `dist/` preview
  - Static export build (`output: 'export'`) → `dist/` ready for any static host

### Fixed

- OpenCV.js loading race condition (cancellation token in `loadOpenCvScript`)
- Canvas memory leaks during batch processing (explicit context disposal)
- Corner coordinate transformation on 90° rotation (proper quad remapping)

### Security

- No server-side processing required — all document handling runs client-side
- Optional PHP upload endpoint is opt-in and hardened (see Unreleased)

## [0.0.1] - 2025-11-20

### Added

- Initial project scaffold (Next.js 15, React 18, TypeScript)
- Basic HEIC decoding and PDF generation proof-of-concept
- Manual corner selection UI (predecessor to `CornerModal`)

---

## Release Notes Template

When cutting a new release, use this template:

```markdown
## [X.Y.Z] - YYYY-MM-DD

- **Added new feature X**
  - subfeature 1 of the feature X
  - subfeature 2 of the feature X
  - ...

- **Added** new feature Y
  - subfeature 1 of the feature Y
  - subfeature 2 of the feature Y
  - ...

- **Changed** something
- **Changed** something else

- **Deprecated** something from version `vA.B.C`
  - reasons for removal ...
  - to be removed in `vD.E.F`

- **Fixed** a bug introduced in `vG.H.I`
- **Fixed** vulnerability abc

- **Updated** a fantastic feature to be even better

## Versioning Policy

| Version Bump      | When                                                                      |
| ----------------- | ------------------------------------------------------------------------- |
| **Major** (X.0.0) | Breaking changes to public API, storage format, or required configuration |
| **Minor** (0.Y.0) | New features, new endpoints, significant UX improvements                  |
| **Patch** (0.0.Z) | Bug fixes, security patches, dependency updates, docs                     |

Pre-releases use `-alpha.N`, `-beta.N`, `-rc.N` suffixes per SemVer.
```
