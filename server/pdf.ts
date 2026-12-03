import fs from 'node:fs/promises';
import path from 'node:path';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { UPLOAD_ROOT } from './db.ts';

export interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
}

export interface ExtractedPdfResult {
  pageCount: number;
  pages: ExtractedPdfPage[];
  fullText: string;
}

export async function extractPdfPages(filePath: string): Promise<ExtractedPdfResult> {
  const safePath = resolveSafeUploadPath(filePath);
  const buffer = await fs.readFile(safePath);
  const data = new Uint8Array(buffer);

  const loadingTask = pdfjsLib.getDocument({
    data,
    useWorkerFetch: false,
    useSystemFonts: true,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages;
  const pages: ExtractedPdfPage[] = [];

  for (let i = 1; i <= pageCount; i++) {
    const page = await pdfDoc.getPage(i);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean);
    const pageText = strings.join(' ').replace(/\s+/g, ' ').trim();
    pages.push({ pageNumber: i, text: pageText });
  }

  const fullText = pages
    .map((p) => `[Page ${p.pageNumber}]\n${p.text}`)
    .join('\n\n');

  return { pageCount, pages, fullText };
}

export function resolveSafeUploadPath(storedPath: string): string {
  const resolved = path.resolve(storedPath);
  if (!resolved.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error('Access denied: invalid file path');
  }
  return resolved;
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
