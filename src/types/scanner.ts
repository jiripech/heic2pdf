export interface Point {
  x: number;
  y: number;
}

export interface QuadCorners {
  tl: Point;
  tr: Point;
  br: Point;
  bl: Point;
}

export interface ScannedPage {
  id: string;
  name: string;
  dataUrl: string;
  rawDataUrl: string;
  rawWidth: number;
  rawHeight: number;
  width: number;
  height: number;
  corners: QuadCorners | null;
  autoCropped: boolean;
  captureTimeMs: number | null;
  signature: number[];
}

export interface DocumentGroup {
  id: string;
  title: string;
  groupReason: string | null;
  pages: ScannedPage[];
}
