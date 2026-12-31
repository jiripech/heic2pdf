# DocScan HEIC to PDF

A Progressive Web App (PWA) built with Next.js 16 that converts `.heic`, `.heif`, `.jpg`, `.png`, and `.webp` document photos into perspective-cropped, automatically grouped multi-page PDFs — all running offline in the browser.

## Features

- **HEIC/HEIF Support** — Decode Apple HEIC/HEIF images directly in the browser using `heic2any` with native `createImageBitmap` fallback
- **Automatic Document Detection** — OpenCV.js 4.8.0 powered edge detection (Canny + Otsu threshold fallback) finds paper corners and applies perspective correction via `cv.warpPerspective`
- **Smart Multi-Page Grouping** — Auto-groups pages into documents using filename sequences, aspect ratios, EXIF timestamps, visual similarity, and sequential camera numbering
- **Interactive Corner Adjustment** — Manual 4-corner drag modal for fine-tuning crop boundaries
- **Full Offline PWA** — Service Worker caches app shell + OpenCV.js CDN asset; works completely offline after first load
- **Multi-Page PDF Export** — Client-side PDF generation via `jspdf` with per-document or bulk download
- **Portrait PDF Pages** — Landscape scans are auto-rotated during export so every generated PDF page is portrait
- **Page Management** — Rotate 90°, reorder, split, merge, and remove pages within documents
- **EXIF Timestamp Preservation** — Captures original photo timestamps for chronological grouping

## Tech Stack

| Layer              | Technology                                             |
| ------------------ | ------------------------------------------------------ |
| Framework          | Next.js 16.5 (static export, `output: 'export'`)       |
| Runtime            | React 19, TypeScript 5                                 |
| Image Decoding     | `heic2any` (npm) + native `createImageBitmap` fallback |
| EXIF Parsing       | `exifr`                                                |
| Document Detection | OpenCV.js 4.8.0 (CDN, cached by SW)                    |
| PDF Generation     | `jspdf`                                                |
| PWA                | Service Worker (`public/sw.js`), Web App Manifest      |
| Testing            | Playwright E2E                                         |

## Project Structure

```text
heic2pdf/
├── public/
│   ├── .htaccess             # Apache hardening for sensitive file access
│   ├── sw.js                 # Service Worker (caches app shell + OpenCV.js)
│   ├── manifest.webmanifest  # PWA manifest
│   ├── icon.svg              # PWA icon (vector, all sizes)
│   ├── version.txt           # Cache-busting version file
│   └── api/
│       ├── upload.php        # (Optional) Server upload endpoint
│       └── scanned_pdfs/
│           └── .htaccess     # Denies direct web access to uploaded PDFs
├── src/
│   ├── app/
│   │   ├── layout.tsx        # Root layout + metadata
│   │   ├── page.tsx          # Entry page (renders DocScannerApp)
│   │   └── globals.css       # Global styles
│   ├── components/
│   │   ├── DocScannerApp.tsx # Main UI: upload, grouping, page cards, toolbar
│   │   └── CornerModal.tsx   # 4-corner drag adjustment modal
│   ├── lib/
│   │   ├── image-decode.ts   # HEIC decode, EXIF, rotation, visual signatures
│   │   ├── opencv-scanner.ts # OpenCV loader, corner detection, warpPerspective
│   │   ├── grouping.ts       # Multi-page auto-grouping logic
│   │   └── pdf-builder.ts    # jsPDF multi-page PDF generation
│   └── types/
│       └── scanner.ts        # TypeScript types (Point, QuadCorners, ScannedPage, DocumentGroup)
├── tests/
│   └── e2e/scanner.spec.ts   # Playwright E2E tests
├── scripts/
│   └── serve-dist.mjs        # Zero-dep static server for `dist/`
├── next.config.ts            # Next.js config (static export)
├── package.json
├── tsconfig.json
├── eslint.config.mjs
└── playwright.config.ts
```

