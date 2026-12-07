import type { DocumentGroup, ScannedPage } from '@/types/scanner';

export interface ParsedFilename {
  stem: string;
  pageNumber: number | null;
  isGenericCamera: boolean;
}

const GENERIC_CAMERA_RE = /^(img|pxl|dsc|dji|mvimg|photo|image|pic|screenshot)[_-]?(\d+)$/i;
const EXPLICIT_PAGE_RE =
  /^(.+?)[ _.\-]*(?:page|pg|strana|str|p)[ _.\-]*0*(\d+)$|^(.+?)\s*\((\d+)\)$|^(.+?)[_-]0*(\d{1,3})$/i;

export function parsePageFilename(name: string): ParsedFilename {
  const trimmed = name.trim();
  const camMatch = trimmed.match(GENERIC_CAMERA_RE);
  if (camMatch) {
    return {
      stem: camMatch[1].toLowerCase(),
      pageNumber: Number.parseInt(camMatch[2], 10),
      isGenericCamera: true
    };
  }

  const pageMatch = trimmed.match(EXPLICIT_PAGE_RE);
  if (pageMatch) {
    const stem = (pageMatch[1] || pageMatch[3] || pageMatch[5] || trimmed).trim().toLowerCase();
    const numStr = pageMatch[2] || pageMatch[4] || pageMatch[6];
    const pageNumber = numStr ? Number.parseInt(numStr, 10) : null;
    if (stem.length >= 2 && pageNumber !== null && Number.isFinite(pageNumber)) {
      return { stem, pageNumber, isGenericCamera: false };
    }
  }

  return {
    stem: trimmed.toLowerCase(),
    pageNumber: null,
    isGenericCamera: false
  };
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

function aspectRatioCompatible(a: ScannedPage, b: ScannedPage): boolean {
  const rA = a.width / Math.max(1, a.height);
  const rB = b.width / Math.max(1, b.height);
  const diff = Math.abs(rA - rB) / Math.max(rA, rB);
  return diff <= 0.18;
}

function evaluatePairAffinity(
  prev: ScannedPage,
  next: ScannedPage
): { match: boolean; reason: string | null } {
  const parsedPrev = parsePageFilename(prev.name);
  const parsedNext = parsePageFilename(next.name);

  // Strongest signal: explicit non-generic filename sequence (e.g. invoice_p1 + invoice_p2)
  if (
    !parsedPrev.isGenericCamera &&
    !parsedNext.isGenericCamera &&
    parsedPrev.stem === parsedNext.stem &&
    parsedPrev.pageNumber !== null &&
    parsedNext.pageNumber !== null
  ) {
    return { match: true, reason: 'Matched filename sequence' };
  }

  // Must share compatible aspect ratio for visual/timing heuristics (keeps A4 separate from receipts)
  if (!aspectRatioCompatible(prev, next)) {
    return { match: false, reason: null };
  }

  let score = 0;
  const reasons: string[] = [];

  if (prev.captureTimeMs !== null && next.captureTimeMs !== null) {
    const dtSeconds = Math.abs(next.captureTimeMs - prev.captureTimeMs) / 1000;
    if (dtSeconds <= 45) {
      score += 2;
      reasons.push('capture timing');
    } else if (dtSeconds <= 120) {
      score += 1;
      reasons.push('capture timing');
    } else if (dtSeconds > 300) {
      score -= 2;
    }
  }

  const visualSim = cosineSimilarity(prev.signature, next.signature);
  if (visualSim >= 0.96) {
    score += 2;
    reasons.push('paper & layout similarity');
  } else if (visualSim >= 0.91) {
    score += 1;
    reasons.push('paper similarity');
  } else if (visualSim > 0 && visualSim < 0.84) {
    score -= 2;
  }

  if (
    parsedPrev.isGenericCamera &&
    parsedNext.isGenericCamera &&
    parsedPrev.stem === parsedNext.stem &&
    parsedPrev.pageNumber !== null &&
    parsedNext.pageNumber !== null &&
    Math.abs(parsedNext.pageNumber - parsedPrev.pageNumber) === 1
  ) {
    score += 1;
  }

  if (score >= 3) {
    const label = reasons.length > 0 ? `Grouped: ${reasons.join(' + ')}` : 'Auto-grouped';
    return { match: true, reason: label };
  }

  return { match: false, reason: null };
}

function makeGroupId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `grp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function defaultTitleForPages(pages: ScannedPage[]): string {
  const first = pages[0];
  if (!first) return 'document';
  const parsed = parsePageFilename(first.name);
  if (!parsed.isGenericCamera && parsed.pageNumber !== null && pages.length > 1) {
    const stripped = first.name
      .replace(/[ _.\-]*(?:page|pg|strana|str|p)[ _.\-]*0*\d+$/i, '')
      .replace(/\s*\(\d+\)$/, '')
      .replace(/[_-]0*\d{1,3}$/, '')
      .trim();
    if (stripped.length >= 2) return stripped;
  }
  return first.name;
}

/**
 * Groups pages that likely belong to the same multi-page document while keeping
 * unrelated pages (or different paper formats like thermal receipts vs A4) separate.
 */
export function autoGroupPages(pages: ScannedPage[]): DocumentGroup[] {
  if (pages.length === 0) return [];

  const groups: DocumentGroup[] = [];

  for (const page of pages) {
    let matchedGroup: DocumentGroup | null = null;
    let matchedReason: string | null = null;

    // First pass: check explicit non-generic filename match against any group
    const parsedPage = parsePageFilename(page.name);
    if (!parsedPage.isGenericCamera && parsedPage.pageNumber !== null) {
      for (const group of groups) {
        const anchor = group.pages[group.pages.length - 1];
        const parsedAnchor = parsePageFilename(anchor.name);
        if (
          !parsedAnchor.isGenericCamera &&
          parsedAnchor.stem === parsedPage.stem &&
          parsedAnchor.pageNumber !== null
        ) {
          matchedGroup = group;
          matchedReason = 'Grouped: filename sequence';
          break;
        }
      }
    }

    // Second pass: compare against the most recent group using timing + aspect ratio + visual signature
    if (!matchedGroup && groups.length > 0) {
      const lastGroup = groups[groups.length - 1];
      const lastPage = lastGroup.pages[lastGroup.pages.length - 1];
      const affinity = evaluatePairAffinity(lastPage, page);
      if (affinity.match) {
        matchedGroup = lastGroup;
        matchedReason = affinity.reason;
      }
    }

    if (matchedGroup) {
      matchedGroup.pages.push(page);
      matchedGroup.groupReason = matchedReason;
      matchedGroup.title = defaultTitleForPages(matchedGroup.pages);
    } else {
      groups.push({
        id: makeGroupId(),
        title: page.name,
        groupReason: null,
        pages: [page]
      });
    }
  }

  // Sort pages by explicit page number inside filename-matched groups
  for (const group of groups) {
    if (group.pages.length > 1) {
      const parsed = group.pages.map((p) => parsePageFilename(p.name));
      const allNumberedSameStem =
        parsed.every((p) => !p.isGenericCamera && p.pageNumber !== null) &&
        new Set(parsed.map((p) => p.stem)).size === 1;
      if (allNumberedSameStem) {
        group.pages.sort((a, b) => {
          const na = parsePageFilename(a.name).pageNumber ?? 0;
          const nb = parsePageFilename(b.name).pageNumber ?? 0;
          return na - nb;
        });
      }
    }
  }

  return groups;
}
