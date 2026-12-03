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
  onBatch: (pages: ExtractedPdfPage[]) => boolean | Promise<boolean>,
  maxPage = Number.POSITIVE_INFINITY
): Promise<void> {
  const safePath = resolveSafeUploadPath(filePath);
  let cursor = startPage;
  while (cursor <= maxPage) {
    const endPage = Math.min(cursor + batchSize - 1, maxPage);
    const { pageCount, pages } = await runPdfWorker(safePath, cursor, endPage);
    const stopAt = Math.min(pageCount, maxPage);
    if (pages.length > 0) {
      const shouldContinue = await onBatch(pages);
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
  category?: 'question_paper' | 'mark_scheme' | 'examiner_report';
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

  const sessionMatch = lower.match(/(?:^|[_\-\s])([smw])(\d{2})(?:[_\-\s\.]|$)/);
  let sessionToken = '';
  if (sessionMatch) {
    const sCode = sessionMatch[1];
    const yr = sessionMatch[2];
    sessionToken = `${sCode}${yr}`;
    info.year = `20${yr}`;
    if (sCode === 'm') info.session = 'Feb/March';
    else if (sCode === 's') info.session = 'May/June';
    else if (sCode === 'w') info.session = 'Oct/Nov';
  } else {
    const yearMatch = lower.match(/20(2[1-9])/);
    if (yearMatch) info.year = `20${yearMatch[1]}`;
  }

  if (/(?:^|[_\-\s])qp(?:[_\-\s\.]|$)|question/.test(lower)) {
    info.category = 'question_paper';
  } else if (/(?:^|[_\-\s])ms(?:[_\-\s\.]|$)|mark(?:ing)?\s*scheme/.test(lower)) {
    info.category = 'mark_scheme';
  } else if (/(?:^|[_\-\s])er(?:[_\-\s\.]|$)|examiner/.test(lower)) {
    info.category = 'examiner_report';
  }

  const pvMatch = lower.match(/(?:qp|ms|er|gt)[_\-\s](\d)(\d)?/);
  if (pvMatch) {
    info.paperNumber = `Paper ${pvMatch[1]}`;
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
