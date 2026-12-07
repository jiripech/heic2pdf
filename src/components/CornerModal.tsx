'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Point, QuadCorners, ScannedPage } from '@/types/scanner';

interface CornerModalProps {
  page: ScannedPage | null;
  onClose: () => void;
  onApply: (corners: QuadCorners) => void;
}

const HIT_RADIUS_PX = 28;
const CORNER_KEYS: Array<keyof QuadCorners> = ['tl', 'tr', 'br', 'bl'];

export function CornerModal({ page, onClose, onApply }: CornerModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const scaleRef = useRef(1);
  const ptsRef = useRef<QuadCorners | null>(null);
  const activeKeyRef = useRef<keyof QuadCorners | null>(null);
  const [loaded, setLoaded] = useState(false);

  const drawOverlay = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    const pts = ptsRef.current;
    if (!canvas || !img || !pts) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const order = [pts.tl, pts.tr, pts.br, pts.bl];

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(order[0].x, order[0].y);
    for (let i = 1; i < order.length; i++) {
      ctx.lineTo(order[i].x, order[i].y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(37, 99, 235, 0.16)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#2563eb';
    ctx.stroke();

    for (const key of CORNER_KEYS) {
      const pt = pts[key];
      const isSelected = key === activeKeyRef.current;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isSelected ? 12 : 9, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? '#1d4ed8' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#2563eb';
      ctx.stroke();
    }
    ctx.restore();
  }, []);

  const resetToInset = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = canvas.width;
    const h = canvas.height;
    const padX = Math.round(w * 0.08);
    const padY = Math.round(h * 0.06);
    ptsRef.current = {
      tl: { x: padX, y: padY },
      tr: { x: w - padX, y: padY },
      br: { x: w - padX, y: h - padY },
      bl: { x: padX, y: h - padY }
    };
    drawOverlay();
  }, [drawOverlay]);

  useEffect(() => {
    if (!page) {
      imgRef.current = null;
      ptsRef.current = null;
      activeKeyRef.current = null;
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;

      imgRef.current = img;
      const maxW = Math.min(window.innerWidth - 64, 680);
      const maxH = Math.min(window.innerHeight * 0.65, 560);
      const scale = Math.min(maxW / img.width, maxH / img.height, 1);
      scaleRef.current = scale;

      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);

      if (page.corners) {
        ptsRef.current = {
          tl: { x: page.corners.tl.x * scale, y: page.corners.tl.y * scale },
          tr: { x: page.corners.tr.x * scale, y: page.corners.tr.y * scale },
          br: { x: page.corners.br.x * scale, y: page.corners.br.y * scale },
          bl: { x: page.corners.bl.x * scale, y: page.corners.bl.y * scale }
        };
        drawOverlay();
      } else {
        resetToInset();
      }
      setLoaded(true);
    };
    img.src = page.rawDataUrl || page.dataUrl;

    return () => {
      cancelled = true;
      setLoaded(false);
    };
  }, [page, drawOverlay, resetToInset]);

  useEffect(() => {
    if (!page) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [page, onClose]);

  if (!page) return null;

  const getCanvasPos = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pts = ptsRef.current;
    if (!pts) return;
    const pos = getCanvasPos(e);
    let closestKey: keyof QuadCorners | null = null;
    let bestDist = HIT_RADIUS_PX;

    for (const key of CORNER_KEYS) {
      const d = Math.hypot(pos.x - pts[key].x, pos.y - pts[key].y);
      if (d <= bestDist) {
        bestDist = d;
        closestKey = key;
      }
    }

    if (closestKey) {
      activeKeyRef.current = closestKey;
      e.currentTarget.setPointerCapture(e.pointerId);
      drawOverlay();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const activeKey = activeKeyRef.current;
    const pts = ptsRef.current;
    const canvas = canvasRef.current;
    if (!activeKey || !pts || !canvas) return;
    const pos = getCanvasPos(e);
    pts[activeKey] = {
      x: Math.max(0, Math.min(canvas.width, pos.x)),
      y: Math.max(0, Math.min(canvas.height, pos.y))
    };
    drawOverlay();
  };

  const handlePointerUp = () => {
    activeKeyRef.current = null;
    drawOverlay();
  };

  const handleApply = () => {
    const pts = ptsRef.current;
    if (!pts || !loaded) return;
    const invScale = 1 / scaleRef.current;
    onApply({
      tl: { x: pts.tl.x * invScale, y: pts.tl.y * invScale },
      tr: { x: pts.tr.x * invScale, y: pts.tr.y * invScale },
      br: { x: pts.br.x * invScale, y: pts.br.y * invScale },
      bl: { x: pts.bl.x * invScale, y: pts.bl.y * invScale }
    });
  };

  return (
    <div
      id="cropModal"
      className="crop-modal-backdrop open"
      role="dialog"
      aria-modal="true"
      aria-label="Adjust 4 corners"
    >
      <div className="crop-modal">
        <div className="crop-modal-header">
          <strong>Drag the 4 corners to frame the document</strong>
          <button id="resetCornersBtn" className="secondary" type="button" onClick={resetToInset}>
            Reset Inset
          </button>
        </div>
        <div className="crop-stage-wrap">
          <canvas
            id="cornerCanvas"
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
        </div>
        <div className="crop-modal-actions">
          <span className="tip-text">
            Tip: Drag near a corner circle; aspect ratio adjusts automatically.
          </span>
          <div className="btn-group">
            <button id="cancelCropBtn" className="secondary" type="button" onClick={onClose}>
              Cancel
            </button>
            <button id="applyCropBtn" type="button" onClick={handleApply} disabled={!loaded}>
              Apply Crop
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
