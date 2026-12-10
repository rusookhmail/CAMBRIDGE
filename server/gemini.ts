import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { GoogleGenAI, ThinkingLevel, Type, type GenerateContentResponse } from '@google/genai';
import { ensureUploadFileAvailable } from './backup.ts';
import { db } from './db.ts';
import {
  extractPaperSegmentsFromPages,
  extractPdfPageRangeBatched,
  findMatchingSupportSegment,
} from './pdf.ts';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const PRIMARY_GEMINI_MODEL = 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const modelCooldownUntil: Record<string, number> = {};

const MAX_CONCURRENT_GEMINI_CALLS = 2;
let activeGeminiCalls = 0;
let lastGeminiStartMs = 0;
const geminiWaitQueue: Array<() => void> = [];

async function withGeminiSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeGeminiCalls >= MAX_CONCURRENT_GEMINI_CALLS) {
    await new Promise<void>((resolve) => geminiWaitQueue.push(resolve));
  }
  activeGeminiCalls += 1;
  try {
    const elapsed = Date.now() - lastGeminiStartMs;
    if (elapsed < 200) {
      await new Promise((r) => setTimeout(r, 200 - elapsed));
    }
    lastGeminiStartMs = Date.now();
    return await task();
  } finally {
    activeGeminiCalls -= 1;
    const next = geminiWaitQueue.shift();
    if (next) next();
  }
}

function thinkingConfigFor(model: string, level: 'low' | 'default' = 'low') {
  if (level === 'low' && model === PRIMARY_GEMINI_MODEL) {
    return { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };
  }
  return {};
}

function parseGeminiJson<T>(raw: string | undefined, fallback: T): T {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Attempt extracting JSON object/array slice if extra prose surrounded it
    const firstBrace = cleaned.indexOf('{');
    const firstBracket = cleaned.indexOf('[');
    const startIdx =
      firstBrace === -1
        ? firstBracket
        : firstBracket === -1
        ? firstBrace
        : Math.min(firstBrace, firstBracket);
    if (startIdx >= 0) {
      const candidate = cleaned.slice(startIdx);
      const lastChar = candidate[0] === '[' ? ']' : '}';
      const endIdx = candidate.lastIndexOf(lastChar);
      if (endIdx > 0) {
        try {
          return JSON.parse(candidate.slice(0, endIdx + 1)) as T;
        } catch {
          // continue to string extraction fallback
        }
      }
      // Recover partial `reply` field if object truncated after reply
      if (typeof (fallback as Record<string, unknown>)?.reply === 'string') {
        const replyMatch = candidate.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)"/);
        if (replyMatch) {
          try {
            const recoveredReply = JSON.parse(`"${replyMatch[1]}"`) as string;
            return { ...(fallback as object), reply: recoveredReply } as T;
          } catch {
            // ignore
          }
        }
      }
    }
    return fallback;
  }
}

function getErrorStatus(err: unknown, depth = 0): number | undefined {
  if (!err || depth > 3) return undefined;
  const e = err as {
    status?: number;
    code?: number;
    statusCode?: number;
    cause?: unknown;
    error?: { code?: number; status?: string };
  };
  if (typeof e?.statusCode === 'number') return e.statusCode;
  if (typeof e?.status === 'number') return e.status;
  if (typeof e?.code === 'number') return e.code;
  if (typeof e?.error?.code === 'number') return e.error.code;
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number } };
    if (typeof parsed?.error?.code === 'number') return parsed.error.code;
  } catch {
    // ignore
  }
  if (e?.cause) {
    return getErrorStatus(e.cause, depth + 1);
  }
  return undefined;
}

function parseRetryDelayMs(err: unknown): number | null {
  const raw = err instanceof Error ? err.message : String(err);
  const m = raw.match(/retryDelay["']?\s*:\s*["'](\d+(?:\.\d+)?)s["']/i) || raw.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (!m) return null;
  const sec = Number(m[1]);
  if (!Number.isFinite(sec) || sec <= 0) return null;
  return Math.min(10_000, Math.max(800, Math.round(sec * 1000)));
}

function isTransientGeminiError(err: unknown, depth = 0): boolean {
  if (!err || depth > 3) return false;
  const status = getErrorStatus(err);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (
    /503|429|502|504|UNAVAILABLE|RESOURCE_EXHAUSTED|DEADLINE_EXCEEDED|high demand|overloaded|try again|timed out|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|socket hang up/i.test(
      msg
    )
  ) {
    return true;
  }
  const cause = (err as { cause?: unknown })?.cause;
  return cause ? isTransientGeminiError(cause, depth + 1) : false;
}

function formatGeminiError(err: unknown): Error & { statusCode?: number } {
  const raw = err instanceof Error ? err.message : String(err);
  const status = getErrorStatus(err);

  const attachStatus = (e: Error, code?: number): Error & { statusCode?: number } => {
    const out = e as Error & { statusCode?: number };
    if (code) out.statusCode = code;
    return out;
  };

  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed?.error?.message) {
      if (parsed.error.code === 503 || parsed.error.status === 'UNAVAILABLE') {
        return attachStatus(
          new Error('AI service is temporarily busy (503). Please try again in a few seconds.'),
          503
        );
      }
      if (parsed.error.code === 429 || parsed.error.status === 'RESOURCE_EXHAUSTED') {
        return attachStatus(new Error('AI rate limit reached (429). Please wait a moment and try again.'), 429);
      }
      return attachStatus(new Error(parsed.error.message), parsed.error.code || status);
    }
  } catch {
    // plain text error
  }
  if (/503|UNAVAILABLE|high demand|overloaded/i.test(raw) || status === 503) {
    return attachStatus(
      new Error('AI service is temporarily busy (503). Please try again in a few seconds.'),
      503
    );
  }
  if (/429|RESOURCE_EXHAUSTED/i.test(raw) || status === 429) {
    return attachStatus(new Error('AI rate limit reached (429). Please wait a moment and try again.'), 429);
  }
  return attachStatus(err instanceof Error ? err : new Error(raw), status);
}

async function callWithRetry<T>(fn: (model: string) => Promise<T>): Promise<T> {
  return withGeminiSlot(async () => {
    const now = Date.now();
    const primaryCooldown = modelCooldownUntil[PRIMARY_GEMINI_MODEL] || 0;
    const fallbackCooldown = modelCooldownUntil[FALLBACK_GEMINI_MODEL] || 0;
    const primaryInCooldown = primaryCooldown > now;
    const fallbackInCooldown = fallbackCooldown > now;

    // Prefer whichever healthy model is not cooling down; if both hit cooldown, prefer the one that cooled down earlier
    const firstModel =
      primaryInCooldown && !fallbackInCooldown
        ? FALLBACK_GEMINI_MODEL
        : !primaryInCooldown && fallbackInCooldown
        ? PRIMARY_GEMINI_MODEL
        : primaryCooldown > fallbackCooldown
        ? FALLBACK_GEMINI_MODEL
        : PRIMARY_GEMINI_MODEL;
    const secondModel = firstModel === PRIMARY_GEMINI_MODEL ? FALLBACK_GEMINI_MODEL : PRIMARY_GEMINI_MODEL;

    // If firstModel fails, switch to secondModel and stay on it for consecutive retries before retrying firstModel
    const schedule: Array<{ model: string; waitBeforeMs: number }> = [
      { model: firstModel, waitBeforeMs: 0 },
      { model: secondModel, waitBeforeMs: 350 },
      { model: secondModel, waitBeforeMs: 1200 },
      { model: secondModel, waitBeforeMs: 2500 },
      { model: firstModel, waitBeforeMs: 3500 },
      { model: secondModel, waitBeforeMs: 5000 },
      { model: secondModel, waitBeforeMs: 7000 },
      { model: firstModel, waitBeforeMs: 9000 },
    ];

    let lastError: unknown;
    let suggestedDelayMs: number | null = null;

    for (const step of schedule) {
      const waitMs = suggestedDelayMs
        ? Math.max(step.waitBeforeMs, suggestedDelayMs)
        : step.waitBeforeMs;
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs + Math.floor(Math.random() * 400)));
      }
      suggestedDelayMs = null;

      try {
        const result = await fn(step.model);
        modelCooldownUntil[step.model] = 0;
        return result;
      } catch (err) {
        lastError = err;
        if (!isTransientGeminiError(err)) {
          throw formatGeminiError(err);
        }
        modelCooldownUntil[step.model] = Date.now() + 120_000;
        suggestedDelayMs = parseRetryDelayMs(err);
      }
    }

    throw formatGeminiError(lastError);
  });
}

function getDocumentText(documentId: string, maxChars = 65000): string {
  const pages = db
    .prepare('SELECT page_number, content FROM document_pages WHERE document_id = ? ORDER BY page_number ASC')
    .all(documentId) as { page_number: number; content: string }[];
  let combined = '';
  for (const p of pages) {
    const chunk = `[Page ${p.page_number}]\n${p.content}\n\n`;
    if (combined.length + chunk.length > maxChars) break;
    combined += chunk;
  }
  return combined.trim();
}

function getCompactPaperText(documentId: string, maxChars: number, isMarkScheme = false): string {
  const pages = db
    .prepare('SELECT page_number, content FROM document_pages WHERE document_id = ? ORDER BY page_number ASC')
    .all(documentId) as { page_number: number; content: string }[];
  if (pages.length === 0) return '';

  const filtered = pages.filter((p) => {
    const text = p.content.replace(/\s+/g, ' ').trim();
    if (text.length < 30) return false;
    if (/^\s*BLANK PAGE\s*$/i.test(text)) return false;
    if (pages.length > 2 && p.page_number === 1 && /READ THESE INSTRUCTIONS FIRST/i.test(text) && !/\b1\s+[A-D]\b/.test(text)) {
      return false;
    }
    if (isMarkScheme && pages.length > 3 && /Generic Marking Principles|Publishable Mark Scheme/i.test(text) && !/\b1\s+[ABCD]\b/.test(text)) {
      return false;
    }
    return true;
  });

  const targetPages = filtered.length > 0 ? filtered : pages;
  let combined = '';
  for (const p of targetPages) {
    const normalized = p.content.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    const chunk = `[Page ${p.page_number}]\n${normalized}\n\n`;
    if (combined.length + chunk.length > maxChars) break;
    combined += chunk;
  }
  return combined.trim();
}

async function buildDocumentPart(
  documentId: string,
  maxTextChars = 65000,
  options?: { compactPaper?: boolean; isMarkScheme?: boolean }
) {
  const doc = db
    .prepare('SELECT id, title, file_path, mime_type, file_size FROM documents WHERE id = ?')
    .get(documentId) as
    | { id: string; title: string; file_path: string | null; mime_type: string | null; file_size: number }
    | undefined;

  if (!doc) throw new Error('Document not found');

  const text = options?.compactPaper
    ? getCompactPaperText(documentId, maxTextChars, options.isMarkScheme)
    : getDocumentText(documentId, maxTextChars);
  // If text extraction yielded substantial text, return text; otherwise send PDF inlineData if <= 14MB
  if (text.length >= 250) {
    return { doc, textPart: `Document "${doc.title}":\n${text}`, pdfInlinePart: null };
  }

  if (doc.file_path && doc.mime_type === 'application/pdf' && doc.file_size <= 14 * 1024 * 1024) {
    try {
      const safePath = await ensureUploadFileAvailable(doc.file_path);
      const buffer = await fs.readFile(safePath);
      return {
        doc,
        textPart: `Document "${doc.title}" (PDF attached):`,
        pdfInlinePart: {
          inlineData: {
            mimeType: 'application/pdf',
            data: buffer.toString('base64'),
          },
        },
      };
    } catch {
      // Fall back gracefully to whatever text was already indexed
    }
  }

  return { doc, textPart: `Document "${doc.title}":\n${text || '(No extractable text)'}`, pdfInlinePart: null };
}

async function ensureDocPagesExtracted(documentId: string, maxPages = 160): Promise<void> {
  const doc = db
    .prepare('SELECT id, file_path, mime_type, page_count FROM documents WHERE id = ?')
    .get(documentId) as
    | { id: string; file_path: string | null; mime_type: string | null; page_count: number }
    | undefined;
  if (!doc || !doc.file_path || doc.mime_type !== 'application/pdf') return;

  const maxSaved = (
    db
      .prepare('SELECT COALESCE(MAX(page_number), 0) as mp FROM document_pages WHERE document_id = ?')
      .get(documentId) as { mp: number }
  ).mp;
  const targetStop = doc.page_count > 0 ? Math.min(doc.page_count, maxPages) : maxPages;
  if (maxSaved >= targetStop) return;

  try {
    const insertPage = db.prepare(
      'INSERT INTO document_pages (id, document_id, page_number, content) VALUES (?, ?, ?, ?)'
    );
    await extractPdfPageRangeBatched(
      doc.file_path,
      maxSaved + 1,
      40,
      (batch, totalPageCount) => {
        const exists = db.prepare('SELECT id, page_count FROM documents WHERE id = ?').get(documentId) as
          | { id: string; page_count: number }
          | undefined;
        if (!exists) return false;
        db.exec('BEGIN');
        try {
          if (totalPageCount > 0 && exists.page_count !== totalPageCount) {
            db.prepare('UPDATE documents SET page_count = ? WHERE id = ?').run(totalPageCount, documentId);
          }
          for (const p of batch) {
            if (p.text) {
              const dup = db
                .prepare('SELECT 1 FROM document_pages WHERE document_id = ? AND page_number = ? LIMIT 1')
                .get(documentId, p.pageNumber);
              if (!dup) {
                insertPage.run(crypto.randomUUID(), documentId, p.pageNumber, p.text);
              }
            }
          }
          db.exec('COMMIT');
        } catch {
          db.exec('ROLLBACK');
          return false;
        }
        return true;
      },
      targetStop
    );
  } catch {
    // Continue gracefully with already indexed pages
  }
}

export async function analyzeSyllabusDocument(subjectName: string, subjectCode: string, documentId: string) {
  const ai = getClient();
  await ensureDocPagesExtracted(documentId, 180);
  const { textPart, pdfInlinePart } = await buildDocumentPart(documentId, 145000);

  const prompt = `You are extracting the exact official Cambridge International AS Level syllabus structure for ${subjectName} (${subjectCode}) directly from the uploaded Cambridge syllabus PDF below, AND assessing each topic's examination importance & recommended study-note depth compared to a standard coursebook chapter.

STRICT FIDELITY RULES (CRITICAL):
1. Extract ONLY the topics, subtopics, and learning content that explicitly appear inside THIS uploaded PDF for AS Level.
2. NEVER invent, guess, infer, expand, or import extra chapters/details from textbooks or external knowledge.
3. If the document covers both AS Level and A Level (A2), include ONLY the AS Level sections and omit A2-only sections.
4. Preserve the exact official Cambridge topic numbers/codes, exact topic titles, and faithful subtopic/content wording directly from the syllabus PDF.
5. TOPIC-WISE PRIORITY & COURSEBOOK DEPTH TARGET:
   For every topic and subtopic, assign:
   - "priority": "Very high" | "High" | "Moderate" based on how heavily Cambridge AS Level ${subjectCode} Papers (Paper 1 MCQ & Paper 2/3/4 essays) test this topic and how detailed its analysis/diagrams/evaluation are.
     (Example calibration for Cambridge Economics 9708: Ch 1 Basic Economic Ideas = "Moderate" / "2x"; Ch 2 Price System & Microeconomy = "Very high" / "3.5x"; Ch 3 Govt Micro Intervention = "Very high" / "3x"; Ch 4 The Macroeconomy = "Very high" / "3.5x"; Ch 5 Govt Macro Intervention = "Very high" / "3x"; Ch 6 International Economic Issues = "High" / "2.5x". Apply the same rigorous exam-weighting logic for ${subjectName} (${subjectCode}).)
   - "depth_target": "3.5x" | "3x" | "2.5x" | "2x" (target length/depth multiplier vs brief coursebook notes).
   - "priority_reason": concise 1-sentence reason explaining why this topic is weighted that way in past papers and essays.`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: prompt },
    { text: textPart },
  ];
  if (pdfInlinePart) parts.push(pdfInlinePart);

  const response: GenerateContentResponse = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        ...thinkingConfigFor(model, 'low'),
        maxOutputTokens: 16384,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              topic_code: { type: Type.STRING, description: 'Exact official syllabus section/topic number from the PDF, e.g. 1, 1.1, Section A' },
              title: { type: Type.STRING, description: 'Exact topic title written in the uploaded syllabus PDF' },
              description: { type: Type.STRING, description: 'Concise 1-sentence summary strictly reflecting what the syllabus PDF states under this topic' },
              priority: { type: Type.STRING, enum: ['Very high', 'High', 'Moderate'] },
              depth_target: { type: Type.STRING, enum: ['3.5x', '3x', '2.5x', '2x'] },
              priority_reason: { type: Type.STRING },
              subtopics: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    code: { type: Type.STRING },
                    title: { type: Type.STRING },
                    priority: { type: Type.STRING, enum: ['Very high', 'High', 'Moderate'] },
                    depth_target: { type: Type.STRING, enum: ['3.5x', '3x', '2.5x', '2x'] },
                    priority_reason: { type: Type.STRING },
                    objectives: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['code', 'title', 'priority', 'depth_target', 'objectives'],
                },
              },
            },
            required: ['topic_code', 'title', 'description', 'priority', 'depth_target', 'priority_reason', 'subtopics'],
          },
        },
      },
    })
  );

  return parseGeminiJson(response.text, []);
}