## Getting Started

### Prerequisites

- Node.js 20+ (tested with Node 24)
- npm 10+

### Installation

```bash
# Clone the repository
git clone <repository-url>
cd heic2pdf

# Install dependencies
npm install
```

### Development

```bash
# Start dev server with Turbopack
npm run dev

# Open http://localhost:3000
```

### Production Build

```bash
# Build static export to out/, then copy to dist/
npm run build

# Output is in dist/ — ready for static hosting
```

### Preview Production Build

```bash
# Serves dist/ on http://localhost:3001
npm start
```

### Run Tests

```bash
# Run Playwright E2E tests against dist/
npm run test:e2e
```

### Linting & Formatting

```bash
# Check formatting
npm run format:check

# Apply formatting
npm run format

# Type-check
npm run typecheck

# ESLint
npm run lint

# Markdown lint
npm run lint:md

# Secret lint
npm run lint:secrets
```

## How It Works

### 1. Image Decoding (`src/lib/image-decode.ts`)

- `decodeImageFile(file)` — Handles `.heic`/`.heif` via `heic2any` → blob → `createImageBitmap`; other formats use native `createImageBitmap` directly
- Extracts EXIF `DateTimeOriginal` via `exifr` for timestamp-based grouping
- `rotateDataUrl90CW(dataUrl)` — Rotates data URLs 90° clockwise (canvas-based)
- `computeVisualSignature(img)` — 32-dim L2-normalized perceptual hash for visual similarity grouping

### 2. Document Detection (`src/lib/opencv-scanner.ts`)

- `loadOpenCvScript()` — Loads OpenCV.js 4.8.0 from CDN; cached by Service Worker
- `detectDocumentCorners(img)` — Two-pass detection:
  1. Canny edge detection + dilation + contour approximation
  2. Otsu threshold fallback if pass 1 fails
- `areValidCorners()` — Validates quad: area, aspect ratio, convexity, corner angles
- `warpFromCorners(canvas, corners)` — Full-resolution `cv.warpPerspective` to rectify perspective

### 3. Auto-Grouping (`src/lib/grouping.ts`)

`autoGroupPages(pages)` combines multiple signals:

| Signal                   | Weight | Description                                        |
| ------------------------ | ------ | -------------------------------------------------- |
| Filename sequence        | High   | `page_1`, `page_2`, `doc-01`, `doc-02`, etc.       |
| Aspect ratio             | Medium | Similar page dimensions suggest same document      |
| EXIF / file time         | Medium | Capture timestamps within minutes                  |
| Visual signature         | Low    | Perceptual hash similarity (paper texture, layout) |
| Sequential camera naming | Low    | `IMG_0001`, `IMG_0002` pattern                     |

### 4. PDF Generation (`src/lib/pdf-builder.ts`)

- `buildPdf(pages)` — Creates multi-page `jsPDF` instance with portrait-only pages (landscape scans auto-rotated)
- `downloadGroupPdf(group, index)` — Triggers browser download for single document
- `exportAllPdfs(groups)` — Bulk downloads all documents as separate PDFs

### 5. PWA / Offline Support

- Service Worker (`public/sw.js`) caches:
  - App shell: `/`, `/index.html`, `/manifest.webmanifest`, icons, `/version.txt`
  - OpenCV.js from `https://docs.opencv.org/4.8.0/opencv.js` (cache-first)
- `manifest.webmanifest` enables "Add to Home Screen" / standalone mode
- After first load, the app works 100% offline

## Usage

