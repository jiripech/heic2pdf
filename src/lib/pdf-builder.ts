import { jsPDF } from 'jspdf';
import { rotateDataUrl90CW } from '@/lib/image-decode';
import type { DocumentGroup } from '@/types/scanner';

// Convert pixels to mm at 150 DPI (1 px = 0.1693 mm)
const PX_TO_MM = 0.1693;

interface PortraitPageSpec {
  pageWidthMm: number;
  pageHeightMm: number;
  imageDataUrl: string;
  imageWidthMm: number;
  imageHeightMm: number;
}

async function toPortraitPageSpec(
  page: DocumentGroup['pages'][number]
): Promise<PortraitPageSpec> {
  const isLandscape = page.width > page.height;
  if (!isLandscape) {
    const widthMm = page.width * PX_TO_MM;
    const heightMm = page.height * PX_TO_MM;
    return {
      pageWidthMm: widthMm,
      pageHeightMm: heightMm,
      imageDataUrl: page.dataUrl,
      imageWidthMm: widthMm,
      imageHeightMm: heightMm
    };
  }

  const rotated = await rotateDataUrl90CW(page.dataUrl);
  return {
    pageWidthMm: rotated.width * PX_TO_MM,
    pageHeightMm: rotated.height * PX_TO_MM,
    imageDataUrl: rotated.dataUrl,
    imageWidthMm: rotated.width * PX_TO_MM,
    imageHeightMm: rotated.height * PX_TO_MM
  };
}

export async function buildPdf(group: DocumentGroup): Promise<jsPDF> {
  const firstSpec = await toPortraitPageSpec(group.pages[0]);

  const pdf = new jsPDF({
    orientation: 'p',
    unit: 'mm',
    format: [firstSpec.pageWidthMm, firstSpec.pageHeightMm]
  });

  for (let idx = 0; idx < group.pages.length; idx++) {
    const spec = await toPortraitPageSpec(group.pages[idx]);
    if (idx > 0) {
      pdf.addPage([spec.pageWidthMm, spec.pageHeightMm], 'p');
    }
    pdf.addImage(spec.imageDataUrl, 'JPEG', 0, 0, spec.imageWidthMm, spec.imageHeightMm);
  }

  return pdf;
}

export function sanitizePdfFilename(title: string, fallbackIndex: number): string {
  const cleaned = title.trim().replace(/[^a-zA-Z0-9._-]+/g, '_');
  const base = cleaned || `document_${fallbackIndex + 1}`;
  return `${base}_scanned.pdf`;
}

export async function downloadGroupPdf(group: DocumentGroup, index: number): Promise<void> {
  if (group.pages.length === 0) return;
  const pdf = await buildPdf(group);
  pdf.save(sanitizePdfFilename(group.title, index));
}

export async function exportAllPdfs(groups: DocumentGroup[]): Promise<void> {
  for (let i = 0; i < groups.length; i++) {
    await downloadGroupPdf(groups[i], i);
    if (i < groups.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}
