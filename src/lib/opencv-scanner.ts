import type { Point, QuadCorners } from '@/types/scanner';

interface OpenCvMat {
  rows: number;
  cols: number;
  data32S: Int32Array;
  delete(): void;
}

interface OpenCvMatVector {
  size(): number;
  get(index: number): OpenCvMat;
  delete(): void;
}

interface OpenCvSize {
  width: number;
  height: number;
}

interface OpenCvNamespace {
  Mat: new () => OpenCvMat;
  MatVector: new () => OpenCvMatVector;
  Size: new (width: number, height: number) => OpenCvSize;
  COLOR_RGBA2GRAY: number;
  RETR_EXTERNAL: number;
  CHAIN_APPROX_SIMPLE: number;
  THRESH_BINARY: number;
  THRESH_OTSU: number;
  MORPH_CLOSE: number;
  CV_32FC2: number;
  INTER_LINEAR: number;
  BORDER_REPLICATE: number;
  onRuntimeInitialized?: () => void;
  imread(canvasOrImg: HTMLCanvasElement | HTMLImageElement): OpenCvMat;
  imshow(canvas: HTMLCanvasElement, mat: OpenCvMat): void;
  cvtColor(src: OpenCvMat, dst: OpenCvMat, code: number): void;
  GaussianBlur(src: OpenCvMat, dst: OpenCvMat, ksize: OpenCvSize, sigmaX: number): void;
  Canny(src: OpenCvMat, dst: OpenCvMat, threshold1: number, threshold2: number): void;
  threshold(src: OpenCvMat, dst: OpenCvMat, thresh: number, maxval: number, type: number): void;
  getStructuringElement(shape: number, ksize: OpenCvSize): OpenCvMat;
  dilate(src: OpenCvMat, dst: OpenCvMat, kernel: OpenCvMat): void;
  morphologyEx(src: OpenCvMat, dst: OpenCvMat, op: number, kernel: OpenCvMat): void;
  MORPH_RECT: number;
  findContours(
    image: OpenCvMat,
    contours: OpenCvMatVector,
    hierarchy: OpenCvMat,
    mode: number,
    method: number
  ): void;
  contourArea(contour: OpenCvMat): number;
  arcLength(contour: OpenCvMat, closed: boolean): number;
  approxPolyDP(contour: OpenCvMat, approx: OpenCvMat, epsilon: number, closed: boolean): void;
  matFromArray(rows: number, cols: number, type: number, array: number[]): OpenCvMat;
  getPerspectiveTransform(src: OpenCvMat, dst: OpenCvMat): OpenCvMat;
  warpPerspective(
    src: OpenCvMat,
    dst: OpenCvMat,
    M: OpenCvMat,
    dsize: OpenCvSize,
    flags: number,
    borderMode: number
  ): void;
}

declare global {
  interface Window {
    cv?: OpenCvNamespace;
  }
}

export const OPENCV_CDN_URL = 'https://docs.opencv.org/4.8.0/opencv.js';

function getCv(): OpenCvNamespace | null {
  if (typeof window === 'undefined' || !window.cv || !window.cv.Mat) {
    return null;
  }
  return window.cv;
}

export function loadOpenCvScript(
  onReady: () => void,
  onStatus?: (message: string) => void
): () => void {
  let cancelled = false;
  let hookAttached = false;
  const startedAt = Date.now();

  if (typeof document !== 'undefined' && !document.querySelector(`script[src="${OPENCV_CDN_URL}"]`)) {
    const script = document.createElement('script');
    script.src = OPENCV_CDN_URL;
    script.async = true;
    script.onerror = () => {
      if (!cancelled && onStatus) {
        onStatus('Failed to download OpenCV.js. Check your network connection and reload.');
      }
    };
    document.head.appendChild(script);
  }

  const check = () => {
    if (cancelled) return;

    const cv = window.cv;
    if (cv) {
      if (cv.Mat) {
        onReady();
        return;
      }
      if (!hookAttached) {
        hookAttached = true;
        const prevCallback = cv.onRuntimeInitialized;
        cv.onRuntimeInitialized = () => {
          if (typeof prevCallback === 'function') prevCallback();
          if (!cancelled) onReady();
        };
      }
    }

    if (Date.now() - startedAt > 20000 && onStatus) {
      onStatus('OpenCV is taking longer than expected (check network connection and reload).');
    }

    setTimeout(check, 150);
  };

  check();
  return () => {
    cancelled = true;
  };
}