export async function prioritizeExistingSyllabusTopics(params: {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
}) {
  const ai = getClient();
  const existing = db
    .prepare('SELECT id, topic_code, title, description, subtopics_json, sort_order FROM syllabus_topics WHERE subject_id = ? ORDER BY sort_order ASC')
    .all(params.subjectId) as {
    id: string;
    topic_code: string;
    title: string;
    description: string;
    subtopics_json: string;
    sort_order: number;
  }[];

  if (existing.length === 0) {
    throw new Error('No syllabus topics extracted yet. Analyse your uploaded syllabus PDF first.');
  }

  // Pull brief context from uploaded past papers / mark schemes to ground exam frequency
  const paperPages = db
    .prepare(
      `SELECT d.title, d.category, dp.content
       FROM document_pages dp
       JOIN documents d ON d.id = dp.document_id
       WHERE d.subject_id = ? AND d.section = 'past_paper'
       ORDER BY d.year DESC, dp.page_number ASC
       LIMIT 36`
    )
    .all(params.subjectId) as { title: string; category: string; content: string }[];

  const paperSnippet = paperPages
    .map((p) => `[${p.category}: ${p.title}] ${p.content.slice(0, 450)}`)
    .join('\n')
    .slice(0, 14000);

  const topicsInput = existing.map((t) => {
    let subs: { code?: string; title: string; objectives?: string[] }[] = [];
    try {
      subs = JSON.parse(t.subtopics_json || '[]');
    } catch {
      subs = [];
    }
    return {
      id: t.id,
      topic_code: t.topic_code,
      title: t.title,
      description: t.description,
      subtopics: subs.map((s) => ({ code: s.code || '', title: s.title })),
    };
  });

  const prompt = `You are a Cambridge International AS Level ${params.subjectName} (${params.subjectCode}) Principal Examiner strategist.
Evaluate the student's existing syllabus topics and subtopics below (DO NOT rename, add, or remove any topics) and determine:
1. Which topics are the MOST IMPORTANT / MOST HEAVILY EXAMINED in Cambridge AS Level ${params.subjectCode} (both Paper 1 MCQs and Paper 2/3/4 structured/essay questions).
2. What the note depth multiplier compared to a concise coursebook summary should be ("2x", "2.5x", "3x", or "3.5x"):
   - "Very high" + "3.5x": Massive core chapters with high essay/diagram/calculation weightage (e.g., Price System & Microeconomy, The Macroeconomy).
   - "Very high" + "3x": Core policy & intervention chapters with heavy Paper 2 evaluation (e.g., Government Micro/Macro Intervention).
   - "High" + "2.5x": Significant recurring topics & specialized modules (e.g., International Economic Issues).
   - "Moderate" + "2x": Foundational introductory concepts (e.g., Basic Economic Ideas & Resource Allocation).

Existing Topics JSON:
${JSON.stringify(topicsInput, null, 2)}

${paperSnippet ? `Uploaded Past Paper / Mark Scheme Sample Context:\n${paperSnippet}\n` : ''}

Return a JSON array with an entry for EVERY topic id listed above, preserving exact topic id and subtopic code/title, assigning "priority", "depth_target", "priority_reason", and subtopic priorities.`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        ...thinkingConfigFor(model, 'low'),
        maxOutputTokens: 16384,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              priority: { type: Type.STRING, enum: ['Very high', 'High', 'Moderate'] },
              depth_target: { type: Type.STRING, enum: ['3.5x', '3x', '2.5x', '2x'] },
              priority_reason: { type: Type.STRING },
              subtopics: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    code: { type: Type.STRING },
                    title: { type: Type.STRING },
                    priority: { type: Type.STRING, enum: ['Very high', 'High', 'Moderate'] },
                    depth_target: { type: Type.STRING, enum: ['3.5x', '3x', '2.5x', '2x'] },
                    priority_reason: { type: Type.STRING },
                  },
                  required: ['title', 'priority', 'depth_target'],
                },
              },
            },
            required: ['id', 'priority', 'depth_target', 'priority_reason', 'subtopics'],
          },
        },
      },
    })
  );

  const rankings = parseGeminiJson<
    {
      id: string;
      priority: 'Very high' | 'High' | 'Moderate';
      depth_target: '3.5x' | '3x' | '2.5x' | '2x';
      priority_reason: string;
      subtopics: {
        code?: string;
        title: string;
        priority: 'Very high' | 'High' | 'Moderate';
        depth_target: '3.5x' | '3x' | '2.5x' | '2x';
        priority_reason?: string;
      }[];
    }[]
  >(response.text, []);

  const byId = new Map(rankings.map((r) => [r.id, r]));
  const updateStmt = db.prepare(
    'UPDATE syllabus_topics SET priority = ?, depth_target = ?, priority_reason = ?, subtopics_json = ? WHERE id = ?'
  );

  db.exec('BEGIN');
  try {
    for (const row of existing) {
      const rank = byId.get(row.id);
      if (!rank) continue;
      let origSubs: { code: string; title: string; objectives: string[] }[] = [];
      try {
        origSubs = JSON.parse(row.subtopics_json || '[]');
      } catch {
        origSubs = [];
      }
      const mergedSubs = origSubs.map((s, idx) => {
        const subRank =
          rank.subtopics?.find(
            (sr) =>
              (sr.code && s.code && sr.code.trim() === s.code.trim()) ||
              sr.title.trim().toLowerCase() === s.title.trim().toLowerCase()
          ) || rank.subtopics?.[idx];
        return {
          ...s,
          priority: subRank?.priority || rank.priority || 'High',
          depth_target: subRank?.depth_target || rank.depth_target || '2.5x',
          priority_reason: subRank?.priority_reason || '',
        };
      });
      updateStmt.run(
        rank.priority || 'High',
        rank.depth_target || '2.5x',
        rank.priority_reason || '',
        JSON.stringify(mergedSubs),
        row.id
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return db
    .prepare('SELECT * FROM syllabus_topics WHERE subject_id = ? ORDER BY sort_order ASC')
    .all(params.subjectId) as Record<string, unknown>[];
}

export async function summarizeUploadedDocument(title: string, subjectName: string, documentId: string) {
  const ai = getClient();
  const { textPart, pdfInlinePart } = await buildDocumentPart(documentId, 50000);

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    {
      text: `Provide a concise, scholarly 3–5 bullet executive summary of this Cambridge AS Level ${subjectName} resource titled "${title}", noting the key topics covered.`,
    },
    { text: textPart },
  ];
  if (pdfInlinePart) parts.push(pdfInlinePart);

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        ...thinkingConfigFor(model, 'low'),
      },
    })
  );

  return (response.text ?? '').trim();
}

export async function selectRandomEssayQuestion(params: {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  qpDocId: string;
  msDocId?: string | null;
  erDocId?: string | null;
  syllabusTopics: { topic_code: string; title: string }[];
  previousQuestions: string[];
}) {
  const ai = getClient();
  const qpPages = db
    .prepare('SELECT page_number, content FROM document_pages WHERE document_id = ? ORDER BY page_number ASC')
    .all(params.qpDocId) as { page_number: number; content: string }[];

  let qp: { textPart: string; pdfInlinePart: { inlineData: { mimeType: string; data: string } } | null };
  let ms: { textPart: string; pdfInlinePart: { inlineData: { mimeType: string; data: string } } | null } | null = null;
  let er: { textPart: string; pdfInlinePart: { inlineData: { mimeType: string; data: string } } | null } | null = null;
  let detectedPaperMeta: { year?: string; session?: string } = {};

  if (qpPages.length > 20) {
    // Compiled Multi-Year Pack: sample one concrete paper section and match its exact MS/ER section
    const segments = extractPaperSegmentsFromPages(qpPages, 38000);
    const pickedSeg = segments.length > 0 ? segments[Math.floor(Math.random() * segments.length)] : null;
    if (pickedSeg) {
      detectedPaperMeta = {
        year: pickedSeg.year || undefined,
        session: pickedSeg.sessionToken || undefined,
      };
      qp = {
        textPart: `Compiled Question Paper Pack — Selected Paper: ${pickedSeg.ref}\n${pickedSeg.text}`,
        pdfInlinePart: null,
      };

      if (params.msDocId) {
        const msPages = db
          .prepare('SELECT page_number, content FROM document_pages WHERE document_id = ? ORDER BY page_number ASC')
          .all(params.msDocId) as { page_number: number; content: string }[];
        const matchedMs = msPages.length > 20 ? findMatchingSupportSegment(pickedSeg, msPages, 28000) : null;
        ms = matchedMs
          ? { textPart: matchedMs, pdfInlinePart: null }
          : await buildDocumentPart(params.msDocId, 60000);
      }

      if (params.erDocId) {
        const erPages = db
          .prepare('SELECT page_number, content FROM document_pages WHERE document_id = ? ORDER BY page_number ASC')
          .all(params.erDocId) as { page_number: number; content: string }[];
        const matchedEr = erPages.length > 20 ? findMatchingSupportSegment(pickedSeg, erPages, 22000) : null;
        er = matchedEr
          ? { textPart: matchedEr, pdfInlinePart: null }
          : await buildDocumentPart(params.erDocId, 45000);
      }
    } else {
      qp = await buildDocumentPart(params.qpDocId, 60000);
      ms = params.msDocId ? await buildDocumentPart(params.msDocId, 60000) : null;
      er = params.erDocId ? await buildDocumentPart(params.erDocId, 45000) : null;
    }
  } else {
    qp = await buildDocumentPart(params.qpDocId, 60000);
    ms = params.msDocId ? await buildDocumentPart(params.msDocId, 60000) : null;
    er = params.erDocId ? await buildDocumentPart(params.erDocId, 45000) : null;
  }

  const syllabusList =
    params.syllabusTopics.length > 0
      ? params.syllabusTopics.map((t) => `${t.topic_code}: ${t.title}`).join('\n')
      : 'No parsed syllabus uploaded yet — infer the closest Cambridge AS Level syllabus topic.';

  const avoidList =
    params.previousQuestions.length > 0
      ? `Avoid picking these already-practised questions if other essay/extended-response questions exist in the paper:\n- ${params.previousQuestions.slice(0, 10).join('\n- ')}`
      : '';

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    {
      text: `You are selecting ONE genuine extended-response / essay examination question from an uploaded Cambridge International AS Level ${params.subjectName} (${params.subjectCode}) Question Paper.

CRITICAL RULES:
1. Preserve the EXACT original wording of the examination question verbatim from the Question Paper (including sub-parts like (a)/(b) if it is a structured essay question, or the specific essay prompt).
2. Do NOT invent or alter question wording.
3. Match the question to the most relevant Syllabus Topic from the list below.
4. Extract the exact corresponding Mark Scheme criteria/points for THAT specific question verbatim/faithfully from the attached Mark Scheme (if provided; otherwise state "No paired mark scheme uploaded for this paper.").
5. Extract any comments from the attached Examiner Report specifically about THAT question (if provided; otherwise state "No paired examiner report uploaded for this session.").

Syllabus Topics:
${syllabusList}

${avoidList}`,
    },
    { text: `=== QUESTION PAPER ===\n${qp.textPart}` },
  ];
  if (qp.pdfInlinePart) parts.push(qp.pdfInlinePart);
  if (ms) {
    parts.push({ text: `=== OFFICIAL MARK SCHEME ===\n${ms.textPart}` });
    if (ms.pdfInlinePart) parts.push(ms.pdfInlinePart);
  }
  if (er) {
    parts.push({ text: `=== EXAMINER REPORT ===\n${er.textPart}` });
    if (er.pdfInlinePart) parts.push(er.pdfInlinePart);
  }

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        ...thinkingConfigFor(model, 'low'),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questionText: { type: Type.STRING, description: 'Exact verbatim examination question from the paper' },
            questionNumber: { type: Type.STRING, description: 'e.g. Question 2(a) or Q3' },
            syllabusTopic: { type: Type.STRING, description: 'Matched syllabus topic code and title' },
            marks: { type: Type.INTEGER, description: 'Available marks for this question' },
            markSchemeExtract: { type: Type.STRING, description: 'Exact official mark scheme content for this question' },
            examinerReportExtract: { type: Type.STRING, description: 'Examiner report observations for this question if present' },
            year: { type: Type.STRING, description: '4-digit exam year printed on that paper if visible' },
            session: { type: Type.STRING, description: 'May/June, Oct/Nov, or Feb/March if visible' },
          },
          required: ['questionText', 'syllabusTopic', 'marks', 'markSchemeExtract', 'examinerReportExtract'],
        },
      },
    })
  );

  const result = parseGeminiJson(response.text, {
    questionText: '',
    questionNumber: '',
    syllabusTopic: '',
    marks: 0,
    markSchemeExtract: '',
    examinerReportExtract: '',
    year: '',
    session: '',
  }) as {
    questionText: string;
    questionNumber?: string;
    syllabusTopic: string;
    marks: number;
    markSchemeExtract: string;
    examinerReportExtract: string;
    year?: string;
    session?: string;
  };
  return {
    ...result,
    year: result.year || detectedPaperMeta.year || '',
    session: result.session || detectedPaperMeta.session || '',
  };
}

export async function generateMarkingUnderstanding(params: {
  subjectName: string;
  subjectCode: string;
  questionText: string;
  marks: number;
  syllabusTopic: string;
  markSchemeExtract: string;
  examinerReportExtract: string;
}) {
  const ai = getClient();
  const prompt = `You are a Cambridge International AS Level senior examiner advisor for ${params.subjectName} (${params.subjectCode}).
Help the student understand the official marking requirements for this examination question BEFORE writing.

CRITICAL: Do NOT invent marking criteria. Base your analysis strictly on the uploaded official Mark Scheme and Examiner Report extracts provided below, plus standard Cambridge AS Level ${params.subjectCode} assessment objectives (AO1 Knowledge & Understanding, AO2 Analysis, AO3 Evaluation where applicable).

Question (${params.marks} marks, Topic: ${params.syllabusTopic}):
"${params.questionText}"

Official Mark Scheme Extract:
${params.markSchemeExtract}

Examiner Report Extract:
${params.examinerReportExtract}`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questionRequirements: { type: Type.ARRAY, items: { type: Type.STRING } },
            knowledgeExpected: { type: Type.ARRAY, items: { type: Type.STRING } },
            analysisRequired: { type: Type.ARRAY, items: { type: Type.STRING } },
            evaluationRequired: { type: Type.ARRAY, items: { type: Type.STRING } },
            topBandDifferentiators: { type: Type.ARRAY, items: { type: Type.STRING } },
            commonExaminerMistakes: { type: Type.ARRAY, items: { type: Type.STRING } },
            sourceNote: { type: Type.STRING, description: 'Clarifies which official documents informed this breakdown' },
          },
          required: [
            'questionRequirements',
            'knowledgeExpected',
            'analysisRequired',
            'evaluationRequired',
            'topBandDifferentiators',
            'commonExaminerMistakes',
            'sourceNote',
          ],
        },
      },
    })
  );

  return parseGeminiJson(response.text, {} as Record<string, unknown>);
}

export async function generateResearchPlan(params: {
  subjectName: string;
  subjectCode: string;
  questionText: string;
  syllabusTopic: string;
  markSchemeExtract: string;
}) {
  const ai = getClient();
  const prompt = `You are a Cambridge International AS Level academic research mentor for ${params.subjectName} (${params.subjectCode}).
Analyse this examination question and create a structured, rigorous research plan for the student.

Question (${params.syllabusTopic}):
"${params.questionText}"

Mark Scheme Focus:
${params.markSchemeExtract}

Use Google Search grounding to find REAL, credible, authoritative sources (academic articles, university pages, official institutions like IMF/World Bank/Bank of England/Cambridge resources, peer-reviewed publications, or reputable educational repositories).
NEVER fabricate URLs, publications, quotations, or references.

Format your response clearly in Markdown with:
1. A concise **Research Strategy Overview**
2. **3–5 Structured Research Areas**, each explaining:
   - Key Research Questions & Arguments to Investigate
   - Core Concepts & Theories
   - Supporting Real-World / Textual Evidence to Look For
   - How This Research Contributes Directly to the Essay (Analysis & Evaluation)
3. **Recommended Credible Reading & Institutional Sources** (referencing only verified findings).`;

  let response: GenerateContentResponse;
  try {
    response = await callWithRetry((model) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      })
    );
  } catch (searchErr) {
    console.warn('Research plan search grounding skipped:', searchErr instanceof Error ? searchErr.message : String(searchErr));
    response = await callWithRetry((model) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          ...thinkingConfigFor(model, 'low'),
        },
      })
    );
  }

  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const verifiedSources: { title: string; url: string; domain?: string }[] = [];

  for (const chunk of chunks) {
    const uri = chunk.web?.uri;
    const title = chunk.web?.title;
    if (uri && !seen.has(uri) && (uri.startsWith('https://') || uri.startsWith('http://'))) {
      seen.add(uri);
      let domain = '';
      try {
        domain = new URL(uri).hostname.replace(/^www\./, '');
      } catch {
        domain = '';
      }
      verifiedSources.push({
        title: title || domain || 'Verified Reference',
        url: uri,
        domain,
      });
    }
  }

  return {
    overview: (response.text ?? '').trim(),
    sections: [],
    verifiedSources,
  };
}