1. **Open the app** — Visit the deployed URL or run locally
2. **Wait for OpenCV** — Status shows "Loading OpenCV engine..." then "Ready"
3. **Upload images** — Drag & drop or tap to select multiple `.heic`, `.jpg`, `.png`, `.webp` files
4. **Auto-processing** — Each file is decoded, corners detected, perspective-corrected, and grouped
5. **Review groups** — Each document shows page thumbnails with "Cropped"/"No corners found" badges
6. **Adjust if needed** —
   - **Adjust Corners** — Opens 4-corner drag modal for manual correction
   - **Rotate 90°** — Rotates page clockwise
   - **Move Left/Right** — Reorder pages within document
   - **Split Out** — Move a page to a new separate document
   - **Remove** — Delete page
   - **Merge** — Combine two documents (↑ Merge into Document #N)
7. **Edit filename** — Click the document title input to set custom PDF filename
8. **Download** — "Download PDF" per document, or "Download All PDFs" for bulk

## Supported File Formats

| Format            | Decoding Method                  |
| ----------------- | -------------------------------- |
| `.heic` / `.heif` | `heic2any` → `createImageBitmap` |
| `.jpg` / `.jpeg`  | Native `createImageBitmap`       |
| `.png`            | Native `createImageBitmap`       |
| `.webp`           | Native `createImageBitmap`       |

## Browser Compatibility

| Feature                        | Minimum Version                             |
| ------------------------------ | ------------------------------------------- |
| `createImageBitmap`            | Chrome 50, Firefox 52, Safari 14, Edge 79   |
| Service Worker                 | Chrome 40, Firefox 44, Safari 11.1, Edge 17 |
| Web App Manifest               | Chrome 39, Firefox 53, Safari 16.4, Edge 17 |
| ES2022 (top-level await, etc.) | Modern evergreen browsers                   |

**Note:** HEIC decoding requires browser support for HEIC codec (Safari, Chrome 109+, Edge 109+, Firefox 122+). On unsupported browsers, `heic2any` falls back to a WASM decoder.

## Deployment

The `npm run build` command outputs a fully self-contained static site in `dist/`. Deploy to any static host:

- **Vercel** — `vercel deploy dist/ --prod`
- **Netlify** — Drag & drop `dist/` folder
- **GitHub Pages** — Push `dist/` to `gh-pages` branch
- **Cloudflare Pages** — Connect repo, build command `npm run build`, output `dist/`
- **Any static server** — `npx serve dist/` or the included `scripts/serve-dist.mjs`

For Apache deployments, hardened `.htaccess` rules are included in `public/` (copied to `dist/` during build) to deny access to shell/config files and uploaded PDFs.

## License

MIT License — Copyright (c) 2026 Jirka Pech

See [LICENSE](LICENSE) for details.

## Known Issues / CI Notes

- GitHub Actions workflow artifact names need alignment:
  - `.github/workflows/ci.yml` uses `artifact-name: fina-pwa-build`
  - `.github/workflows/deploy.yml` downloads `heic2pdf-pwa-build`
  - These should be made consistent if using the tag deploy workflow

## CI Pipeline Fixes (v0.0.2)

### TypeCheck Path Alias Resolution

The CI pipeline's `typecheck` job was failing because `tsc --noEmit` does not resolve TypeScript path aliases (`@/*`) defined in `tsconfig.json`. These aliases are only handled by Next.js's bundler (Turbopack/webpack) during `next build`, not by the standalone TypeScript compiler.

**Fix applied:**

1. Added `tsc-alias` as a dev dependency to resolve path aliases after type checking

2. Updated the `typecheck` script in `package.json`:

   ```json
   "typecheck": "tsc --noEmit && tsc-alias"
   ```

3. Fixed implicit `any` type errors in `src/components/DocScannerApp.tsx`:

   - Added explicit `string` type for `msg` parameter in `loadOpenCvScript` callback
   - Added explicit `DocumentGroup` type for `g` parameter in `autoGroupPages` filter callback

The CI pipeline now runs successfully with proper TypeScript path alias resolution.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Ensure all checks pass: `npm run format:check && npm run typecheck && npm run lint && npm run lint:md && npm run lint:secrets && npm run build && npm run test:e2e`
4. Submit a pull request

---

Built with Next.js, React, OpenCV.js, and ❤️ for offline-first document scanning.