function polygonArea(pts: Point[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(area) / 2;
}

export function areValidCorners(corners: QuadCorners, width: number, height: number): boolean {
  const list = [corners.tl, corners.tr, corners.br, corners.bl];
  if (list.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
    return false;
  }

  const topW = Math.hypot(corners.tr.x - corners.tl.x, corners.tr.y - corners.tl.y);
  const botW = Math.hypot(corners.br.x - corners.bl.x, corners.br.y - corners.bl.y);
  const leftH = Math.hypot(corners.bl.x - corners.tl.x, corners.bl.y - corners.tl.y);
  const rightH = Math.hypot(corners.br.x - corners.tr.x, corners.br.y - corners.tr.y);
  const avgW = (topW + botW) / 2;
  const avgH = (leftH + rightH) / 2;

  if (avgW < width * 0.15 || avgH < height * 0.15) {
    return false;
  }

  return polygonArea(list) >= width * height * 0.05;
}

function orderPointsAsQuad(points: Point[]): QuadCorners | null {
  if (points.length < 4) return null;

  let tl = points[0];
  let br = points[0];
  let tr = points[0];
  let bl = points[0];

  let minSum = Infinity;
  let maxSum = -Infinity;
  let maxDiff = -Infinity;
  let minDiff = Infinity;

  for (const pt of points) {
    const sum = pt.x + pt.y;
    const diff = pt.x - pt.y;
    if (sum < minSum) {
      minSum = sum;
      tl = pt;
    }
    if (sum > maxSum) {
      maxSum = sum;
      br = pt;
    }
    if (diff > maxDiff) {
      maxDiff = diff;
      tr = pt;
    }
    if (diff < minDiff) {
      minDiff = diff;
      bl = pt;
    }
  }

  return { tl, tr, br, bl };
}

function extractPointsFromMat(mat: OpenCvMat): Point[] {
  const pts: Point[] = [];
  const data = mat.data32S;
  for (let i = 0; i < mat.rows; i++) {
    pts.push({ x: data[i * 2], y: data[i * 2 + 1] });
  }
  return pts;
}

function findBestQuadInBinary(
  cv: OpenCvNamespace,
  binary: OpenCvMat,
  width: number,
  height: number
): QuadCorners | null {
  let contours: OpenCvMatVector | null = null;
  let hierarchy: OpenCvMat | null = null;
  const minArea = width * height * 0.08;

  try {
    contours = new cv.MatVector();
    hierarchy = new cv.Mat();
    cv.findContours(binary, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

    let bestQuad: QuadCorners | null = null;
    let bestArea = 0;

    for (let i = 0; i < contours.size(); i++) {
      const cnt = contours.get(i);
      const approx = new cv.Mat();
      try {
        const area = cv.contourArea(cnt);
        if (area < minArea || area <= bestArea) continue;

        const peri = cv.arcLength(cnt, true);
        cv.approxPolyDP(cnt, approx, 0.02 * peri, true);

        const sourcePts =
          approx.rows === 4 ? extractPointsFromMat(approx) : extractPointsFromMat(cnt);
        const ordered = orderPointsAsQuad(sourcePts);
        if (ordered && areValidCorners(ordered, width, height)) {
          bestQuad = ordered;
          bestArea = area;
        }
      } finally {
        approx.delete();
        cnt.delete();
      }
    }

    return bestQuad;
  } finally {
    if (contours) contours.delete();
    if (hierarchy) hierarchy.delete();
  }
}

export function detectDocumentCorners(img: HTMLImageElement): QuadCorners | null {
  const cv = getCv();
  if (!cv) return null;

  const maxDim = 900;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const workCanvas = document.createElement('canvas');
  workCanvas.width = Math.round(img.width * scale);
  workCanvas.height = Math.round(img.height * scale);
  const ctx = workCanvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, workCanvas.width, workCanvas.height);

  let src: OpenCvMat | null = null;
  let gray: OpenCvMat | null = null;
  let blurred: OpenCvMat | null = null;
  let edges: OpenCvMat | null = null;
  let thresh: OpenCvMat | null = null;
  let kernel: OpenCvMat | null = null;

  try {
    src = cv.imread(workCanvas);
    gray = new cv.Mat();
    blurred = new cv.Mat();
    edges = new cv.Mat();
    thresh = new cv.Mat();

    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
    kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));

    // Pass 1: Canny edge detection + dilation
    cv.Canny(blurred, edges, 50, 150);
    cv.dilate(edges, edges, kernel);
    let quad = findBestQuadInBinary(cv, edges, workCanvas.width, workCanvas.height);

    // Pass 2: Otsu threshold + morphological close fallback
    if (!quad) {
      cv.threshold(blurred, thresh, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
      cv.morphologyEx(thresh, thresh, cv.MORPH_CLOSE, kernel);
      quad = findBestQuadInBinary(cv, thresh, workCanvas.width, workCanvas.height);
    }

    if (!quad) return null;

    const invScale = 1 / scale;
    const scaled: QuadCorners = {
      tl: { x: quad.tl.x * invScale, y: quad.tl.y * invScale },
      tr: { x: quad.tr.x * invScale, y: quad.tr.y * invScale },
      br: { x: quad.br.x * invScale, y: quad.br.y * invScale },
      bl: { x: quad.bl.x * invScale, y: quad.bl.y * invScale }
    };

    return areValidCorners(scaled, img.width, img.height) ? scaled : null;
  } catch (err) {
    console.warn('OpenCV corner detection failed:', err);
    return null;
  } finally {
    if (src) src.delete();
    if (gray) gray.delete();
    if (blurred) blurred.delete();
    if (edges) edges.delete();
    if (thresh) thresh.delete();
    if (kernel) kernel.delete();
  }
}