export async function generateEssayOutline(params: {
  subjectName: string;
  subjectCode: string;
  questionText: string;
  marks: number;
  markSchemeExtract: string;
  researchOverview?: string;
}) {
  const ai = getClient();
  const prompt = `You are a Cambridge International AS Level essay coach for ${params.subjectName} (${params.subjectCode}).
Generate a detailed, structured ESSAY OUTLINE with brainstorming points for this ${params.marks}-mark question.

CRITICAL RULE: Do NOT write the essay for the student. Provide structured sections and concise analytical/evaluative brainstorming prompts so the student writes their own arguments in their own words.

Question:
"${params.questionText}"

Mark Scheme Expectations:
${params.markSchemeExtract}

Research Context:
${params.researchOverview || 'Standard AS Level context'}`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            thesisDirection: { type: Type.STRING, description: 'Suggested overall line of argument / evaluative stance options' },
            sections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sectionTitle: { type: Type.STRING, description: 'e.g. Introduction, Main Argument 1, Counterargument & Evaluation, Conclusion' },
                  purpose: { type: Type.STRING, description: 'What this section achieves in the Cambridge mark scheme' },
                  brainstormingPoints: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['sectionTitle', 'purpose', 'brainstormingPoints'],
              },
            },
          },
          required: ['thesisDirection', 'sections'],
        },
      },
    })
  );

  return parseGeminiJson(response.text, {} as Record<string, unknown>);
}

export async function reviewStudentEssay(params: {
  subjectName: string;
  subjectCode: string;
  questionText: string;
  marks: number;
  markSchemeExtract: string;
  examinerReportExtract: string;
  draftBlocks: { tag: string; heading?: string; content: string }[];
}) {
  const ai = getClient();
  const formattedEssay = params.draftBlocks
    .map((b, idx) => `[Paragraph ${idx + 1} | Student Tag: ${b.tag.toUpperCase()}${b.heading ? ` | ${b.heading}` : ''}]\n${b.content}`)
    .join('\n\n');

  const prompt = `You are a senior Cambridge International AS Level examiner for ${params.subjectName} (${params.subjectCode}).
Compare the student's drafted essay against the official Mark Scheme and Examiner Report expectations.

CRITICAL RULE: Do NOT rewrite the student's essay. Identify specific gaps, missing arguments, weak chains of analysis, missing evaluation, unsupported claims, irrelevant material, weak introduction/conclusion, and actionable next steps so the student can improve their own writing.

Question (${params.marks} marks):
"${params.questionText}"

Official Mark Scheme Extract:
${params.markSchemeExtract}

Examiner Report Extract:
${params.examinerReportExtract}

Student's Essay Draft:
${formattedEssay}`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallAssessment: { type: Type.STRING },
            strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
            missingArguments: { type: Type.ARRAY, items: { type: Type.STRING } },
            weakExplanations: { type: Type.ARRAY, items: { type: Type.STRING } },
            insufficientAnalysis: { type: Type.ARRAY, items: { type: Type.STRING } },
            missingEvaluation: { type: Type.ARRAY, items: { type: Type.STRING } },
            unsupportedClaims: { type: Type.ARRAY, items: { type: Type.STRING } },
            irrelevantMaterial: { type: Type.ARRAY, items: { type: Type.STRING } },
            introConclusionFeedback: { type: Type.STRING },
            additionalResearchNeeded: { type: Type.ARRAY, items: { type: Type.STRING } },
            improvementSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'overallAssessment',
            'strengths',
            'missingArguments',
            'weakExplanations',
            'insufficientAnalysis',
            'missingEvaluation',
            'unsupportedClaims',
            'irrelevantMaterial',
            'introConclusionFeedback',
            'additionalResearchNeeded',
            'improvementSuggestions',
          ],
        },
      },
    })
  );

  return parseGeminiJson(response.text, {} as Record<string, unknown>);
}

export async function generateGapFillArguments(params: {
  subjectName: string;
  subjectCode: string;
  questionText: string;
  markSchemeExtract: string;
  missingArguments: string[];
  missingEvaluation: string[];
}) {
  const ai = getClient();
  const prompt = `For this Cambridge AS Level ${params.subjectName} (${params.subjectCode}) question:
"${params.questionText}"

Mark Scheme:
${params.markSchemeExtract}

The student's essay currently lacks these arguments and evaluation points:
Missing arguments: ${params.missingArguments.join('; ')}
Missing evaluation: ${params.missingEvaluation.join('; ')}

Provide 3–4 focused conceptual explanations and analytical/evaluative angles to help the student fill those specific gaps themselves (do not write a complete replacement essay).`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              gapTitle: { type: Type.STRING },
              argumentExplanation: { type: Type.STRING },
              howToIntegrate: { type: Type.STRING },
            },
            required: ['gapTitle', 'argumentExplanation', 'howToIntegrate'],
          },
        },
      },
    })
  );

  return parseGeminiJson(response.text, []);
}

export async function findRelatedQuestionsAndKnowledge(params: {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  questionText: string;
  syllabusTopic: string;
  studentEssayText: string;
  currentQpDocId: string | null;
}) {
  const ai = getClient();

  // Search ALL other uploaded Question Papers for this subject
  const qps = db
    .prepare(
      `SELECT d.id, d.title, d.year, d.session, d.paper_number, d.variant
       FROM documents d
       WHERE d.subject_id = ? AND d.section = 'past_paper' AND d.category = 'question_paper'
       ORDER BY d.year DESC`
    )
    .all(params.subjectId) as {
    id: string;
    title: string;
    year: string | null;
    session: string | null;
    paper_number: string | null;
    variant: string | null;
  }[];

  const otherPapersContext: string[] = [];
  let charBudget = 65000;
  for (const qp of qps) {
    if (qp.id === params.currentQpDocId && qps.length > 1) continue;
    const text = getDocumentText(qp.id, 12000);
    if (!text) continue;
    const block = `--- Paper: ${qp.title} | Year: ${qp.year || '?'} | Session: ${qp.session || '?'} | ${qp.paper_number || ''} Variant ${qp.variant || '?'} ---\n${text}`;
    if (charBudget - block.length < 0) break;
    otherPapersContext.push(block);
    charBudget -= block.length;
  }

  const prompt = `You are analysing a completed Cambridge International AS Level ${params.subjectName} (${params.subjectCode}) essay practice session.

Original Question (Topic: ${params.syllabusTopic}):
"${params.questionText}"

Student's Completed Essay:
${params.studentEssayText.slice(0, 12000)}

Uploaded Past Question Papers Library:
${otherPapersContext.length > 0 ? otherPapersContext.join('\n\n') : 'No other past papers uploaded yet.'}

Perform TWO distinct tasks:
1. Category A (similarQuestions): Search ONLY the Uploaded Past Question Papers Library above for questions from different years, sessions, or variants that test the same syllabus topic, concept, or underlying knowledge. Preserve exact original question wording. If no other past papers are uploaded or none match, return an empty array (do NOT invent past paper questions).
2. Category B (additionalKnowledge): Examine whether the question involves comparing two concepts, theories, policies, scholars, or approaches where the student's essay focused predominantly on one side—or where a complementary/contrasting concept is essential for complete AS Level mastery. Provide a detailed, structured knowledge-building overview for the under-explored or contrasting concept(s).`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            similarQuestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  originalQuestion: { type: Type.STRING },
                  year: { type: Type.STRING },
                  session: { type: Type.STRING },
                  paperVariant: { type: Type.STRING },
                  syllabusTopic: { type: Type.STRING },
                  relationshipExplanation: { type: Type.STRING },
                },
                required: [
                  'originalQuestion',
                  'year',
                  'session',
                  'paperVariant',
                  'syllabusTopic',
                  'relationshipExplanation',
                ],
              },
            },
            additionalKnowledge: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  conceptTitle: { type: Type.STRING },
                  definition: { type: Type.STRING },
                  background: { type: Type.STRING },
                  importantFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
                  mainArguments: { type: Type.ARRAY, items: { type: Type.STRING } },
                  relevantExamples: { type: Type.ARRAY, items: { type: Type.STRING } },
                  similaritiesAndDifferences: { type: Type.STRING },
                  examRelevantInsights: { type: Type.STRING },
                },
                required: [
                  'conceptTitle',
                  'definition',
                  'background',
                  'importantFacts',
                  'mainArguments',
                  'relevantExamples',
                  'similaritiesAndDifferences',
                  'examRelevantInsights',
                ],
              },
            },
          },
          required: ['similarQuestions', 'additionalKnowledge'],
        },
      },
    })
  );

  return parseGeminiJson(response.text, { similarQuestions: [], additionalKnowledge: [] });
}

export async function summarizeLectureVideo(params: {
  subjectName: string;
  subjectCode: string;
  title: string;
  topic: string;
  youtubeUrl: string;
  studentNotes: string;
}) {
  const ai = getClient();
  const prompt = `You are a Cambridge International AS Level study assistant for ${params.subjectName} (${params.subjectCode}).
Generate structured, high-yield revision notes for a lecture saved in the student's Lecture Library.

Lecture Title: ${params.title}
Topic: ${params.topic || 'General AS Level'}
Video URL: ${params.youtubeUrl}
Student's Raw Notes / Transcript Excerpts:
${params.studentNotes || '(No transcript pasted — use the lecture title, topic, and verified educational context via search if helpful without fabricating video quotes.)'}

Structure the notes cleanly in Markdown:
- **Core Concepts & Definitions (AO1)**
- **Analytical Mechanisms & Key Arguments (AO2)**
- **Evaluative Perspectives & Exam Application (AO3)**
- **Key Takeaways & Revision Questions**`;

  let response: GenerateContentResponse;
  try {
    response = await callWithRetry((model) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      })
    );
  } catch (searchErr) {
    console.warn('Lecture summary search grounding skipped:', searchErr instanceof Error ? searchErr.message : String(searchErr));
    response = await callWithRetry((model) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          ...thinkingConfigFor(model, 'low'),
        },
      })
    );
  }

  return (response.text ?? '').trim();
}

export async function queryStudyAssistant(params: {
  question: string;
  subjectId: string | null;
  contextLabel: string;
  history: { role: 'user' | 'assistant'; content: string }[];
}) {
  const ai = getClient();

  // Retrieve relevant excerpts from uploaded documents and notes
  const keywords = params.question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 8);

  const docRows = db
    .prepare(
      `SELECT d.id, d.title, d.section, d.category, d.year, d.session, dp.page_number, dp.content
       FROM document_pages dp
       JOIN documents d ON d.id = dp.document_id
       WHERE (? IS NULL OR d.subject_id = ?)
       LIMIT 350`
    )
    .all(params.subjectId, params.subjectId) as {
    id: string;
    title: string;
    section: string;
    category: string;
    year: string | null;
    session: string | null;
    page_number: number;
    content: string;
  }[];

  const scoredPages = docRows
    .map((row) => {
      const lower = row.content.toLowerCase();
      let score = 0;
      for (const kw of keywords) {
        if (lower.includes(kw)) score += 2;
      }
      if (row.section === 'syllabus') score += 1;
      if (row.title.toLowerCase().split(/\s+/).some((t) => keywords.includes(t))) score += 2;
      return { ...row, score };
    })
    .filter((r) => r.score > 0 || docRows.length <= 12)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);

  const noteRows = db
    .prepare(
      `SELECT title, topic, category, content FROM notes
       WHERE (? IS NULL OR subject_id = ? OR subject_id IS NULL)
       ORDER BY updated_at DESC LIMIT 12`
    )
    .all(params.subjectId, params.subjectId) as {
    title: string;
    topic: string;
    category: string;
    content: string;
  }[];

  const citations = scoredPages.map((p) => ({
    documentId: p.id,
    documentTitle: p.title,
    pageNumber: p.page_number,
    section: `${p.section}${p.year ? ` (${p.year} ${p.session || ''})` : ''}`,
    excerpt: p.content.slice(0, 220) + (p.content.length > 220 ? '…' : ''),
  }));

  const resourceContext =
    scoredPages.length > 0
      ? scoredPages
          .map(
            (p) =>
              `[Source: "${p.title}" | Section: ${p.section} | Category: ${p.category} | Page ${p.page_number}]\n${p.content.slice(0, 2200)}`
          )
          .join('\n\n')
      : 'No matching uploaded document pages found for this query.';

  const notesContext =
    noteRows.length > 0
      ? noteRows
          .map((n) => `[Saved Note: "${n.title}" | Topic: ${n.topic} | ${n.category}]\n${n.content.slice(0, 900)}`)
          .join('\n\n')
      : 'No saved notes yet.';

  const historyText = params.history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Student' : 'Assistant'}: ${m.content}`)
    .join('\n\n');

  const systemInstruction = `You are the student's dedicated Cambridge International AS Level Study Assistant.
Current Workspace Context: ${params.contextLabel || 'General Study Overview'}

STRICT GROUNDING RULES:
1. Prioritise the student's uploaded resources (textbooks, syllabus, past papers, mark schemes, examiner reports, extra resources, and saved notes) above all else.
2. Whenever information comes from the student's uploaded resources, explicitly cite the source document title and page number in brackets, e.g. [Source: "9708_s24_ms_22.pdf", Page 4].
3. Clearly separate your answer into:
   - **From Your Uploaded Resources** (if relevant excerpts exist; if none exist, explicitly state that no uploaded document in the current library directly covers this question).
   - **External Academic Knowledge (Cambridge AS Level)** (clearly distinguished whenever providing explanations beyond the uploaded files).
4. Tailor all explanations to Cambridge International AS Level standards (not GCSE or A2 unless specifically asked).`;

  const prompt = `${historyText ? `Recent Conversation:\n${historyText}\n\n` : ''}=== UPLOADED DOCUMENTS CONTEXT ===
${resourceContext}

=== SAVED NOTES CONTEXT ===
${notesContext}

=== STUDENT QUESTION ===
${params.question}`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        ...thinkingConfigFor(model, 'low'),
        systemInstruction,
      },
    })
  );

  return {
    answer: (response.text ?? '').trim(),
    citations,
  };
}

export async function upgradeAcademicWriting(params: {
  draftSentence: string;
  mode: 'formal_english' | 'academic_vocabulary' | 'evaluative_phrasing' | 'grammar_check';
  subjectContext?: string;
}) {
  const ai = getClient();
  const vocabSample = db
    .prepare('SELECT word, meaning FROM vocab_words ORDER BY times_practised ASC, created_at DESC LIMIT 45')
    .all() as { word: string; meaning: string }[];

  const vocabContext =
    vocabSample.length > 0
      ? `\nStudent's Uploaded Vocabulary Book Words (prioritise weaving relevant ones naturally if they fit):\n${vocabSample
          .map((v) => `- ${v.word}: ${v.meaning}`)
          .join('\n')}`
      : '';

  const prompt = `You are a British Academic English & Cambridge International AS Level Writing Specialist.
Task mode: ${params.mode}
Subject context: ${params.subjectContext || 'Cambridge AS Level Academic Essay'}
${vocabContext}

Student's text:
"${params.draftSentence}"

Provide:
1. **Refined British Academic Version(s)** (using British English spelling e.g. analyse, evaluation, labour, programme)
2. **Vocabulary & Phrase Upgrades** (highlighting any words drawn from the student's uploaded vocabulary books alongside precise academic alternatives)
3. **Grammar, Punctuation & Structure Notes** (explaining why the revision improves formal examination clarity and persuasiveness).`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        ...thinkingConfigFor(model, 'low'),
      },
    })
  );

  return (response.text ?? '').trim();
}

