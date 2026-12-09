import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import multer from 'multer';
import {
  createWorkspaceZip,
  deleteCloudUploadFile,
  ensureUploadFileAvailable,
  getCloudSyncDiagnostics,
  isCloudSyncEnabled,
  restoreFromCloudIfNeeded,
  restoreWorkspaceFromZip,
  runCloudSyncNow,
  scheduleCloudSync,
  syncAllWorkspaceToCloud,
  syncUploadFileToCloud,
} from './server/backup.ts';
import { db, getStorageSummary, UPLOAD_ROOT } from './server/db.ts';
import {
  analyzeSyllabusDocument,
  chatWithStudyPlanner,
  compileIllustratedNote,
  compileTopicalQuestionPack,
  editCompiledIllustratedNote,
  editTopicalQuestionPack,
  evaluateVocabPracticeSentence,
  extractPaper1Mcqs,
  extractVocabularyFromBook,
  findRelatedQuestionsAndKnowledge,
  generateEssayOutline,
  generateGapFillArguments,
  generateMarkingUnderstanding,
  generateMonthlyStudyPlan,
  generateResearchPlan,
  generateStudiedTopicQuiz,
  generateVocabLessonSession,
  prioritizeExistingSyllabusTopics,
  queryStudyAssistant,
  recommendVocabForEssay,
  reviewStudentEssay,
  selectRandomEssayQuestion,
  summarizeLectureVideo,
  summarizeUploadedDocument,
  upgradeAcademicWriting,
} from './server/gemini.ts';
import {
  buildLinkedPaperKey,
  extractPdfInitialPages,
  extractPdfPageRangeBatched,
  isPaperOneDocument,
  parseCambridgeFilename,
  resolveSafeUploadPath,
} from './server/pdf.ts';

dotenv.config();

const app = express();
app.use(express.json({ limit: '10mb' }));

function sendRouteError(res: express.Response, err: unknown) {
  const e = err as Error & { statusCode?: number };
  const status =
    typeof e?.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 600 ? e.statusCode : 500;
  res.status(status).json({ error: e?.message || 'Unexpected server error' });
}

let backgroundPdfQueue: Promise<void> = Promise.resolve();
function enqueueBackgroundPdfTask(task: () => Promise<void>) {
  backgroundPdfQueue = backgroundPdfQueue
    .then(async () => {
      await task();
      await new Promise((r) => setTimeout(r, 150));
    })
    .catch(() => undefined);
}

// Disable browser caching on API responses and mirror workspace changes to external cloud storage
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300 && !res.locals.cloudSynced) {
        scheduleCloudSync();
      }
    });
  }
  next();
});

