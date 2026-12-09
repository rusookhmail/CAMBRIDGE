import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function resolveDataDir(): string {
  const envDir = process.env.DATA_DIR?.trim();
  if (envDir) {
    return path.resolve(envDir);
  }
  try {
    if (fs.existsSync('/var/data') && fs.statSync('/var/data').isDirectory()) {
      fs.accessSync('/var/data', fs.constants.W_OK);
      return '/var/data';
    }
  } catch {
    // Fall back to local workspace ./data directory if /var/data is unavailable or read-only
  }
  return path.resolve(process.cwd(), 'data');
}

export const DATA_DIR = resolveDataDir();
export const DB_PATH = path.join(DATA_DIR, 'study.db');
export const UPLOAD_ROOT = path.resolve(DATA_DIR, 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_ROOT, { recursive: true });

function initDatabase(database: DatabaseSync) {
  database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS subjects (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    accent_color TEXT NOT NULL,
    image_path TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    subject_id TEXT NOT NULL,
    section TEXT NOT NULL,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    filename TEXT,
    file_path TEXT,
    mime_type TEXT,
    file_size INTEGER NOT NULL DEFAULT 0,
    page_count INTEGER NOT NULL DEFAULT 0,
    url TEXT,
    year TEXT,
    session TEXT,
    paper_number TEXT,
    variant TEXT,
    linked_paper_key TEXT,
    summary TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS document_pages (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL,
    page_number INTEGER NOT NULL,
    content TEXT NOT NULL,
    FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_doc_pages_doc_id ON document_pages(document_id);

  CREATE TABLE IF NOT EXISTS syllabus_topics (
    id TEXT PRIMARY KEY,
    subject_id TEXT NOT NULL,
    document_id TEXT,
    topic_code TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    subtopics_json TEXT NOT NULL DEFAULT '[]',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS essay_sessions (
    id TEXT PRIMARY KEY,
    subject_id TEXT NOT NULL,
    syllabus_topic TEXT NOT NULL DEFAULT '',
    question_text TEXT NOT NULL,
    year TEXT NOT NULL DEFAULT '',
    session TEXT NOT NULL DEFAULT '',
    paper_number TEXT NOT NULL DEFAULT '',
    variant TEXT NOT NULL DEFAULT '',
    marks INTEGER NOT NULL DEFAULT 0,
    source_qp_doc_id TEXT,
    source_ms_doc_id TEXT,
    source_er_doc_id TEXT,
    mark_scheme_extract TEXT NOT NULL DEFAULT '',
    examiner_report_extract TEXT NOT NULL DEFAULT '',
    understanding_json TEXT,
    research_plan_json TEXT,
    outline_json TEXT,
    draft_blocks_json TEXT NOT NULL DEFAULT '[]',
    draft_history_json TEXT NOT NULL DEFAULT '[]',
    review_json TEXT,
    related_questions_json TEXT,
    status TEXT NOT NULL DEFAULT 'in_progress',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    subject_id TEXT,
    topic TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Personal Note',
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    source_ref TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS playlists (
    id TEXT PRIMARY KEY,
    subject_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS lectures (
    id TEXT PRIMARY KEY,
    subject_id TEXT NOT NULL,
    topic TEXT NOT NULL DEFAULT '',
    playlist_id TEXT,
    title TEXT NOT NULL,
    youtube_url TEXT NOT NULL,
    youtube_id TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    ai_summary TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS explorations (
    id TEXT PRIMARY KEY,
    topic_area TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    title TEXT NOT NULL,
    url TEXT,
    content TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    subject_id TEXT,
    context_label TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    citations_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS focus_sessions (
    id TEXT PRIMARY KEY,
    subject_id TEXT,
    duration_minutes INTEGER NOT NULL,
    label TEXT NOT NULL DEFAULT 'Study Session',
    completed_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS iq_game_scores (
    id TEXT PRIMARY KEY,
    game_id TEXT NOT NULL,
    score INTEGER NOT NULL,
    max_score INTEGER NOT NULL,
    level_reached INTEGER NOT NULL DEFAULT 1,
    accuracy INTEGER NOT NULL DEFAULT 0,
    details TEXT NOT NULL DEFAULT '',
    played_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS vocab_books (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    filename TEXT NOT NULL,
    file_path TEXT NOT NULL,
    mime_type TEXT,
    file_size INTEGER NOT NULL DEFAULT 0,
    page_count INTEGER NOT NULL DEFAULT 0,
    extracted_up_to_page INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS vocab_book_pages (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    page_number INTEGER NOT NULL,
    content TEXT NOT NULL,
    FOREIGN KEY (book_id) REFERENCES vocab_books(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_vocab_pages_book_id ON vocab_book_pages(book_id);

  CREATE TABLE IF NOT EXISTS vocab_words (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    word TEXT NOT NULL,
    part_of_speech TEXT NOT NULL DEFAULT '',
    pronunciation TEXT NOT NULL DEFAULT '',
    meaning TEXT NOT NULL,
    memory_hook TEXT NOT NULL DEFAULT '',
    example_sentence TEXT NOT NULL DEFAULT '',
    as_level_context TEXT NOT NULL DEFAULT '',
    synonyms_json TEXT NOT NULL DEFAULT '[]',
    source_page INTEGER,
    mastery_status TEXT NOT NULL DEFAULT 'new',
    times_practised INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (book_id) REFERENCES vocab_books(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS exam_schedules (
    subject_id TEXT PRIMARY KEY,
    exam_date TEXT NOT NULL,
    paper_label TEXT NOT NULL DEFAULT 'All AS Level Papers',
    target_grade TEXT NOT NULL DEFAULT 'A',
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS study_plans (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    start_date TEXT NOT NULL,
    hours_per_week INTEGER NOT NULL DEFAULT 15,
    summary TEXT NOT NULL DEFAULT '',
    strategy_notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS study_plan_items (
    id TEXT PRIMARY KEY,
    plan_id TEXT NOT NULL,
    month_key TEXT NOT NULL,
    month_label TEXT NOT NULL,
    milestone_focus TEXT NOT NULL DEFAULT '',
    subject_id TEXT NOT NULL,
    syllabus_topic_code TEXT NOT NULL DEFAULT '',
    topic_title TEXT NOT NULL,
    subtopics_json TEXT NOT NULL DEFAULT '[]',
    study_focus TEXT NOT NULL DEFAULT '',
    past_paper_practice TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'core',
    completed INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (plan_id) REFERENCES study_plans(id) ON DELETE CASCADE,
    FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_plan_items_plan_id ON study_plan_items(plan_id);

  CREATE TABLE IF NOT EXISTS study_planner_messages (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    illustrated_months_json TEXT NOT NULL DEFAULT '[]',
    plan_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS workspace_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS paper_mcq_cache (
    id TEXT PRIMARY KEY,
    qp_doc_id TEXT NOT NULL,
    ms_doc_id TEXT,
    paper_ref TEXT NOT NULL DEFAULT '',
    question_number INTEGER NOT NULL,
    topic TEXT NOT NULL DEFAULT '',
    question_text TEXT NOT NULL,
    option_a TEXT NOT NULL,
    option_b TEXT NOT NULL,
    option_c TEXT NOT NULL,
    option_d TEXT NOT NULL,
    correct_option TEXT NOT NULL,
    explanation TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(qp_doc_id, paper_ref, question_number),
    FOREIGN KEY (qp_doc_id) REFERENCES documents(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_paper_mcq_cache_qp ON paper_mcq_cache(qp_doc_id);

  CREATE TABLE IF NOT EXISTS focus_todos (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    subject_id TEXT,
    completed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

  database
    .prepare("INSERT OR IGNORE INTO workspace_meta (key, value) VALUES ('instance_id', ?)")
    .run(crypto.randomUUID());

  const ensureColumn = (table: string, column: string, definition: string) => {
    const cols = database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === column)) {
      database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };

  ensureColumn('notes', 'illustrated_note_json', 'TEXT');
  ensureColumn('documents', 'illustrated_note_json', 'TEXT');
  ensureColumn('syllabus_topics', 'priority', "TEXT NOT NULL DEFAULT 'High'");
  ensureColumn('syllabus_topics', 'depth_target', "TEXT NOT NULL DEFAULT '2.5x'");
  ensureColumn('syllabus_topics', 'priority_reason', "TEXT NOT NULL DEFAULT ''");

  const mcqCols = database.prepare('PRAGMA table_info(paper_mcq_cache)').all() as { name: string }[];
  if (!mcqCols.some((c) => c.name === 'paper_ref')) {
    database.exec(`
      CREATE TABLE paper_mcq_cache_new (
        id TEXT PRIMARY KEY,
        qp_doc_id TEXT NOT NULL,
        ms_doc_id TEXT,
        paper_ref TEXT NOT NULL DEFAULT '',
        question_number INTEGER NOT NULL,
        topic TEXT NOT NULL DEFAULT '',
        question_text TEXT NOT NULL,
        option_a TEXT NOT NULL,
        option_b TEXT NOT NULL,
        option_c TEXT NOT NULL,
        option_d TEXT NOT NULL,
        correct_option TEXT NOT NULL,
        explanation TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(qp_doc_id, paper_ref, question_number),
        FOREIGN KEY (qp_doc_id) REFERENCES documents(id) ON DELETE CASCADE
      );
      INSERT INTO paper_mcq_cache_new (
        id, qp_doc_id, ms_doc_id, paper_ref, question_number, topic, question_text,
        option_a, option_b, option_c, option_d, correct_option, explanation, created_at
      )
      SELECT id, qp_doc_id, ms_doc_id, '', question_number, topic, question_text,
        option_a, option_b, option_c, option_d, correct_option, explanation, created_at
      FROM paper_mcq_cache;
      DROP TABLE paper_mcq_cache;
      ALTER TABLE paper_mcq_cache_new RENAME TO paper_mcq_cache;
      CREATE INDEX IF NOT EXISTS idx_paper_mcq_cache_qp ON paper_mcq_cache(qp_doc_id);
    `);
  }

  // Repair any legacy past_paper documents whose category was overwritten or whose linked_paper_key used broad year_session_paper matching
  database.exec(`
    UPDATE documents
    SET category = 'question_paper'
    WHERE section = 'past_paper'
      AND category NOT IN ('question_paper', 'mark_scheme', 'examiner_report', 'specimen');

    UPDATE documents
    SET linked_paper_key = NULL
    WHERE section = 'past_paper'
      AND linked_paper_key IS NOT NULL
      AND linked_paper_key NOT LIKE 'qp:%'
      AND linked_paper_key NOT LIKE 'sig:%';
  `);

  const seedSubject = database.prepare(`
    INSERT OR IGNORE INTO subjects (id, code, name, description, accent_color, image_path)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  seedSubject.run(
    'economics',
    '9708',
    'Economics',
    'Cambridge International AS Level Economics (9708): Microeconomics, price systems, market failure, macroeconomic policy, and international trade.',
    '#0F766E',
    '/src/assets/images/subject_economics_editorial_1796139301222.jpg'
  );

  seedSubject.run(
    'islamic-studies',
    '9488',
    'Islamic Studies',
    'Cambridge International AS Level Islamic Studies (9488): Qur’anic studies, Hadith & Sunnah, early Islamic history, jurisprudence, and theological foundations.',
    '#B45309',
    '/src/assets/images/subject_islamic_studies_editorial_1796139302628.jpg'
  );

  seedSubject.run(
    'thinking-skills',
    '9694',
    'Thinking Skills',
    'Cambridge International AS Level Thinking Skills (9694): Problem solving, spatial and numerical reasoning, critical analysis, argument evaluation, and reasoning.',
    '#3730A3',
    '/src/assets/images/subject_thinking_skills_editorial_1796139302427.jpg'
  );
}

let activeDb = new DatabaseSync(DB_PATH);
initDatabase(activeDb);

export const db: DatabaseSync = new Proxy({} as DatabaseSync, {
  get(_target, prop) {
    const value = Reflect.get(activeDb, prop, activeDb);
    return typeof value === 'function' ? value.bind(activeDb) : value;
  },
});

export function checkpointDatabase(): void {
  activeDb.exec('PRAGMA wal_checkpoint(TRUNCATE);');
}

export function restoreDatabaseFromFile(tempDbPath: string): void {
  const probe = new DatabaseSync(tempDbPath);
  try {
    const check = probe.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
    if (check?.quick_check !== 'ok') {
      throw new Error('Backup database failed integrity check.');
    }
    const tables = probe
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('subjects', 'documents')")
      .all() as { name: string }[];
    if (tables.length < 2) {
      throw new Error('Backup file is not a valid CambridgeAI workspace database.');
    }
  } finally {
    probe.close();
  }

  activeDb.close();
  fs.rmSync(`${DB_PATH}-wal`, { force: true });
  fs.rmSync(`${DB_PATH}-shm`, { force: true });
  fs.copyFileSync(tempDbPath, DB_PATH);
  activeDb = new DatabaseSync(DB_PATH);
  initDatabase(activeDb);
}

export function getWorkspaceInstanceId(): string {
  const row = activeDb
    .prepare("SELECT value FROM workspace_meta WHERE key = 'instance_id'")
    .get() as { value: string } | undefined;
  return row?.value || '';
}

export function isWorkspaceEmpty(): boolean {
  const counts = activeDb
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM documents) +
        (SELECT COUNT(*) FROM notes) +
        (SELECT COUNT(*) FROM vocab_books) +
        (SELECT COUNT(*) FROM study_plans) +
        (SELECT COUNT(*) FROM essay_sessions) +
        (SELECT COUNT(*) FROM lectures) AS total`
    )
    .get() as { total: number };
  return (counts?.total || 0) === 0;
}

export function getStorageSummary() {
  const defaultLocal = path.resolve(process.cwd(), 'data');
  const persistentConfigured = DATA_DIR !== defaultLocal;
  const hasSupabase = Boolean(
    process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_KEY?.trim()
  );
  const hasGithub = Boolean(
    process.env.GITHUB_STORAGE_REPO?.trim() && process.env.GITHUB_STORAGE_TOKEN?.trim()
  );
  const cloudProvider = hasSupabase ? 'supabase' : hasGithub ? 'github' : null;
  return {
    dataDir: DATA_DIR,
    persistentConfigured,
    cloudSyncConfigured: cloudProvider !== null,
    cloudProvider,
    isRender: Boolean(process.env.RENDER),
    instanceId: getWorkspaceInstanceId(),
    isEmpty: isWorkspaceEmpty(),
  };
}