export async function extractVocabularyFromBook(params: {
  bookId: string;
  bookTitle: string;
  filePath: string;
  mimeType: string | null;
  fileSize: number;
  startPage: number;
  endPage: number;
  existingWords: string[];
}) {
  const ai = getClient();
  const pages = db
    .prepare(
      'SELECT page_number, content FROM vocab_book_pages WHERE book_id = ? AND page_number >= ? AND page_number <= ? ORDER BY page_number ASC'
    )
    .all(params.bookId, params.startPage, params.endPage) as { page_number: number; content: string }[];

  const textChunk = pages
    .map((p) => `[Page ${p.page_number}]\n${p.content}`)
    .join('\n\n')
    .slice(0, 65000);

  const avoidList =
    params.existingWords.length > 0
      ? `Do NOT repeat words already extracted: ${params.existingWords.slice(0, 120).join(', ')}`
      : '';

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    {
      text: `You are an engaging, inspiring English vocabulary teacher preparing a Cambridge International AS Level student (studying Economics 9708, Islamic Studies 9488, and Thinking Skills 9694).
Extract up to 18 high-value vocabulary words or academic idioms DIRECTLY from these pages of the student's uploaded book "${params.bookTitle}" (pages ${params.startPage} to ${params.endPage}).

${avoidList}

For each extracted word:
- Preserve the "word" exactly as it appears in the book.
- CRITICAL DEFINITION RULE FOR "meaning": Copy the EXACT verbatim definition/meaning printed in the uploaded document ("${params.bookTitle}") word-for-word! Do NOT paraphrase, reword, or substitute an outside dictionary definition. Only if the word appears in running prose without an explicit printed definition, give a brief gloss clearly reflecting the document's exact usage.
- Write an interesting, vivid "memory_hook" (etymology, root story, memorable contrast, or mental image so it is genuinely engaging to learn).
- Write a sharp "example_sentence" (or copy the book's example sentence if printed).
- Write an "as_level_context" showing specifically how to deploy the word in an Economics, Islamic Studies, or Thinking Skills AS Level essay.
- Record the exact "source_page" number where it appeared.`,
    },
  ];

  if (textChunk.trim().length >= 150) {
    parts.push({ text: textChunk });
  } else if (params.mimeType === 'application/pdf' && params.fileSize <= 14 * 1024 * 1024) {
    const safePath = await ensureUploadFileAvailable(params.filePath);
    const buf = await fs.readFile(safePath);
    parts.push({
      inlineData: {
        mimeType: 'application/pdf',
        data: buf.toString('base64'),
      },
    });
  } else {
    throw new Error('No extractable text found in that page range.');
  }

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        ...thinkingConfigFor(model, 'low'),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              word: { type: Type.STRING },
              part_of_speech: { type: Type.STRING },
              pronunciation: { type: Type.STRING },
              meaning: { type: Type.STRING },
              memory_hook: { type: Type.STRING },
              example_sentence: { type: Type.STRING },
              as_level_context: { type: Type.STRING },
              synonyms: { type: Type.ARRAY, items: { type: Type.STRING } },
              source_page: { type: Type.INTEGER },
            },
            required: [
              'word',
              'part_of_speech',
              'pronunciation',
              'meaning',
              'memory_hook',
              'example_sentence',
              'as_level_context',
              'synonyms',
              'source_page',
            ],
          },
        },
      },
    })
  );

  return parseGeminiJson(response.text, []);
}

export async function generateVocabLessonSession(params: {
  words: { word: string; meaning: string; memory_hook: string; book_title?: string }[];
  focusPrompt?: string;
}) {
  const ai = getClient();
  const prompt = `You are a captivating, witty, Oxbridge-style vocabulary tutor teaching a student words directly from their own uploaded vocabulary books.
Avoid dry dictionary lists! Make the presentation genuinely interesting, memorable, and intellectually playful while staying grounded in formal British academic English.

Words from the student's uploaded books to teach right now:
${params.words.map((w) => `- ${w.word} (${w.book_title || 'Uploaded Book'}): ${w.meaning} [Hook: ${w.memory_hook}]`).join('\n')}

Student's focus preference: ${params.focusPrompt || 'Teach me these words in an engaging, memorable way I can actually use in my essays.'}

Create an interactive lesson featuring:
1. A compelling "lessonTitle" and "narrativeIntroduction" connecting these words through a vivid idea, debate, or real-world scenario.
2. For each featured word: "whyItIsInteresting" (vivid story, root, or rhetorical punch), "nuanceAndContrast" (how it differs from simpler everyday words), and a thought-provoking "challengePrompt" asking the student to use it in an Economics/Islamic Studies/Thinking Skills sentence.
3. A short, clever "miniStoryUsingAllWords" (1 short paragraph) weaving ALL the featured words naturally together so the student sees them alive in context.`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            lessonTitle: { type: Type.STRING },
            narrativeIntroduction: { type: Type.STRING },
            featuredWords: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  word: { type: Type.STRING },
                  whyItIsInteresting: { type: Type.STRING },
                  nuanceAndContrast: { type: Type.STRING },
                  challengePrompt: { type: Type.STRING },
                },
                required: ['word', 'whyItIsInteresting', 'nuanceAndContrast', 'challengePrompt'],
              },
            },
            miniStoryUsingAllWords: { type: Type.STRING },
          },
          required: ['lessonTitle', 'narrativeIntroduction', 'featuredWords', 'miniStoryUsingAllWords'],
        },
      },
    })
  );

  return parseGeminiJson(response.text, {} as Record<string, unknown>);
}

export async function evaluateVocabPracticeSentence(params: {
  word: string;
  meaning: string;
  studentSentence: string;
}) {
  const ai = getClient();
  const prompt = `You are a friendly, sharp British academic English tutor.
Target vocabulary word from the student's book: "${params.word}" (${params.meaning}).
Student's practice sentence:
"${params.studentSentence}"

Evaluate briefly and clearly in Markdown:
1. **Accuracy & Naturalness**: Did they use "${params.word}" with the right meaning, preposition/collocation, and grammatical role?
2. **Cambridge AS Register**: How does it sound in an examination essay?
3. **Polished Variation**: Give one crisp, publication-grade alternative using "${params.word}" (keep it concise).`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
    })
  );

  return (response.text ?? '').trim();
}

export async function recommendVocabForEssay(params: {
  subjectName: string;
  subjectCode: string;
  questionText: string;
  draftBlocks: { heading?: string; tag: string; content: string }[];
  vocabWords: { word: string; meaning: string; book_title: string; as_level_context: string }[];
}) {
  const ai = getClient();
  const draftSummary = params.draftBlocks
    .map((b, i) => `[Paragraph ${i + 1}${b.heading ? ` - ${b.heading}` : ''} (${b.tag})]\n${b.content || '(empty)'}`)
    .join('\n\n');

  const vocabCatalog = params.vocabWords
    .slice(0, 120)
    .map((v) => `- ${v.word} [Book: ${v.book_title}]: ${v.meaning} | Exam use: ${v.as_level_context}`)
    .join('\n');

  const prompt = `You are helping a Cambridge International AS Level ${params.subjectName} (${params.subjectCode}) student elevate their essay using ONLY vocabulary words from their own uploaded vocabulary books.

Examination Question:
"${params.questionText}"

Student's Current Essay Draft:
${draftSummary}

Student's Uploaded Vocabulary Book Words:
${vocabCatalog}

Select 5 to 8 words EXCLUSIVELY from the list above that naturally strengthen the student's existing arguments, analysis, or evaluation in this essay.
For each recommendation:
- Specify the exact "word" and its "bookTitle" from the list.
- Identify which paragraph ("targetParagraph", e.g., "Paragraph 2" or "Introduction / Evaluation") it fits best.
- Explain "whyItFits" in the context of their specific argument.
- Provide a short "suggestedUsage" sentence showing how they could weave that word into their draft without changing their underlying ideas.`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              word: { type: Type.STRING },
              bookTitle: { type: Type.STRING },
              meaning: { type: Type.STRING },
              targetParagraph: { type: Type.STRING },
              whyItFits: { type: Type.STRING },
              suggestedUsage: { type: Type.STRING },
            },
            required: ['word', 'bookTitle', 'meaning', 'targetParagraph', 'whyItFits', 'suggestedUsage'],
          },
        },
      },
    })
  );

  return parseGeminiJson(response.text, []);
}

function enumerateMonthWindows(startIso: string, endIso: string): { monthKey: string; monthLabel: string }[] {
  const start = new Date(`${startIso.slice(0, 7)}-01T00:00:00Z`);
  const end = new Date(`${endIso.slice(0, 7)}-01T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return [
      {
        monthKey: startIso.slice(0, 7),
        monthLabel: startIso.slice(0, 7),
      },
    ];
  }

  const months: { monthKey: string; monthLabel: string }[] = [];
  const cur = new Date(start.getTime());
  const formatter = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  while (cur <= end && months.length < 18) {
    const y = cur.getUTCFullYear();
    const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
    months.push({
      monthKey: `${y}-${m}`,
      monthLabel: formatter.format(cur),
    });
    cur.setUTCMonth(cur.getUTCMonth() + 1);
  }
  return months;
}

export async function generateMonthlyStudyPlan(params: {
  startDate: string;
  hoursPerWeek: number;
  examEntries: {
    subjectId: string;
    subjectCode: string;
    subjectName: string;
    examDate: string;
    paperLabel: string;
    targetGrade: string;
  }[];
}) {
  const ai = getClient();

  const sortedExams = [...params.examEntries].sort((a, b) => a.examDate.localeCompare(b.examDate));
  const latestExamDate = sortedExams[sortedExams.length - 1]?.examDate || params.startDate;
  const monthWindows = enumerateMonthWindows(params.startDate, latestExamDate);

  const subjectSyllabusBlocks: string[] = [];
  const pdfParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  for (const entry of sortedExams) {
    const parsedTopics = db
      .prepare(
        'SELECT topic_code, title, description, subtopics_json FROM syllabus_topics WHERE subject_id = ? ORDER BY sort_order ASC'
      )
      .all(entry.subjectId) as {
      topic_code: string;
      title: string;
      description: string;
      subtopics_json: string;
    }[];

    let syllabusText = '';
    if (parsedTopics.length > 0) {
      syllabusText = parsedTopics
        .map((t) => {
          let subs: { code?: string; title: string; details?: string; objectives?: string[] }[] = [];
          try {
            subs = JSON.parse(t.subtopics_json || '[]');
          } catch {
            subs = [];
          }
          const subLine = subs
            .map((s) => {
              const obj = Array.isArray(s.objectives) && s.objectives.length > 0 ? `: ${s.objectives.slice(0, 3).join('; ')}` : s.details ? `: ${s.details}` : '';
              return `  - ${s.code ? `${s.code} ` : ''}${s.title}${obj}`;
            })
            .join('\n');
          return `[${t.topic_code}] ${t.title} — ${t.description}\n${subLine}`;
        })
        .join('\n');
    } else {
      const sylDoc = db
        .prepare("SELECT id, title FROM documents WHERE subject_id = ? AND section = 'syllabus' ORDER BY created_at DESC LIMIT 1")
        .get(entry.subjectId) as { id: string; title: string } | undefined;

      if (sylDoc) {
        const extracted = getDocumentText(sylDoc.id, 18000);
        if (extracted.length >= 250) {
          syllabusText = `Uploaded Syllabus PDF "${sylDoc.title}":\n${extracted}`;
        } else {
          const built = await buildDocumentPart(sylDoc.id, 18000);
          syllabusText = built.textPart;
          if (built.pdfInlinePart) {
            pdfParts.push({ text: `Syllabus PDF for ${entry.subjectName} (${entry.subjectCode}):` });
            pdfParts.push(built.pdfInlinePart);
          }
        }
      } else {
        syllabusText = `No custom syllabus PDF uploaded yet for ${entry.subjectName} (${entry.subjectCode}). Use the official Cambridge International AS Level ${entry.subjectName} (${entry.subjectCode}) syllabus structure accurately.`;
      }
    }

    subjectSyllabusBlocks.push(
      `=== SUBJECT: ${entry.subjectName} (${entry.subjectCode}) | subjectId="${entry.subjectId}" ===\n` +
        `Exam Date: ${entry.examDate} (${entry.paperLabel}) | Target Grade: ${entry.targetGrade}\n` +
        `Syllabus Content:\n${syllabusText}`
    );
  }

  const prompt = `You are an elite Cambridge International AS Level academic strategist.
Create a complete, personalised, month-by-month study roadmap covering ALL subjects listed below based strictly on their syllabus content and the student's exact examination dates.

Planning Parameters:
- Study Plan Start Date: ${params.startDate}
- Weekly Study Capacity: ${params.hoursPerWeek} hours/week across all subjects
- Target Months to Cover (in chronological order):
${monthWindows.map((m) => `  - monthKey="${m.monthKey}" (${m.monthLabel})`).join('\n')}

Subjects, Exam Dates & Syllabi:
${subjectSyllabusBlocks.join('\n\n')}

Rules for building the Monthly Study Plan:
1. Cover EVERY month in the Target Months list above in chronological order.
2. In every month where a subject's exam has NOT yet passed (monthKey <= examDate's YYYY-MM), include concrete study topics for that subject so all active subjects progress steadily side by side. Use the EXACT "subjectId" string provided above ("${sortedExams.map((e) => e.subjectId).join('", "')}").
3. Sequence syllabus topics logically (foundational concepts early, complex/evaluative topics next), and reserve the final 4–6 weeks before each subject's exam date for intensive timed past papers, mark-scheme calibration, and examiner-report gap revision (priority = "revision").
4. Make every item actionable: include syllabusTopicCode, topicTitle, 2–4 specific subtopics, concise studyFocus (what to master and why), and concrete pastPaperPractice guidance.
5. Set priority to "core", "high", or "revision".`;

  const contents: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: prompt },
    ...pdfParts,
  ];

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: { parts: contents },
      config: {
        ...thinkingConfigFor(model, 'low'),
        maxOutputTokens: 8192,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            strategyNotes: { type: Type.STRING },
            months: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  monthKey: { type: Type.STRING },
                  monthLabel: { type: Type.STRING },
                  milestoneFocus: { type: Type.STRING },
                  items: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        subjectId: { type: Type.STRING },
                        syllabusTopicCode: { type: Type.STRING },
                        topicTitle: { type: Type.STRING },
                        subtopics: { type: Type.ARRAY, items: { type: Type.STRING } },
                        studyFocus: { type: Type.STRING },
                        pastPaperPractice: { type: Type.STRING },
                        priority: { type: Type.STRING },
                      },
                      required: [
                        'subjectId',
                        'syllabusTopicCode',
                        'topicTitle',
                        'subtopics',
                        'studyFocus',
                        'pastPaperPractice',
                        'priority',
                      ],
                    },
                  },
                },
                required: ['monthKey', 'monthLabel', 'milestoneFocus', 'items'],
              },
            },
          },
          required: ['title', 'summary', 'strategyNotes', 'months'],
        },
      },
    })
  );

  return parseGeminiJson(response.text, {
    title: '',
    summary: '',
    strategyNotes: '',
    months: [],
  }) as {
    title: string;
    summary: string;
    strategyNotes: string;
    months: {
      monthKey: string;
      monthLabel: string;
      milestoneFocus: string;
      items: {
        subjectId: string;
        syllabusTopicCode: string;
        topicTitle: string;
        subtopics: string[];
        studyFocus: string;
        pastPaperPractice: string;
        priority: string;
      }[];
    }[];
  };
}

export async function chatWithStudyPlanner(params: {
  userMessage: string;
  startDate: string;
  hoursPerWeek: number;
  subjects: { id: string; code: string; name: string }[];
  examSchedules: {
    subject_id: string;
    exam_date: string;
    paper_label: string;
    target_grade: string;
  }[];
  activePlan: {
    title: string;
    summary: string;
    strategy_notes: string;
    start_date: string;
    hours_per_week: number;
  } | null;
  currentItems: {
    month_key: string;
    month_label: string;
    milestone_focus: string;
    subject_id: string;
    syllabus_topic_code: string;
    topic_title: string;
    completed: boolean;
    priority: string;
  }[];
  history: { role: 'user' | 'assistant'; content: string }[];
}) {
  const ai = getClient();

  const syllabusSummaries: string[] = [];

  for (const subj of params.subjects) {
    const parsedTopics = db
      .prepare('SELECT topic_code, title, description FROM syllabus_topics WHERE subject_id = ? ORDER BY sort_order ASC')
      .all(subj.id) as { topic_code: string; title: string; description: string }[];

    if (parsedTopics.length > 0) {
      syllabusSummaries.push(
        `Subject "${subj.name}" (${subj.code}) [subjectId="${subj.id}"]:\n` +
          parsedTopics.map((t) => `  - ${t.topic_code} ${t.title}: ${t.description}`).join('\n')
      );
    } else {
      const sylDoc = db
        .prepare("SELECT id, title FROM documents WHERE subject_id = ? AND section = 'syllabus' ORDER BY created_at DESC LIMIT 1")
        .get(subj.id) as { id: string; title: string } | undefined;

      if (sylDoc) {
        const extracted = getDocumentText(sylDoc.id, 10000);
        syllabusSummaries.push(
          extracted.length >= 120
            ? `Subject "${subj.name}" (${subj.code}) [subjectId="${subj.id}"] Syllabus PDF "${sylDoc.title}":\n${extracted}`
            : `Subject "${subj.name}" (${subj.code}) [subjectId="${subj.id}"]: Syllabus PDF "${sylDoc.title}" uploaded — use official Cambridge AS Level ${subj.name} (${subj.code}) topics.`
        );
      } else {
        syllabusSummaries.push(
          `Subject "${subj.name}" (${subj.code}) [subjectId="${subj.id}"]: Use official Cambridge International AS Level ${subj.name} (${subj.code}) syllabus topics.`
        );
      }
    }
  }

  const sortedDates = params.examSchedules
    .map((e) => e.exam_date)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const latestExam = sortedDates[sortedDates.length - 1] || '';
  const monthWindows = latestExam ? enumerateMonthWindows(params.startDate, latestExam) : [];

  const currentPlanSummary = params.activePlan
    ? `Active Plan "${params.activePlan.title}" (Start ${params.activePlan.start_date}, ${params.activePlan.hours_per_week}h/wk):\n` +
      params.currentItems
        .slice(0, 60)
        .map(
          (it) =>
            `  - [${it.month_key}] (${it.subject_id}) ${it.syllabus_topic_code} ${it.topic_title} [${it.completed ? 'DONE' : 'TODO'}, ${it.priority}]`
        )
        .join('\n')
    : 'No active monthly plan saved yet.';

  const examContext =
    params.examSchedules.length > 0
      ? params.examSchedules
          .map((e) => `- ${e.subject_id}: Exam ${e.exam_date} (${e.paper_label}, target ${e.target_grade})`)
          .join('\n')
      : 'No exam dates saved yet.';

  const historyText = params.history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Student' : 'Study Planner AI'}: ${m.content}`)
    .join('\n\n');

  const prompt = `You are the student's personal Cambridge International AS Level AI Study Planner Mentor inside an interactive planning chat box.
Your superpower is illustrating the student's monthly goals clearly—breaking down each month visually across all active subjects (Economics 9708, Islamic Studies 9488, Thinking Skills 9694) with concrete targets, proportional hours/share, and past-paper milestones.

Current Date / Start Date: ${params.startDate}
Weekly Capacity: ${params.hoursPerWeek} hours/week

Saved Exam Dates:
${examContext}

Available Month Windows (if exam dates are set):
${monthWindows.length > 0 ? monthWindows.map((m) => `- ${m.monthKey} (${m.monthLabel})`).join('\n') : 'Determine sensible 3-6 monthly windows starting from ' + params.startDate + ' if no exam dates are specified.'}

Syllabi Across All 3 Subjects:
${syllabusSummaries.join('\n\n')}

Current Saved Monthly Checklist:
${currentPlanSummary}

${historyText ? `Recent Chat History:\n${historyText}\n\n` : ''}Student's Latest Message:
"${params.userMessage}"

INSTRUCTIONS:
1. Respond warmly, clearly, and concisely in "reply" using helpful Markdown (bullet points or bold highlights where clear), grounded in their Cambridge AS Level syllabi and exam dates. Never just say "Here is an illustration" without also giving clear written guidance AND populating "illustratedMonths"!
2. ALWAYS populate "illustratedMonths" (at least 2-6 month objects covering their active months) with vivid visual month cards showing:
   - monthKey ("YYYY-MM") & monthLabel (e.g. "January 2026")
   - phase: "foundation" | "consolidation" | "revision"
   - headlineGoal: crisp 1-sentence overarching goal for that month
   - targetHours: estimated monthly study hours (roughly hoursPerWeek * 4)
   - checkpointTarget: concrete end-of-month milestone test/essay check
   - subjectBreakdown: entries for EVERY active subject (using EXACT subjectId: "${params.subjects.map((s) => s.id).join('", "')}") whose exam is not yet passed, with sharePercent (summing to ~100 across subjects in that month), a specific monthlyGoal sentence, and 2–4 keyTopics (syllabus topic codes/titles).
3. If the student mentions any new or updated exam dates in their message, return them in "detectedExamDates" (YYYY-MM-DD).
4. Set "shouldUpdatePlan" to true whenever the student asks to build, generate, rebuild, adjust, or rebalance their actual checklist—or if no active plan exists yet—and supply the complete "updatedPlan" object (title, summary, strategyNotes, months with detailed checklist items) so the interactive checklist syncs immediately. If the student is just asking a quick question about an existing plan, set "shouldUpdatePlan" to false.`;

  const contents: Array<{ text: string }> = [{ text: prompt }];

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: { parts: contents },
      config: {
        ...thinkingConfigFor(model, 'low'),
        maxOutputTokens: 8192,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            shouldUpdatePlan: { type: Type.BOOLEAN },
            detectedExamDates: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  subjectId: { type: Type.STRING },
                  examDate: { type: Type.STRING },
                  paperLabel: { type: Type.STRING },
                  targetGrade: { type: Type.STRING },
                },
                required: ['subjectId', 'examDate'],
              },
            },
            illustratedMonths: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  monthKey: { type: Type.STRING },
                  monthLabel: { type: Type.STRING },
                  phase: { type: Type.STRING },
                  headlineGoal: { type: Type.STRING },
                  targetHours: { type: Type.INTEGER },
                  checkpointTarget: { type: Type.STRING },
                  subjectBreakdown: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        subjectId: { type: Type.STRING },
                        subjectName: { type: Type.STRING },
                        sharePercent: { type: Type.INTEGER },
                        monthlyGoal: { type: Type.STRING },
                        keyTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                      required: ['subjectId', 'subjectName', 'sharePercent', 'monthlyGoal', 'keyTopics'],
                    },
                  },
                },
                required: [
                  'monthKey',
                  'monthLabel',
                  'phase',
                  'headlineGoal',
                  'targetHours',
                  'checkpointTarget',
                  'subjectBreakdown',
                ],
              },
            },
            updatedPlan: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                summary: { type: Type.STRING },
                strategyNotes: { type: Type.STRING },
                months: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      monthKey: { type: Type.STRING },
                      monthLabel: { type: Type.STRING },
                      milestoneFocus: { type: Type.STRING },
                      items: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            subjectId: { type: Type.STRING },
                            syllabusTopicCode: { type: Type.STRING },
                            topicTitle: { type: Type.STRING },
                            subtopics: { type: Type.ARRAY, items: { type: Type.STRING } },
                            studyFocus: { type: Type.STRING },
                            pastPaperPractice: { type: Type.STRING },
                            priority: { type: Type.STRING },
                          },
                          required: [
                            'subjectId',
                            'syllabusTopicCode',
                            'topicTitle',
                            'subtopics',
                            'studyFocus',
                            'pastPaperPractice',
                            'priority',
                          ],
                        },
                      },
                    },
                    required: ['monthKey', 'monthLabel', 'milestoneFocus', 'items'],
                  },
                },
              },
            },
          },
          required: ['reply', 'shouldUpdatePlan', 'illustratedMonths'],
        },
      },
    })
  );

  return parseGeminiJson(response.text, {
    reply: '',
    shouldUpdatePlan: false,
    illustratedMonths: [],
  }) as {
    reply: string;
    shouldUpdatePlan: boolean;
    detectedExamDates?: {
      subjectId: string;
      examDate: string;
      paperLabel?: string;
      targetGrade?: string;
    }[];
    illustratedMonths: {
      monthKey: string;
      monthLabel: string;
      phase: 'foundation' | 'consolidation' | 'revision';
      headlineGoal: string;
      targetHours: number;
      checkpointTarget: string;
      subjectBreakdown: {
        subjectId: string;
        subjectName: string;
        sharePercent: number;
        monthlyGoal: string;
        keyTopics: string[];
      }[];
    }[];
    updatedPlan?: {
      title?: string;
      summary?: string;
      strategyNotes?: string;
      months?: {
        monthKey: string;
        monthLabel: string;
        milestoneFocus: string;
        items: {
          subjectId: string;
          syllabusTopicCode: string;
          topicTitle: string;
          subtopics: string[];
          studyFocus: string;
          pastPaperPractice: string;
          priority: string;
        }[];
      }[];
    };
  };
}