function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function extractYoutubeId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    if (u.hostname.includes('youtu.be')) {
      return u.pathname.replace(/^\//, '').split('/')[0] || null;
    }
    if (u.hostname.includes('youtube.com')) {
      if (u.pathname.startsWith('/shorts/')) {
        return u.pathname.split('/')[2] || null;
      }
      if (u.pathname.startsWith('/embed/')) {
        return u.pathname.split('/')[2] || null;
      }
      return u.searchParams.get('v');
    }
    return null;
  } catch {
    return null;
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_ROOT);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
    cb(null, `${crypto.randomUUID()}${ext || '.pdf'}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
});

const backupUpload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: 512 * 1024 * 1024 },
});

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function serializeEssayRow(row: Record<string, unknown>) {
  return {
    id: row.id,
    subject_id: row.subject_id,
    syllabus_topic: row.syllabus_topic,
    question_text: row.question_text,
    year: row.year,
    session: row.session,
    paper_number: row.paper_number,
    variant: row.variant,
    marks: row.marks,
    source_qp_doc_id: row.source_qp_doc_id,
    source_ms_doc_id: row.source_ms_doc_id,
    source_er_doc_id: row.source_er_doc_id,
    mark_scheme_extract: row.mark_scheme_extract,
    examiner_report_extract: row.examiner_report_extract,
    understanding: parseJsonSafe(row.understanding_json as string | null, null),
    research_plan: parseJsonSafe(row.research_plan_json as string | null, null),
    outline: parseJsonSafe(row.outline_json as string | null, null),
    draft_blocks: parseJsonSafe(row.draft_blocks_json as string | null, []),
    draft_history: parseJsonSafe(row.draft_history_json as string | null, []),
    review: parseJsonSafe(row.review_json as string | null, null),
    related_questions: parseJsonSafe(row.related_questions_json as string | null, null),
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function normalizePaperTitleBase(raw: string | null | undefined): string {
  return (raw || '')
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/\b(question[\s_-]*paper|mark(?:ing)?[\s_-]*scheme|examiner[\s_-]*report|qp|ms|er)\b/gi, ' ')
    .replace(/[^a-z0-9]+/g, '');
}

function findExactPairedSupportDoc(
  qp: {
    id: string;
    subject_id: string;
    title: string;
    filename?: string | null;
    year: string | null;
    linked_paper_key: string | null;
  },
  category: 'mark_scheme' | 'examiner_report'
): { id: string } | undefined {
  const candidates = (
    category === 'mark_scheme'
      ? db.prepare(
          `SELECT id, title, filename, year, linked_paper_key
           FROM documents
           WHERE subject_id = ? AND section = 'past_paper'
             AND (category = 'mark_scheme' OR (category = 'specimen' AND LOWER(COALESCE(session, '')) LIKE '%mark%'))`
        ).all(qp.subject_id)
      : db.prepare(
          `SELECT id, title, filename, year, linked_paper_key
           FROM documents
           WHERE subject_id = ? AND section = 'past_paper' AND category = ?`
        ).all(qp.subject_id, category)
  ) as {
    id: string;
    title: string;
    filename: string | null;
    year: string | null;
    linked_paper_key: string | null;
  }[];

  const explicit = candidates.find((c) => c.linked_paper_key === `qp:${qp.id}`);
  if (explicit) return { id: explicit.id };

  const unpinned = candidates.filter(
    (c) => !c.linked_paper_key || !c.linked_paper_key.startsWith('qp:')
  );

  const qpSig =
    (qp.linked_paper_key?.startsWith('sig:') ? qp.linked_paper_key.slice(4) : null) ||
    parseCambridgeFilename(`${qp.filename || ''} ${qp.title}`).signature ||
    null;

  if (qpSig) {
    if (category === 'mark_scheme') {
      const sigMatch = unpinned.find((c) => {
        const cSig =
          (c.linked_paper_key?.startsWith('sig:') ? c.linked_paper_key.slice(4) : null) ||
          parseCambridgeFilename(`${c.filename || ''} ${c.title}`).signature ||
          null;
        return Boolean(cSig && cSig === qpSig);
      });
      if (sigMatch) return { id: sigMatch.id };
    } else {
      const qpSessionPrefix = qpSig.replace(/_[^_]+$/, '');
      const erSigMatch = unpinned.find((c) => {
        const cSig =
          (c.linked_paper_key?.startsWith('sig:') ? c.linked_paper_key.slice(4) : null) ||
          parseCambridgeFilename(`${c.filename || ''} ${c.title}`).signature ||
          null;
        return Boolean(cSig && cSig.startsWith(qpSessionPrefix + '_'));
      });
      if (erSigMatch) return { id: erSigMatch.id };
    }
  }

  const qpBase = normalizePaperTitleBase(qp.filename || qp.title);
  if (qpBase.length >= 4) {
    const titleMatch = unpinned.find((c) => {
      if (qp.year && c.year && qp.year !== c.year) return false;
      const cSig =
        (c.linked_paper_key?.startsWith('sig:') ? c.linked_paper_key.slice(4) : null) ||
        parseCambridgeFilename(`${c.filename || ''} ${c.title}`).signature ||
        null;
      if (qpSig && cSig && qpSig !== cSig) return false;
      return normalizePaperTitleBase(c.filename || c.title) === qpBase;
    });
    if (titleMatch) return { id: titleMatch.id };
  }

  return undefined;
}

// 1. Dashboard & Subjects
app.get('/api/dashboard', (_req, res) => {
  try {
    const subjects = db.prepare('SELECT * FROM subjects ORDER BY created_at ASC').all() as Record<string, unknown>[];
    const enrichedSubjects = subjects.map((s) => {
      const docCount = (
        db.prepare("SELECT COUNT(*) as c FROM documents WHERE subject_id = ? AND section != 'past_paper'").get(s.id as string) as {
          c: number;
        }
      ).c;
      const ppCount = (
        db.prepare("SELECT COUNT(*) as c FROM documents WHERE subject_id = ? AND section = 'past_paper'").get(s.id as string) as {
          c: number;
        }
      ).c;
      const topicCount = (
        db.prepare('SELECT COUNT(*) as c FROM syllabus_topics WHERE subject_id = ?').get(s.id as string) as { c: number }
      ).c;
      const essayCount = (
        db
          .prepare("SELECT COUNT(*) as c FROM essay_sessions WHERE subject_id = ? AND status = 'completed'")
          .get(s.id as string) as { c: number }
      ).c;
      const noteCount = (
        db.prepare('SELECT COUNT(*) as c FROM notes WHERE subject_id = ?').get(s.id as string) as { c: number }
      ).c;

      return {
        ...s,
        stats: {
          documents: docCount,
          syllabus_topics: topicCount,
          past_papers: ppCount,
          essays_completed: essayCount,
          notes: noteCount,
        },
      };
    });

    const totals = {
      documents: (db.prepare('SELECT COUNT(*) as c FROM documents').get() as { c: number }).c,
      notes: (db.prepare('SELECT COUNT(*) as c FROM notes').get() as { c: number }).c,
      essaysCompleted: (db.prepare("SELECT COUNT(*) as c FROM essay_sessions WHERE status = 'completed'").get() as { c: number }).c,
      essaysInProgress: (db.prepare("SELECT COUNT(*) as c FROM essay_sessions WHERE status = 'in_progress'").get() as { c: number }).c,
      lectures: (db.prepare('SELECT COUNT(*) as c FROM lectures').get() as { c: number }).c,
      focusMinutes: (db.prepare('SELECT COALESCE(SUM(duration_minutes), 0) as total FROM focus_sessions').get() as { total: number }).total,
      iqGamesPlayed: (db.prepare('SELECT COUNT(*) as c FROM iq_game_scores').get() as { c: number }).c,
    };

    const recentEssays = (
      db.prepare('SELECT * FROM essay_sessions ORDER BY updated_at DESC LIMIT 4').all() as Record<string, unknown>[]
    ).map(serializeEssayRow);

    const recentNotes = db.prepare('SELECT * FROM notes ORDER BY updated_at DESC LIMIT 4').all();

    res.json({ subjects: enrichedSubjects, totals, recentEssays, recentNotes });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/subjects', (req, res) => {
  try {
    const { code, name, description, accent_color } = req.body as {
      code?: string;
      name?: string;
      description?: string;
      accent_color?: string;
    };
    if (!code?.trim() || !name?.trim()) {
      res.status(400).json({ error: 'Subject code and name are required.' });
      return;
    }
    const id = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || crypto.randomUUID();
    const existing = db.prepare('SELECT id FROM subjects WHERE id = ?').get(id);
    const finalId = existing ? `${id}-${crypto.randomBytes(2).toString('hex')}` : id;

    db.prepare(
      'INSERT INTO subjects (id, code, name, description, accent_color, image_path) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      finalId,
      code.trim(),
      name.trim(),
      description?.trim() || `Cambridge International AS Level ${name.trim()} (${code.trim()}).`,
      accent_color?.trim() || '#0F766E',
      '/src/assets/images/intellectual_exploration_banner_1796139303471.jpg'
    );

    const created = db.prepare('SELECT * FROM subjects WHERE id = ?').get(finalId);
    res.status(201).json(created);
  } catch (err) {
    sendRouteError(res, err);
  }
});

// 2. Documents & Global Search
app.get('/api/documents/search', (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const subjectId = req.query.subjectId ? String(req.query.subjectId) : null;
    if (!q) {
      res.json({ documents: [], notes: [] });
      return;
    }

    const pattern = `%${q}%`;
    const docMatches = db
      .prepare(
        `SELECT d.id, d.subject_id, d.section, d.category, d.title, d.year, d.session, dp.page_number, dp.content
         FROM document_pages dp
         JOIN documents d ON d.id = dp.document_id
         WHERE (? IS NULL OR d.subject_id = ?) AND (dp.content LIKE ? OR d.title LIKE ?)
         LIMIT 30`
      )
      .all(subjectId, subjectId, pattern, pattern) as {
      id: string;
      subject_id: string;
      section: string;
      category: string;
      title: string;
      year: string | null;
      session: string | null;
      page_number: number;
      content: string;
    }[];

    const titleOnlyMatches = db
      .prepare(
        `SELECT id, subject_id, section, category, title, year, session, url, summary
         FROM documents
         WHERE (? IS NULL OR subject_id = ?) AND (title LIKE ? OR summary LIKE ? OR url LIKE ?)
         LIMIT 20`
      )
      .all(subjectId, subjectId, pattern, pattern, pattern);

    const noteMatches = db
      .prepare(
        `SELECT * FROM notes
         WHERE (? IS NULL OR subject_id = ?) AND (title LIKE ? OR content LIKE ? OR topic LIKE ?)
         ORDER BY updated_at DESC LIMIT 20`
      )
      .all(subjectId, subjectId, pattern, pattern, pattern);

    res.json({
      pageMatches: docMatches.map((m) => ({
        ...m,
        snippet: m.content.slice(0, 260) + (m.content.length > 260 ? '…' : ''),
      })),
      documents: titleOnlyMatches,
      notes: noteMatches,
    });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.get('/api/subjects/:id/documents', (req, res) => {
  try {
    const { id } = req.params;
    const section = req.query.section ? String(req.query.section) : null;
    const year = req.query.year ? String(req.query.year) : null;
    const rows = db
      .prepare(
        `SELECT * FROM documents
         WHERE subject_id = ?
           AND (? IS NULL OR section = ?)
           AND (? IS NULL OR year = ?)
         ORDER BY created_at DESC`
      )
      .all(id, section, section, year, year);
    res.json(rows);
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/subjects/:id/documents/upload', upload.array('files', 20), async (req, res) => {
  try {
    const subjectId = String(req.params.id);
    const files = req.files as Express.Multer.File[] | undefined;
    if (!files || files.length === 0) {
      res.status(400).json({ error: 'Please select at least one file to upload.' });
      return;
    }

    const section = String(req.body.section || 'library');
    const providedCategory = req.body.category ? String(req.body.category).trim() : '';
    const providedYear = req.body.year ? String(req.body.year).trim() : '';
    const providedPaper = req.body.paper_number ? String(req.body.paper_number).trim() : '';
    const providedPairedQpId = req.body.pairedQpId ? String(req.body.pairedQpId).trim() : '';
    const providedSpecimenRole = req.body.specimenRole ? String(req.body.specimenRole).trim() : '';

    const insertDoc = db.prepare(`
      INSERT INTO documents (
        id, subject_id, section, category, title, filename, file_path, mime_type,
        file_size, page_count, year, session, paper_number, variant, linked_paper_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertPage = db.prepare(
      'INSERT INTO document_pages (id, document_id, page_number, content) VALUES (?, ?, ?, ?)'
    );

    const createdDocs: unknown[] = [];
    const pendingBgTasks: (() => Promise<void>)[] = [];
    const maxBgPage = 900;

    for (const file of files) {
      const docId = crypto.randomUUID();
      const parsed = section === 'past_paper' ? parseCambridgeFilename(file.originalname) : {};
      const finalCategory =
        section === 'past_paper'
          ? providedCategory || parsed.category || 'question_paper'
          : providedCategory || (section === 'syllabus' ? 'Syllabus' : 'Study Material');

      const finalYear =
        section === 'past_paper'
          ? providedYear || parsed.year || (finalCategory === 'specimen' ? 'Specimen' : null)
          : providedYear || null;

      const finalSession =
        finalCategory === 'specimen'
          ? providedSpecimenRole || parsed.specimenRole || 'Specimen Question Paper'
          : null;

      const finalPaper = providedPaper || parsed.paperNumber || null;
      const finalVariant = null;
      const isSupportDoc =
        finalCategory === 'mark_scheme' ||
        finalCategory === 'examiner_report' ||
        (finalCategory === 'specimen' && /mark/i.test(finalSession || ''));
      const linkedKey =
        section === 'past_paper'
          ? buildLinkedPaperKey({
              pairedQpId: isSupportDoc ? providedPairedQpId : null,
              filename: file.originalname,
              title: file.originalname,
            })
          : null;

      let pageCount = 0;
      let pages: { pageNumber: number; text: string }[] = [];
      const isPdf = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');

      if (!isPdf && file.mimetype.startsWith('text/')) {
        const textContent = await fs.readFile(resolveSafeUploadPath(file.path), 'utf-8');
        pageCount = 1;
        pages = [{ pageNumber: 1, text: textContent }];
      }

      const customTitle =
        files.length === 1 && req.body.title ? String(req.body.title).trim() : file.originalname.replace(/\.[^/.]+$/, '');

      db.exec('BEGIN');
      try {
        insertDoc.run(
          docId,
          subjectId,
          section,
          finalCategory,
          customTitle,
          file.originalname,
          file.path,
          file.mimetype,
          file.size,
          pageCount,
          finalYear,
          finalSession,
          finalPaper,
          finalVariant,
          linkedKey
        );

        for (const p of pages) {
          if (p.text) {
            insertPage.run(crypto.randomUUID(), docId, p.pageNumber, p.text);
          }
        }
        db.exec('COMMIT');
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      const filePath = file.path;
      pendingBgTasks.push(async () => {
        try {
          if (isCloudSyncEnabled()) {
            await syncUploadFileToCloud(filePath).catch(() => undefined);
          }
          if (isPdf) {
            await extractPdfPageRangeBatched(
              filePath,
              1,
              35,
              (batch, totalPageCount) => {
                const existingDoc = db.prepare('SELECT id, page_count FROM documents WHERE id = ?').get(docId) as
                  | { id: string; page_count: number }
                  | undefined;
                if (!existingDoc) return false;
                db.exec('BEGIN');
                try {
                  if (totalPageCount > 0 && existingDoc.page_count !== totalPageCount) {
                    db.prepare('UPDATE documents SET page_count = ? WHERE id = ?').run(totalPageCount, docId);
                  }
                  for (const p of batch) {
                    if (p.text) {
                      const dup = db
                        .prepare('SELECT 1 FROM document_pages WHERE document_id = ? AND page_number = ? LIMIT 1')
                        .get(docId, p.pageNumber);
                      if (!dup) {
                        insertPage.run(crypto.randomUUID(), docId, p.pageNumber, p.text);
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
              maxBgPage
            );
          }
          scheduleCloudSync(800);
        } catch {
          // ignore background indexing errors on deleted/malformed PDFs
        }
      });

      if (section === 'past_paper' && (finalCategory === 'mark_scheme' || finalSession === 'Specimen Mark Scheme')) {
        if (providedPairedQpId) {
          db.prepare('DELETE FROM paper_mcq_cache WHERE qp_doc_id = ?').run(providedPairedQpId);
        } else {
          db.prepare('DELETE FROM paper_mcq_cache WHERE qp_doc_id IN (SELECT id FROM documents WHERE subject_id = ?)').run(
            subjectId
          );
        }
      }
      createdDocs.push(db.prepare('SELECT * FROM documents WHERE id = ?').get(docId));
    }

    // Respond immediately so UI stays responsive and concurrent uploads never block or trigger 502 timeouts
    res.locals.cloudSynced = true;
    scheduleCloudSync(1200);
    res.status(201).json(createdDocs);

    for (const task of pendingBgTasks) {
      enqueueBackgroundPdfTask(task);
    }
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/subjects/:id/documents/url', (req, res) => {
  try {
    const subjectId = String(req.params.id);
    const { title, url, category, summary } = req.body as {
      title?: string;
      url?: string;
      category?: string;
      summary?: string;
    };
    if (!title?.trim() || !url?.trim() || !isValidHttpUrl(url.trim())) {
      res.status(400).json({ error: 'A valid title and http/https URL are required.' });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO documents (id, subject_id, section, category, title, url, summary)
       VALUES (?, ?, 'extra', ?, ?, ?, ?)`
    ).run(id, subjectId, category?.trim() || 'Website', title.trim(), url.trim(), summary?.trim() || null);

    res.status(201).json(db.prepare('SELECT * FROM documents WHERE id = ?').get(id));
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.patch('/api/documents/:docId', (req, res) => {
  try {
    const { docId } = req.params;
    const existing = db.prepare('SELECT * FROM documents WHERE id = ?').get(docId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }

    const title = req.body.title !== undefined ? String(req.body.title).trim() : (existing.title as string);
    const category = req.body.category !== undefined ? String(req.body.category) : (existing.category as string);
    const year = req.body.year !== undefined ? (req.body.year ? String(req.body.year) : null) : (existing.year as string | null);
    const session = req.body.session !== undefined ? (req.body.session ? String(req.body.session) : null) : (existing.session as string | null);
    const paper_number =
      req.body.paper_number !== undefined ? (req.body.paper_number ? String(req.body.paper_number) : null) : (existing.paper_number as string | null);
    const variant = req.body.variant !== undefined ? (req.body.variant ? String(req.body.variant) : null) : (existing.variant as string | null);
    const summary = req.body.summary !== undefined ? (req.body.summary ? String(req.body.summary) : null) : (existing.summary as string | null);

    let linkedKey = existing.linked_paper_key as string | null;
    if (existing.section === 'past_paper') {
      if (req.body.pairedQpId !== undefined) {
        const pairedQpId = req.body.pairedQpId ? String(req.body.pairedQpId).trim() : '';
        linkedKey = buildLinkedPaperKey({
          pairedQpId: pairedQpId || null,
          filename: existing.filename as string | null,
          title,
        });
      }
    }

    db.prepare(
      `UPDATE documents SET title = ?, category = ?, year = ?, session = ?, paper_number = ?, variant = ?, linked_paper_key = ?, summary = ? WHERE id = ?`
    ).run(title, category, year, session, paper_number, variant, linkedKey, summary, docId);

    if (existing.section === 'past_paper') {
      db.prepare('DELETE FROM paper_mcq_cache WHERE qp_doc_id = ? OR ms_doc_id = ?').run(docId, docId);
      if (typeof req.body.pairedQpId === 'string' && req.body.pairedQpId.trim()) {
        db.prepare('DELETE FROM paper_mcq_cache WHERE qp_doc_id = ?').run(req.body.pairedQpId.trim());
      }
    }

    res.json(db.prepare('SELECT * FROM documents WHERE id = ?').get(docId));
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/documents/:docId/summarize', async (req, res) => {
  try {
    const { docId } = req.params;
    const doc = db
      .prepare('SELECT d.*, s.name as subject_name FROM documents d JOIN subjects s ON s.id = d.subject_id WHERE d.id = ?')
      .get(docId) as { id: string; title: string; subject_name: string } | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    const summary = await summarizeUploadedDocument(doc.title, doc.subject_name, doc.id);
    db.prepare('UPDATE documents SET summary = ? WHERE id = ?').run(summary, doc.id);
    res.json({ summary });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.get('/api/documents/:docId/file', async (req, res) => {
  try {
    const doc = db
      .prepare('SELECT file_path, mime_type, filename FROM documents WHERE id = ?')
      .get(req.params.docId) as { file_path: string | null; mime_type: string | null; filename: string | null } | undefined;
    if (!doc || !doc.file_path) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    const safePath = await ensureUploadFileAvailable(doc.file_path);
    res.setHeader('Content-Type', doc.mime_type || 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.filename || 'document.pdf')}"`);
    res.sendFile(safePath);
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

app.get('/api/documents/:docId/text', (req, res) => {
  try {
    const pages = db
      .prepare('SELECT page_number, content FROM document_pages WHERE document_id = ? ORDER BY page_number ASC')
      .all(req.params.docId);
    res.json({ pages });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.delete('/api/documents/:docId', async (req, res) => {
  try {
    const doc = db
      .prepare('SELECT file_path FROM documents WHERE id = ?')
      .get(req.params.docId) as { file_path: string | null } | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    db.prepare('DELETE FROM paper_mcq_cache WHERE qp_doc_id = ? OR ms_doc_id = ?').run(
      req.params.docId,
      req.params.docId
    );
    db.prepare('DELETE FROM documents WHERE id = ?').run(req.params.docId);
    if (doc.file_path) {
      try {
        const safePath = resolveSafeUploadPath(doc.file_path);
        await fs.unlink(safePath);
      } catch {
        // File already missing on disk
      }
      if (isCloudSyncEnabled()) {
        void deleteCloudUploadFile(doc.file_path);
      }
    }
    if (isCloudSyncEnabled()) {
      res.locals.cloudSynced = true;
      await runCloudSyncNow();
    }
    res.json({ deleted: true });
  } catch (err) {
    sendRouteError(res, err);
  }
});

// 3. Syllabus Routes
app.get('/api/subjects/:id/syllabus', (req, res) => {
  try {
    const rows = db
      .prepare('SELECT * FROM syllabus_topics WHERE subject_id = ? ORDER BY sort_order ASC')
      .all(req.params.id) as Record<string, unknown>[];
    res.json(
      rows.map((r) => ({
        ...r,
        priority: r.priority || 'High',
        depth_target: r.depth_target || '2.5x',
        priority_reason: r.priority_reason || '',
        subtopics: parseJsonSafe(r.subtopics_json as string, []),
      }))
    );
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/subjects/:id/syllabus/analyze', async (req, res) => {
  try {
    const subjectId = req.params.id;
    const subject = db.prepare('SELECT * FROM subjects WHERE id = ?').get(subjectId) as
      | { id: string; name: string; code: string }
      | undefined;
    if (!subject) {
      res.status(404).json({ error: 'Subject not found' });
      return;
    }
    const { documentId } = req.body as { documentId?: string };
    let targetDocId = documentId;
    if (!targetDocId) {
      const latest = db
        .prepare("SELECT id FROM documents WHERE subject_id = ? AND section = 'syllabus' ORDER BY created_at DESC LIMIT 1")
        .get(subjectId) as { id: string } | undefined;
      targetDocId = latest?.id;
    }
    if (!targetDocId) {
      res.status(400).json({ error: 'Please upload the official Cambridge syllabus PDF first.' });
      return;
    }

    const parsedTopics = (await analyzeSyllabusDocument(subject.name, subject.code, targetDocId)) as {
      topic_code: string;
      title: string;
      description: string;
      priority?: string;
      depth_target?: string;
      priority_reason?: string;
      subtopics: {
        code: string;
        title: string;
        priority?: string;
        depth_target?: string;
        priority_reason?: string;
        objectives: string[];
      }[];
    }[];

    db.prepare('DELETE FROM syllabus_topics WHERE subject_id = ?').run(subjectId);
    const insertTopic = db.prepare(
      `INSERT INTO syllabus_topics (id, subject_id, document_id, topic_code, title, description, priority, depth_target, priority_reason, subtopics_json, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    parsedTopics.forEach((topic, index) => {
      insertTopic.run(
        crypto.randomUUID(),
        subjectId,
        targetDocId,
        topic.topic_code || String(index + 1),
        topic.title,
        topic.description || '',
        topic.priority || 'High',
        topic.depth_target || '2.5x',
        topic.priority_reason || '',
        JSON.stringify(topic.subtopics || []),
        index
      );
    });

    const saved = db
      .prepare('SELECT * FROM syllabus_topics WHERE subject_id = ? ORDER BY sort_order ASC')
      .all(subjectId) as Record<string, unknown>[];
    res.json(
      saved.map((r) => ({
        ...r,
        priority: r.priority || 'High',
        depth_target: r.depth_target || '2.5x',
        priority_reason: r.priority_reason || '',
        subtopics: parseJsonSafe(r.subtopics_json as string, []),
      }))
    );
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/subjects/:id/syllabus/prioritize', async (req, res) => {
  try {
    const subjectId = req.params.id;
    const subject = db.prepare('SELECT * FROM subjects WHERE id = ?').get(subjectId) as
      | { id: string; name: string; code: string }
      | undefined;
    if (!subject) {
      res.status(404).json({ error: 'Subject not found' });
      return;
    }
    const updated = (await prioritizeExistingSyllabusTopics({
      subjectId: subject.id,
      subjectName: subject.name,
      subjectCode: subject.code,
    })) as Record<string, unknown>[];

    res.json(
      updated.map((r) => ({
        ...r,
        priority: r.priority || 'High',
        depth_target: r.depth_target || '2.5x',
        priority_reason: r.priority_reason || '',
        subtopics: parseJsonSafe(r.subtopics_json as string, []),
      }))
    );
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.delete('/api/subjects/:id/syllabus', (req, res) => {
  try {
    db.prepare('DELETE FROM syllabus_topics WHERE subject_id = ?').run(req.params.id);
    res.json({ cleared: true });
  } catch (err) {
    sendRouteError(res, err);
  }
});

// 4. Essay Practice Studio (Steps 1–7)
app.get('/api/essays', (req, res) => {
  try {
    const subjectId = req.query.subjectId ? String(req.query.subjectId) : null;
    const rows = db
      .prepare('SELECT * FROM essay_sessions WHERE (? IS NULL OR subject_id = ?) ORDER BY updated_at DESC')
      .all(subjectId, subjectId) as Record<string, unknown>[];
    res.json(rows.map(serializeEssayRow));
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.get('/api/essays/:id', (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM essay_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Essay session not found' });
      return;
    }
    res.json(serializeEssayRow(row));
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/essays/random-question', async (req, res) => {
  try {
    const { subjectId, specificQpDocId } = req.body as { subjectId?: string; specificQpDocId?: string };
    if (!subjectId) {
      res.status(400).json({ error: 'subjectId is required.' });
      return;
    }
    const subject = db.prepare('SELECT * FROM subjects WHERE id = ?').get(subjectId) as
      | { id: string; name: string; code: string }
      | undefined;
    if (!subject) {
      res.status(404).json({ error: 'Subject not found' });
      return;
    }

    const rawQps = db
      .prepare(
        `SELECT * FROM documents
         WHERE subject_id = ? AND section = 'past_paper' AND category IN ('question_paper', 'specimen')
         ORDER BY created_at DESC`
      )
      .all(subjectId) as {
      id: string;
      subject_id: string;
      category: string;
      title: string;
      filename: string | null;
      year: string | null;
      session: string | null;
      paper_number: string | null;
      variant: string | null;
      linked_paper_key: string | null;
    }[];

    const qps = rawQps.filter(
      (q) => !(q.category === 'specimen' && /mark/i.test(`${q.session || ''} ${q.title || ''}`))
    );

    if (qps.length === 0) {
      res.status(400).json({
        error: `No Question Paper PDFs have been uploaded for ${subject.name} (${subject.code}) yet. Please upload at least one Question Paper in the Past Year Papers section first.`,
      });
      return;
    }

    const essayQps = qps.filter((q) => !isPaperOneDocument(q));
    if (essayQps.length === 0) {
      res.status(400).json({
        error: `Only Paper 1 (MCQ) question papers are uploaded for ${subject.name} (${subject.code}). Use "Practice MCQs" for Paper 1, or upload a Paper 2/3/4 past paper for essay practice.`,
      });
      return;
    }

    if (specificQpDocId) {
      const requested = qps.find((q) => q.id === specificQpDocId);
      if (requested && isPaperOneDocument(requested)) {
        res.status(400).json({
          error: 'Paper 1 contains Multiple Choice Questions rather than essay questions. Please use "Practice MCQs" instead.',
        });
        return;
      }
    }

    const chosenQp = specificQpDocId
      ? essayQps.find((q) => q.id === specificQpDocId) || essayQps[0]
      : essayQps[Math.floor(Math.random() * essayQps.length)];

    const msDoc = findExactPairedSupportDoc(chosenQp, 'mark_scheme');
    const erDoc = findExactPairedSupportDoc(chosenQp, 'examiner_report');

    const syllabusTopics = db
      .prepare('SELECT topic_code, title FROM syllabus_topics WHERE subject_id = ? ORDER BY sort_order ASC')
      .all(subjectId) as { topic_code: string; title: string }[];

    const prevQuestions = (
      db.prepare('SELECT question_text FROM essay_sessions WHERE subject_id = ? ORDER BY created_at DESC LIMIT 15').all(subjectId) as {
        question_text: string;
      }[]
    ).map((r) => r.question_text);

    const picked = await selectRandomEssayQuestion({
      subjectId,
      subjectName: subject.name,
      subjectCode: subject.code,
      qpDocId: chosenQp.id,
      msDocId: msDoc?.id ?? null,
      erDocId: erDoc?.id ?? null,
      syllabusTopics,
      previousQuestions: prevQuestions,
    });

    const sessionId = crypto.randomUUID();
    const initialBlocks = [
      { id: crypto.randomUUID(), tag: 'neutral', heading: 'Introduction', content: '' },
      { id: crypto.randomUUID(), tag: 'knowledge', heading: 'Body Paragraph 1', content: '' },
    ];

    db.prepare(
      `INSERT INTO essay_sessions (
        id, subject_id, syllabus_topic, question_text, year, session, paper_number, variant, marks,
        source_qp_doc_id, source_ms_doc_id, source_er_doc_id, mark_scheme_extract, examiner_report_extract,
        draft_blocks_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      sessionId,
      subjectId,
      picked.syllabusTopic || '',
      picked.questionText,
      picked.year || chosenQp.year || 'Unspecified',
      picked.session || chosenQp.session || 'Unspecified',
      chosenQp.paper_number || 'Paper',
      chosenQp.variant || '-',
      picked.marks || 0,
      chosenQp.id,
      msDoc?.id ?? null,
      erDoc?.id ?? null,
      picked.markSchemeExtract || '',
      picked.examinerReportExtract || '',
      JSON.stringify(initialBlocks)
    );

    const saved = db.prepare('SELECT * FROM essay_sessions WHERE id = ?').get(sessionId) as Record<string, unknown>;
    res.status(201).json(serializeEssayRow(saved));
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/mcq/generate', async (req, res) => {
  try {
    const { qpDocId, count, excludeNumbers } = req.body as {
      qpDocId?: string;
      count?: number;
      excludeNumbers?: number[];
    };
    if (!qpDocId) {
      res.status(400).json({ error: 'qpDocId is required.' });
      return;
    }

    const qp = db
      .prepare('SELECT * FROM documents WHERE id = ?')
      .get(qpDocId) as
      | {
          id: string;
          subject_id: string;
          title: string;
          filename: string | null;
          year: string | null;
          session: string | null;
          paper_number: string | null;
          variant: string | null;
          linked_paper_key: string | null;
        }
      | undefined;

    if (!qp) {
      res.status(404).json({ error: 'Question Paper document not found.' });
      return;
    }

    const subject = db
      .prepare('SELECT id, name, code FROM subjects WHERE id = ?')
      .get(qp.subject_id) as { id: string; name: string; code: string } | undefined;

    if (!subject) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }

    const msDoc = findExactPairedSupportDoc(qp, 'mark_scheme');

    const result = await extractPaper1Mcqs({
      subjectName: subject.name,
      subjectCode: subject.code,
      qpDocId: qp.id,
      msDocId: msDoc?.id ?? null,
      count: typeof count === 'number' ? count : 10,
      excludeNumbers: Array.isArray(excludeNumbers) ? excludeNumbers : [],
    });

    res.json({
      qpDocId: qp.id,
      paperTitle: qp.title,
      subjectId: subject.id,
      subjectName: subject.name,
      subjectCode: subject.code,
      year: qp.year,
      session: qp.session,
      paperNumber: qp.paper_number,
      variant: qp.variant,
      hasMarkScheme: Boolean(msDoc),
      questions: result.questions || [],
    });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/essays/:id/understand', async (req, res) => {
  try {
    const row = db
      .prepare(
        'SELECT e.*, s.name as subject_name, s.code as subject_code FROM essay_sessions e JOIN subjects s ON s.id = e.subject_id WHERE e.id = ?'
      )
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Essay session not found' });
      return;
    }

    const understanding = await generateMarkingUnderstanding({
      subjectName: row.subject_name as string,
      subjectCode: row.subject_code as string,
      questionText: row.question_text as string,
      marks: row.marks as number,
      syllabusTopic: row.syllabus_topic as string,
      markSchemeExtract: row.mark_scheme_extract as string,
      examinerReportExtract: row.examiner_report_extract as string,
    });

    db.prepare("UPDATE essay_sessions SET understanding_json = ?, updated_at = datetime('now') WHERE id = ?").run(
      JSON.stringify(understanding),
      req.params.id
    );
    res.json({ understanding });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/essays/:id/research', async (req, res) => {
  try {
    const row = db
      .prepare(
        'SELECT e.*, s.name as subject_name, s.code as subject_code FROM essay_sessions e JOIN subjects s ON s.id = e.subject_id WHERE e.id = ?'
      )
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Essay session not found' });
      return;
    }

    const researchPlan = await generateResearchPlan({
      subjectName: row.subject_name as string,
      subjectCode: row.subject_code as string,
      questionText: row.question_text as string,
      syllabusTopic: row.syllabus_topic as string,
      markSchemeExtract: row.mark_scheme_extract as string,
    });

    db.prepare("UPDATE essay_sessions SET research_plan_json = ?, updated_at = datetime('now') WHERE id = ?").run(
      JSON.stringify(researchPlan),
      req.params.id
    );
    res.json({ research_plan: researchPlan });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/essays/:id/outline', async (req, res) => {
  try {
    const row = db
      .prepare(
        'SELECT e.*, s.name as subject_name, s.code as subject_code FROM essay_sessions e JOIN subjects s ON s.id = e.subject_id WHERE e.id = ?'
      )
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Essay session not found' });
      return;
    }

    const researchPlan = parseJsonSafe<{ overview?: string } | null>(row.research_plan_json as string | null, null);
    const outline = await generateEssayOutline({
      subjectName: row.subject_name as string,
      subjectCode: row.subject_code as string,
      questionText: row.question_text as string,
      marks: row.marks as number,
      markSchemeExtract: row.mark_scheme_extract as string,
      researchOverview: researchPlan?.overview,
    });

    db.prepare("UPDATE essay_sessions SET outline_json = ?, updated_at = datetime('now') WHERE id = ?").run(
      JSON.stringify(outline),
      req.params.id
    );
    res.json({ outline });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.put('/api/essays/:id/draft', (req, res) => {
  try {
    const row = db.prepare('SELECT draft_history_json FROM essay_sessions WHERE id = ?').get(req.params.id) as
      | { draft_history_json: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Essay session not found' });
      return;
    }
    const { draft_blocks, saveSnapshot, snapshotLabel } = req.body as {
      draft_blocks: { id: string; tag: string; heading?: string; content: string }[];
      saveSnapshot?: boolean;
      snapshotLabel?: string;
    };

    const history = parseJsonSafe<unknown[]>(row.draft_history_json, []);
    if (saveSnapshot) {
      const wordCount = (draft_blocks || [])
        .map((b) => b.content.trim())
        .join(' ')
        .split(/\s+/)
        .filter(Boolean).length;
      history.unshift({
        id: crypto.randomUUID(),
        savedAt: new Date().toISOString(),
        wordCount,
        label: snapshotLabel || `Revision ${history.length + 1}`,
        blocks: draft_blocks,
      });
    }

    db.prepare(
      "UPDATE essay_sessions SET draft_blocks_json = ?, draft_history_json = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(JSON.stringify(draft_blocks || []), JSON.stringify(history.slice(0, 25)), req.params.id);

    res.json({ saved: true, draft_history: history.slice(0, 25) });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/essays/:id/review', async (req, res) => {
  try {
    const row = db
      .prepare(
        'SELECT e.*, s.name as subject_name, s.code as subject_code FROM essay_sessions e JOIN subjects s ON s.id = e.subject_id WHERE e.id = ?'
      )
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Essay session not found' });
      return;
    }
    const draftBlocks = parseJsonSafe<{ tag: string; heading?: string; content: string }[]>(
      row.draft_blocks_json as string,
      []
    );
    const hasText = draftBlocks.some((b) => b.content.trim().length > 20);
    if (!hasText) {
      res.status(400).json({ error: 'Please write your essay draft in Step 5 before requesting an AI review.' });
      return;
    }

    const review = await reviewStudentEssay({
      subjectName: row.subject_name as string,
      subjectCode: row.subject_code as string,
      questionText: row.question_text as string,
      marks: row.marks as number,
      markSchemeExtract: row.mark_scheme_extract as string,
      examinerReportExtract: row.examiner_report_extract as string,
      draftBlocks,
    });

    db.prepare("UPDATE essay_sessions SET review_json = ?, updated_at = datetime('now') WHERE id = ?").run(
      JSON.stringify(review),
      req.params.id
    );
    res.json({ review });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/essays/:id/fill-gaps', async (req, res) => {
  try {
    const row = db
      .prepare(
        'SELECT e.*, s.name as subject_name, s.code as subject_code FROM essay_sessions e JOIN subjects s ON s.id = e.subject_id WHERE e.id = ?'
      )
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Essay session not found' });
      return;
    }
    const review = parseJsonSafe<{
      missingArguments?: string[];
      missingEvaluation?: string[];
      gapFillSuggestions?: unknown[];
    } | null>(row.review_json as string | null, null);
    if (!review) {
      res.status(400).json({ error: 'Please run the AI Essay Review first.' });
      return;
    }

    const gapFillSuggestions = await generateGapFillArguments({
      subjectName: row.subject_name as string,
      subjectCode: row.subject_code as string,
      questionText: row.question_text as string,
      markSchemeExtract: row.mark_scheme_extract as string,
      missingArguments: review.missingArguments || [],
      missingEvaluation: review.missingEvaluation || [],
    });

    const updatedReview = { ...review, gapFillSuggestions };
    db.prepare("UPDATE essay_sessions SET review_json = ?, updated_at = datetime('now') WHERE id = ?").run(
      JSON.stringify(updatedReview),
      req.params.id
    );
    res.json({ review: updatedReview });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/essays/:id/complete', async (req, res) => {
  try {
    const row = db
      .prepare(
        'SELECT e.*, s.name as subject_name, s.code as subject_code FROM essay_sessions e JOIN subjects s ON s.id = e.subject_id WHERE e.id = ?'
      )
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Essay session not found' });
      return;
    }

    const draftBlocks = parseJsonSafe<{ content: string }[]>(row.draft_blocks_json as string, []);
    const studentEssayText = draftBlocks.map((b) => b.content).join('\n\n');

    const related = await findRelatedQuestionsAndKnowledge({
      subjectId: row.subject_id as string,
      subjectName: row.subject_name as string,
      subjectCode: row.subject_code as string,
      questionText: row.question_text as string,
      syllabusTopic: row.syllabus_topic as string,
      studentEssayText,
      currentQpDocId: (row.source_qp_doc_id as string | null) ?? null,
    });

    db.prepare(
      "UPDATE essay_sessions SET status = 'completed', related_questions_json = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(JSON.stringify(related), req.params.id);

    res.json({ status: 'completed', related_questions: related });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.delete('/api/essays/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM essay_sessions WHERE id = ?').run(req.params.id);
    res.json({ deleted: true });
  } catch (err) {
    sendRouteError(res, err);
  }
});

// 5. Stored AI Notes
app.get('/api/notes', (req, res) => {
  try {
    const subjectId = req.query.subjectId ? String(req.query.subjectId) : null;
    const category = req.query.category ? String(req.query.category) : null;
    const q = req.query.q ? `%${String(req.query.q).trim()}%` : null;

    const rows = db
      .prepare(
        `SELECT * FROM notes
         WHERE (? IS NULL OR subject_id = ?)
           AND (? IS NULL OR category = ?)
           AND (? IS NULL OR title LIKE ? OR content LIKE ? OR topic LIKE ?)
         ORDER BY updated_at DESC`
      )
      .all(subjectId, subjectId, category, category, q, q, q, q);
    res.json(rows);
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/notes', (req, res) => {
  try {
    const { subject_id, topic, category, title, content, source_ref, illustrated_note_json } = req.body as {
      subject_id?: string | null;
      topic?: string;
      category?: string;
      title?: string;
      content?: string;
      source_ref?: string;
      illustrated_note_json?: string | null;
    };
    if (!title?.trim() || !content?.trim()) {
      res.status(400).json({ error: 'Title and content are required.' });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO notes (id, subject_id, topic, category, title, content, source_ref, illustrated_note_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      subject_id || null,
      topic?.trim() || 'General',
      category?.trim() || 'Personal Note',
      title.trim(),
      content.trim(),
      source_ref?.trim() || null,
      illustrated_note_json || null
    );
    res.status(201).json(db.prepare('SELECT * FROM notes WHERE id = ?').get(id));
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.put('/api/notes/:id', (req, res) => {
  try {
    const { title, content, topic, category, subject_id, illustrated_note_json } = req.body as {
      title?: string;
      content?: string;
      topic?: string;
      category?: string;
      subject_id?: string | null;
      illustrated_note_json?: string | null;
    };
    db.prepare(
      "UPDATE notes SET title = ?, content = ?, topic = ?, category = ?, subject_id = ?, illustrated_note_json = COALESCE(?, illustrated_note_json), updated_at = datetime('now') WHERE id = ?"
    ).run(
      title?.trim() || '',
      content?.trim() || '',
      topic?.trim() || '',
      category?.trim() || 'Personal Note',
      subject_id || null,
      illustrated_note_json !== undefined ? illustrated_note_json : null,
      req.params.id
    );
    res.json(db.prepare('SELECT * FROM notes WHERE id = ?').get(req.params.id));
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.delete('/api/notes/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM notes WHERE id = ?').run(req.params.id);
    res.json({ deleted: true });
  } catch (err) {
    sendRouteError(res, err);
  }
});

function compiledNoteToMarkdown(spec: Record<string, unknown>): string {
  const s = spec as {
    kind?: string;
    templateId?: string;
    topicFocus?: string;
    yearCoverage?: string;
    overviewSummary?: string;
    questions?: {
      year: string;
      session: string;
      paperVariant: string;
      questionNumber: string;
      topicTag: string;
      marks: string;
      questionText: string;
      stickyNoteMarkScheme?: {
        yearLabel?: string;
        correctAnswer?: string;
        markingPoints?: string[];
        examinerTip?: string;
      };
    }[];
    chapterBadge?: string;
    title?: string;
    subjectName?: string;
    subjectCode?: string;
    coreDefinitionTitle?: string;
    coreDefinition?: string;
    formulaOrPrinciple?: string;
    primarySectionTitle?: string;
    primaryIntro?: string;
    detailedSections?: {
      numberLabel?: string;
      heading?: string;
      paragraphs?: string[];
      coursebookDefinition?: string;
      exampleBox?: { label?: string; text: string; isInternetSource?: boolean };
      msTopicalBox?: { label?: string; year?: string; points: string[] };
      verbatimQuotes?: { quote: string; source: string }[];
      bulletPoints?: string[];
      keyTerms?: { term: string; exactDefinition: string }[];
    }[];
    classificationTable?: { headers?: string[]; rows?: string[][] };
    slopeOrNuanceCallout?: { title?: string; summary?: string; annotations?: string[] };
    trOrMechanismSection?: { title?: string; columns?: { heading?: string; bullets?: string[] }[] };
    determinantsSection?: { title?: string; items?: { heading?: string; explanation?: string; contrastPair?: string }[] };
    realWorldCaseStudy?: { title?: string; subtitle?: string; narrative?: string; keyFigures?: { label: string; value: string }[]; impactBullets?: string[] };
    scholarsLens?: { title?: string; quoteOrPrinciple?: string; whyItMatters?: string };
    examinerNotesSection?: { title?: string; markSchemeTable?: { questionFocus: string; indicativeContent: string; marks: string }[]; strongCandidatesDoWell?: string[]; commonCandidatePitfalls?: string[] };
    stickyNotes?: { kind?: string; title?: string; year?: string; sourceLabel?: string; content?: string; points?: string[] }[];
    marginScratchpad?: string;
  };

  if (s.kind === 'topical_pack' || Array.isArray(s.questions)) {
    const lines: string[] = [
      `# ${s.title || 'Topical Questions & Mark Schemes'}`,
      `*${s.subjectName || ''} (${s.subjectCode || ''}) · ${s.yearCoverage || '2026 → 2020'}*`,
      '',
      s.overviewSummary || '',
      '',
    ];
    for (const q of s.questions || []) {
      lines.push(`## [${q.year}] ${q.questionNumber} — ${q.paperVariant} (${q.marks})`);
      lines.push(`*${q.session} · ${q.topicTag}*`);
      lines.push('');
      lines.push(q.questionText || '');
      lines.push('');
      const ms = q.stickyNoteMarkScheme;
      if (ms) {
        lines.push(`### Sticky Note Mark Scheme (${ms.yearLabel || `${q.year} Mark Scheme`})`);
        if (ms.correctAnswer) lines.push(`- **Answer:** ${ms.correctAnswer}`);
        for (const pt of ms.markingPoints || []) lines.push(`- ${pt}`);
        if (ms.examinerTip) lines.push(`- *Examiner Tip:* ${ms.examinerTip}`);
        lines.push('');
      }
    }
    if (s.marginScratchpad?.trim()) {
      lines.push('## Margin Notebook Notes', '', s.marginScratchpad.trim(), '');
    }
    return lines.join('\n');
  }

  const lines: string[] = [
    `# ${s.chapterBadge ? `${s.chapterBadge}: ` : ''}${s.title || 'Compiled Notes'}`,
    `*${s.subjectName || ''} (${s.subjectCode || ''})*`,
    '',
    `## ${s.coreDefinitionTitle || 'Core Definition'}`,
    s.coreDefinition || '',
    s.formulaOrPrinciple ? `**Key Formula / Principle:** \`${s.formulaOrPrinciple}\`` : '',
    '',
    `## ${s.primarySectionTitle || '1. Core Understanding'}`,
    s.primaryIntro || '',
    '',
  ];

  for (const ds of s.detailedSections || []) {
    lines.push(`## ${ds.numberLabel ? `${ds.numberLabel} ` : ''}${ds.heading || ''}`);
    if (ds.coursebookDefinition) lines.push(`> **Coursebook Definition:** ${ds.coursebookDefinition}`, '');
    for (const p of ds.paragraphs || []) lines.push(p, '');
    if (ds.exampleBox?.text) {
      lines.push(
        `**${ds.exampleBox.label || 'Worked Example'}${ds.exampleBox.isInternetSource ? ' [Internet Source]' : ''}:** ${ds.exampleBox.text}`,
        ''
      );
    }
    if (ds.msTopicalBox?.points?.length) {
      lines.push(`**${ds.msTopicalBox.label || 'MS / Topical Qs'}${ds.msTopicalBox.year ? ` (${ds.msTopicalBox.year})` : ''}:**`);
      for (const mp of ds.msTopicalBox.points) lines.push(`- ${mp}`);
      lines.push('');
    }
    for (const kt of ds.keyTerms || []) lines.push(`- **${kt.term}:** ${kt.exactDefinition}`);
    for (const vq of ds.verbatimQuotes || []) lines.push(`> "${vq.quote}" — *${vq.source}*`, '');
    for (const bp of ds.bulletPoints || []) lines.push(`- ${bp}`);
    lines.push('');
  }

  if (s.classificationTable?.headers?.length && s.classificationTable?.rows?.length) {
    lines.push(`| ${s.classificationTable.headers.join(' | ')} |`);
    lines.push(`| ${s.classificationTable.headers.map(() => '---').join(' | ')} |`);
    for (const r of s.classificationTable.rows) {
      lines.push(`| ${r.join(' | ')} |`);
    }
    lines.push('');
  }

  if (s.slopeOrNuanceCallout?.title) {
    lines.push(`### ${s.slopeOrNuanceCallout.title}`, s.slopeOrNuanceCallout.summary || '');
    for (const a of s.slopeOrNuanceCallout.annotations || []) lines.push(`- ${a}`);
    lines.push('');
  }

  if (s.trOrMechanismSection?.title) {
    lines.push(`## ${s.trOrMechanismSection.title}`);
    for (const col of s.trOrMechanismSection.columns || []) {
      lines.push(`### ${col.heading}`);
      for (const b of col.bullets || []) lines.push(`- ${b}`);
    }
    lines.push('');
  }

  if (s.determinantsSection?.title) {
    lines.push(`## ${s.determinantsSection.title}`);
    for (const item of s.determinantsSection.items || []) {
      lines.push(`- **${item.heading}**${item.contrastPair ? ` (${item.contrastPair})` : ''}: ${item.explanation}`);
    }
    lines.push('');
  }

  if (s.realWorldCaseStudy?.title) {
    lines.push(`## ${s.realWorldCaseStudy.title}`, `*${s.realWorldCaseStudy.subtitle || ''}*`, s.realWorldCaseStudy.narrative || '');
    for (const fig of s.realWorldCaseStudy.keyFigures || []) {
      lines.push(`- **${fig.label}:** ${fig.value}`);
    }
    for (const imp of s.realWorldCaseStudy.impactBullets || []) {
      lines.push(`- ${imp}`);
    }
    lines.push('');
  }

  if (s.scholarsLens?.title) {
    lines.push(`## ${s.scholarsLens.title}`, `> ${s.scholarsLens.quoteOrPrinciple || ''}`, '', s.scholarsLens.whyItMatters || '', '');
  }

  if (s.examinerNotesSection?.title) {
    lines.push(`## ${s.examinerNotesSection.title}`);
    for (const row of s.examinerNotesSection.markSchemeTable || []) {
      lines.push(`- **${row.questionFocus}** (${row.marks} marks): ${row.indicativeContent}`);
    }
    if (s.examinerNotesSection.strongCandidatesDoWell?.length) {
      lines.push('### What Strong Candidates Do Well');
      for (const p of s.examinerNotesSection.strongCandidatesDoWell) lines.push(`- ${p}`);
    }
    if (s.examinerNotesSection.commonCandidatePitfalls?.length) {
      lines.push('### Common Candidate Pitfalls');
      for (const p of s.examinerNotesSection.commonCandidatePitfalls) lines.push(`- ${p}`);
    }
    lines.push('');
  }

  if (s.stickyNotes?.length) {
    lines.push('## Pinned Sticky Notes (Topical Questions, Examiner Reports & Extra Resources)');
    for (const sn of s.stickyNotes) {
      const internetFlag =
        (sn as { isInternetSource?: boolean; kind?: string }).isInternetSource ||
        sn.kind === 'internet_resource'
          ? ' [Internet Resource — Not Textbook-Based]'
          : '';
      lines.push(`### ${sn.title || 'Sticky Note'}${sn.year ? ` (${sn.year})` : ''}${internetFlag}`);
      if (sn.sourceLabel) lines.push(`*Source: ${sn.sourceLabel}*`);
      if (sn.content) lines.push(sn.content);
      for (const pt of sn.points || []) lines.push(`- ${pt}`);
      lines.push('');
    }
  }

  const sup = (
    spec as {
      internetSupplement?: {
        disclaimer?: string;
        explanatoryWalkthroughs?: { title: string; intuition: string; sourceLabel?: string }[];
        realWorldExamples?: { title: string; summary: string; sourceLabel?: string }[];
      };
    }
  ).internetSupplement;
  if (sup && ((sup.explanatoryWalkthroughs?.length || 0) > 0 || (sup.realWorldExamples?.length || 0) > 0)) {
    lines.push('## Internet Explanatory Material (NOT Textbook-Based)');
    if (sup.disclaimer) lines.push(`> *${sup.disclaimer}*`, '');
    for (const w of sup.explanatoryWalkthroughs || []) {
      lines.push(`### ${w.title} (${w.sourceLabel || 'Internet Resource · Not Textbook'})`, w.intuition, '');
    }
    for (const ex of sup.realWorldExamples || []) {
      lines.push(`### ${ex.title} (${ex.sourceLabel || 'The Economist / Web · Not Textbook'})`, ex.summary, '');
    }
  }

  const webSources = (spec as { webSources?: { title: string; url: string; domain?: string }[] }).webSources;
  if (webSources?.length) {
    lines.push('## Internet Reference Links (Not Textbook-Based · Supplementary Only)');
    for (const ws of webSources) {
      lines.push(`- [${ws.title}](${ws.url})${ws.domain ? ` (${ws.domain})` : ''}`);
    }
    lines.push('');
  }

  if (s.marginScratchpad?.trim()) {
    lines.push('## Margin Notebook Notes', '', s.marginScratchpad.trim(), '');
  }

  return lines.filter((l) => l !== undefined).join('\n');
}

app.post('/api/notes/compile', async (req, res) => {
  try {
    const { subjectId, topicPrompt, templateId, documentIds, useWebSearch, depthTarget, topicPriority } = req.body as {
      subjectId?: string;
      topicPrompt?: string;
      templateId?: 'textbook_spread' | 'concept_atlas' | 'exam_blueprint' | 'cornell_dossier';
      documentIds?: string[];
      useWebSearch?: boolean;
      depthTarget?: '2x' | '2.5x' | '3x' | '3.5x';
      topicPriority?: 'Very high' | 'High' | 'Moderate';
    };
    if (!subjectId || !topicPrompt?.trim()) {
      res.status(400).json({ error: 'Please select a subject and enter the topic you want to compile.' });
      return;
    }
    const subj = db.prepare('SELECT id, name, code FROM subjects WHERE id = ?').get(subjectId) as
      | { id: string; name: string; code: string }
      | undefined;
    if (!subj) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    const allowedTemplates = new Set(['textbook_spread', 'concept_atlas', 'exam_blueprint', 'cornell_dossier']);
    const cleanTemplate = templateId && allowedTemplates.has(templateId) ? templateId : 'textbook_spread';
    const allowedDepths = new Set(['2x', '2.5x', '3x', '3.5x']);
    const cleanDepth = depthTarget && allowedDepths.has(depthTarget) ? depthTarget : undefined;
    const allowedPriorities = new Set(['Very high', 'High', 'Moderate']);
    const cleanPriority = topicPriority && allowedPriorities.has(topicPriority) ? topicPriority : undefined;

    const compiled = await compileIllustratedNote({
      subjectId: subj.id,
      subjectName: subj.name,
      subjectCode: subj.code,
      topicPrompt: topicPrompt.trim(),
      templateId: cleanTemplate,
      documentIds: Array.isArray(documentIds) ? documentIds : [],
      useWebSearch: Boolean(useWebSearch),
      depthTarget: cleanDepth,
      topicPriority: cleanPriority,
    });

    res.json({ noteSpec: compiled });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/notes/compile/edit', async (req, res) => {
  try {
    const { currentNote, instruction, useWebSearch } = req.body as {
      currentNote?: Record<string, unknown>;
      instruction?: string;
      useWebSearch?: boolean;
    };
    if (!currentNote || !instruction?.trim()) {
      res.status(400).json({ error: 'Please enter what you would like to change in the text or template.' });
      return;
    }

    const result = await editCompiledIllustratedNote({
      currentNote,
      instruction: instruction.trim(),
      useWebSearch: Boolean(useWebSearch),
    });
    res.json(result);
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/notes/compile-topical', async (req, res) => {
  try {
    const { subjectId, topicPrompt, templateId, documentIds } = req.body as {
      subjectId?: string;
      topicPrompt?: string;
      templateId?: string;
      documentIds?: string[];
    };
    if (!subjectId || !topicPrompt?.trim()) {
      res.status(400).json({ error: 'Please select a subject and enter the topic for the topical pack.' });
      return;
    }
    const subj = db.prepare('SELECT id, name, code FROM subjects WHERE id = ?').get(subjectId) as
      | { id: string; name: string; code: string }
      | undefined;
    if (!subj) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    const allowedTopicalTemplates = new Set([
      'prism_studio',
      'citrus_botanical',
      'royal_editorial',
      'coral_pop',
      'emerald_atelier',
      'sunset_canvas',
    ]);
    const cleanTemplate = templateId && allowedTopicalTemplates.has(templateId) ? templateId : 'prism_studio';

    const topicalPack = await compileTopicalQuestionPack({
      subjectId: subj.id,
      subjectName: subj.name,
      subjectCode: subj.code,
      topicPrompt: topicPrompt.trim(),
      templateId: cleanTemplate,
      documentIds: Array.isArray(documentIds) ? documentIds : [],
    });

    res.json({ topicalPack });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/notes/compile-topical/edit', async (req, res) => {
  try {
    const { currentPack, instruction } = req.body as {
      currentPack?: Record<string, unknown>;
      instruction?: string;
    };
    if (!currentPack || !instruction?.trim()) {
      res.status(400).json({ error: 'Please enter what you would like to update in the topical pack or template.' });
      return;
    }

    const result = await editTopicalQuestionPack({
      currentPack,
      instruction: instruction.trim(),
    });
    res.json(result);
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/notes/compile/save', async (req, res) => {
  try {
    const { subjectId, folderCategory, noteSpec, existingNoteId } = req.body as {
      subjectId?: string;
      folderCategory?: string;
      noteSpec?: Record<string, unknown>;
      existingNoteId?: string | null;
    };
    if (!subjectId || !noteSpec) {
      res.status(400).json({ error: 'Subject and compiled note are required.' });
      return;
    }
    const subj = db.prepare('SELECT id, name, code FROM subjects WHERE id = ?').get(subjectId) as
      | { id: string; name: string; code: string }
      | undefined;
    if (!subj) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }

    const isTopical = noteSpec.kind === 'topical_pack' || Array.isArray(noteSpec.questions);
    const specJson = JSON.stringify(noteSpec);
    const mdContent = compiledNoteToMarkdown(noteSpec);
    const title = isTopical
      ? String(noteSpec.title || 'Topical Questions & Mark Schemes')
      : `${noteSpec.chapterBadge ? `${noteSpec.chapterBadge}: ` : ''}${String(noteSpec.title || 'Compiled Notes')}`;
    const topicLabel = isTopical
      ? String(noteSpec.topicFocus || noteSpec.title || 'Topical Q&A (2026–2020)')
      : String(noteSpec.chapterBadge || noteSpec.title || 'Compiled Notes');
    const sourceRef = isTopical
      ? `Topical Pack · ${noteSpec.templateId || 'prism_studio'}`
      : `Illustrated Template · ${noteSpec.templateId || 'textbook_spread'}`;
    const cleanCategory = (folderCategory || 'Personal Notes').trim();

    // 1. Save / Update in Stored AI Notes
    let savedNoteId = existingNoteId || null;
    if (savedNoteId) {
      const exists = db.prepare('SELECT id FROM notes WHERE id = ?').get(savedNoteId);
      if (exists) {
        db.prepare(
          "UPDATE notes SET subject_id = ?, topic = ?, category = ?, title = ?, content = ?, source_ref = ?, illustrated_note_json = ?, updated_at = datetime('now') WHERE id = ?"
        ).run(subj.id, topicLabel, 'AI Summary', title, mdContent, sourceRef, specJson, savedNoteId);
      } else {
        savedNoteId = null;
      }
    }
    if (!savedNoteId) {
      savedNoteId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO notes (id, subject_id, topic, category, title, content, source_ref, illustrated_note_json)
         VALUES (?, ?, ?, 'AI Summary', ?, ?, ?, ?)`
      ).run(savedNoteId, subj.id, topicLabel, title, mdContent, sourceRef, specJson);
    }

    // 2. Save directly into the Subject's Library Folder (documents + markdown file + document_pages)
    const docId = crypto.randomUUID();
    const safeSlug = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'compiled-notes';
    const filename = `${safeSlug}.md`;
    const storedName = `${Date.now()}-${docId.slice(0, 8)}-${filename}`;
    const relPath = path.join(subj.id, storedName);
    const absPath = path.join(UPLOAD_ROOT, relPath);
    await fs.mkdir(path.dirname(absPath), { recursive: true });
    const fileBuf = Buffer.from(mdContent, 'utf-8');
    await fs.writeFile(absPath, fileBuf);

    db.prepare(`
      INSERT INTO documents (
        id, subject_id, section, category, title, filename, file_path, mime_type,
        file_size, page_count, summary, illustrated_note_json
      ) VALUES (?, ?, 'library', ?, ?, ?, ?, 'text/markdown', ?, 1, ?, ?)
    `).run(docId, subj.id, cleanCategory, title, filename, relPath, fileBuf.byteLength, mdContent.slice(0, 1200), specJson);

    db.prepare('INSERT INTO document_pages (id, document_id, page_number, content) VALUES (?, ?, 1, ?)').run(
      crypto.randomUUID(),
      docId,
      mdContent
    );

    res.status(201).json({
      note: db.prepare('SELECT * FROM notes WHERE id = ?').get(savedNoteId),
      document: db.prepare('SELECT * FROM documents WHERE id = ?').get(docId),
    });
  } catch (err) {
    sendRouteError(res, err);
  }
});

// 6. Lecture Library & Playlists
app.get('/api/playlists', (req, res) => {
  try {
    const subjectId = req.query.subjectId ? String(req.query.subjectId) : null;
    const rows = db
      .prepare('SELECT * FROM playlists WHERE (? IS NULL OR subject_id = ?) ORDER BY created_at DESC')
      .all(subjectId, subjectId);
    res.json(rows);
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/playlists', (req, res) => {
  try {
    const { subject_id, name, description } = req.body as { subject_id?: string; name?: string; description?: string };
    if (!subject_id || !name?.trim()) {
      res.status(400).json({ error: 'Subject and playlist name are required.' });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO playlists (id, subject_id, name, description) VALUES (?, ?, ?, ?)').run(
      id,
      subject_id,
      name.trim(),
      description?.trim() || ''
    );
    res.status(201).json(db.prepare('SELECT * FROM playlists WHERE id = ?').get(id));
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.delete('/api/playlists/:id', (req, res) => {
  try {
    db.prepare('UPDATE lectures SET playlist_id = NULL WHERE playlist_id = ?').run(req.params.id);
    db.prepare('DELETE FROM playlists WHERE id = ?').run(req.params.id);
    res.json({ deleted: true });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.get('/api/lectures', (req, res) => {
  try {
    const subjectId = req.query.subjectId ? String(req.query.subjectId) : null;
    const playlistId = req.query.playlistId ? String(req.query.playlistId) : null;
    const rows = db
      .prepare(
        `SELECT * FROM lectures
         WHERE (? IS NULL OR subject_id = ?) AND (? IS NULL OR playlist_id = ?)
         ORDER BY created_at DESC`
      )
      .all(subjectId, subjectId, playlistId, playlistId);
    res.json(rows);
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/lectures', (req, res) => {
  try {
    const { subject_id, topic, playlist_id, title, youtube_url, notes } = req.body as {
      subject_id?: string;
      topic?: string;
      playlist_id?: string | null;
      title?: string;
      youtube_url?: string;
      notes?: string;
    };
    if (!subject_id || !title?.trim() || !youtube_url?.trim() || !isValidHttpUrl(youtube_url.trim())) {
      res.status(400).json({ error: 'Subject, title, and a valid YouTube URL are required.' });
      return;
    }
    const ytId = extractYoutubeId(youtube_url.trim());
    if (!ytId) {
      res.status(400).json({ error: 'Could not extract a valid YouTube video ID from the provided URL.' });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO lectures (id, subject_id, topic, playlist_id, title, youtube_url, youtube_id, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, subject_id, topic?.trim() || '', playlist_id || null, title.trim(), youtube_url.trim(), ytId, notes?.trim() || '');
    res.status(201).json(db.prepare('SELECT * FROM lectures WHERE id = ?').get(id));
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.put('/api/lectures/:id', (req, res) => {
  try {
    const { notes, topic, playlist_id, title } = req.body as {
      notes?: string;
      topic?: string;
      playlist_id?: string | null;
      title?: string;
    };
    const existing = db.prepare('SELECT notes, topic, playlist_id, title FROM lectures WHERE id = ?').get(req.params.id) as
      | { notes: string; topic: string; playlist_id: string | null; title: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Lecture not found' });
      return;
    }
    db.prepare('UPDATE lectures SET notes = ?, topic = ?, playlist_id = ?, title = ? WHERE id = ?').run(
      notes !== undefined ? notes : existing.notes,
      topic !== undefined ? topic : existing.topic,
      playlist_id !== undefined ? playlist_id : existing.playlist_id,
      title !== undefined ? title : existing.title,
      req.params.id
    );
    res.json(db.prepare('SELECT * FROM lectures WHERE id = ?').get(req.params.id));
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/lectures/:id/summarize', async (req, res) => {
  try {
    const lec = db
      .prepare('SELECT l.*, s.name as subject_name, s.code as subject_code FROM lectures l JOIN subjects s ON s.id = l.subject_id WHERE l.id = ?')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!lec) {
      res.status(404).json({ error: 'Lecture not found' });
      return;
    }
    const summary = await summarizeLectureVideo({
      subjectName: lec.subject_name as string,
      subjectCode: lec.subject_code as string,
      title: lec.title as string,
      topic: lec.topic as string,
      youtubeUrl: lec.youtube_url as string,
      studentNotes: (req.body.notes as string) ?? (lec.notes as string),
    });
    db.prepare('UPDATE lectures SET ai_summary = ? WHERE id = ?').run(summary, req.params.id);
    res.json({ ai_summary: summary });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.delete('/api/lectures/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM lectures WHERE id = ?').run(req.params.id);
    res.json({ deleted: true });
  } catch (err) {
    sendRouteError(res, err);
  }
});

// 7. IQ Break Games Scores
app.get('/api/iq-games/scores', (_req, res) => {
  try {
    const scores = db
      .prepare('SELECT * FROM iq_game_scores ORDER BY played_at DESC LIMIT 40')
      .all();
    res.json(scores);
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/iq-games/scores', (req, res) => {
  try {
    const { game_id, score, max_score, level_reached, accuracy, details } = req.body as {
      game_id?: string;
      score?: number;
      max_score?: number;
      level_reached?: number;
      accuracy?: number;
      details?: string;
    };
    const allowed = new Set(['matrix', 'nback', 'sequence', 'spatial']);
    if (!game_id || !allowed.has(game_id)) {
      res.status(400).json({ error: 'Invalid IQ game identifier.' });
      return;
    }
    const cleanScore = Math.max(0, Math.round(Number(score) || 0));
    const cleanMax = Math.max(1, Math.round(Number(max_score) || 1));
    const cleanLevel = Math.max(1, Math.round(Number(level_reached) || 1));
    const cleanAcc = Math.min(100, Math.max(0, Math.round(Number(accuracy) || 0)));
    const id = crypto.randomUUID();
    db.prepare(
      'INSERT INTO iq_game_scores (id, game_id, score, max_score, level_reached, accuracy, details) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, game_id, cleanScore, cleanMax, cleanLevel, cleanAcc, String(details || '').slice(0, 200));
    res.status(201).json(db.prepare('SELECT * FROM iq_game_scores WHERE id = ?').get(id));
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/iq-games/topic-quiz', async (req, res) => {
  try {
    const { itemIds, questionCount } = (req.body || {}) as {
      itemIds?: string[];
      questionCount?: number;
    };

    const rows = db
      .prepare(
        `SELECT i.*, s.name as subject_name, s.code as subject_code
         FROM study_plan_items i
         JOIN subjects s ON s.id = i.subject_id
         WHERE i.completed = 1
         ORDER BY i.sort_order ASC`
      )
      .all() as {
      id: string;
      subject_id: string;
      subject_name: string;
      subject_code: string;
      syllabus_topic_code: string;
      topic_title: string;
      subtopics_json: string;
      study_focus: string;
    }[];

    const filtered =
      Array.isArray(itemIds) && itemIds.length > 0
        ? rows.filter((r) => itemIds.includes(r.id))
        : rows;

    if (filtered.length === 0) {
      res.status(400).json({
        error:
          'No studied topics have been ticked in your AI Study Planner yet. Mark at least one topic as studied first.',
      });
      return;
    }

    const studiedTopics = filtered.slice(0, 12).map((r) => {
      let subtopics: string[] = [];
      try {
        subtopics = JSON.parse(r.subtopics_json || '[]');
      } catch {
        subtopics = [];
      }
      return {
        id: r.id,
        subject_id: r.subject_id,
        subject_name: r.subject_name,
        subject_code: r.subject_code,
        syllabus_topic_code: r.syllabus_topic_code,
        topic_title: r.topic_title,
        subtopics,
        study_focus: r.study_focus,
      };
    });

    const result = await generateStudiedTopicQuiz({
      studiedTopics,
      questionCount: questionCount || 6,
    });
    res.json(result);
  } catch (err) {
    sendRouteError(res, err);
  }
});

// 8. Focus Timer Sessions
app.get('/api/focus', (_req, res) => {
  try {
    const sessions = db.prepare('SELECT * FROM focus_sessions ORDER BY completed_at DESC LIMIT 20').all();
    const totalMinutes = (
      db.prepare('SELECT COALESCE(SUM(duration_minutes), 0) as total FROM focus_sessions').get() as { total: number }
    ).total;
    res.json({ sessions, totalMinutes });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/focus', (req, res) => {
  try {
    const { subject_id, duration_minutes, label } = req.body as {
      subject_id?: string | null;
      duration_minutes?: number;
      label?: string;
    };
    const mins = Number(duration_minutes) || 25;
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO focus_sessions (id, subject_id, duration_minutes, label) VALUES (?, ?, ?, ?)').run(
      id,
      subject_id || null,
      mins,
      label?.trim() || 'Focused Study Session'
    );
    res.status(201).json(db.prepare('SELECT * FROM focus_sessions WHERE id = ?').get(id));
  } catch (err) {
    sendRouteError(res, err);
  }
});

// 8b. Focus Timer To-Do List
app.get('/api/todos', (_req, res) => {
  try {
    const rows = db
      .prepare('SELECT * FROM focus_todos ORDER BY completed ASC, created_at DESC')
      .all() as Record<string, unknown>[];
    res.json(
      rows.map((r) => ({
        ...r,
        completed: Number(r.completed) === 1,
      }))
    );
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/todos', (req, res) => {
  try {
    const { title, subject_id } = req.body as { title?: string; subject_id?: string | null };
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) {
      res.status(400).json({ error: 'Task title is required.' });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO focus_todos (id, title, subject_id, completed) VALUES (?, ?, ?, 0)').run(
      id,
      cleanTitle,
      subject_id || null
    );
    const created = db.prepare('SELECT * FROM focus_todos WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ ...created, completed: Number(created.completed) === 1 });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.patch('/api/todos/:id', (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM focus_todos WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'To-do task not found.' });
      return;
    }
    const completed =
      req.body?.completed !== undefined ? (req.body.completed ? 1 : 0) : Number(existing.completed);
    const title =
      req.body?.title !== undefined && String(req.body.title).trim()
        ? String(req.body.title).trim()
        : String(existing.title);
    db.prepare('UPDATE focus_todos SET completed = ?, title = ? WHERE id = ?').run(completed, title, req.params.id);
    const updated = db.prepare('SELECT * FROM focus_todos WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json({ ...updated, completed: Number(updated.completed) === 1 });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.delete('/api/todos/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM focus_todos WHERE id = ?').run(req.params.id);
    res.json({ deleted: true });
  } catch (err) {
    sendRouteError(res, err);
  }
});

// 9. AI Study Assistant
app.get('/api/assistant/messages', (req, res) => {
  try {
    const subjectId = req.query.subjectId ? String(req.query.subjectId) : null;
    const rows = db
      .prepare('SELECT * FROM chat_messages WHERE (? IS NULL OR subject_id = ? OR subject_id IS NULL) ORDER BY created_at ASC LIMIT 60')
      .all(subjectId, subjectId) as Record<string, unknown>[];
    res.json(
      rows.map((r) => ({
        ...r,
        citations: parseJsonSafe(r.citations_json as string, []),
      }))
    );
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/assistant/chat', async (req, res) => {
  try {
    const { question, subjectId, contextLabel } = req.body as {
      question?: string;
      subjectId?: string | null;
      contextLabel?: string;
    };
    if (!question?.trim()) {
      res.status(400).json({ error: 'Question is required.' });
      return;
    }

    const recentHistory = db
      .prepare('SELECT role, content FROM chat_messages ORDER BY created_at DESC LIMIT 8')
      .all() as { role: 'user' | 'assistant'; content: string }[];
    recentHistory.reverse();

    const userMsgId = crypto.randomUUID();
    db.prepare(
      'INSERT INTO chat_messages (id, subject_id, context_label, role, content, citations_json) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(userMsgId, subjectId || null, contextLabel || '', 'user', question.trim(), '[]');

    const result = await queryStudyAssistant({
      question: question.trim(),
      subjectId: subjectId || null,
      contextLabel: contextLabel || 'Study Workspace',
      history: recentHistory,
    });

    const aiMsgId = crypto.randomUUID();
    db.prepare(
      'INSERT INTO chat_messages (id, subject_id, context_label, role, content, citations_json) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      aiMsgId,
      subjectId || null,
      contextLabel || '',
      'assistant',
      result.answer,
      JSON.stringify(result.citations || [])
    );

    res.json({
      userMessage: {
        id: userMsgId,
        subject_id: subjectId || null,
        context_label: contextLabel || '',
        role: 'user',
        content: question.trim(),
        citations: [],
      },
      assistantMessage: {
        id: aiMsgId,
        subject_id: subjectId || null,
        context_label: contextLabel || '',
        role: 'assistant',
        content: result.answer,
        citations: result.citations || [],
      },
    });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.delete('/api/assistant/messages', (_req, res) => {
  try {
    db.prepare('DELETE FROM chat_messages').run();
    res.json({ cleared: true });
  } catch (err) {
    sendRouteError(res, err);
  }
});

// 10. British Academic English & Vocabulary Lab
app.post('/api/english/upgrade', async (req, res) => {
  try {
    const { draftSentence, mode, subjectContext } = req.body as {
      draftSentence?: string;
      mode?: 'formal_english' | 'academic_vocabulary' | 'evaluative_phrasing' | 'grammar_check';
      subjectContext?: string;
    };
    if (!draftSentence?.trim()) {
      res.status(400).json({ error: 'Please enter a sentence or paragraph to refine.' });
      return;
    }
    const result = await upgradeAcademicWriting({
      draftSentence: draftSentence.trim(),
      mode: mode || 'formal_english',
      subjectContext,
    });
    res.json({ result });
  } catch (err) {
    sendRouteError(res, err);
  }
});

// 11. Vocabulary Books (PDF Upload, Extraction, AI Teacher & Essay Recommendations)
app.get('/api/vocab/books', (_req, res) => {
  try {
    const books = db.prepare('SELECT * FROM vocab_books ORDER BY created_at DESC').all() as Record<string, unknown>[];
    const enriched = books.map((b) => {
      const count = (
        db.prepare('SELECT COUNT(*) as c FROM vocab_words WHERE book_id = ?').get(b.id as string) as { c: number }
      ).c;
      return { ...b, word_count: count };
    });
    res.json(enriched);
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/vocab/books/upload', upload.array('files', 10), async (req, res) => {
  try {
    const files = req.files as Express.Multer.File[] | undefined;
    if (!files || files.length === 0) {
      res.status(400).json({ error: 'Please select at least one vocabulary book PDF to upload.' });
      return;
    }

    const insertBook = db.prepare(`
      INSERT INTO vocab_books (id, title, filename, file_path, mime_type, file_size, page_count, extracted_up_to_page)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    `);
    const insertPage = db.prepare(
      'INSERT INTO vocab_book_pages (id, book_id, page_number, content) VALUES (?, ?, ?, ?)'
    );

    const createdBooks: unknown[] = [];
    const pendingBgTasks: (() => Promise<void>)[] = [];
    const maxBgPage = 600;

    for (const file of files) {
      const bookId = crypto.randomUUID();
      let pageCount = 0;
      let pages: { pageNumber: number; text: string }[] = [];
      let hasRemaining = false;
      const isPdf = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');

      if (isPdf) {
        try {
          const extracted = await extractPdfInitialPages(file.path, 25);
          pageCount = extracted.pageCount;
          pages = extracted.pages;
          hasRemaining = extracted.hasRemaining;
        } catch {
          pageCount = 0;
          pages = [];
          hasRemaining = false;
        }
      } else if (file.mimetype.startsWith('text/')) {
        const txt = await fs.readFile(resolveSafeUploadPath(file.path), 'utf-8');
        pageCount = 1;
        pages = [{ pageNumber: 1, text: txt }];
      }

      const title =
        files.length === 1 && req.body.title ? String(req.body.title).trim() : file.originalname.replace(/\.[^/.]+$/, '');

      db.exec('BEGIN');
      try {
        insertBook.run(bookId, title, file.originalname, file.path, file.mimetype, file.size, pageCount);

        for (const p of pages) {
          if (p.text) {
            insertPage.run(crypto.randomUUID(), bookId, p.pageNumber, p.text);
          }
        }
        db.exec('COMMIT');
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      if (isPdf && hasRemaining) {
        const filePath = file.path;
        pendingBgTasks.push(async () => {
          try {
            await extractPdfPageRangeBatched(
              filePath,
              26,
              40,
              (batch) => {
                const stillExists = db.prepare('SELECT id FROM vocab_books WHERE id = ?').get(bookId);
                if (!stillExists) return false;
                db.exec('BEGIN');
                try {
                  for (const p of batch) {
                    if (p.text) {
                      insertPage.run(crypto.randomUUID(), bookId, p.pageNumber, p.text);
                    }
                  }
                  db.exec('COMMIT');
                } catch {
                  db.exec('ROLLBACK');
                  return false;
                }
                return true;
              },
              maxBgPage
            );
            scheduleCloudSync(1000);
          } catch {
            // ignore background indexing errors
          }
        });
      }

      if (isCloudSyncEnabled()) {
        await syncUploadFileToCloud(file.path);
      }
      createdBooks.push({
        ...(db.prepare('SELECT * FROM vocab_books WHERE id = ?').get(bookId) as Record<string, unknown>),
        word_count: 0,
      });
    }

    if (isCloudSyncEnabled()) {
      res.locals.cloudSynced = true;
      await runCloudSyncNow();
      const syncErr = getCloudSyncDiagnostics().lastError;
      if (syncErr) {
        res.setHeader('X-Cloud-Sync-Error', syncErr);
      }
    }

    res.status(201).json(createdBooks);

    for (const task of pendingBgTasks) {
      enqueueBackgroundPdfTask(task);
    }
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.get('/api/vocab/books/:bookId/file', async (req, res) => {
  try {
    const book = db
      .prepare('SELECT file_path, mime_type, filename FROM vocab_books WHERE id = ?')
      .get(req.params.bookId) as { file_path: string; mime_type: string | null; filename: string } | undefined;
    if (!book) {
      res.status(404).json({ error: 'Vocabulary book not found' });
      return;
    }
    const safePath = await ensureUploadFileAvailable(book.file_path);
    res.setHeader('Content-Type', book.mime_type || 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(book.filename)}"`);
    res.sendFile(safePath);
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

app.post('/api/vocab/books/:bookId/extract', async (req, res) => {
  try {
    const book = db.prepare('SELECT * FROM vocab_books WHERE id = ?').get(req.params.bookId) as
      | {
          id: string;
          title: string;
          file_path: string;
          mime_type: string | null;
          file_size: number;
          page_count: number;
          extracted_up_to_page: number;
        }
      | undefined;

    if (!book) {
      res.status(404).json({ error: 'Vocabulary book not found' });
      return;
    }

    const totalPages = Math.max(1, book.page_count || 1);
    const reqStart = req.body.startPage ? Number(req.body.startPage) : null;
    const reqEnd = req.body.endPage ? Number(req.body.endPage) : null;

    const startPage = reqStart || (book.extracted_up_to_page >= totalPages ? 1 : book.extracted_up_to_page + 1);
    const endPage = Math.min(totalPages, reqEnd || startPage + 11);

    const existingRows = db
      .prepare('SELECT word FROM vocab_words WHERE book_id = ?')
      .all(book.id) as { word: string }[];
    const existingWords = existingRows.map((r) => r.word);
    const existingSet = new Set(existingWords.map((w) => w.toLowerCase()));

    const extracted = (await extractVocabularyFromBook({
      bookId: book.id,
      bookTitle: book.title,
      filePath: book.file_path,
      mimeType: book.mime_type,
      fileSize: book.file_size,
      startPage,
      endPage,
      existingWords,
    })) as {
      word: string;
      part_of_speech: string;
      pronunciation: string;
      meaning: string;
      memory_hook: string;
      example_sentence: string;
      as_level_context: string;
      synonyms: string[];
      source_page: number;
    }[];

    const insertWord = db.prepare(`
      INSERT INTO vocab_words (
        id, book_id, word, part_of_speech, pronunciation, meaning, memory_hook,
        example_sentence, as_level_context, synonyms_json, source_page
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const added: unknown[] = [];
    for (const item of extracted) {
      if (!item.word || existingSet.has(item.word.trim().toLowerCase())) continue;
      existingSet.add(item.word.trim().toLowerCase());
      const wid = crypto.randomUUID();
      insertWord.run(
        wid,
        book.id,
        item.word.trim(),
        item.part_of_speech || '',
        item.pronunciation || '',
        item.meaning || '',
        item.memory_hook || '',
        item.example_sentence || '',
        item.as_level_context || '',
        JSON.stringify(item.synonyms || []),
        item.source_page || startPage
      );
      added.push(db.prepare('SELECT * FROM vocab_words WHERE id = ?').get(wid));
    }

    const newCursor = Math.max(book.extracted_up_to_page, endPage);
    db.prepare('UPDATE vocab_books SET extracted_up_to_page = ? WHERE id = ?').run(newCursor, book.id);

    res.json({ addedCount: added.length, startPage, endPage, extractedUpToPage: newCursor });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.delete('/api/vocab/books/:bookId', async (req, res) => {
  try {
    const book = db.prepare('SELECT file_path FROM vocab_books WHERE id = ?').get(req.params.bookId) as
      | { file_path: string }
      | undefined;
    if (!book) {
      res.status(404).json({ error: 'Book not found' });
      return;
    }
    db.prepare('DELETE FROM vocab_books WHERE id = ?').run(req.params.bookId);
    try {
      await fs.unlink(resolveSafeUploadPath(book.file_path));
    } catch {
      // ignore if missing
    }
    if (isCloudSyncEnabled()) {
      await deleteCloudUploadFile(book.file_path);
      res.locals.cloudSynced = true;
      await runCloudSyncNow();
    }
    res.json({ deleted: true });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.get('/api/vocab/words', (req, res) => {
  try {
    const bookId = req.query.bookId ? String(req.query.bookId) : null;
    const status = req.query.status ? String(req.query.status) : null;
    const q = req.query.q ? `%${String(req.query.q).trim()}%` : null;

    const rows = db
      .prepare(
        `SELECT w.*, b.title as book_title
         FROM vocab_words w
         JOIN vocab_books b ON b.id = w.book_id
         WHERE (? IS NULL OR w.book_id = ?)
           AND (? IS NULL OR w.mastery_status = ?)
           AND (? IS NULL OR w.word LIKE ? OR w.meaning LIKE ? OR w.as_level_context LIKE ?)
         ORDER BY w.created_at DESC`
      )
      .all(bookId, bookId, status, status, q, q, q, q) as Record<string, unknown>[];

    res.json(
      rows.map((r) => ({
        ...r,
        synonyms: parseJsonSafe(r.synonyms_json as string, []),
      }))
    );
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.patch('/api/vocab/words/:wordId', (req, res) => {
  try {
    const { mastery_status } = req.body as { mastery_status?: string };
    if (!mastery_status || !['new', 'learning', 'mastered'].includes(mastery_status)) {
      res.status(400).json({ error: 'Invalid mastery_status' });
      return;
    }
    db.prepare('UPDATE vocab_words SET mastery_status = ? WHERE id = ?').run(mastery_status, req.params.wordId);
    res.json({ updated: true });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.delete('/api/vocab/words/:wordId', (req, res) => {
  try {
    db.prepare('DELETE FROM vocab_words WHERE id = ?').run(req.params.wordId);
    res.json({ deleted: true });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/vocab/teach', async (req, res) => {
  try {
    const { bookId, focusPrompt, wordIds } = req.body as {
      bookId?: string;
      focusPrompt?: string;
      wordIds?: string[];
    };

    let words: { id: string; word: string; meaning: string; memory_hook: string; book_title: string }[] = [];
    if (wordIds && wordIds.length > 0) {
      const placeholders = wordIds.map(() => '?').join(',');
      words = db
        .prepare(
          `SELECT w.id, w.word, w.meaning, w.memory_hook, b.title as book_title
           FROM vocab_words w JOIN vocab_books b ON b.id = w.book_id
           WHERE w.id IN (${placeholders}) LIMIT 6`
        )
        .all(...wordIds) as typeof words;
    } else {
      words = db
        .prepare(
          `SELECT w.id, w.word, w.meaning, w.memory_hook, b.title as book_title
           FROM vocab_words w JOIN vocab_books b ON b.id = w.book_id
           WHERE (? IS NULL OR w.book_id = ?) AND w.mastery_status != 'mastered'
           ORDER BY RANDOM() LIMIT 5`
        )
        .all(bookId || null, bookId || null) as typeof words;

      if (words.length === 0) {
        words = db
          .prepare(
            `SELECT w.id, w.word, w.meaning, w.memory_hook, b.title as book_title
             FROM vocab_words w JOIN vocab_books b ON b.id = w.book_id
             WHERE (? IS NULL OR w.book_id = ?)
             ORDER BY RANDOM() LIMIT 5`
          )
          .all(bookId || null, bookId || null) as typeof words;
      }
    }

    if (words.length === 0) {
      res.status(400).json({
        error: 'Upload at least one vocabulary book PDF and extract words first so the AI can teach from your books.',
      });
      return;
    }

    const lesson = await generateVocabLessonSession({ words, focusPrompt });
    res.json({ lesson, words });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/vocab/practice', async (req, res) => {
  try {
    const { wordId, word, meaning, studentSentence } = req.body as {
      wordId?: string;
      word?: string;
      meaning?: string;
      studentSentence?: string;
    };
    if (!word || !studentSentence?.trim()) {
      res.status(400).json({ error: 'Please write a sentence using the word.' });
      return;
    }
    const feedback = await evaluateVocabPracticeSentence({
      word,
      meaning: meaning || '',
      studentSentence: studentSentence.trim(),
    });
    if (wordId) {
      db.prepare(
        "UPDATE vocab_words SET times_practised = times_practised + 1, mastery_status = CASE WHEN mastery_status = 'new' THEN 'learning' ELSE mastery_status END WHERE id = ?"
      ).run(wordId);
    }
    res.json({ feedback });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/essays/:id/recommend-vocab', async (req, res) => {
  try {
    const row = db
      .prepare(
        'SELECT e.*, s.name as subject_name, s.code as subject_code FROM essay_sessions e JOIN subjects s ON s.id = e.subject_id WHERE e.id = ?'
      )
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Essay session not found' });
      return;
    }

    const vocabWords = db
      .prepare(
        `SELECT w.word, w.meaning, b.title as book_title, w.as_level_context
         FROM vocab_words w JOIN vocab_books b ON b.id = w.book_id
         ORDER BY w.times_practised ASC, RANDOM() LIMIT 120`
      )
      .all() as { word: string; meaning: string; book_title: string; as_level_context: string }[];

    if (vocabWords.length === 0) {
      res.status(400).json({
        error: 'No vocabulary words extracted yet. Upload your vocabulary book PDFs in Vocabulary & English and extract words first.',
      });
      return;
    }

    const draftBlocks =
      (req.body.draft_blocks as { heading?: string; tag: string; content: string }[] | undefined) ||
      parseJsonSafe<{ heading?: string; tag: string; content: string }[]>(row.draft_blocks_json as string, []);

    const recommendations = await recommendVocabForEssay({
      subjectName: row.subject_name as string,
      subjectCode: row.subject_code as string,
      questionText: row.question_text as string,
      draftBlocks,
      vocabWords,
    });

    res.json({ recommendations });
  } catch (err) {
    sendRouteError(res, err);
  }
});

// 12. Intelligent AI Study Planner (Chat-Driven + Monthly Goal Illustration + Checklist)
function getPlannerPayload() {
  const subjects = db.prepare('SELECT id, name, code FROM subjects ORDER BY created_at ASC').all() as {
    id: string;
    name: string;
    code: string;
  }[];

  const examDates = db.prepare('SELECT * FROM exam_schedules').all();
  const activePlan = db
    .prepare('SELECT * FROM study_plans ORDER BY created_at DESC LIMIT 1')
    .get() as Record<string, unknown> | undefined;

  const rawItems = activePlan
    ? (db
        .prepare('SELECT * FROM study_plan_items WHERE plan_id = ? ORDER BY month_key ASC, sort_order ASC')
        .all(String(activePlan.id)) as Record<string, unknown>[])
    : [];

  const items = rawItems.map((it) => ({
    id: it.id,
    plan_id: it.plan_id,
    month_key: it.month_key,
    month_label: it.month_label,
    milestone_focus: it.milestone_focus,
    subject_id: it.subject_id,
    syllabus_topic_code: it.syllabus_topic_code,
    topic_title: it.topic_title,
    subtopics: parseJsonSafe<string[]>(String(it.subtopics_json || '[]'), []),
    study_focus: it.study_focus,
    past_paper_practice: it.past_paper_practice,
    priority: it.priority,
    completed: Number(it.completed) === 1,
    sort_order: it.sort_order,
  }));

  const syllabusStatus = subjects.map((s) => {
    const docCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM documents WHERE subject_id = ? AND section = 'syllabus'")
        .get(s.id) as { c: number }
    ).c;
    const topicCount = (
      db.prepare('SELECT COUNT(*) as c FROM syllabus_topics WHERE subject_id = ?').get(s.id) as { c: number }
    ).c;
    return {
      subject_id: s.id,
      subject_name: s.name,
      subject_code: s.code,
      has_syllabus_doc: docCount > 0,
      topic_count: topicCount,
    };
  });

  const rawMessages = db
    .prepare('SELECT * FROM study_planner_messages ORDER BY created_at ASC LIMIT 80')
    .all() as Record<string, unknown>[];

  const messages = rawMessages.map((m) => ({
    id: String(m.id),
    role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
    content: String(m.content || ''),
    illustratedMonths: parseJsonSafe<unknown[]>(String(m.illustrated_months_json || '[]'), []),
    planId: m.plan_id ? String(m.plan_id) : null,
    created_at: String(m.created_at || ''),
  }));

  return { examDates, activePlan: activePlan || null, items, syllabusStatus, messages };
}

function resolvePlannerSubjectId(
  rawId: string,
  subjects: { id: string; code: string; name: string }[]
): string {
  const lower = String(rawId || '').trim().toLowerCase();
  const exact = subjects.find((s) => s.id.toLowerCase() === lower);
  if (exact) return exact.id;
  const byCodeOrName = subjects.find(
    (s) => s.code.toLowerCase() === lower || s.name.toLowerCase().includes(lower) || lower.includes(s.id.toLowerCase())
  );
  return byCodeOrName ? byCodeOrName.id : subjects[0]?.id || 'economics';
}

function persistStudyPlanRecord(params: {
  title: string;
  startDate: string;
  hoursPerWeek: number;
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
  allSubjects: { id: string; code: string; name: string }[];
}): string {
  const planId = crypto.randomUUID();
  db.prepare(
    'INSERT INTO study_plans (id, title, start_date, hours_per_week, summary, strategy_notes) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    planId,
    params.title || 'Cambridge AS Level Monthly Study Roadmap',
    params.startDate,
    params.hoursPerWeek,
    params.summary || '',
    params.strategyNotes || ''
  );

  const insertItem = db.prepare(`
    INSERT INTO study_plan_items (
      id, plan_id, month_key, month_label, milestone_focus, subject_id,
      syllabus_topic_code, topic_title, subtopics_json, study_focus, past_paper_practice,
      priority, completed, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);

  let sortOrder = 0;
  for (const month of params.months || []) {
    for (const item of month.items || []) {
      const cleanPriority =
        item.priority === 'high' || item.priority === 'revision' ? item.priority : 'core';
      insertItem.run(
        crypto.randomUUID(),
        planId,
        String(month.monthKey || params.startDate.slice(0, 7)).slice(0, 7),
        String(month.monthLabel || month.monthKey || ''),
        String(month.milestoneFocus || ''),
        resolvePlannerSubjectId(item.subjectId, params.allSubjects),
        String(item.syllabusTopicCode || ''),
        String(item.topicTitle || 'Syllabus Topic'),
        JSON.stringify(Array.isArray(item.subtopics) ? item.subtopics : []),
        String(item.studyFocus || ''),
        String(item.pastPaperPractice || ''),
        cleanPriority,
        sortOrder++
      );
    }
  }
  return planId;
}

function buildIllustratedMonthsSummary(
  months: {
    monthKey: string;
    monthLabel: string;
    milestoneFocus: string;
    items: {
      subjectId: string;
      syllabusTopicCode: string;
      topicTitle: string;
      priority: string;
    }[];
  }[],
  allSubjects: { id: string; code: string; name: string }[],
  hoursPerWeek: number
) {
  return months.map((m, idx) => {
    const totalItems = Math.max(1, m.items.length);
    const hasRevision = m.items.some((i) => i.priority === 'revision');
    const phase: 'foundation' | 'consolidation' | 'revision' = hasRevision
      ? 'revision'
      : idx === 0
      ? 'foundation'
      : 'consolidation';

    const bySubject = new Map<string, typeof m.items>();
    for (const it of m.items) {
      const sid = resolvePlannerSubjectId(it.subjectId, allSubjects);
      const list = bySubject.get(sid) || [];
      list.push(it);
      bySubject.set(sid, list);
    }

    const subjectBreakdown = Array.from(bySubject.entries()).map(([sid, list]) => {
      const subj = allSubjects.find((s) => s.id === sid);
      return {
        subjectId: sid,
        subjectName: subj ? `${subj.name} (${subj.code})` : sid,
        sharePercent: Math.max(10, Math.round((list.length / totalItems) * 100)),
        monthlyGoal: list.map((l) => l.topicTitle).slice(0, 2).join(' & '),
        keyTopics: list
          .map((l) => (l.syllabusTopicCode ? `${l.syllabusTopicCode} ${l.topicTitle}` : l.topicTitle))
          .slice(0, 4),
      };
    });

    return {
      monthKey: m.monthKey,
      monthLabel: m.monthLabel,
      phase,
      headlineGoal: m.milestoneFocus || `Master ${m.items.length} syllabus goals across your subjects`,
      targetHours: hoursPerWeek * 4,
      subjectBreakdown,
      checkpointTarget: hasRevision
        ? 'Complete timed past paper + mark-scheme review across active subjects'
        : `Finish ${m.items.length} syllabus units and 1 timed practice essay`,
    };
  });
}

app.get('/api/planner', (_req, res) => {
  try {
    res.json(getPlannerPayload());
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.put('/api/planner/exams', (req, res) => {
  try {
    const { schedules } = req.body as {
      schedules?: {
        subject_id: string;
        exam_date: string;
        paper_label?: string;
        target_grade?: string;
        notes?: string;
      }[];
    };
    if (!Array.isArray(schedules)) {
      res.status(400).json({ error: 'Schedules array is required.' });
      return;
    }

    const upsert = db.prepare(`
      INSERT INTO exam_schedules (subject_id, exam_date, paper_label, target_grade, notes, updated_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(subject_id) DO UPDATE SET
        exam_date = excluded.exam_date,
        paper_label = excluded.paper_label,
        target_grade = excluded.target_grade,
        notes = excluded.notes,
        updated_at = datetime('now')
    `);

    for (const row of schedules) {
      if (!row.subject_id || !/^\d{4}-\d{2}-\d{2}$/.test(String(row.exam_date || ''))) continue;
      upsert.run(
        row.subject_id,
        row.exam_date,
        (row.paper_label || 'All AS Level Papers').trim(),
        (row.target_grade || 'A').trim(),
        (row.notes || '').trim()
      );
    }

    res.json(getPlannerPayload());
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/planner/generate', async (req, res) => {
  try {
    const { startDate, hoursPerWeek, schedules } = req.body as {
      startDate?: string;
      hoursPerWeek?: number;
      schedules?: {
        subject_id: string;
        exam_date: string;
        paper_label?: string;
        target_grade?: string;
      }[];
    };

    if (Array.isArray(schedules) && schedules.length > 0) {
      const upsert = db.prepare(`
        INSERT INTO exam_schedules (subject_id, exam_date, paper_label, target_grade, notes, updated_at)
        VALUES (?, ?, ?, ?, '', datetime('now'))
        ON CONFLICT(subject_id) DO UPDATE SET
          exam_date = excluded.exam_date,
          paper_label = excluded.paper_label,
          target_grade = excluded.target_grade,
          updated_at = datetime('now')
      `);
      for (const row of schedules) {
        if (!row.subject_id || !/^\d{4}-\d{2}-\d{2}$/.test(String(row.exam_date || ''))) continue;
        upsert.run(
          row.subject_id,
          row.exam_date,
          (row.paper_label || 'All AS Level Papers').trim(),
          (row.target_grade || 'A').trim()
        );
      }
    }

    const savedRows = db
      .prepare(
        `SELECT e.subject_id, e.exam_date, e.paper_label, e.target_grade, s.name as subject_name, s.code as subject_code
         FROM exam_schedules e
         JOIN subjects s ON s.id = e.subject_id
         ORDER BY e.exam_date ASC`
      )
      .all() as {
      subject_id: string;
      exam_date: string;
      paper_label: string;
      target_grade: string;
      subject_name: string;
      subject_code: string;
    }[];

    if (savedRows.length === 0) {
      res.status(400).json({ error: 'Please enter your exam date for at least one subject first.' });
      return;
    }

    const cleanStart =
      startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)
        ? startDate
        : new Date().toISOString().slice(0, 10);
    const cleanHours = Math.min(80, Math.max(3, Math.round(Number(hoursPerWeek) || 15)));

    const generated = await generateMonthlyStudyPlan({
      startDate: cleanStart,
      hoursPerWeek: cleanHours,
      examEntries: savedRows.map((r) => ({
        subjectId: r.subject_id,
        subjectCode: r.subject_code,
        subjectName: r.subject_name,
        examDate: r.exam_date,
        paperLabel: r.paper_label,
        targetGrade: r.target_grade,
      })),
    });

    const allSubjects = db.prepare('SELECT id, code, name FROM subjects').all() as {
      id: string;
      code: string;
      name: string;
    }[];

    const planId = persistStudyPlanRecord({
      title: generated.title,
      startDate: cleanStart,
      hoursPerWeek: cleanHours,
      summary: generated.summary,
      strategyNotes: generated.strategyNotes,
      months: generated.months || [],
      allSubjects,
    });

    const illustratedMonths = buildIllustratedMonthsSummary(generated.months || [], allSubjects, cleanHours);

    db.prepare(
      'INSERT INTO study_planner_messages (id, role, content, illustrated_months_json, plan_id) VALUES (?, ?, ?, ?, ?)'
    ).run(
      crypto.randomUUID(),
      'assistant',
      `${generated.summary}\n\n**Pacing Strategy:** ${generated.strategyNotes}`,
      JSON.stringify(illustratedMonths),
      planId
    );

    res.status(201).json(getPlannerPayload());
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/planner/chat', async (req, res) => {
  try {
    const { message, startDate, hoursPerWeek } = req.body as {
      message?: string;
      startDate?: string;
      hoursPerWeek?: number;
    };
    const trimmed = String(message || '').trim();
    if (!trimmed) {
      res.status(400).json({ error: 'Please write a message to your Study Planner AI.' });
      return;
    }

    const allSubjects = db.prepare('SELECT id, code, name FROM subjects ORDER BY created_at ASC').all() as {
      id: string;
      code: string;
      name: string;
    }[];
    const examSchedules = db
      .prepare('SELECT subject_id, exam_date, paper_label, target_grade FROM exam_schedules')
      .all() as { subject_id: string; exam_date: string; paper_label: string; target_grade: string }[];

    const activePlan = db
      .prepare('SELECT * FROM study_plans ORDER BY created_at DESC LIMIT 1')
      .get() as
      | {
          id: string;
          title: string;
          summary: string;
          strategy_notes: string;
          start_date: string;
          hours_per_week: number;
        }
      | undefined;

    const currentItems = activePlan
      ? (db
          .prepare('SELECT * FROM study_plan_items WHERE plan_id = ? ORDER BY month_key ASC, sort_order ASC')
          .all(activePlan.id) as {
          month_key: string;
          month_label: string;
          milestone_focus: string;
          subject_id: string;
          syllabus_topic_code: string;
          topic_title: string;
          completed: number;
          priority: string;
        }[])
      : [];

    const history = db
      .prepare('SELECT role, content FROM study_planner_messages ORDER BY created_at DESC LIMIT 10')
      .all() as { role: 'user' | 'assistant'; content: string }[];

    const cleanStart =
      startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)
        ? startDate
        : activePlan?.start_date || new Date().toISOString().slice(0, 10);
    const cleanHours = Math.min(80, Math.max(3, Math.round(Number(hoursPerWeek) || activePlan?.hours_per_week || 18)));

    db.prepare(
      'INSERT INTO study_planner_messages (id, role, content, illustrated_months_json, plan_id) VALUES (?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), 'user', trimmed, '[]', activePlan?.id ?? null);

    const aiResult = await chatWithStudyPlanner({
      userMessage: trimmed,
      startDate: cleanStart,
      hoursPerWeek: cleanHours,
      subjects: allSubjects,
      examSchedules,
      activePlan: activePlan || null,
      currentItems: currentItems.map((it) => ({ ...it, completed: Number(it.completed) === 1 })),
      history: history.reverse(),
    });

    // Save any exam dates mentioned in chat
    if (Array.isArray(aiResult.detectedExamDates) && aiResult.detectedExamDates.length > 0) {
      const upsert = db.prepare(`
        INSERT INTO exam_schedules (subject_id, exam_date, paper_label, target_grade, notes, updated_at)
        VALUES (?, ?, ?, ?, '', datetime('now'))
        ON CONFLICT(subject_id) DO UPDATE SET
          exam_date = excluded.exam_date,
          paper_label = excluded.paper_label,
          target_grade = excluded.target_grade,
          updated_at = datetime('now')
      `);
      for (const det of aiResult.detectedExamDates) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(det.examDate || ''))) continue;
        const sid = resolvePlannerSubjectId(det.subjectId, allSubjects);
        upsert.run(sid, det.examDate, det.paperLabel || 'AS Level Papers 1 & 2', det.targetGrade || 'A');
      }
    }

    let createdPlanId: string | null = activePlan?.id ?? null;
    if (aiResult.shouldUpdatePlan && aiResult.updatedPlan?.months && aiResult.updatedPlan.months.length > 0) {
      createdPlanId = persistStudyPlanRecord({
        title: aiResult.updatedPlan.title || 'Cambridge AS Level Monthly Study Roadmap',
        startDate: cleanStart,
        hoursPerWeek: cleanHours,
        summary: aiResult.updatedPlan.summary || aiResult.reply,
        strategyNotes: aiResult.updatedPlan.strategyNotes || '',
        months: aiResult.updatedPlan.months,
        allSubjects,
      });
    }

    let normalizedIllustrated = (aiResult.illustratedMonths || [])
      .filter((m) => m && m.monthLabel && Array.isArray(m.subjectBreakdown))
      .map((m) => ({
        ...m,
        phase: m.phase === 'foundation' || m.phase === 'revision' ? m.phase : ('consolidation' as const),
        subjectBreakdown: (m.subjectBreakdown || []).map((sb) => {
          const sid = resolvePlannerSubjectId(sb.subjectId, allSubjects);
          const subj = allSubjects.find((s) => s.id === sid);
          return {
            ...sb,
            subjectId: sid,
            subjectName: sb.subjectName || (subj ? `${subj.name} (${subj.code})` : sid),
          };
        }),
      }));

    // Fallback synthesis: if Gemini updated a plan without filling illustratedMonths, build visual months from updatedPlan
    if (normalizedIllustrated.length === 0 && aiResult.updatedPlan?.months && aiResult.updatedPlan.months.length > 0) {
      normalizedIllustrated = buildIllustratedMonthsSummary(aiResult.updatedPlan.months, allSubjects, cleanHours);
    }

    // Second fallback: if we still have no illustrated months but there IS an active plan, build visual months from currentItems
    if (normalizedIllustrated.length === 0 && currentItems.length > 0) {
      const monthMap = new Map<
        string,
        {
          monthKey: string;
          monthLabel: string;
          milestoneFocus: string;
          items: { subjectId: string; syllabusTopicCode: string; topicTitle: string; priority: string }[];
        }
      >();
      for (const it of currentItems) {
        const cur = monthMap.get(it.month_key) || {
          monthKey: it.month_key,
          monthLabel: it.month_label || it.month_key,
          milestoneFocus: it.milestone_focus || '',
          items: [],
        };
        cur.items.push({
          subjectId: it.subject_id,
          syllabusTopicCode: it.syllabus_topic_code,
          topicTitle: it.topic_title,
          priority: it.priority,
        });
        monthMap.set(it.month_key, cur);
      }
      normalizedIllustrated = buildIllustratedMonthsSummary(Array.from(monthMap.values()), allSubjects, cleanHours);
    }

    // Third fallback: if no plan exists yet AND exam dates exist, generate a real roadmap now so chat is never blank
    let extraReply = '';
    if (normalizedIllustrated.length === 0 && !createdPlanId) {
      const latestExamRows = db
        .prepare(
          `SELECT e.subject_id, e.exam_date, e.paper_label, e.target_grade, s.name as subject_name, s.code as subject_code
           FROM exam_schedules e
           JOIN subjects s ON s.id = e.subject_id
           ORDER BY e.exam_date ASC`
        )
        .all() as {
        subject_id: string;
        exam_date: string;
        paper_label: string;
        target_grade: string;
        subject_name: string;
        subject_code: string;
      }[];

      if (latestExamRows.length > 0) {
        const generated = await generateMonthlyStudyPlan({
          startDate: cleanStart,
          hoursPerWeek: cleanHours,
          examEntries: latestExamRows.map((r) => ({
            subjectId: r.subject_id,
            subjectCode: r.subject_code,
            subjectName: r.subject_name,
            examDate: r.exam_date,
            paperLabel: r.paper_label,
            targetGrade: r.target_grade,
          })),
        });
        if (generated.months && generated.months.length > 0) {
          createdPlanId = persistStudyPlanRecord({
            title: generated.title,
            startDate: cleanStart,
            hoursPerWeek: cleanHours,
            summary: generated.summary,
            strategyNotes: generated.strategyNotes,
            months: generated.months,
            allSubjects,
          });
          normalizedIllustrated = buildIllustratedMonthsSummary(generated.months, allSubjects, cleanHours);
          extraReply = generated.summary
            ? `${generated.summary}\n\n**Pacing Strategy:** ${generated.strategyNotes}`
            : '';
        }
      }
    }

    const finalReply =
      (aiResult.reply || '').trim() ||
      extraReply ||
      (normalizedIllustrated.length > 0
        ? `Mapped ${normalizedIllustrated.length} monthly milestones across your Cambridge AS Level subjects below.`
        : 'Please click **Edit Exam Dates** above to enter your target exam dates (or tell me your exam dates right here) so I can generate and illustrate your monthly goals.');

    db.prepare(
      'INSERT INTO study_planner_messages (id, role, content, illustrated_months_json, plan_id) VALUES (?, ?, ?, ?, ?)'
    ).run(
      crypto.randomUUID(),
      'assistant',
      finalReply,
      JSON.stringify(normalizedIllustrated),
      createdPlanId
    );

    res.json(getPlannerPayload());
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.delete('/api/planner/chat', (_req, res) => {
  try {
    db.prepare('DELETE FROM study_planner_messages').run();
    res.json(getPlannerPayload());
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.patch('/api/planner/items/:id', (req, res) => {
  try {
    const completed = req.body?.completed ? 1 : 0;
    db.prepare('UPDATE study_plan_items SET completed = ? WHERE id = ?').run(completed, req.params.id);
    res.json({ id: req.params.id, completed: completed === 1 });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.delete('/api/planner/plans/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM study_plans WHERE id = ?').run(req.params.id);
    res.json(getPlannerPayload());
  } catch (err) {
    sendRouteError(res, err);
  }
});

// ========================
// WORKSPACE BACKUP & RESTORE
// ========================

app.get('/api/backup/status', (_req, res) => {
  try {
    const docCount = (db.prepare('SELECT COUNT(*) as c FROM documents').get() as { c: number }).c;
    const noteCount = (db.prepare('SELECT COUNT(*) as c FROM notes').get() as { c: number }).c;
    const vocabCount = (db.prepare('SELECT COUNT(*) as c FROM vocab_books').get() as { c: number }).c;
    res.json({
      ...getStorageSummary(),
      ...getCloudSyncDiagnostics(),
      documents: docCount,
      notes: noteCount,
      vocabBooks: vocabCount,
    });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.post('/api/backup/sync', async (_req, res) => {
  try {
    const result = await syncAllWorkspaceToCloud();
    res.locals.cloudSynced = true;
    res.status(result.ok ? 200 : 400).json({
      ...result,
      ...getCloudSyncDiagnostics(),
    });
  } catch (err) {
    sendRouteError(res, err);
  }
});

app.get('/api/backup/export', async (_req, res) => {
  const tmpZipPath = path.join(os.tmpdir(), `cambridgeai-backup-${crypto.randomUUID()}.zip`);
  try {
    await createWorkspaceZip(tmpZipPath);
    const stamp = new Date().toISOString().slice(0, 10);
    res.download(tmpZipPath, `cambridgeai-backup-${stamp}.zip`, () => {
      fs.unlink(tmpZipPath).catch(() => undefined);
    });
  } catch (err) {
    fs.unlink(tmpZipPath).catch(() => undefined);
    sendRouteError(res, err);
  }
});

app.post('/api/backup/restore', backupUpload.single('backup'), async (req, res) => {
  const uploadedFile = req.file;
  if (!uploadedFile) {
    res.status(400).json({ error: 'Please select a CambridgeAI backup .zip file.' });
    return;
  }

  try {
    const result = await restoreWorkspaceFromZip(uploadedFile.path);
    res.json({
      ok: true,
      ...result,
    });
  } catch (err) {
    sendRouteError(res, err);
  } finally {
    await fs.unlink(uploadedFile.path).catch(() => undefined);
  }
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(400).json({ error: err.message || 'Request error' });
});

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);

  await restoreFromCloudIfNeeded();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CambridgeAI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
