import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UPLOAD_ROOT } from './db.ts';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const WORKER_SCRIPT = path.join(CURRENT_DIR, 'pdf-worker.mjs');

export interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
}

export interface ExtractedPdfResult {
  pageCount: number;
  pages: ExtractedPdfPage[];
  fullText: string;
}

async function runPdfWorker(
  safePath: string,
  startPage: number,
  endPage: number
): Promise<{ pageCount: number; pages: ExtractedPdfPage[] }> {
  const outPath = path.join(os.tmpdir(), `cb-pdf-${crypto.randomUUID()}.json`);
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          '--max-old-space-size=220',
          WORKER_SCRIPT,
          safePath,
          String(startPage),
          String(endPage),
          outPath,
        ],
        { stdio: ['ignore', 'ignore', 'pipe'] }
      );

      let stderr = '';
      child.stderr.on('data', (chunk) => {
        stderr += String(chunk);
      });

      const timeout = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        reject(new Error('PDF text extraction timed out.'));
      }, 45000);

      child.on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });

      child.on('close', (code) => {
        clearTimeout(timeout);
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(stderr.trim() || `PDF worker exited with code ${code}`));
        }
      });
    });

    const raw = await fs.readFile(outPath, 'utf-8');
    return JSON.parse(raw) as { pageCount: number; pages: ExtractedPdfPage[] };
  } finally {
    await fs.unlink(outPath).catch(() => undefined);
  }
}

export async function extractPdfPages(filePath: string): Promise<ExtractedPdfResult> {
  const safePath = resolveSafeUploadPath(filePath);
  const { pageCount, pages } = await runPdfWorker(safePath, 1, 500);
  const fullText = pages.map((p) => `[Page ${p.pageNumber}]\n${p.text}`).join('\n\n');
  return { pageCount, pages, fullText };
}

/**
 * Extracts up to `immediateLimit` pages in an isolated worker process so main server memory stays flat.
 */
export async function extractPdfInitialPages(
  filePath: string,
  immediateLimit = 25
): Promise<{ pageCount: number; pages: ExtractedPdfPage[]; hasRemaining: boolean }> {
  const safePath = resolveSafeUploadPath(filePath);
  const { pageCount, pages } = await runPdfWorker(safePath, 1, immediateLimit);
  return {
    pageCount,
    pages,
    hasRemaining: pageCount > immediateLimit,
  };
}

/**
 * Extracts remaining PDF pages in batches inside short-lived worker processes.
 */