const DIAGRAM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    kind: { type: Type.STRING },
    title: { type: Type.STRING },
    caption: { type: Type.STRING },
    xLabel: { type: Type.STRING },
    yLabel: { type: Type.STRING },
    leftLabel: { type: Type.STRING },
    rightLabel: { type: Type.STRING },
    points: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          value: { type: Type.NUMBER },
          highlight: { type: Type.STRING },
        },
        required: ['label', 'value'],
      },
    },
  },
  required: ['kind', 'title', 'caption'],
};

const DETAILED_SECTION_ITEM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    numberLabel: { type: Type.STRING },
    heading: { type: Type.STRING },
    paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
    coursebookDefinition: {
      type: Type.STRING,
      description: 'Exact Cambridge coursebook/syllabus definition for this sub-concept (rendered in spiral-bound notepad)',
    },
    exampleBox: {
      type: Type.OBJECT,
      description: 'Concrete textbook or empirical worked example illustrating this section',
      properties: {
        label: { type: Type.STRING },
        text: { type: Type.STRING },
        isInternetSource: { type: Type.BOOLEAN },
      },
      required: ['text'],
    },
    msTopicalBox: {
      type: Type.OBJECT,
      description: 'Section-specific Mark Scheme & Topical Question triggers for self-testing',
      properties: {
        label: { type: Type.STRING },
        year: { type: Type.STRING },
        points: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['points'],
    },
    verbatimQuotes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          quote: { type: Type.STRING },
          source: { type: Type.STRING },
          isInternetSource: { type: Type.BOOLEAN },
        },
        required: ['quote', 'source'],
      },
    },
    bulletPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
    keyTerms: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          term: { type: Type.STRING },
          exactDefinition: { type: Type.STRING },
        },
        required: ['term', 'exactDefinition'],
      },
    },
  },
  required: ['numberLabel', 'heading', 'paragraphs', 'bulletPoints'],
};

const DETAILED_SECTIONS_BATCH_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    sections: {
      type: Type.ARRAY,
      items: DETAILED_SECTION_ITEM_SCHEMA,
    },
  },
  required: ['sections'],
};

const COMPILED_NOTE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    templateId: { type: Type.STRING },
    chapterBadge: { type: Type.STRING },
    title: { type: Type.STRING },
    subjectName: { type: Type.STRING },
    subjectCode: { type: Type.STRING },
    depthTarget: { type: Type.STRING, enum: ['2x', '2.5x', '3x', '3.5x'] },
    topicPriority: { type: Type.STRING, enum: ['Very high', 'High', 'Moderate'] },
    coreDefinitionTitle: { type: Type.STRING },
    coreDefinition: { type: Type.STRING },
    formulaOrPrinciple: { type: Type.STRING },
    primarySectionTitle: { type: Type.STRING },
    primaryIntro: { type: Type.STRING },
    detailedSections: {
      type: Type.ARRAY,
      items: DETAILED_SECTION_ITEM_SCHEMA,
    },
    classificationTable: {
      type: Type.OBJECT,
      properties: {
        headers: { type: Type.ARRAY, items: { type: Type.STRING } },
        rows: {
          type: Type.ARRAY,
          items: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
      },
      required: ['headers', 'rows'],
    },
    slopeOrNuanceCallout: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        summary: { type: Type.STRING },
        diagram: DIAGRAM_SCHEMA,
        annotations: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['title', 'summary', 'diagram', 'annotations'],
    },
    trOrMechanismSection: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        columns: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              heading: { type: Type.STRING },
              trend: { type: Type.STRING },
              bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['heading', 'trend', 'bullets'],
          },
        },
        diagram: DIAGRAM_SCHEMA,
      },
      required: ['title', 'columns'],
    },
    determinantsSection: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              heading: { type: Type.STRING },
              explanation: { type: Type.STRING },
              contrastPair: { type: Type.STRING },
            },
            required: ['heading', 'explanation'],
          },
        },
      },
      required: ['title', 'items'],
    },
    realWorldCaseStudy: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        narrative: { type: Type.STRING },
        keyFigures: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING },
              value: { type: Type.STRING },
            },
            required: ['label', 'value'],
          },
        },
        impactBullets: { type: Type.ARRAY, items: { type: Type.STRING } },
        isInternetSource: { type: Type.BOOLEAN },
        diagram: DIAGRAM_SCHEMA,
      },
      required: ['title', 'subtitle', 'narrative', 'keyFigures', 'impactBullets'],
    },
    scholarsLens: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        quoteOrPrinciple: { type: Type.STRING },
        whyItMatters: { type: Type.STRING },
      },
      required: ['title', 'quoteOrPrinciple', 'whyItMatters'],
    },
    examinerNotesSection: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        markSchemeTable: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              questionFocus: { type: Type.STRING },
              indicativeContent: { type: Type.STRING },
              marks: { type: Type.STRING },
            },
            required: ['questionFocus', 'indicativeContent', 'marks'],
          },
        },
        strongCandidatesDoWell: { type: Type.ARRAY, items: { type: Type.STRING } },
        commonCandidatePitfalls: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['title', 'markSchemeTable', 'strongCandidatesDoWell', 'commonCandidatePitfalls'],
    },
    internetSupplement: {
      type: Type.OBJECT,
      properties: {
        disclaimer: { type: Type.STRING },
        explanatoryWalkthroughs: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              intuition: { type: Type.STRING },
              sourceLabel: { type: Type.STRING },
            },
            required: ['title', 'intuition'],
          },
        },
        realWorldExamples: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              summary: { type: Type.STRING },
              sourceLabel: { type: Type.STRING },
            },
            required: ['title', 'summary'],
          },
        },
      },
      required: ['disclaimer', 'explanatoryWalkthroughs', 'realWorldExamples'],
    },
    stickyNotes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          kind: {
            type: Type.STRING,
            enum: [
              'topical_question',
              'specimen_question',
              'examiner_report',
              'economist_insight',
              'internet_resource',
              'mark_scheme',
            ],
          },
          title: { type: Type.STRING },
          year: { type: Type.STRING },
          sourceLabel: { type: Type.STRING },
          isInternetSource: { type: Type.BOOLEAN },
          content: { type: Type.STRING },
          points: { type: Type.ARRAY, items: { type: Type.STRING } },
          anchorSection: {
            type: Type.STRING,
            enum: ['definition', 'primary', 'mechanism', 'determinants', 'case_study', 'examiner'],
          },
        },
        required: ['id', 'kind', 'title', 'content', 'points', 'anchorSection'],
      },
    },
  },
  required: [
    'templateId',
    'chapterBadge',
    'title',
    'subjectName',
    'subjectCode',
    'coreDefinitionTitle',
    'coreDefinition',
    'formulaOrPrinciple',
    'primarySectionTitle',
    'primaryIntro',
    'detailedSections',
    'classificationTable',
    'slopeOrNuanceCallout',
    'trOrMechanismSection',
    'determinantsSection',
    'realWorldCaseStudy',
    'scholarsLens',
    'examinerNotesSection',
    'stickyNotes',
  ],
};

function extractGroundingSources(
  response: GenerateContentResponse
): { title: string; url: string; domain?: string }[] {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: { title: string; url: string; domain?: string }[] = [];
  for (const chunk of chunks) {
    const uri = chunk.web?.uri;
    const title = chunk.web?.title;
    if (uri && !seen.has(uri) && (uri.startsWith('https://') || uri.startsWith('http://'))) {
      seen.add(uri);
      let domain = '';
      try {
        domain = new URL(uri).hostname.replace(/^www\./, '');
      } catch {
        domain = '';
      }
      sources.push({
        title: title || domain || 'Verified Reference',
        url: uri,
        domain,
      });
    }
  }
  return sources.slice(0, 8);
}

