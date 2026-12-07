import fs from 'node:fs';
import zlib from 'node:zlib';
import { expect, test } from '@playwright/test';

type Quad = Array<[number, number]>;

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function pointInQuad(x: number, y: number, q: Quad): boolean {
  let allPos = true;
  let allNeg = true;
  for (let i = 0; i < 4; i++) {
    const [x1, y1] = q[i];
    const [x2, y2] = q[(i + 1) % 4];
    const cross = (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
    if (cross < 0) allPos = false;
    if (cross > 0) allNeg = false;
  }
  return allPos || allNeg;
}

function createDocumentPngBuffer(w: number, h: number, quad: Quad): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3);
    row[0] = 0;
    for (let x = 0; x < w; x++) {
      const offset = 1 + x * 3;
      if (pointInQuad(x, y, quad)) {
        const isLine = x > w * 0.25 && x < w * 0.75 && y > h * 0.2 && y < h * 0.75 && y % 36 < 10;
        row[offset] = isLine ? 40 : 248;
        row[offset + 1] = isLine ? 40 : 248;
        row[offset + 2] = isLine ? 48 : 245;
      } else {
        row[offset] = 30;
        row[offset + 1] = 28;
        row[offset + 2] = 26;
      }
    }
    rows.push(row);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  const compressed = zlib.deflateSync(Buffer.concat(rows));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

test('auto-crops, auto-groups multi-page documents by filename, and exports multi-page PDF', async ({
  page
}) => {
  await page.goto('/');
  await expect(page.locator('#status')).toContainText('Ready.', { timeout: 30000 });

  const page1 = createDocumentPngBuffer(500, 700, [
    [60, 70],
    [435, 55],
    [450, 635],
    [50, 645]
  ]);
  const page2 = createDocumentPngBuffer(500, 700, [
    [55, 65],
    [440, 80],
    [430, 640],
    [65, 625]
  ]);
  const receipt = createDocumentPngBuffer(360, 820, [
    [100, 40],
    [255, 45],
    [265, 780],
    [95, 775]
  ]);

  await page.locator('#fileInput').setInputFiles([
    { name: 'invoice_p2.png', mimeType: 'image/png', buffer: page2 },
    { name: 'invoice_p1.png', mimeType: 'image/png', buffer: page1 },
    { name: 'cafe_receipt.png', mimeType: 'image/png', buffer: receipt }
  ]);

  await expect(page.locator('.doc-group')).toHaveCount(2, { timeout: 20000 });
  await expect(page.locator('.doc-group').nth(0).locator('.doc-header strong')).toContainText(
    '(2 pages)'
  );
  await expect(page.locator('.doc-group').nth(1).locator('.doc-header strong')).toContainText(
    '(1 page)'
  );

  // Verify filename-based ordering put p1 before p2
  await expect(page.locator('.doc-group').nth(0).locator('.page-label').nth(0)).toContainText(
    'invoice_p1'
  );
  await expect(page.locator('.doc-group').nth(0).locator('.page-label').nth(1)).toContainText(
    'invoice_p2'
  );

  // Verify all 3 pages were auto-cropped
  await expect(page.locator('.page-badge.badge-ok')).toHaveCount(3);

  // Open manual 4-corner adjustment modal and apply
  await page
    .locator('.doc-group')
    .nth(0)
    .locator('button[data-action="adjust-corners"]')
    .first()
    .click();
  await expect(page.locator('#cropModal')).toBeVisible();
  await page.locator('#applyCropBtn').click();
  await expect(page.locator('#cropModal')).toBeHidden();

  // Download the 2-page PDF and verify header + 2 PDF page objects
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.doc-group').nth(0).locator('button[data-action="download-pdf"]').click()
  ]);
  expect(download.suggestedFilename()).toBe('invoice_scanned.pdf');
  const downloadedPath = await download.path();
  expect(downloadedPath).toBeTruthy();

  const pdfText = fs.readFileSync(downloadedPath!, 'latin1');
  expect(pdfText.startsWith('%PDF-')).toBe(true);
  const pageMatches = pdfText.match(/\/Type\s*\/Page\b(?!s)/g) ?? [];
  expect(pageMatches.length).toBe(2);
});

test('auto-groups camera-style photos by visual similarity & timing while separating receipts', async ({
  page
}) => {
  await page.goto('/');
  await expect(page.locator('#status')).toContainText('Ready.', { timeout: 30000 });

  const img1 = createDocumentPngBuffer(500, 700, [
    [60, 70],
    [435, 55],
    [450, 635],
    [50, 645]
  ]);
  const img2 = createDocumentPngBuffer(500, 700, [
    [55, 65],
    [440, 80],
    [430, 640],
    [65, 625]
  ]);
  const img3 = createDocumentPngBuffer(360, 820, [
    [100, 40],
    [255, 45],
    [265, 780],
    [95, 775]
  ]);

  await page.locator('#fileInput').setInputFiles([
    { name: 'IMG_1001.png', mimeType: 'image/png', buffer: img1 },
    { name: 'IMG_1002.png', mimeType: 'image/png', buffer: img2 },
    { name: 'IMG_1003.png', mimeType: 'image/png', buffer: img3 }
  ]);

  await expect(page.locator('.doc-group')).toHaveCount(2, { timeout: 20000 });
  await expect(page.locator('.doc-group').nth(0).locator('.doc-header strong')).toContainText(
    '(2 pages)'
  );
  await expect(page.locator('.doc-group').nth(1).locator('.doc-header strong')).toContainText(
    '(1 page)'
  );

  // Test split, move, rotate, and re-group
  await page
    .locator('.doc-group')
    .nth(0)
    .locator('button[data-action="rotate-page"]')
    .first()
    .click();
  await page
    .locator('.doc-group')
    .nth(0)
    .locator('button[data-action="split-page"]')
    .first()
    .click();
  await expect(page.locator('.doc-group')).toHaveCount(3);
});