export async function extractPdfPageRangeBatched(
  filePath: string,
  startPage: number,
  batchSize = 40,
  onBatch: (pages: ExtractedPdfPage[], totalPageCount: number) => boolean | Promise<boolean>,
  maxPage = Number.POSITIVE_INFINITY
): Promise<void> {
  const safePath = resolveSafeUploadPath(filePath);
  let cursor = startPage;
  while (cursor <= maxPage) {
    const endPage = Math.min(cursor + batchSize - 1, maxPage);
    const { pageCount, pages } = await runPdfWorker(safePath, cursor, endPage);
    const stopAt = Math.min(pageCount, maxPage);
    if (pages.length > 0) {
      const shouldContinue = await onBatch(pages, pageCount);
      if (!shouldContinue) break;
    }
    if (endPage >= stopAt || pages.length === 0) break;
    cursor = endPage + 1;
    await new Promise((r) => setTimeout(r, 80));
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
  category?: 'question_paper' | 'mark_scheme' | 'examiner_report' | 'specimen';
  specimenRole?: 'Specimen Question Paper' | 'Specimen Mark Scheme';
  paperNumber?: string;
  variant?: string;
  signature?: string;
}

/**
 * Extracts exact Cambridge paper signature from a filename/title, e.g.:
 * 9708_s26_qp_12.pdf -> signature: "9708_s26_12" (or "s26_12")
 * 9708_m26_ms_22.pdf -> signature: "9708_m26_22"
 * Does NOT falsely equate distinct papers or variants.
 */
export function parseCambridgeFilename(filename: string): ParsedCambridgePaperInfo {
  const lower = filename.toLowerCase();
  const info: ParsedCambridgePaperInfo = {};

  const codeMatch = lower.match(/\b(9\d{3})[_\-\s]/);
  const subjCode = codeMatch ? codeMatch[1] : '';

  const isSpecimen = /\bspecimen\b|(?:^|[_\-\s])sp\d{0,2}(?:[_\-\s.]|$)/.test(lower);
  const isCompiledRange =
    /\b20\d{2}[\s_-]+(?:20)?\d{2}\b/.test(lower) ||
    /\b(compiled|pack|all[\s_-]*variants|all[\s_-]*years|yearly|merged|combo|topical)\b/.test(lower);

  const sessionMatch = isCompiledRange ? null : lower.match(/(?:^|[_\-\s])([smw])(\d{2})(?:[_\-\s\.]|$)/);
  let sessionToken = '';
  if (sessionMatch) {
    const sCode = sessionMatch[1];
    const yr = sessionMatch[2];
    sessionToken = `${sCode}${yr}`;
    info.year = `20${yr}`;
    if (sCode === 'm') info.session = 'Feb/March';
    else if (sCode === 's') info.session = 'May/June';
    else if (sCode === 'w') info.session = 'Oct/Nov';
  } else if (isCompiledRange) {
    info.year = '2020-2026';
  } else {
    const yearMatch = lower.match(/20(2[0-9])/);
    if (yearMatch) info.year = `20${yearMatch[1]}`;
  }

  const isMs = /(?:^|[_\-\s])ms(?:[_\-\s\.]|$)|mark(?:ing)?\s*scheme/.test(lower);
  const isEr = /(?:^|[_\-\s])er(?:[_\-\s\.]|$)|examiner/.test(lower);
  const isQp = /(?:^|[_\-\s])qp(?:[_\-\s\.]|$)|question/.test(lower);

  if (isSpecimen) {
    info.category = 'specimen';
    info.specimenRole = isMs ? 'Specimen Mark Scheme' : 'Specimen Question Paper';
  } else if (isQp) {
    info.category = 'question_paper';
  } else if (isMs) {
    info.category = 'mark_scheme';
  } else if (isEr) {
    info.category = 'examiner_report';
  }

  const pvMatch = lower.match(/(?:qp|ms|er|gt|sp)[_\-\s](\d)(\d)?/);
  if (pvMatch) {
    info.paperNumber = `Paper ${pvMatch[1] === '0' && pvMatch[2] ? pvMatch[2] : pvMatch[1]}`;
    info.variant = pvMatch[2] ? `${pvMatch[1]}${pvMatch[2]}` : pvMatch[1];
  } else {
    const plainPaper = lower.match(/\b(?:paper|p)[\s_-]*([1-4])\b/);
    if (plainPaper) {
      info.paperNumber = `Paper ${plainPaper[1]}`;
    }
  }

  if (sessionToken && info.variant) {
    info.signature = subjCode ? `${subjCode}_${sessionToken}_${info.variant}` : `${sessionToken}_${info.variant}`;
  } else if (sessionToken && info.category === 'examiner_report') {
    info.signature = subjCode ? `${subjCode}_${sessionToken}_er` : `${sessionToken}_er`;
  }

  return info;
}

export interface PaperSegment {
  ref: string;
  paperVariant: string;
  sessionToken: string;
  year: string;
  startPage: number;
  endPage: number;
  text: string;
}

function detectPagePaperHeader(text: string): {
  ref: string;
  paperVariant: string;
  sessionToken: string;
  year: string;
} | null {
  // Exact Cambridge footer/header code like 9708/12/M/J/23, 9488/21/O/N/24, 9694/12/F/M/25
  const codeMatch = text.match(/\b(9\d{3})\/(\d{1,2})\/([MFSONJ])\/([MJON])\/(\d{2})\b/i);
  if (codeMatch) {
    const subj = codeMatch[1];
    const pv = codeMatch[2];
    const s1 = codeMatch[3].toUpperCase();
    const s2 = codeMatch[4].toUpperCase();
    const yr = codeMatch[5];
    const sessionCode = s1 === 'F' ? 'F/M' : s1 === 'M' && s2 === 'J' ? 'M/J' : 'O/N';
    const sessionWord = sessionCode === 'F/M' ? 'Feb/March' : sessionCode === 'M/J' ? 'May/June' : 'Oct/Nov';
    return {
      ref: `${subj}/${pv} · ${sessionWord} 20${yr}`,
      paperVariant: pv,
      sessionToken: `${sessionCode}/${yr}`,
      year: `20${yr}`,
    };
  }

  // Cover/header match with "Paper 1/2" or "9708/12" + "May/June 2023"
  const sessionYearMatch = text.match(/\b(February\/March|Feb\/March|May\/June|October\/November|Oct\/Nov)\s+(20\d{2})\b/i);
  const pvNumMatch = text.match(/\b9\d{3}\/(\d{2})\b/);
  if (sessionYearMatch && pvNumMatch) {
    const rawSess = sessionYearMatch[1].toLowerCase();
    const yr = sessionYearMatch[2].slice(2);
    const sessionCode = rawSess.includes('feb') ? 'F/M' : rawSess.includes('may') ? 'M/J' : 'O/N';
    const sessionWord = sessionCode === 'F/M' ? 'Feb/March' : sessionCode === 'M/J' ? 'May/June' : 'Oct/Nov';
    return {
      ref: `${pvNumMatch[0]} · ${sessionWord} ${sessionYearMatch[2]}`,
      paperVariant: pvNumMatch[1],
      sessionToken: `${sessionCode}/${yr}`,
      year: sessionYearMatch[2],
    };
  }

  return null;
}

/**
 * Splits a multi-paper compiled PDF (e.g. 2020–2026 all variants) into per-paper segments
 * so question extraction and mark-scheme matching work accurately across the entire pack.
 */
export function extractPaperSegmentsFromPages(
  pages: { page_number: number; content: string }[],
  maxChunkChars = 34000
): PaperSegment[] {
  if (pages.length === 0) return [];

  const groups: {
    ref: string;
    paperVariant: string;
    sessionToken: string;
    year: string;
    pages: { page_number: number; content: string }[];
  }[] = [];

  for (const page of pages) {
    const clean = page.content.replace(/[ \t]+/g, ' ').trim();
    if (clean.length < 25 || /^\s*BLANK PAGE\s*$/i.test(clean)) continue;

    const detected = detectPagePaperHeader(clean);
    const isCoverPage = /READ THESE INSTRUCTIONS FIRST|INSTRUCTIONS.*Answer all questions|Cambridge International AS/i.test(
      clean.slice(0, 600)
    );

    const current = groups[groups.length - 1];
    if (detected) {
      if (!current || current.ref !== detected.ref) {
        groups.push({
          ...detected,
          pages: [{ page_number: page.page_number, content: clean }],
        });
      } else {
        current.pages.push({ page_number: page.page_number, content: clean });
      }
    } else if (!current || (isCoverPage && current.pages.length >= 4)) {
      groups.push({
        ref: `Pages ${page.page_number}+`,
        paperVariant: '',
        sessionToken: '',
        year: '',
        pages: [{ page_number: page.page_number, content: clean }],
      });
    } else {
      current.pages.push({ page_number: page.page_number, content: clean });
    }
  }

  // Merge small leading fragments (<3 pages) with next or split oversized unrecognized groups into 12-page chunks
  const finalSegments: PaperSegment[] = [];
  for (const g of groups) {
    if (g.pages.length > 22) {
      for (let i = 0; i < g.pages.length; i += 12) {
        const slice = g.pages.slice(i, i + 12);
        const startP = slice[0].page_number;
        const endP = slice[slice.length - 1].page_number;
        let text = '';
        for (const p of slice) {
          const chunk = `[Page ${p.page_number}]\n${p.content}\n\n`;
          if (text.length + chunk.length > maxChunkChars) break;
          text += chunk;
        }
        finalSegments.push({
          ref: g.sessionToken ? `${g.ref} (pp.${startP}-${endP})` : `Section pp.${startP}-${endP}`,
          paperVariant: g.paperVariant,
          sessionToken: g.sessionToken,
          year: g.year,
          startPage: startP,
          endPage: endP,
          text: text.trim(),
        });
      }
    } else if (g.pages.length >= 2 || groups.length === 1) {
      const startP = g.pages[0].page_number;
      const endP = g.pages[g.pages.length - 1].page_number;
      let text = '';
      for (const p of g.pages) {
        const chunk = `[Page ${p.page_number}]\n${p.content}\n\n`;
        if (text.length + chunk.length > maxChunkChars) break;
        text += chunk;
      }
      finalSegments.push({
        ref: g.ref.startsWith('Pages ') ? `Section pp.${startP}-${endP}` : g.ref,
        paperVariant: g.paperVariant,
        sessionToken: g.sessionToken,
        year: g.year,
        startPage: startP,
        endPage: endP,
        text: text.trim(),
      });
    }
  }

  return finalSegments;
}

export function findMatchingSupportSegment(
  qpSeg: PaperSegment,
  supportPages: { page_number: number; content: string }[],
  maxChars = 18000
): string | null {
  const supportSegs = extractPaperSegmentsFromPages(supportPages, maxChars);
  if (supportSegs.length === 0) return null;

  if (qpSeg.sessionToken && qpSeg.paperVariant) {
    const exact = supportSegs.find(
      (s) => s.sessionToken === qpSeg.sessionToken && s.paperVariant === qpSeg.paperVariant
    );
    if (exact) return `[Matched MS Section: ${exact.ref}]\n${exact.text}`;
  }

  if (qpSeg.sessionToken && qpSeg.year) {
    const bySessionYear = supportSegs.find(
      (s) => s.sessionToken === qpSeg.sessionToken && (!qpSeg.paperVariant || !s.paperVariant || s.paperVariant[0] === qpSeg.paperVariant[0])
    );
    if (bySessionYear) return `[Matched MS Section: ${bySessionYear.ref}]\n${bySessionYear.text}`;
  }

  if (qpSeg.year) {
    const byYear = supportSegs.find((s) => s.year === qpSeg.year);
    if (byYear) return `[Matched MS Section: ${byYear.ref}]\n${byYear.text}`;
  }

  return null;
}

export function buildLinkedPaperKey(params: {
  pairedQpId?: string | null;
  filename?: string | null;
  title?: string | null;
}): string | null {
  if (params.pairedQpId?.trim()) {
    return `qp:${params.pairedQpId.trim()}`;
  }
  const parsed = parseCambridgeFilename(`${params.filename || ''} ${params.title || ''}`);
  if (parsed.signature) {
    return `sig:${parsed.signature}`;
  }
  return null;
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