async function researchTopicExplanatoryMaterial(params: {
  subjectName: string;
  subjectCode: string;
  topicPrompt: string;
  instruction?: string;
}): Promise<{ explanatoryText: string; webSources: { title: string; url: string; domain?: string }[] }> {
  const ai = getClient();
  const prompt = `You are a Cambridge International AS Level educational researcher for ${params.subjectName} (${params.subjectCode}).
Research high-quality EXPLANATORY MATERIAL and RELATABLE REAL-WORLD EXAMPLES (including coverage from "The Economist") for this topic:
"${params.topicPrompt}"
${params.instruction ? `Specific student focus: "${params.instruction}"\n` : ''}
CRITICAL SOURCE RULE:
- Do NOT redefine core Cambridge syllabus definitions — the student's uploaded Cambridge textbook and syllabus are the sole authority for main definitions and core concepts.
- Use Google Search to gather:
  1. Clear, intuitive step-by-step explanatory walkthroughs and chain-of-reasoning explanations that make the mechanism crystal clear.
  2. Relatable, concrete real-world stories, consumer/firm examples, policy debates, and empirical figures specifically from "The Economist" (site:economist.com or The Economist reporting) and reputable institutional sources (IMF, World Bank, Bank of England, BBC/FT/academic explainers) that a student can easily remember and cite in essays.
  3. Evaluative nuances, limitations, short-run vs long-run trade-offs, and contrasting perspectives.
- Mark clearly which facts came from "The Economist" vs other internet sources. Only include verified facts grounded in search results.`;

  try {
    const response = await callWithRetry((model) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      })
    );
    return {
      explanatoryText: (response.text ?? '').trim(),
      webSources: extractGroundingSources(response),
    };
  } catch (err) {
    console.warn('Web search enrichment skipped:', err instanceof Error ? err.message : String(err));
    return { explanatoryText: '', webSources: [] };
  }
}

function getChapterAwareDocText(documentId: string, topicPrompt: string, maxChars = 45000): string {
  const pages = db
    .prepare('SELECT page_number, content FROM document_pages WHERE document_id = ? ORDER BY page_number ASC')
    .all(documentId) as { page_number: number; content: string }[];
  if (pages.length === 0) return '';

  const fullLength = pages.reduce((acc, p) => acc + p.content.length + 16, 0);
  if (fullLength <= maxChars) {
    return pages.map((p) => `[Page ${p.page_number}]\n${p.content}`).join('\n\n');
  }

  const keywords = topicPrompt
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(
      (w) =>
        w.length >= 3 &&
        !['with', 'from', 'that', 'this', 'level', 'paper', 'notes', 'chapter', 'topic', 'and', 'the', 'for'].includes(
          w
        )
    );

  const rawScores = pages.map((p) => {
    const lower = p.content.toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      const matches = lower.split(kw).length - 1;
      if (matches > 0) score += Math.min(20, matches * 5);
    }
    return { ...p, score };
  });

  // Find peak pages and expand ±3 contiguous neighbor pages so full textbook chapters stay intact
  const sortedByScore = [...rawScores].sort((a, b) => b.score - a.score || a.page_number - b.page_number);
  const selected = new Set<number>();
  let usedChars = 0;
  const byPage = new Map(rawScores.map((p) => [p.page_number, p]));

  const tryAddPage = (pageNum: number) => {
    if (selected.has(pageNum)) return true;
    const pageObj = byPage.get(pageNum);
    if (!pageObj) return false;
    const chunkLen = pageObj.content.length + 20;
    if (usedChars + chunkLen > maxChars) return false;
    selected.add(pageNum);
    usedChars += chunkLen;
    return true;
  };

  for (const peak of sortedByScore) {
    if (peak.score <= 0 && selected.size > 0) break;
    tryAddPage(peak.page_number);
    for (let offset = 1; offset <= 3; offset++) {
      tryAddPage(peak.page_number + offset);
      tryAddPage(peak.page_number - offset);
    }
    if (usedChars >= maxChars * 0.94) break;
  }

  if (selected.size === 0) {
    return getMultiYearTopicalDocText(documentId, topicPrompt, maxChars);
  }

  return pages
    .filter((p) => selected.has(p.page_number))
    .map((p) => `[Page ${p.page_number}]\n${p.content}`)
    .join('\n\n');
}

function inferPriorityAndDepth(
  topicPrompt: string,
  syllabusTopics: {
    topic_code: string;
    title: string;
    description: string;
    priority?: string;
    depth_target?: string;
  }[]
): { depthTarget: '2x' | '2.5x' | '3x' | '3.5x'; topicPriority: 'Very high' | 'High' | 'Moderate' } {
  const qWords = topicPrompt
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);

  let bestScore = 0;
  let matched: (typeof syllabusTopics)[number] | undefined;
  for (const t of syllabusTopics) {
    const hay = `${t.topic_code} ${t.title} ${t.description}`.toLowerCase();
    let score = 0;
    for (const w of qWords) {
      if (hay.includes(w)) score += 3;
    }
    if (score > bestScore) {
      bestScore = score;
      matched = t;
    }
  }

  if (matched && bestScore >= 3) {
    const dt = matched.depth_target;
    const pr = matched.priority;
    const validDt = dt === '2x' || dt === '2.5x' || dt === '3x' || dt === '3.5x' ? dt : '2.5x';
    const validPr = pr === 'Very high' || pr === 'High' || pr === 'Moderate' ? pr : 'High';
    return { depthTarget: validDt, topicPriority: validPr };
  }

  const lower = topicPrompt.toLowerCase();
  if (/(price system|elasticity|ped|pes|yed|demand|supply|market equilibrium|macroeconom|inflation|aggregate demand|aggregate supply|unemployment|national income)/.test(lower)) {
    return { depthTarget: '3.5x', topicPriority: 'Very high' };
  }
  if (/(intervention|subsid|taxation|maximum price|minimum price|monetary|fiscal|supply.side|market failure|externality|public good|revelation|hadith|caliph|fallacy|necessary|sufficient)/.test(lower)) {
    return { depthTarget: '3x', topicPriority: 'Very high' };
  }
  if (/(basic economic|scarcity|opportunity cost|ppc|production possibility)/.test(lower)) {
    return { depthTarget: '2x', topicPriority: 'Moderate' };
  }
  return { depthTarget: '2.5x', topicPriority: 'High' };
}