export function warpFromCorners(
  imgSource: HTMLCanvasElement | HTMLImageElement,
  corners: QuadCorners
): { dataUrl: string; width: number; height: number } {
  const cv = getCv();
  if (!cv) {
    throw new Error('OpenCV engine is not ready');
  }

  const { tl, tr, br, bl } = corners;
  const topW = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const botW = Math.hypot(br.x - bl.x, br.y - bl.y);
  const leftH = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  const rightH = Math.hypot(br.x - tr.x, br.y - tr.y);

  const avgW = Math.max(10, (topW + botW) / 2);
  const avgH = Math.max(10, (leftH + rightH) / 2);

  const targetW = 1200;
  const targetH = Math.max(100, Math.round(targetW * (avgH / avgW)));

  let srcMat: OpenCvMat | null = null;
  let dstMat: OpenCvMat | null = null;
  let srcTri: OpenCvMat | null = null;
  let dstTri: OpenCvMat | null = null;
  let transformMat: OpenCvMat | null = null;

  try {
    srcMat = cv.imread(imgSource);
    dstMat = new cv.Mat();
    srcTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
      tl.x, tl.y,
      tr.x, tr.y,
      br.x, br.y,
      bl.x, bl.y
    ]);
    dstTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
      0, 0,
      targetW, 0,
      targetW, targetH,
      0, targetH
    ]);

    transformMat = cv.getPerspectiveTransform(srcTri, dstTri);
    cv.warpPerspective(
      srcMat,
      dstMat,
      transformMat,
      new cv.Size(targetW, targetH),
      cv.INTER_LINEAR,
      cv.BORDER_REPLICATE
    );

    const outCanvas = document.createElement('canvas');
    outCanvas.width = targetW;
    outCanvas.height = targetH;
    cv.imshow(outCanvas, dstMat);

    return {
      dataUrl: outCanvas.toDataURL('image/jpeg', 0.88),
      width: targetW,
      height: targetH
    };
  } finally {
    if (srcMat) srcMat.delete();
    if (dstMat) dstMat.delete();
    if (srcTri) srcTri.delete();
    if (dstTri) dstTri.delete();
    if (transformMat) transformMat.delete();
  }
}
