import { jsPDF } from 'jspdf';
import type { DocumentGroup } from '@/types/scanner';

// Convert pixels to mm at 150 DPI (1 px = 0.1693 mm)
const PX_TO_MM = 0.1693;

export function buildPdf(group: DocumentGroup): jsPDF {
  const first = group.pages[0];
  const firstW = first.width * PX_TO_MM;
  const firstH = first.height * PX_TO_MM;

  const pdf = new jsPDF({
    orientation: firstW > firstH ? 'l' : 'p',
    unit: 'mm',
    format: [firstW, firstH]
  });

  group.pages.forEach((page, idx) => {
    const wMm = page.width * PX_TO_MM;
    const hMm = page.height * PX_TO_MM;
    if (idx > 0) {
      pdf.addPage([wMm, hMm], wMm > hMm ? 'l' : 'p');
    }
    pdf.addImage(page.dataUrl, 'JPEG', 0, 0, wMm, hMm);
  });

  return pdf;
}

export function sanitizePdfFilename(title: string, fallbackIndex: number): string {
  const cleaned = title.trim().replace(/[^a-zA-Z0-9._-]+/g, '_');
  const base = cleaned || `document_${fallbackIndex + 1}`;
  return `${base}_scanned.pdf`;
}

export function downloadGroupPdf(group: DocumentGroup, index: number): void {
  if (group.pages.length === 0) return;
  const pdf = buildPdf(group);
  pdf.save(sanitizePdfFilename(group.title, index));
}

export async function exportAllPdfs(groups: DocumentGroup[]): Promise<void> {
  for (let i = 0; i < groups.length; i++) {
    downloadGroupPdf(groups[i], i);
    if (i < groups.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}