export async function compileIllustratedNote(params: {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  topicPrompt: string;
  templateId: 'textbook_spread' | 'concept_atlas' | 'exam_blueprint' | 'cornell_dossier';
  documentIds: string[];
  useWebSearch?: boolean;
  depthTarget?: '2x' | '2.5x' | '3x' | '3.5x';
  topicPriority?: 'Very high' | 'High' | 'Moderate';
}) {
  const ai = getClient();

  const syllabusTopics = db
    .prepare(
      'SELECT topic_code, title, description, priority, depth_target, priority_reason FROM syllabus_topics WHERE subject_id = ? ORDER BY sort_order ASC'
    )
    .all(params.subjectId) as {
    topic_code: string;
    title: string;
    description: string;
    priority?: string;
    depth_target?: string;
    priority_reason?: string;
  }[];

  const inferred = inferPriorityAndDepth(params.topicPrompt, syllabusTopics);
  const depthTarget = params.depthTarget || inferred.depthTarget;
  const topicPriority = params.topicPriority || inferred.topicPriority;

  const depthPlan =
    depthTarget === '3.5x'
      ? { stage1Sections: '7 to 8', stage2Sections: '7 to 8', targetLabel: '3.5× Coursebook Depth (~12–16 A4 pages, 14–16 ultra-detailed sections)' }
      : depthTarget === '3x'
      ? { stage1Sections: '6 to 7', stage2Sections: '6 to 7', targetLabel: '3× Coursebook Depth (~9–12 A4 pages, 12–14 comprehensive sections)' }
      : depthTarget === '2.5x'
      ? { stage1Sections: '6', stage2Sections: '4 to 6', targetLabel: '2.5× Coursebook Depth (~7–9 A4 pages, 10–12 thorough sections)' }
      : { stage1Sections: '7 to 9', stage2Sections: '', targetLabel: '2× Coursebook Depth (~5–7 A4 pages, 7–9 comprehensive sections)' };

  // Combine explicitly selected documents with automatic syllabus, textbooks, past papers/mark schemes/examiner reports, and Extra resources
  const chosenIds = [...params.documentIds.filter(Boolean)];
  const chosenSet = new Set(chosenIds);
  if (chosenIds.length < 6) {
    const autoLibraryDocs = db
      .prepare(
        `SELECT id FROM documents
         WHERE subject_id = ? AND file_path IS NOT NULL
           AND section IN ('syllabus', 'library', 'extra', 'past_paper')
         ORDER BY
           CASE section WHEN 'syllabus' THEN 1 WHEN 'library' THEN 2 WHEN 'extra' THEN 3 ELSE 4 END,
           created_at DESC
         LIMIT 8`
      )
      .all(params.subjectId) as { id: string }[];
    for (const d of autoLibraryDocs) {
      if (!chosenSet.has(d.id) && chosenIds.length < 6) {
        chosenIds.push(d.id);
        chosenSet.add(d.id);
      }
    }
  }

  const webResearchPromise = params.useWebSearch
    ? researchTopicExplanatoryMaterial({
        subjectName: params.subjectName,
        subjectCode: params.subjectCode,
        topicPrompt: params.topicPrompt,
      })
    : Promise.resolve({ explanatoryText: '', webSources: [] as { title: string; url: string; domain?: string }[] });

  const docContexts: string[] = [];
  const pdfParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  let remainingBudget = 115000;
  for (const docId of chosenIds.slice(0, 6)) {
    if (remainingBudget <= 2000) break;
    const doc = db
      .prepare('SELECT id, title, section, category, year, session FROM documents WHERE id = ?')
      .get(docId) as
      | { id: string; title: string; section: string; category: string; year: string | null; session: string | null }
      | undefined;
    if (!doc) continue;
    await ensureDocPagesExtracted(doc.id, 550);
    const charBudget = Math.min(
      remainingBudget,
      doc.section === 'library' || doc.section === 'extra' ? 42000 : 26000
    );
    const text =
      doc.section === 'past_paper'
        ? getMultiYearTopicalDocText(doc.id, params.topicPrompt, charBudget)
        : getChapterAwareDocText(doc.id, params.topicPrompt, charBudget) || getDocumentText(doc.id, charBudget);
    if (text.length >= 150) {
      const formatted = `[Source Document: "${doc.title}" | Section: ${doc.section} | Category: ${doc.category}${doc.year ? ` | ${doc.year} ${doc.session || ''}` : ''}]\n${text}`;
      docContexts.push(formatted);
      remainingBudget -= formatted.length;
    } else {
      const built = await buildDocumentPart(doc.id, Math.min(remainingBudget, 18000));
      docContexts.push(built.textPart);
      remainingBudget -= built.textPart.length;
      if (built.pdfInlinePart) pdfParts.push(built.pdfInlinePart);
    }
  }

  const webResearch = await webResearchPromise;

  const prompt = `You are assembling an EXHAUSTIVE, coursebook-scaled Cambridge International AS Level revision study compendium for ${params.subjectName} (${params.subjectCode}) onto A4 printable paper.

Topic / Chapter Request:
"${params.topicPrompt}"

Exam Importance & Required Coursebook Depth Multiplier:
- Topic Priority: "${topicPriority}"
- Required Depth Multiplier: "${depthTarget}" -> ${depthPlan.targetLabel}
(You MUST set depthTarget="${depthTarget}" and topicPriority="${topicPriority}" in the JSON output.)

Requested Template ID: "${params.templateId}" (must be set verbatim as templateId in output).

${
  syllabusTopics.length > 0
    ? `Official Syllabus Context:\n${syllabusTopics
        .map(
          (t) =>
            `- ${t.topic_code} ${t.title} [${t.priority || 'High'} · ${t.depth_target || '2.5x'}]: ${t.description}`
        )
        .join('\n')}\n`
    : ''
}
${docContexts.length > 0 ? `Student's Uploaded Cambridge Textbooks, Syllabus, Marking Schemes, Examiner Reports & Additional Resources (e.g., The Economist):\n${docContexts.join('\n\n')}\n` : ''}
${webResearch.explanatoryText ? `Supplementary Web Search Explanatory Material (for intuition, worked examples, real-world evidence & evaluation clarity ONLY — DO NOT override textbook/syllabus definitions):\n${webResearch.explanatoryText.slice(0, 14000)}\n` : ''}

CRITICAL ANTI-SIMPLIFICATION & COURSEBOOK DEPTH RULES:
1. NEVER compress a major chapter into brief 2–3 page notes! Write with full Cambridge Coursebook depth: multi-paragraph explanations, step-by-step mathematical derivations/worked numerical examples, explicit ceteris paribus assumptions, short-run vs long-run distinctions, diagram mechanics, exceptions, and full evaluation chains.
2. DIRECTLY QUOTE THE TEXTBOOK & ADDITIONAL RESOURCES: Combine the uploaded Cambridge textbook(s), syllabus, official mark schemes, examiner reports, and extra resources (like The Economist) topic-wise into a rich, verbatim cocktail.
3. "detailedSections" (STAGE 1 — produce ${depthPlan.stage1Sections} deeply comprehensive, numbered academic sections starting at "1.", "2.", "3.", ...):
   - Every section MUST contain 3 to 5 substantial, analytical paragraphs (no thin one-line summaries!), preserving every concept, caveat, and mechanism from the textbook.
   - Include "coursebookDefinition" (concise exact Cambridge textbook/syllabus definition for that section's core concept, rendered in a spiral-bound Coursebook Definition notepad!).
   - Include "exampleBox" (concrete real-world or worked numerical illustration for that section, rendered in a distinct purple frame — set "isInternetSource": true if sourced from web rather than uploaded textbook).
   - Include "msTopicalBox" (2–4 crisp Cambridge Mark Scheme / Topical Past Paper points & year reference for that section, rendered in a paperclip MS/Topical Qs card!).
   - Include "verbatimQuotes" with exact verbatim passages/definitions copied directly from the uploaded Textbook, Syllabus, Mark Scheme, or Economist/extra articles (with clear "source" label!).
   - Include "keyTerms" with exact textbook/syllabus definitions and thorough "bulletPoints" detailing steps, conditions, mathematical links, and exceptions.
4. Also complete every structured block exhaustively:
   - Core Syllabus Definition & Formula/Principle (exact textbook/syllabus wording).
   - Classification Table (3–4 crisp columns × 5–6 detailed rows).
   - Slope / Nuance Callout with a declarative SVG diagram spec ("kind" must be one of: "demand_elasticity", "tr_curve", "comparison_bars", "cycle_flow", "balance_scale", "concept_tree").
   - Analytical Mechanism / 3-Column Comparison ("trend": "up" | "flat" | "down") + optional diagram.
   - Determinants / Core Factors (5–6 detailed items with contrastPair).
   - Real-World Case Study / Economist Essay Evidence with exact empirical numbers ("keyFigures") + impactBullets.
   - Scholar's Lens (authentic foundational theorist/principle).
   - Official Cambridge Mark Scheme & Principal Examiner Notes (4–6 rows in markSchemeTable + 4 strong candidate practices + 4 examiner-report pitfalls).
5. Pinned Sticky Notes ("stickyNotes" — 5 to 6 sticky notes attached across anchorSections "definition", "primary", "mechanism", "determinants", "case_study", "examiner"):
   - Include verbatim "topical_question", "specimen_question", "examiner_report", "economist_insight" (specific countries, everyday goods, firms, policies & figures for 8/12/20-mark essays), and "mark_scheme".
   - If Web Search is used, add at least one "internet_resource" sticky note ("isInternetSource": true).
6. STRICT SOURCE HIERARCHY & TRANSPARENT INTERNET MARKING (CRITICAL):
   - Main definitions ("coreDefinition", "formulaOrPrinciple", "coursebookDefinition", "keyTerms"), core syllabus concepts, and formal classifications MUST come strictly from the uploaded Cambridge Textbook and Official Syllabus.
   - NEVER present internet-sourced explanations or examples as if they are from the Cambridge textbook! Clearly mark web-sourced items with "isInternetSource": true and populate "internetSupplement".`;

  const contents: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: prompt },
    ...pdfParts,
  ];

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: { parts: contents },
      config: {
        ...thinkingConfigFor(model, 'low'),
        maxOutputTokens: 32768,
        responseMimeType: 'application/json',
        responseSchema: COMPILED_NOTE_SCHEMA,
      },
    })
  );

  const compiled = parseGeminiJson(response.text, {} as Record<string, unknown>);
  compiled.depthTarget = depthTarget;
  compiled.topicPriority = topicPriority;
  if (compiled.splitRatio === undefined) {
    compiled.splitRatio = 65; // Default 65% Notes / 35% Margin Sheet
  }

  // STAGE 2 DEEP COURSEBOOK EXPANSION for High / Very high topics (2.5x, 3x, 3.5x)
  const existingSections = Array.isArray(compiled.detailedSections)
    ? (compiled.detailedSections as { numberLabel?: string; heading?: string }[])
    : [];
  if (depthTarget !== '2x' && depthPlan.stage2Sections) {
    try {
      const coveredHeadings = existingSections.map((s) => `${s.numberLabel || ''} ${s.heading || ''}`.trim());
      const startNum = existingSections.length + 1;
      const stage2Prompt = `You are continuing an exhaustive Cambridge International AS Level ${params.subjectName} (${params.subjectCode}) coursebook compendium on:
"${params.topicPrompt}"
Priority: "${topicPriority}" | Target Depth: "${depthTarget}" (${depthPlan.targetLabel}).

Sections ALREADY written in Part 1 (DO NOT repeat these headings — expand into the NEXT set of subtopics, derivations, worked numericals, diagrams, edge cases, policy applications, and evaluative extensions):
${coveredHeadings.map((h) => `- ${h}`).join('\n')}

${docContexts.length > 0 ? `Primary Cambridge Source Texts (use verbatim quotes & deep textbook detail):\n${docContexts.join('\n\n').slice(0, 65000)}\n` : ''}
${webResearch.explanatoryText ? `Supplementary Web / Economist Insights (mark isInternetSource: true when used):\n${webResearch.explanatoryText.slice(0, 8000)}\n` : ''}

Write ${depthPlan.stage2Sections} ADDITIONAL ultra-detailed continuation sections numbered sequentially starting from "${startNum}.", "${startNum + 1}.", ...
For EVERY continuation section:
- Include 3 to 5 rich academic paragraphs covering textbook mechanisms, mathematical calculations/worked examples, exceptions, time-period analysis (short-run vs long-run), and evaluation chains.
- Populate "coursebookDefinition" where a key concept/rule is introduced.
- Populate "exampleBox" with a concrete coursebook or Economist worked illustration (set isInternetSource: true if from web).
- Populate "msTopicalBox" with 2–3 exact Mark Scheme / Past Paper question triggers & years.
- Populate "verbatimQuotes" and detailed "bulletPoints".`;

      const stage2Response = await callWithRetry((model) =>
        ai.models.generateContent({
          model,
          contents: stage2Prompt,
          config: {
            ...thinkingConfigFor(model, 'low'),
            maxOutputTokens: 32768,
            responseMimeType: 'application/json',
            responseSchema: DETAILED_SECTIONS_BATCH_SCHEMA,
          },
        })
      );

      const stage2Parsed = parseGeminiJson(stage2Response.text, { sections: [] as Record<string, unknown>[] });
      if (Array.isArray(stage2Parsed.sections) && stage2Parsed.sections.length > 0) {
        const merged = [...existingSections, ...stage2Parsed.sections].map((sec, idx) => ({
          ...sec,
          numberLabel: `${idx + 1}.`,
        }));
        compiled.detailedSections = merged;
      }
    } catch (err) {
      console.warn('Stage 2 deep expansion skipped:', err instanceof Error ? err.message : String(err));
    }
  }

  if (webResearch.webSources.length > 0) {
    compiled.webSources = webResearch.webSources;
  }
  return compiled;
}

export async function editCompiledIllustratedNote(params: {
  currentNote: Record<string, unknown>;
  instruction: string;
  useWebSearch?: boolean;
}) {
  const ai = getClient();
  const webResearch = params.useWebSearch
    ? await researchTopicExplanatoryMaterial({
        subjectName: String(params.currentNote.subjectName || 'Cambridge AS Subject'),
        subjectCode: String(params.currentNote.subjectCode || ''),
        topicPrompt: String(params.currentNote.title || params.instruction),
        instruction: params.instruction,
      })
    : { explanatoryText: '', webSources: [] as { title: string; url: string; domain?: string }[] };

  const prompt = `You are editing a student's compiled Cambridge International AS Level Concept Notes A4 sheet and/or switching its visual template based on their exact request.

Current Compiled Note JSON (contains full textbook notes, detailedSections, stickyNotes, and templateId):
${JSON.stringify(params.currentNote, null, 2).slice(0, 90000)}

Student's Edit Instruction:
"${params.instruction}"
${webResearch.explanatoryText ? `\nSupplementary Web Search Explanatory Material (for intuition, relatable The Economist examples & evaluative clarity ONLY — MUST be clearly marked as internet/non-textbook):\n${webResearch.explanatoryText.slice(0, 9000)}\n` : ''}
Rules:
- Apply ONLY what the student asked to change (never oversimplify, truncate, or strip away detailedSections, coursebookDefinition, exampleBox, msTopicalBox, verbatimQuotes, or stickyNotes).
- Keep all main definitions and core concepts strictly faithful to the uploaded Cambridge textbook & syllabus.
- Any explanation, quote, sticky note, or relatable "The Economist" example added from the internet MUST be explicitly marked with "isInternetSource": true (or placed inside "internetSupplement") so the student sees it is NOT textbook-based.
- Valid templateId values: "textbook_spread", "concept_atlas", "exam_blueprint", "cornell_dossier".
- Preserve all untouched sections, depthTarget, topicPriority, internetSupplement, and stickyNotes accurately.
- Return a brief conversational confirmation in "assistantReply" alongside the complete updated "updatedNote" object.`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        ...thinkingConfigFor(model, 'low'),
        maxOutputTokens: 32768,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            assistantReply: { type: Type.STRING },
            updatedNote: COMPILED_NOTE_SCHEMA,
          },
          required: ['assistantReply', 'updatedNote'],
        },
      },
    })
  );

  const parsed = parseGeminiJson(response.text, {
    assistantReply: 'Updated note.',
    updatedNote: params.currentNote,
  }) as {
    assistantReply: string;
    updatedNote: Record<string, unknown>;
  };

  if (parsed.updatedNote) {
    const layoutKeys = [
      'paperStyle',
      'splitFlipped',
      'splitRatio',
      'paperOrientation',
      'accentColor',
      'stickyColor',
      'marginScratchpad',
      'webSources',
      'depthTarget',
      'topicPriority',
    ];
    for (const k of layoutKeys) {
      if (params.currentNote[k] !== undefined && parsed.updatedNote[k] === undefined) {
        parsed.updatedNote[k] = params.currentNote[k];
      }
    }
    if (webResearch.webSources.length > 0) {
      const existing = Array.isArray(parsed.updatedNote.webSources)
        ? (parsed.updatedNote.webSources as { title: string; url: string; domain?: string }[])
        : [];
      const merged = [...existing];
      const seen = new Set(existing.map((s) => s.url));
      for (const ws of webResearch.webSources) {
        if (!seen.has(ws.url)) {
          seen.add(ws.url);
          merged.push(ws);
        }
      }
      parsed.updatedNote.webSources = merged.slice(0, 10);
    }
  }

  return parsed;
}

export async function generateStudiedTopicQuiz(params: {
  studiedTopics: {
    id: string;
    subject_id: string;
    subject_name: string;
    subject_code: string;
    syllabus_topic_code: string;
    topic_title: string;
    subtopics: string[];
    study_focus: string;
  }[];
  questionCount?: number;
}) {
  const ai = getClient();
  const count = Math.min(8, Math.max(4, params.questionCount || 6));

  // Pull brief uploaded notes/syllabus snippets for the ticked subjects to enrich accuracy
  const uniqueSubjects = Array.from(new Set(params.studiedTopics.map((t) => t.subject_id)));
  const resourceSnippets: string[] = [];
  for (const sid of uniqueSubjects.slice(0, 3)) {
    const pages = db
      .prepare(
        `SELECT d.title, dp.content FROM document_pages dp
         JOIN documents d ON d.id = dp.document_id
         WHERE d.subject_id = ? AND dp.page_number <= 3
         ORDER BY d.created_at DESC LIMIT 4`
      )
      .all(sid) as { title: string; content: string }[];
    for (const p of pages) {
      if (p.content?.trim()) {
        resourceSnippets.push(`[${sid} · "${p.title}"] ${p.content.slice(0, 700)}`);
      }
    }
  }

  const topicsList = params.studiedTopics
    .map(
      (t, idx) =>
        `${idx + 1}. Subject: ${t.subject_name} (${t.subject_code}, id="${t.subject_id}") | Code: "${t.syllabus_topic_code}" | Topic: "${t.topic_title}" | Subtopics: ${t.subtopics.join(', ') || 'Core syllabus concepts'} | Focus: ${t.study_focus}`
    )
    .join('\n');

  const prompt = `You are designing a fast-paced, genuinely fun quiz-show round inside "IQ Level Games" for a Cambridge International AS Level student.

CRITICAL RULE: Generate ALL ${count} questions STRICTLY AND EXCLUSIVELY from the student's ticked/studied topics listed below. NEVER include questions about any topic not listed below!

Studied Topics Ticked by Student:
${topicsList}

${resourceSnippets.length > 0 ? `Relevant Reference Excerpts from Student's Library:\n${resourceSnippets.join('\n')}\n` : ''}

Style Rules (make it feel like a fun game show, NOT a dry school worksheet!):
- Keep each question punchy, lively, clever, and clear (1–3 short sentences max).
- Mix scenario twists, "spot the odd intuition", real-world examples, and quick conceptual brain-teasers on those exact studied topics.
- Provide exactly 4 crisp, plausible options per question, with 0-based "correctIndex" (0–3).
- Include a helpful "hint" (a playful clue that nudges without giving away the answer) and a concise, upbeat "funExplanation" celebrating the core insight.`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        ...thinkingConfigFor(model, 'low'),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  subjectId: { type: Type.STRING },
                  subjectName: { type: Type.STRING },
                  topicCode: { type: Type.STRING },
                  topicTitle: { type: Type.STRING },
                  question: { type: Type.STRING },
                  hint: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } },
                  correctIndex: { type: Type.INTEGER },
                  funExplanation: { type: Type.STRING },
                },
                required: [
                  'id',
                  'subjectId',
                  'subjectName',
                  'topicCode',
                  'topicTitle',
                  'question',
                  'hint',
                  'options',
                  'correctIndex',
                  'funExplanation',
                ],
              },
            },
          },
          required: ['questions'],
        },
      },
    })
  );

  return parseGeminiJson(response.text, {
    questions: [] as {
      id: string;
      subjectId: string;
      subjectName: string;
      topicCode: string;
      topicTitle: string;
      question: string;
      hint: string;
      options: string[];
      correctIndex: number;
      funExplanation: string;
    }[],
  });
}

export interface Paper1McqItem {
  questionNumber: number;
  paperRef?: string;
  topic: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: 'A' | 'B' | 'C' | 'D';
  explanation: string;
}

export async function extractPaper1Mcqs(params: {
  subjectName: string;
  subjectCode: string;
  qpDocId: string;
  msDocId?: string | null;
  count?: number;
  excludeNumbers?: number[];
}) {
  const count = Math.max(3, Math.min(20, params.count ?? 10));
  const excludeSet = new Set(params.excludeNumbers ?? []);

  const qpPages = db
    .prepare('SELECT page_number, content FROM document_pages WHERE document_id = ? ORDER BY page_number ASC')
    .all(params.qpDocId) as { page_number: number; content: string }[];
  const isCompiledPack = qpPages.length > 28;

  // 1. Check persistent cache for matching (qpDocId, msDocId)
  const cachedRows = db
    .prepare(
      `SELECT paper_ref, question_number, topic, question_text, option_a, option_b, option_c, option_d, correct_option, explanation
       FROM paper_mcq_cache
       WHERE qp_doc_id = ?
         AND ((? IS NULL AND ms_doc_id IS NULL) OR ms_doc_id = ?)
       ORDER BY created_at DESC, question_number ASC`
    )
    .all(params.qpDocId, params.msDocId ?? null, params.msDocId ?? null) as {
    paper_ref: string;
    question_number: number;
    topic: string;
    question_text: string;
    option_a: string;
    option_b: string;
    option_c: string;
    option_d: string;
    correct_option: 'A' | 'B' | 'C' | 'D';
    explanation: string;
  }[];

  if (!isCompiledPack) {
    const cachedAvailable: Paper1McqItem[] = cachedRows
      .filter((r) => !excludeSet.has(r.question_number))
      .map((r) => ({
        questionNumber: r.question_number,
        paperRef: r.paper_ref || undefined,
        topic: r.topic,
        questionText: r.question_text,
        optionA: r.option_a,
        optionB: r.option_b,
        optionC: r.option_c,
        optionD: r.option_d,
        correctOption: r.correct_option,
        explanation: r.explanation,
      }));

    if (cachedAvailable.length >= count) {
      return { questions: cachedAvailable.slice(0, count) };
    }
  } else if (excludeSet.size === 0 && cachedRows.length >= count) {
    // Initial opening of a compiled pack: serve cached set instantly if available
    const initialSet = cachedRows.slice(0, count).map((r) => ({
      questionNumber: r.question_number,
      paperRef: r.paper_ref || undefined,
      topic: r.paper_ref && !r.topic.includes(r.paper_ref) ? `${r.paper_ref} · ${r.topic}` : r.topic,
      questionText: r.question_text,
      optionA: r.option_a,
      optionB: r.option_b,
      optionC: r.option_c,
      optionD: r.option_d,
      correctOption: r.correct_option,
      explanation: r.explanation,
    }));
    return { questions: initialSet };
  }

  const ai = getClient();
  let targetPaperRef = '';
  let qp: { textPart: string; pdfInlinePart: { inlineData: { mimeType: string; data: string } } | null };
  let ms: { textPart: string; pdfInlinePart: { inlineData: { mimeType: string; data: string } } | null } | null = null;

  if (isCompiledPack) {
    const segments = extractPaperSegmentsFromPages(qpPages, 38000);
    const cachedByRef = new Map<string, number>();
    for (const r of cachedRows) {
      cachedByRef.set(r.paper_ref, (cachedByRef.get(r.paper_ref) || 0) + 1);
    }
    const unsampled = segments.filter((s) => (cachedByRef.get(s.ref) || 0) < count);
    const pool = unsampled.length > 0 ? unsampled : segments;
    const chosenSeg = pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : null;

    if (chosenSeg) {
      targetPaperRef = chosenSeg.ref;
      qp = {
        textPart: `Compiled Question Paper Pack — Paper Segment: ${chosenSeg.ref}\n${chosenSeg.text}`,
        pdfInlinePart: null,
      };
      if (params.msDocId) {
        const msPages = db
          .prepare('SELECT page_number, content FROM document_pages WHERE document_id = ? ORDER BY page_number ASC')
          .all(params.msDocId) as { page_number: number; content: string }[];
        const matchedMs = msPages.length > 20 ? findMatchingSupportSegment(chosenSeg, msPages, 16000) : null;
        ms = matchedMs
          ? { textPart: matchedMs, pdfInlinePart: null }
          : await buildDocumentPart(params.msDocId, 16000, { compactPaper: true, isMarkScheme: true });
      }
    } else {
      qp = await buildDocumentPart(params.qpDocId, 44000, { compactPaper: true });
      ms = params.msDocId
        ? await buildDocumentPart(params.msDocId, 16000, { compactPaper: true, isMarkScheme: true })
        : null;
    }
  } else {
    qp = await buildDocumentPart(params.qpDocId, 44000, { compactPaper: true });
    ms = params.msDocId
      ? await buildDocumentPart(params.msDocId, 16000, { compactPaper: true, isMarkScheme: true })
      : null;
  }

  const extractTarget = Math.min(20, Math.max(count, 15));
  const refCachedNums = cachedRows
    .filter((r) => r.paper_ref === targetPaperRef)
    .map((r) => r.question_number);
  const allExcludeNumbers = isCompiledPack
    ? Array.from(new Set(refCachedNums))
    : Array.from(new Set([...excludeSet, ...cachedRows.map((r) => r.question_number)]));
  const excludeList =
    allExcludeNumbers.length > 0
      ? `Avoid repeating these already-extracted question numbers if other questions remain in this paper section: ${allExcludeNumbers.join(', ')}.`
      : '';

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    {
      text: `You are extracting genuine Cambridge International AS Level ${params.subjectName} (${params.subjectCode}) Paper 1 Multiple Choice Questions (MCQs) from the uploaded Question Paper.

CRITICAL RULES:
1. Extract ${extractTarget} real Multiple Choice Questions verbatim from the uploaded Question Paper (keep exact wording, figures, and options A, B, C, D).
2. Prefer text-based or data-table MCQs that can be solved cleanly without requiring an unrendered graph image (or clearly transcribe any numerical table into the questionText if needed).
3. Match each questionNumber against the attached Official Mark Scheme (if provided) to lock in the exact correctOption ("A", "B", "C", or "D"). If no mark scheme is attached, solve it rigorously according to Cambridge AS Level ${params.subjectCode}.
4. Provide a concise, clear explanation stating why the correct option is right and why the key distractors are wrong, plus a short Cambridge syllabus topic tag.
5. ${excludeList || 'Pick a balanced variety of syllabus topics across the paper.'}`,
    },
    { text: `=== PAPER 1 QUESTION PAPER ===\n${qp.textPart}` },
  ];

  if (qp.pdfInlinePart) parts.push(qp.pdfInlinePart);
  if (ms) {
    parts.push({ text: `=== OFFICIAL MARK SCHEME ===\n${ms.textPart}` });
    if (ms.pdfInlinePart) parts.push(ms.pdfInlinePart);
  }

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        ...thinkingConfigFor(model, 'low'),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  questionNumber: { type: Type.INTEGER },
                  topic: { type: Type.STRING },
                  questionText: { type: Type.STRING },
                  optionA: { type: Type.STRING },
                  optionB: { type: Type.STRING },
                  optionC: { type: Type.STRING },
                  optionD: { type: Type.STRING },
                  correctOption: { type: Type.STRING, enum: ['A', 'B', 'C', 'D'] },
                  explanation: { type: Type.STRING },
                },
                required: [
                  'questionNumber',
                  'topic',
                  'questionText',
                  'optionA',
                  'optionB',
                  'optionC',
                  'optionD',
                  'correctOption',
                  'explanation',
                ],
              },
            },
          },
          required: ['questions'],
        },
      },
    })
  );

  const parsed = parseGeminiJson<{ questions: Paper1McqItem[] }>(response.text, { questions: [] });
  const freshQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];

  if (freshQuestions.length > 0) {
    const upsertCache = db.prepare(`
      INSERT INTO paper_mcq_cache (
        id, qp_doc_id, ms_doc_id, paper_ref, question_number, topic, question_text,
        option_a, option_b, option_c, option_d, correct_option, explanation
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(qp_doc_id, paper_ref, question_number) DO UPDATE SET
        ms_doc_id = excluded.ms_doc_id,
        topic = excluded.topic,
        question_text = excluded.question_text,
        option_a = excluded.option_a,
        option_b = excluded.option_b,
        option_c = excluded.option_c,
        option_d = excluded.option_d,
        correct_option = excluded.correct_option,
        explanation = excluded.explanation
    `);

    for (const q of freshQuestions) {
      if (typeof q.questionNumber !== 'number' || !q.questionText) continue;
      upsertCache.run(
        crypto.randomUUID(),
        params.qpDocId,
        params.msDocId ?? null,
        targetPaperRef,
        q.questionNumber,
        q.topic || 'Syllabus',
        q.questionText,
        q.optionA || '',
        q.optionB || '',
        q.optionC || '',
        q.optionD || '',
        (['A', 'B', 'C', 'D'].includes(q.correctOption) ? q.correctOption : 'A'),
        q.explanation || ''
      );
    }
  }

  const taggedFresh = freshQuestions.map((q) => ({
    ...q,
    paperRef: targetPaperRef || undefined,
    topic: targetPaperRef && !q.topic?.includes(targetPaperRef) ? `${targetPaperRef} · ${q.topic || 'Syllabus'}` : q.topic,
  }));

  if (isCompiledPack) {
    return { questions: taggedFresh.slice(0, count) };
  }

  const cachedAvailable: Paper1McqItem[] = cachedRows
    .filter((r) => !excludeSet.has(r.question_number))
    .map((r) => ({
      questionNumber: r.question_number,
      paperRef: r.paper_ref || undefined,
      topic: r.topic,
      questionText: r.question_text,
      optionA: r.option_a,
      optionB: r.option_b,
      optionC: r.option_c,
      optionD: r.option_d,
      correctOption: r.correct_option,
      explanation: r.explanation,
    }));

  const combined = [...cachedAvailable];
  const seenNums = new Set(combined.map((q) => q.questionNumber));
  for (const q of taggedFresh) {
    if (!excludeSet.has(q.questionNumber) && !seenNums.has(q.questionNumber)) {
      combined.push(q);
      seenNums.add(q.questionNumber);
    }
  }

  return {
    questions: (combined.length > 0 ? combined : taggedFresh).slice(0, count),
  };
}

const TOPICAL_TEMPLATES = [
  'prism_studio',
  'citrus_botanical',
  'royal_editorial',
  'coral_pop',
  'emerald_atelier',
  'sunset_canvas',
] as const;

const TOPICAL_YEAR_ORDER: Record<string, number> = {
  '2026': 1,
  '2025': 2,
  '2024': 3,
  '2023': 4,
  '2022': 5,
  '2021': 6,
  '2020': 7,
  Specimen: 8,
};

function normalizeTopicalYear(raw: string | undefined): string {
  const s = (raw || '').trim();
  if (/specimen/i.test(s)) return 'Specimen';
  const match = s.match(/\b(202[0-6])\b/);
  if (match) return match[1];
  const shortMatch = s.match(/\b(2[0-6])\b/);
  if (shortMatch) return `20${shortMatch[1]}`;
  return s || '2026';
}

function getMultiYearTopicalDocText(documentId: string, topicPrompt: string, maxChars = 36000): string {
  const pages = db
    .prepare('SELECT page_number, content FROM document_pages WHERE document_id = ? ORDER BY page_number ASC')
    .all(documentId) as { page_number: number; content: string }[];
  if (pages.length === 0) return '';

  const fullLength = pages.reduce((acc, p) => acc + p.content.length + 16, 0);
  if (fullLength <= maxChars) {
    return pages.map((p) => `[Page ${p.page_number}]\n${p.content}`).join('\n\n');
  }

  const keywords = topicPrompt
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !['with', 'from', 'that', 'this', 'level', 'paper', 'notes'].includes(w));

  const scored = pages.map((p, idx) => {
    const lower = p.content.toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (lower.includes(kw)) score += 6;
    }
    if (/\b2026\b|\/26\b/.test(lower)) score += 5;
    else if (/\b2025\b|\/25\b/.test(lower)) score += 4;
    else if (/\b202[0-4]\b|\/2[0-4]\b/.test(lower)) score += 3;
    if (/specimen/i.test(lower)) score += 3;
    // Slight spread bonus across document so all parts stay represented
    if (idx % Math.max(1, Math.floor(pages.length / 24)) === 0) score += 2;
    return { ...p, score };
  });

  const selected = new Set<number>();
  // Pick top scored pages up to budget while preserving chronological page order
  const byScore = [...scored].sort((a, b) => b.score - a.score || a.page_number - b.page_number);
  let usedChars = 0;
  for (const item of byScore) {
    const chunkLen = item.content.length + 20;
    if (usedChars + chunkLen > maxChars) continue;
    selected.add(item.page_number);
    usedChars += chunkLen;
  }

  return pages
    .filter((p) => selected.has(p.page_number))
    .map((p) => `[Page ${p.page_number}]\n${p.content}`)
    .join('\n\n');
}

const COMPILED_TOPICAL_PACK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    templateId: {
      type: Type.STRING,
      enum: ['prism_studio', 'citrus_botanical', 'royal_editorial', 'coral_pop', 'emerald_atelier', 'sunset_canvas'],
    },
    title: { type: Type.STRING },
    topicFocus: { type: Type.STRING },
    subjectName: { type: Type.STRING },
    subjectCode: { type: Type.STRING },
    yearCoverage: { type: Type.STRING },
    overviewSummary: { type: Type.STRING },
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          year: { type: Type.STRING },
          session: { type: Type.STRING },
          paperVariant: { type: Type.STRING },
          questionNumber: { type: Type.STRING },
          topicTag: { type: Type.STRING },
          marks: { type: Type.STRING },
          questionText: { type: Type.STRING },
          stickyNoteMarkScheme: {
            type: Type.OBJECT,
            properties: {
              yearLabel: { type: Type.STRING },
              correctAnswer: { type: Type.STRING },
              markingPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
              examinerTip: { type: Type.STRING },
            },
            required: ['yearLabel', 'markingPoints'],
          },
        },
        required: [
          'id',
          'year',
          'session',
          'paperVariant',
          'questionNumber',
          'topicTag',
          'marks',
          'questionText',
          'stickyNoteMarkScheme',
        ],
      },
    },
  },
  required: ['templateId', 'title', 'topicFocus', 'subjectName', 'subjectCode', 'yearCoverage', 'overviewSummary', 'questions'],
};

function sanitizeAndSortTopicalPack(raw: Record<string, unknown>, fallbackTemplate: string) {
  const validTpl = (TOPICAL_TEMPLATES as readonly string[]).includes(String(raw.templateId))
    ? String(raw.templateId)
    : fallbackTemplate;

  const rawQuestions = Array.isArray(raw.questions) ? (raw.questions as Record<string, unknown>[]) : [];
  const normalizedQuestions = rawQuestions
    .map((q, idx) => {
      const year = normalizeTopicalYear(String(q.year || ''));
      const ms = (q.stickyNoteMarkScheme || {}) as Record<string, unknown>;
      const rawLabel = String(ms.yearLabel || '').trim();
      const yearLabel = rawLabel && rawLabel.includes(year) ? rawLabel : `${year} Mark Scheme`;
      return {
        id: String(q.id || `tq-${idx + 1}`),
        year,
        session: String(q.session || (year === 'Specimen' ? 'Specimen' : 'Cambridge Session')),
        paperVariant: String(q.paperVariant || 'Paper 1 / 2'),
        questionNumber: String(q.questionNumber || `Q${idx + 1}`),
        topicTag: String(q.topicTag || String(raw.topicFocus || 'Core Topic')),
        marks: String(q.marks || '1 mark'),
        questionText: String(q.questionText || ''),
        stickyNoteMarkScheme: {
          yearLabel,
          correctAnswer: ms.correctAnswer ? String(ms.correctAnswer) : undefined,
          markingPoints: Array.isArray(ms.markingPoints) ? ms.markingPoints.map(String).filter(Boolean) : [],
          examinerTip: ms.examinerTip ? String(ms.examinerTip) : undefined,
        },
      };
    })
    .filter((q) => q.questionText.trim().length > 0);

  normalizedQuestions.sort((a, b) => {
    const rankA = TOPICAL_YEAR_ORDER[a.year] ?? 99;
    const rankB = TOPICAL_YEAR_ORDER[b.year] ?? 99;
    if (rankA !== rankB) return rankA - rankB;
    return a.questionNumber.localeCompare(b.questionNumber, undefined, { numeric: true });
  });

  return {
    kind: 'topical_pack' as const,
    templateId: validTpl,
    title: String(raw.title || 'Topical Questions & Mark Schemes (2026–2020)'),
    topicFocus: String(raw.topicFocus || ''),
    subjectName: String(raw.subjectName || ''),
    subjectCode: String(raw.subjectCode || ''),
    yearCoverage: String(raw.yearCoverage || '2026 → 2020 Priority Sequence'),
    overviewSummary: String(raw.overviewSummary || ''),
    questions: normalizedQuestions,
  };
}

export async function compileTopicalQuestionPack(params: {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  topicPrompt: string;
  templateId: string;
  documentIds: string[];
}) {
  const ai = getClient();

  let targetDocIds = params.documentIds.filter(Boolean).slice(0, 6);
  if (targetDocIds.length === 0) {
    const autoDocs = db
      .prepare(
        `SELECT id FROM documents
         WHERE subject_id = ? AND section = 'past_paper'
           AND category IN ('question_paper', 'mark_scheme', 'specimen')
         ORDER BY created_at DESC LIMIT 6`
      )
      .all(params.subjectId) as { id: string }[];
    targetDocIds = autoDocs.map((d) => d.id);
  }

  const docContexts: string[] = [];
  const pdfParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  for (const docId of targetDocIds) {
    const doc = db
      .prepare('SELECT id, title, section, category, year, session, paper_number FROM documents WHERE id = ?')
      .get(docId) as
      | {
          id: string;
          title: string;
          section: string;
          category: string;
          year: string | null;
          session: string | null;
          paper_number: string | null;
        }
      | undefined;
    if (!doc) continue;

    await ensureDocPagesExtracted(doc.id, 300);
    const text = getMultiYearTopicalDocText(doc.id, params.topicPrompt, 42000);
    if (text.length >= 150) {
      docContexts.push(
        `[Uploaded ${doc.category.toUpperCase()} · "${doc.title}"${doc.paper_number ? ` · ${doc.paper_number}` : ''}${doc.year ? ` · ${doc.year}` : ''}${doc.session ? ` · ${doc.session}` : ''}]\n${text}`
      );
    } else {
      const built = await buildDocumentPart(doc.id, 28000, { compactPaper: true });
      docContexts.push(built.textPart);
      if (built.pdfInlinePart) pdfParts.push(built.pdfInlinePart);
    }
  }

  const syllabusTopics = db
    .prepare('SELECT topic_code, title FROM syllabus_topics WHERE subject_id = ? ORDER BY sort_order ASC')
    .all(params.subjectId) as { topic_code: string; title: string }[];

  const prompt = `You are extracting EXACT VERBATIM Cambridge International AS Level ${params.subjectName} (${params.subjectCode}) Topical Questions and Official Marking Schemes onto an A4 printable study sheet.

Topic Requested:
"${params.topicPrompt}"

Template ID (return verbatim): "${params.templateId}"

${syllabusTopics.length > 0 ? `Official Syllabus Context:\n${syllabusTopics.map((t) => `- ${t.topic_code} ${t.title}`).join('\n')}\n` : ''}
${docContexts.length > 0 ? `Student's Uploaded Past Year Question Papers, Mark Schemes, and Specimen Files:\n${docContexts.join('\n\n')}\n` : ''}

CRITICAL VERBATIM & SEQUENCE RULES:
1. STRICT 100% VERBATIM QUESTION REPRODUCTION (ZERO CHANGES):
   - Copy EVERY question word-for-word, symbol-for-symbol, and number-for-number EXACTLY as printed in the uploaded Question Paper or Specimen Paper!
   - Include ALL sub-parts (a), (b), (c), ALL numerical tables/data stimuli, and ALL MCQ options A, B, C, D verbatim. NEVER paraphrase, simplify, or shorten any question!
2. STRICT 100% VERBATIM MARKING SCHEME REPRODUCTION (ZERO CHANGES):
   - Inside "stickyNoteMarkScheme", copy the EXACT verbatim wording, bullet points, acceptable/rejected notes, AO indicative content, and answer key directly from the uploaded Official Marking Scheme for that exact paper & year!
   - Do NOT invent simplified bullet summaries when the actual Mark Scheme text is present in the uploaded PDFs.
3. STRICT YEAR PRIORITY SEQUENCE:
   Organize questions strictly newest-first:
   2026 FIRST → 2025 → 2024 → 2023 → 2022 → 2021 → 2020 AT LAST (plus Specimen after 2020 if present).
4. EXACT YEAR LABELING:
   - Every item's "year" field MUST be just the clean year token: "2026", "2025", "2024", "2023", "2022", "2021", "2020", or "Specimen".
   - Every item's "stickyNoteMarkScheme.yearLabel" MUST state the exact year explicitly, e.g. "2026 Mark Scheme".
5. Extract as many matching verbatim questions across 2026 down to 2020 as appear in the sources (aim 7–16 items).`;

  const contents: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: prompt },
    ...pdfParts,
  ];

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: { parts: contents },
      config: {
        ...thinkingConfigFor(model, 'default'),
        responseMimeType: 'application/json',
        responseSchema: COMPILED_TOPICAL_PACK_SCHEMA,
      },
    })
  );

  const parsed = parseGeminiJson(response.text, {} as Record<string, unknown>);
  return sanitizeAndSortTopicalPack(parsed, params.templateId);
}

export async function editTopicalQuestionPack(params: {
  currentPack: Record<string, unknown>;
  instruction: string;
}) {
  const ai = getClient();
  const prompt = `You are updating a student's Cambridge International AS Level Topical Question Paper & Sticky-Note Mark Scheme pack.

Current Topical Pack JSON:
${JSON.stringify(params.currentPack, null, 2).slice(0, 34000)}

Student's Instruction:
"${params.instruction}"

Rules:
- Apply ONLY what the student requested while preserving exact verbatim Question Paper wording and exact verbatim Mark Scheme points on untouched items.
- Valid templateId values: "prism_studio", "citrus_botanical", "royal_editorial", "coral_pop", "emerald_atelier", "sunset_canvas".
- Always maintain the strict 2026 → 2025 → 2024 → 2023 → 2022 → 2021 → 2020 ordering and explicit year numbers on every question and sticky-note mark scheme.
- Return a brief "assistantReply" summarizing your update and the complete "updatedPack".`;

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        ...thinkingConfigFor(model, 'low'),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            assistantReply: { type: Type.STRING },
            updatedPack: COMPILED_TOPICAL_PACK_SCHEMA,
          },
          required: ['assistantReply', 'updatedPack'],
        },
      },
    })
  );

  const parsed = parseGeminiJson(response.text, {
    assistantReply: 'Updated topical pack.',
    updatedPack: params.currentPack,
  }) as { assistantReply: string; updatedPack: Record<string, unknown> };

  const preservedPrefs: Record<string, unknown> = {};
  for (const k of ['paperStyle', 'splitFlipped', 'splitRatio', 'accentColor', 'stickyColor', 'marginScratchpad']) {
    if (params.currentPack[k] !== undefined) {
      preservedPrefs[k] = params.currentPack[k];
    }
  }

  return {
    assistantReply: parsed.assistantReply || 'Updated topical pack.',
    updatedPack: {
      ...sanitizeAndSortTopicalPack(
        parsed.updatedPack || params.currentPack,
        String(params.currentPack.templateId || 'prism_studio')
      ),
      ...preservedPrefs,
    },
  };
}




