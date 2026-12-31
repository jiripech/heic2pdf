'use client';

import { useEffect, useRef, useState } from 'react';
import { CornerModal } from '@/components/CornerModal';
import { autoGroupPages } from '@/lib/grouping';
import {
  computeVisualSignature,
  decodeImageFile,
  loadImageFromDataUrl,
  rotateDataUrl90CW
} from '@/lib/image-decode';
import { detectDocumentCorners, loadOpenCvScript, warpFromCorners } from '@/lib/opencv-scanner';
import { downloadGroupPdf, exportAllPdfs } from '@/lib/pdf-builder';
import type { DocumentGroup, QuadCorners, ScannedPage } from '@/types/scanner';

function createPageId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `pg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function DocScannerApp() {
  const [cvReady, setCvReady] = useState(false);
  const [status, setStatus] = useState('Loading OpenCV engine...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [groups, setGroups] = useState<DocumentGroup[]>([]);
  const [editingTarget, setEditingTarget] = useState<{ gIdx: number; pIdx: number } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('Service worker registration failed:', err);
      });
    }

    const cancel = loadOpenCvScript(
      () => {
        setCvReady(true);
        setStatus('Ready. Upload your HEIC or image documents.');
      },
      (msg: string) => setStatus(msg)
    );

    return cancel;
  }, []);

  const processFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    if (!cvReady) {
      setErrorMsg('Please wait a moment for OpenCV to finish loading.');
      return;
    }

    setErrorMsg(null);
    setProcessing(true);
    const files = Array.from(fileList);
    const processedPages: ScannedPage[] = [];
    const failures: string[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setStatus(`Processing ${i + 1} of ${files.length}: ${file.name}...`);

      try {
        const { img, captureTimeMs } = await decodeImageFile(file);

        const rawCanvas = document.createElement('canvas');
        rawCanvas.width = img.width;
        rawCanvas.height = img.height;
        const rawCtx = rawCanvas.getContext('2d');
        if (!rawCtx) {
          throw new Error('2D canvas context unavailable');
        }
        rawCtx.drawImage(img, 0, 0);
        const rawDataUrl = rawCanvas.toDataURL('image/jpeg', 0.92);

        const detectedCorners = detectDocumentCorners(img);
        let dataUrl: string;
        let width: number;
        let height: number;
        let autoCropped = false;
        let signature: number[] = [];

        if (detectedCorners) {
          const warped = warpFromCorners(rawCanvas, detectedCorners);
          dataUrl = warped.dataUrl;
          width = warped.width;
          height = warped.height;
          autoCropped = true;
          const warpedImg = await loadImageFromDataUrl(dataUrl);
          signature = computeVisualSignature(warpedImg);
        } else {
          const maxDim = 1600;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const fallbackCanvas = document.createElement('canvas');
          fallbackCanvas.width = Math.round(img.width * scale);
          fallbackCanvas.height = Math.round(img.height * scale);
          fallbackCanvas
            .getContext('2d')
            ?.drawImage(img, 0, 0, fallbackCanvas.width, fallbackCanvas.height);
          dataUrl = fallbackCanvas.toDataURL('image/jpeg', 0.88);
          width = fallbackCanvas.width;
          height = fallbackCanvas.height;
          signature = computeVisualSignature(fallbackCanvas);
        }

        processedPages.push({
          id: createPageId(),
          name: file.name.replace(/\.(heic|heif|jpg|jpeg|png|webp)$/i, ''),
          dataUrl,
          rawDataUrl,
          rawWidth: img.width,
          rawHeight: img.height,
          width,
          height,
          corners: detectedCorners,
          autoCropped,
          captureTimeMs,
          signature
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        failures.push(`${file.name}: ${message}`);
      }
    }

    if (failures.length > 0) {
      setErrorMsg(`Failed to process ${failures.length} file(s): ${failures.join(' | ')}`);
    }

    if (processedPages.length > 0) {
      const groupedBatch = autoGroupPages(processedPages);
      setGroups((prev) => [...prev, ...groupedBatch]);
      const multiCount = groupedBatch.filter((g: DocumentGroup) => g.pages.length > 1).length;
      setStatus(
        multiCount > 0
          ? `Processed ${processedPages.length} page(s) into ${groupedBatch.length} document(s) (auto-grouped ${multiCount} multi-page doc).`
          : 'Processing complete! Merge multi-page documents or adjust corners below.'
      );
    } else {
      setStatus('No files were processed.');
    }

    setProcessing(false);
  };

  const handleAutoGroupAll = () => {
    const allPages = groups.flatMap((g) => g.pages);
    const regrouped = autoGroupPages(allPages);
    setGroups(regrouped);
    setStatus(`Auto-grouped ${allPages.length} page(s) into ${regrouped.length} document(s).`);
  };

  const handleMergeWithPrevious = (gIdx: number) => {
    if (gIdx <= 0) return;
    setGroups((prev) => {
      const next = prev.map((g) => ({ ...g, pages: [...g.pages] }));
      next[gIdx - 1].pages.push(...next[gIdx].pages);
      next[gIdx - 1].groupReason = 'Manually merged';
      next.splice(gIdx, 1);
      return next;
    });
  };

  const handleSplitPage = (gIdx: number, pIdx: number) => {
    setGroups((prev) => {
      const target = prev[gIdx];
      if (!target || target.pages.length <= 1) return prev;
      const next = prev.map((g) => ({ ...g, pages: [...g.pages] }));
      const [page] = next[gIdx].pages.splice(pIdx, 1);
      next.splice(gIdx + 1, 0, {
        id: createPageId(),
        title: page.name,
        groupReason: null,
        pages: [page]
      });
      return next;
    });
  };

  const handleSwapPages = (gIdx: number, fromIdx: number, toIdx: number) => {
    setGroups((prev) => {
      const target = prev[gIdx];
      if (!target || toIdx < 0 || toIdx >= target.pages.length) return prev;
      const next = prev.map((g) => ({ ...g, pages: [...g.pages] }));
      const pages = next[gIdx].pages;
      [pages[fromIdx], pages[toIdx]] = [pages[toIdx], pages[fromIdx]];
      return next;
    });
  };

  const handleRemovePage = (gIdx: number, pIdx: number) => {
    setGroups((prev) => {
      const next = prev.map((g) => ({ ...g, pages: [...g.pages] }));
      next[gIdx].pages.splice(pIdx, 1);
      return next.filter((g) => g.pages.length > 0);
    });
  };

  const handleTitleChange = (gIdx: number, title: string) => {
    setGroups((prev) => prev.map((g, idx) => (idx === gIdx ? { ...g, title } : g)));
  };

  const handleDownloadGroupPdf = async (group: DocumentGroup, gIdx: number) => {
    try {
      await downloadGroupPdf(group, gIdx);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setErrorMsg(`Failed to export PDF: ${message}`);
      setStatus('PDF export failed. Please try again.');
    }
  };

  const handleExportAllPdfs = async () => {
    if (groups.length === 0) return;
    try {
      await exportAllPdfs(groups);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setErrorMsg(`Failed to export all PDFs: ${message}`);
      setStatus('Bulk PDF export failed. Please try again.');
    }
  };

  const handleRotatePage = async (gIdx: number, pIdx: number) => {
    const page = groups[gIdx]?.pages[pIdx];
    if (!page) return;

    const rotatedCropped = await rotateDataUrl90CW(page.dataUrl);
    const rotatedRaw = await rotateDataUrl90CW(page.rawDataUrl || page.dataUrl);
    const rotatedImg = await loadImageFromDataUrl(rotatedCropped.dataUrl);
    const signature = computeVisualSignature(rotatedImg);

    let nextCorners = page.corners;
    if (page.corners && page.rawHeight) {
      const height = page.rawHeight;
      const xform = (pt: { x: number; y: number }) => ({ x: height - pt.y, y: pt.x });
      nextCorners = {
        tl: xform(page.corners.bl),
        tr: xform(page.corners.tl),
        br: xform(page.corners.tr),
        bl: xform(page.corners.br)
      };
    }

    setGroups((prev) =>
      prev.map((g, gi) =>
        gi !== gIdx
          ? g
          : {
              ...g,
              pages: g.pages.map((p, pi) =>
                pi !== pIdx
                  ? p
                  : {
                      ...p,
                      dataUrl: rotatedCropped.dataUrl,
                      width: rotatedCropped.width,
                      height: rotatedCropped.height,
                      rawDataUrl: rotatedRaw.dataUrl,
                      rawWidth: rotatedRaw.width,
                      rawHeight: rotatedRaw.height,
                      corners: nextCorners,
                      signature
                    }
              )
            }
      )
    );
  };

  const handleApplyManualCorners = async (corners: QuadCorners) => {
    if (!editingTarget) return;
    const { gIdx, pIdx } = editingTarget;
    const page = groups[gIdx]?.pages[pIdx];
    if (!page) return;

    const rawImg = await loadImageFromDataUrl(page.rawDataUrl || page.dataUrl);
    const warped = warpFromCorners(rawImg, corners);
    const warpedImg = await loadImageFromDataUrl(warped.dataUrl);
    const signature = computeVisualSignature(warpedImg);

    setGroups((prev) =>
      prev.map((g, gi) =>
        gi !== gIdx
          ? g
          : {
              ...g,
              pages: g.pages.map((p, pi) =>
                pi !== pIdx
                  ? p
                  : {
                      ...p,
                      dataUrl: warped.dataUrl,
                      width: warped.width,
                      height: warped.height,
                      corners,
                      autoCropped: true,
                      signature
                    }
              )
            }
      )
    );
    setEditingTarget(null);
  };

  const totalPages = groups.reduce((acc, g) => acc + g.pages.length, 0);
  const editingPage =
    editingTarget !== null ? (groups[editingTarget.gIdx]?.pages[editingTarget.pIdx] ?? null) : null;

  return (
    <div className="container">
      <header className="app-header">
        <h1>HEIC Document Cropper &amp; PDF Builder</h1>
        <div id="status" className="status-banner" role="status">
          {status}
        </div>
        {errorMsg && (
          <div className="error-banner" role="alert">
            <span>{errorMsg}</span>
            <button type="button" className="secondary small-btn" onClick={() => setErrorMsg(null)}>
              Dismiss
            </button>
          </div>
        )}
      </header>

      <div
        id="dropzone"
        className={`dropzone${isDragOver ? ' dragover' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          void processFiles(e.dataTransfer.files);
        }}
      >
        <p>
          <strong>Tap to select or drop multiple .HEIC / .JPG / .PNG files</strong>
        </p>
        <p className="subtext">
          Automatically crops corners, groups multi-page documents, and builds PDFs offline
        </p>
        <input
          ref={fileInputRef}
          id="fileInput"
          type="file"
          multiple
          accept=".heic,.HEIC,.heif,.HEIF,image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            void processFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      <div className="toolbar">
        <button
          id="exportAllBtn"
          type="button"
          disabled={groups.length === 0 || processing}
          onClick={() => void handleExportAllPdfs()}
        >
          Download All PDFs
        </button>
        <button
          id="autoGroupBtn"
          type="button"
          className="secondary"
          disabled={totalPages < 2 || processing}
          onClick={handleAutoGroupAll}
        >
          Auto-Group Pages
        </button>
        <button
          id="clearAllBtn"
          type="button"
          className="secondary"
          disabled={groups.length === 0 || processing}
          onClick={() => {
            setGroups([]);
            setErrorMsg(null);
            setStatus('Cleared. Ready for new documents.');
          }}
        >
          Clear All
        </button>
      </div>

      <div id="groupsContainer">
        {groups.map((group, gIdx) => (
          <div key={group.id} className="doc-group">
            <div className="doc-header">
              <div className="doc-title-wrap">
                <strong>
                  Document #{gIdx + 1} ({group.pages.length}{' '}
                  {group.pages.length === 1 ? 'page' : 'pages'})
                </strong>
                <input
                  className="doc-title-input"
                  type="text"
                  aria-label={`Document ${gIdx + 1} filename`}
                  value={group.title}
                  onChange={(e) => handleTitleChange(gIdx, e.target.value)}
                />
                {group.groupReason && <span className="group-reason">{group.groupReason}</span>}
              </div>
              <div className="btn-group">
                {gIdx > 0 && (
                  <button
                    className="secondary"
                    type="button"
                    data-action="merge-prev"
                    onClick={() => handleMergeWithPrevious(gIdx)}
                  >
                    &uarr; Merge into Document #{gIdx}
                  </button>
                )}
                <button
                  type="button"
                  data-action="download-pdf"
                  onClick={() => void handleDownloadGroupPdf(group, gIdx)}
                >
                  Download PDF
                </button>
              </div>
            </div>

            <div className="pages-row">
              {group.pages.map((page, pIdx) => (
                <div key={page.id} className="page-card">
                  <img src={page.dataUrl} alt={`Page ${pIdx + 1}`} />
                  <div className={`page-badge ${page.autoCropped ? 'badge-ok' : 'badge-warn'}`}>
                    {page.autoCropped ? 'Cropped' : 'No corners found'}
                  </div>
                  <div className="page-label">
                    Page {pIdx + 1}: {page.name}
                  </div>
                  <div className="page-actions">
                    <button
                      className="secondary small-btn"
                      type="button"
                      data-action="adjust-corners"
                      onClick={() => setEditingTarget({ gIdx, pIdx })}
                    >
                      Adjust Corners
                    </button>
                    <button
                      className="secondary small-btn"
                      type="button"
                      data-action="rotate-page"
                      title="Rotate 90° clockwise"
                      onClick={() => void handleRotatePage(gIdx, pIdx)}
                    >
                      Rotate 90&deg;
                    </button>
                    {pIdx > 0 && (
                      <button
                        className="secondary small-btn"
                        type="button"
                        data-action="move-left"
                        onClick={() => handleSwapPages(gIdx, pIdx, pIdx - 1)}
                      >
                        &larr; Move Left
                      </button>
                    )}
                    {pIdx < group.pages.length - 1 && (
                      <button
                        className="secondary small-btn"
                        type="button"
                        data-action="move-right"
                        onClick={() => handleSwapPages(gIdx, pIdx, pIdx + 1)}
                      >
                        Move Right &rarr;
                      </button>
                    )}
                    {group.pages.length > 1 && (
                      <button
                        className="secondary small-btn"
                        type="button"
                        data-action="split-page"
                        onClick={() => handleSplitPage(gIdx, pIdx)}
                      >
                        Split Out
                      </button>
                    )}
                    <button
                      className="danger small-btn"
                      type="button"
                      data-action="remove-page"
                      onClick={() => handleRemovePage(gIdx, pIdx)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <CornerModal
        page={editingPage}
        onClose={() => setEditingTarget(null)}
        onApply={(corners) => void handleApplyManualCorners(corners)}
      />
    </div>
  );
}
