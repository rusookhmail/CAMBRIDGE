import fs from 'node:fs/promises';
import path from 'node:path';
import type * as PdfJsTypes from 'pdfjs-dist/legacy/build/pdf.mjs';
import { UPLOAD_ROOT } from './db.ts';

let pdfjsPromise: Promise<typeof PdfJsTypes> | null = null;
async function getPdfJs(): Promise<typeof PdfJsTypes> {
  if (!pdfjsPromise) {
    const modPath = 'pdfjs-dist/legacy/build/pdf.min.mjs';
    pdfjsPromise = (import(modPath) as Promise<typeof PdfJsTypes>).then((lib) => {
      try {
        lib.GlobalWorkerOptions.workerSrc = import.meta.resolve(
          'pdfjs-dist/legacy/build/pdf.worker.min.mjs'
        );
      } catch {
        lib.GlobalWorkerOptions.workerSrc = 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
      }
      return lib;
    });
  }
  return pdfjsPromise;
}

export interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
}

export interface ExtractedPdfResult {
  pageCount: number;
  pages: ExtractedPdfPage[];
  fullText: string;
}

async function openPdfDocument(data: Uint8Array) {
  const pdfjsLib = await getPdfJs();
  return pdfjsLib.getDocument({
    data,
    useWorkerFetch: false,
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });
}

async function readPageText(pdfDoc: PdfJsTypes.PDFDocumentProxy, pageNumber: number): Promise<ExtractedPdfPage> {
  const page = await pdfDoc.getPage(pageNumber);
  try {
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean);
    const text = strings.join(' ').replace(/\s+/g, ' ').trim();
    return { pageNumber, text };
  } finally {
    page.cleanup();
  }
}

export async function extractPdfPages(filePath: string): Promise<ExtractedPdfResult> {
  const safePath = resolveSafeUploadPath(filePath);
  const buffer = await fs.readFile(safePath);
  const data = new Uint8Array(buffer);

  const loadingTask = await openPdfDocument(data);
  const pdfDoc = await loadingTask.promise;
  try {
    const pageCount = pdfDoc.numPages;
    const pages: ExtractedPdfPage[] = [];

    for (let i = 1; i <= pageCount; i++) {
      pages.push(await readPageText(pdfDoc, i));
    }

    const fullText = pages.map((p) => `[Page ${p.pageNumber}]\n${p.text}`).join('\n\n');
    return { pageCount, pages, fullText };
  } finally {
    await pdfDoc.cleanup().catch(() => undefined);
    await loadingTask.destroy().catch(() => undefined);
  }
}

/**
 * Extracts up to `immediateLimit` pages immediately so large textbooks upload
 * in under a second, while allowing the caller to index remaining pages asynchronously.
 */
export async function extractPdfInitialPages(
  filePath: string,
  immediateLimit = 25
): Promise<{ pageCount: number; pages: ExtractedPdfPage[]; hasRemaining: boolean }> {
  const safePath = resolveSafeUploadPath(filePath);
  const buffer = await fs.readFile(safePath);
  const data = new Uint8Array(buffer);

  const loadingTask = await openPdfDocument(data);
  const pdfDoc = await loadingTask.promise;
  try {
    const pageCount = pdfDoc.numPages;
    const endPage = Math.min(pageCount, immediateLimit);
    const pages: ExtractedPdfPage[] = [];

    for (let i = 1; i <= endPage; i++) {
      pages.push(await readPageText(pdfDoc, i));
    }

    return {
      pageCount,
      pages,
      hasRemaining: pageCount > endPage,
    };
  } finally {
    await pdfDoc.cleanup().catch(() => undefined);
    await loadingTask.destroy().catch(() => undefined);
  }
}

/**
 * Extracts remaining PDF pages in batches and invokes `onBatch` so callers
 * can write each batch inside a single SQLite transaction without blocking HTTP requests.
 */
export async function extractPdfPageRangeBatched(
  filePath: string,
  startPage: number,
  batchSize = 40,
  onBatch: (pages: ExtractedPdfPage[]) => boolean | Promise<boolean>,
  maxPage = Number.POSITIVE_INFINITY
): Promise<void> {
  const safePath = resolveSafeUploadPath(filePath);
  const buffer = await fs.readFile(safePath);
  const data = new Uint8Array(buffer);

  const loadingTask = await openPdfDocument(data);
  const pdfDoc = await loadingTask.promise;
  try {
    const pageCount = Math.min(pdfDoc.numPages, maxPage);
    let batch: ExtractedPdfPage[] = [];
    for (let i = startPage; i <= pageCount; i++) {
      batch.push(await readPageText(pdfDoc, i));
      if (batch.length >= batchSize || i === pageCount) {
        const shouldContinue = await onBatch(batch);
        batch = [];
        await pdfDoc.cleanup().catch(() => undefined);
        if (!shouldContinue) break;
        // Yield back to the event loop between batches so API traffic stays responsive
        await new Promise((r) => setTimeout(r, 25));
      }
    }
  } finally {
    await pdfDoc.cleanup().catch(() => undefined);
    await loadingTask.destroy().catch(() => undefined);
  }
}

export function resolveSafeUploadPath(storedPath: string): string {
  const trimmed = (storedPath || '').trim();
  if (!trimmed) {
    throw new Error('Access denied: invalid file path');
  }

  const resolved = path.resolve(trimmed);
  if (resolved.startsWith(UPLOAD_ROOT + path.sep)) {
    return resolved;
  }

  // Fallback for backups restored to a different DATA_DIR (e.g. local ./data -> /var/data)
  const normalized = trimmed.replace(/\\/g, '/');
  const uploadsMarker = '/uploads/';
  const idx = normalized.lastIndexOf(uploadsMarker);
  const rel = idx >= 0 ? normalized.slice(idx + uploadsMarker.length) : path.posix.basename(normalized);
  if (!rel || rel.split('/').some((seg) => !seg || seg === '.' || seg === '..')) {
    throw new Error('Access denied: invalid file path');
  }

  const candidate = path.resolve(UPLOAD_ROOT, rel);
  if (!candidate.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error('Access denied: invalid file path');
  }
  return candidate;
}

export interface ParsedCambridgePaperInfo {
  year?: string;
  session?: string;
  category?: 'question_paper' | 'mark_scheme' | 'examiner_report';
  paperNumber?: string;
  variant?: string;
}

/**
 * Parses standard Cambridge International filename conventions such as:
 * 9708_s24_qp_22.pdf -> year: 2024, session: May/June, category: question_paper, paper: Paper 2, variant: 22
 * 9488_w23_ms_12.pdf -> year: 2023, session: Oct/Nov, category: mark_scheme, paper: Paper 1, variant: 12
 * 9694_m25_er.pdf -> year: 2025, session: Feb/March, category: examiner_report
 */
export function parseCambridgeFilename(filename: string): ParsedCambridgePaperInfo {
  const lower = filename.toLowerCase();
  const info: ParsedCambridgePaperInfo = {};

  const sessionMatch = lower.match(/(?:^|[_\-\s])([smw])(\d{2})(?:[_\-\s\.]|$)/);
  if (sessionMatch) {
    const sCode = sessionMatch[1];
    const yr = sessionMatch[2];
    info.year = `20${yr}`;
    if (sCode === 'm') info.session = 'Feb/March';
    else if (sCode === 's') info.session = 'May/June';
    else if (sCode === 'w') info.session = 'Oct/Nov';
  } else {
    const yearMatch = lower.match(/20(2[1-6])/);
    if (yearMatch) info.year = `20${yearMatch[1]}`;
  }

  if (lower.includes('_qp') || lower.includes('question')) {
    info.category = 'question_paper';
  } else if (lower.includes('_ms') || lower.includes('mark')) {
    info.category = 'mark_scheme';
  } else if (lower.includes('_er') || lower.includes('examiner')) {
    info.category = 'examiner_report';
  }

  const pvMatch = lower.match(/(?:qp|ms|er|gt)[_\-\s](\d)(\d)?/);
  if (pvMatch) {
    info.paperNumber = `Paper ${pvMatch[1]}`;
    if (pvMatch[2]) {
      info.variant = `${pvMatch[1]}${pvMatch[2]}`;
    } else {
      info.variant = pvMatch[1];
    }
  }

  return info;
}

export function buildLinkedPaperKey(params: {
  year?: string | null;
  session?: string | null;
  paper_number?: string | null;
  variant?: string | null;
}): string | null {
  if (!params.year || !params.session || !params.paper_number) return null;
  const variantPart = params.variant ? `_${params.variant.trim()}` : '';
  return `${params.year.trim()}_${params.session.trim()}_${params.paper_number.trim()}${variantPart}`;
}

export function isPaperOneDocument(doc: {
  paper_number?: string | null;
  variant?: string | null;
  title?: string | null;
  filename?: string | null;
}): boolean {
  const paper = (doc.paper_number || '').trim().toLowerCase();
  if (/^paper\s*[2-9]\b/.test(paper) || /^[2-9]$/.test(paper)) {
    return false;
  }
  if (paper === '1' || /^paper\s*1\b/.test(paper) || /\bp1\b/.test(paper)) {
    return true;
  }

  const variant = (doc.variant || '').trim();
  if (/^1\d?$/.test(variant)) {
    return true;
  }

  const combined = `${doc.title || ''} ${doc.filename || ''}`.toLowerCase();
  if (/(?:^|[_\-\s])(?:qp|ms|er|gt)[_\-\s]?1\d?(?:[_\-\s.]|$)/.test(combined)) {
    return true;
  }
  if (/\bpaper[\s_-]*1\b/.test(combined)) {
    return true;
  }
  return false;
}
