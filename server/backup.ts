import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import {
  checkpointDatabase,
  db,
  DB_PATH,
  isWorkspaceEmpty,
  restoreDatabaseFromFile,
  UPLOAD_ROOT,
} from './db.ts';
import { resolveSafeUploadPath } from './pdf.ts';

async function collectFilesRecursively(dir: string): Promise<string[]> {
  const results: string[] = [];
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectFilesRecursively(full)));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

export async function createWorkspaceZip(targetZipPath: string): Promise<void> {
  checkpointDatabase();
  const zip = new AdmZip();
  zip.addLocalFile(DB_PATH, '', 'study.db');

  const uploadFiles = await collectFilesRecursively(UPLOAD_ROOT);
  for (const filePath of uploadFiles) {
    const rel = path.relative(UPLOAD_ROOT, filePath).split(path.sep).join('/');
    const relDir = rel.includes('/') ? `uploads/${rel.slice(0, rel.lastIndexOf('/'))}` : 'uploads';
    zip.addLocalFile(filePath, relDir);
  }

  zip.writeZip(targetZipPath);
}

export async function restoreWorkspaceFromZip(
  zipFilePath: string
): Promise<{ restoredFiles: number; documents: number; notes: number }> {
  const tmpExtractDir = path.join(os.tmpdir(), `cb-restore-${crypto.randomUUID()}`);
  const tmpUploadsDir = path.join(tmpExtractDir, 'uploads');
  const tmpDbPath = path.join(tmpExtractDir, 'study.db');

  try {
    await fs.mkdir(tmpUploadsDir, { recursive: true });
    const zip = new AdmZip(zipFilePath);
    const entries = zip.getEntries();

    let foundDb = false;
    let restoredFiles = 0;

    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const normalized = entry.entryName.replace(/\\/g, '/').replace(/^\/+/, '');
      const segments = normalized.split('/');
      if (!normalized || segments.some((s) => !s || s === '.' || s === '..')) {
        continue;
      }

      if (normalized === 'study.db') {
        await fs.writeFile(tmpDbPath, entry.getData());
        foundDb = true;
      } else if (normalized.startsWith('uploads/')) {
        const rel = normalized.slice('uploads/'.length);
        if (!rel) continue;
        const target = path.resolve(tmpUploadsDir, rel);
        if (!target.startsWith(tmpUploadsDir + path.sep)) continue;
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, entry.getData());
        restoredFiles += 1;
      }
    }

    if (!foundDb) {
      throw new Error('Invalid backup archive: study.db was not found inside the zip.');
    }

    restoreDatabaseFromFile(tmpDbPath);

    const existingEntries = await fs.readdir(UPLOAD_ROOT).catch(() => []);
    for (const name of existingEntries) {
      await fs.rm(path.join(UPLOAD_ROOT, name), { recursive: true, force: true });
    }

    const restoredUploadPaths = await collectFilesRecursively(tmpUploadsDir);
    for (const src of restoredUploadPaths) {
      const rel = path.relative(tmpUploadsDir, src);
      const dest = path.resolve(UPLOAD_ROOT, rel);
      if (!dest.startsWith(UPLOAD_ROOT + path.sep)) continue;
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.copyFile(src, dest);
    }

    const docCount = (db.prepare('SELECT COUNT(*) as c FROM documents').get() as { c: number }).c;
    const noteCount = (db.prepare('SELECT COUNT(*) as c FROM notes').get() as { c: number }).c;
    return { restoredFiles, documents: docCount, notes: noteCount };
  } finally {
    await fs.rm(tmpExtractDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

// ==================================================
// LOW-MEMORY PER-FILE CLOUD SYNC (SUPABASE OR GITHUB)
// ==================================================

const CLOUD_DB_KEY = 'study.db';
const LEGACY_CLOUD_ZIP = 'cambridgeai-workspace.zip';

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_KEY?.trim();
  const bucket = (process.env.SUPABASE_BUCKET?.trim() || 'cambridgeai-backups').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!url || !key) return null;
  return { url, key, bucket };
}

function getGithubConfig() {
  const repoRaw = process.env.GITHUB_STORAGE_REPO?.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '');
  const token = process.env.GITHUB_STORAGE_TOKEN?.trim();
  const branch = process.env.GITHUB_STORAGE_BRANCH?.trim() || '';
  if (!repoRaw || !token || !repoRaw.includes('/')) return null;
  const [owner, repo] = repoRaw.split('/').map((s) => s.trim());
  if (!owner || !repo) return null;
  return { owner, repo, token, branch };
}

export function isCloudSyncEnabled(): boolean {
  return getSupabaseConfig() !== null || getGithubConfig() !== null;
}

// --- Supabase Storage Helpers ---
async function ensureSupabaseBucket(cfg: { url: string; key: string; bucket: string }) {
  await fetch(`${cfg.url}/storage/v1/bucket`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.key}`,
      apikey: cfg.key,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id: cfg.bucket,
      name: cfg.bucket,
      public: false,
    }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => undefined);
}

async function supabasePut(cfg: { url: string; key: string; bucket: string }, objectPath: string, data: Buffer) {
  await ensureSupabaseBucket(cfg);
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${encoded}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.key}`,
      apikey: cfg.key,
      'x-upsert': 'true',
      'Content-Type': 'application/octet-stream',
    },
    body: new Uint8Array(data),
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => res.statusText);
    throw new Error(`Supabase upload failed (${res.status}): ${msg}`);
  }
}

async function supabaseGet(cfg: { url: string; key: string; bucket: string }, objectPath: string): Promise<Buffer | null> {
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${encoded}`, {
    headers: {
      Authorization: `Bearer ${cfg.key}`,
      apikey: cfg.key,
    },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) return null;
  const arr = await res.arrayBuffer();
  return arr.byteLength > 0 ? Buffer.from(arr) : null;
}

async function supabaseDelete(cfg: { url: string; key: string; bucket: string }, objectPath: string) {
  await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${cfg.key}`,
      apikey: cfg.key,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prefixes: [objectPath] }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => undefined);
}

// --- GitHub Private Data Repo Helpers ---
let githubWriteQueue: Promise<unknown> = Promise.resolve();

function enqueueGithubWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = githubWriteQueue.then(task, task);
  githubWriteQueue = next.catch(() => undefined);
  return next;
}

async function githubGetSha(
  cfg: { owner: string; repo: string; token: string; branch: string },
  remotePath: string
): Promise<string | null> {
  const encoded = remotePath.split('/').map(encodeURIComponent).join('/');
  const ref = cfg.branch ? `?ref=${encodeURIComponent(cfg.branch)}` : '';
  const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${encoded}${ref}`, {
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'CambridgeAI-App',
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return null;
  const json = (await res.json().catch(() => null)) as { sha?: string } | null;
  return json?.sha || null;
}

async function githubPut(
  cfg: { owner: string; repo: string; token: string; branch: string },
  remotePath: string,
  data: Buffer,
  commitMessage: string
) {
  return enqueueGithubWrite(async () => {
    const encoded = remotePath.split('/').map(encodeURIComponent).join('/');
    const existingSha = await githubGetSha(cfg, remotePath);
    const body: Record<string, string> = {
      message: commitMessage,
      content: data.toString('base64'),
    };
    if (existingSha) body.sha = existingSha;
    if (cfg.branch) body.branch = cfg.branch;

    const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${encoded}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'CambridgeAI-App',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => res.statusText);
      throw new Error(`GitHub upload failed (${res.status}): ${msg}`);
    }
  });
}

async function githubGet(
  cfg: { owner: string; repo: string; token: string; branch: string },
  remotePath: string
): Promise<Buffer | null> {
  const encoded = remotePath.split('/').map(encodeURIComponent).join('/');
  const ref = cfg.branch ? `?ref=${encodeURIComponent(cfg.branch)}` : '';
  const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${encoded}${ref}`, {
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github.raw+json',
      'User-Agent': 'CambridgeAI-App',
    },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) return null;
  const arr = await res.arrayBuffer();
  return arr.byteLength > 0 ? Buffer.from(arr) : null;
}

async function githubDelete(
  cfg: { owner: string; repo: string; token: string; branch: string },
  remotePath: string
) {
  return enqueueGithubWrite(async () => {
    const existingSha = await githubGetSha(cfg, remotePath);
    if (!existingSha) return;
    const encoded = remotePath.split('/').map(encodeURIComponent).join('/');
    const body: Record<string, string> = {
      message: `Remove ${remotePath}`,
      sha: existingSha,
    };
    if (cfg.branch) body.branch = cfg.branch;

    await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${encoded}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'CambridgeAI-App',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    }).catch(() => undefined);
  });
}

// --- Unified Per-File Operations ---
function toRemoteUploadKey(localSafePath: string): string | null {
  const rel = path.relative(UPLOAD_ROOT, localSafePath).split(path.sep).join('/');
  if (!rel || rel.startsWith('..')) return null;
  return `uploads/${rel}`;
}

async function cloudGet(remotePath: string): Promise<Buffer | null> {
  const supa = getSupabaseConfig();
  if (supa) return supabaseGet(supa, remotePath);
  const gh = getGithubConfig();
  if (gh) return githubGet(gh, remotePath);
  return null;
}

async function cloudPut(remotePath: string, data: Buffer, message: string): Promise<void> {
  const supa = getSupabaseConfig();
  if (supa) {
    await supabasePut(supa, remotePath, data);
    return;
  }
  const gh = getGithubConfig();
  if (gh) {
    await githubPut(gh, remotePath, data, message);
  }
}

async function cloudDelete(remotePath: string): Promise<void> {
  const supa = getSupabaseConfig();
  if (supa) {
    await supabaseDelete(supa, remotePath);
    return;
  }
  const gh = getGithubConfig();
  if (gh) {
    await githubDelete(gh, remotePath);
  }
}

let uploadSyncQueue: Promise<void> = Promise.resolve();

export function syncUploadFileToCloud(storedPath: string): Promise<void> {
  if (!isCloudSyncEnabled()) return Promise.resolve();
  uploadSyncQueue = uploadSyncQueue
    .then(async () => {
      try {
        const safePath = resolveSafeUploadPath(storedPath);
        const remoteKey = toRemoteUploadKey(safePath);
        if (!remoteKey) return;
        const data = await fs.readFile(safePath);
        await cloudPut(remoteKey, data, `Upload ${remoteKey}`);
      } catch (err) {
        console.warn('[CambridgeAI] Cloud file sync skipped:', (err as Error).message);
      }
    })
    .catch(() => undefined);
  return uploadSyncQueue;
}

export async function deleteCloudUploadFile(storedPath: string): Promise<void> {
  if (!isCloudSyncEnabled()) return;
  try {
    const safePath = resolveSafeUploadPath(storedPath);
    const remoteKey = toRemoteUploadKey(safePath);
    if (!remoteKey) return;
    await cloudDelete(remoteKey);
  } catch {
    // ignore cleanup failures
  }
}

export async function ensureUploadFileAvailable(storedPath: string): Promise<string> {
  const safePath = resolveSafeUploadPath(storedPath);
  try {
    await fs.access(safePath);
    return safePath;
  } catch {
    if (!isCloudSyncEnabled()) {
      throw new Error('Uploaded file is no longer on local server disk.');
    }
    const remoteKey = toRemoteUploadKey(safePath);
    if (!remoteKey) {
      throw new Error('Invalid upload path.');
    }
    const buf = await cloudGet(remoteKey);
    if (!buf) {
      throw new Error('Uploaded file was not found in cloud storage.');
    }
    await fs.mkdir(path.dirname(safePath), { recursive: true });
    await fs.writeFile(safePath, buf);
    return safePath;
  }
}

export async function restoreFromCloudIfNeeded(): Promise<void> {
  if (!isCloudSyncEnabled() || !isWorkspaceEmpty()) return;

  const tmpDb = path.join(os.tmpdir(), `cb-cloud-db-${crypto.randomUUID()}.db`);
  const tmpZip = path.join(os.tmpdir(), `cb-cloud-pull-${crypto.randomUUID()}.zip`);
  try {
    const dbBuf = await cloudGet(CLOUD_DB_KEY);
    if (dbBuf) {
      await fs.writeFile(tmpDb, dbBuf);
      restoreDatabaseFromFile(tmpDb);
      const docCount = (db.prepare('SELECT COUNT(*) as c FROM documents').get() as { c: number }).c;
      const noteCount = (db.prepare('SELECT COUNT(*) as c FROM notes').get() as { c: number }).c;
      console.log(`[CambridgeAI] Restored study.db from cloud (${docCount} documents, ${noteCount} notes).`);
      return;
    }

    // Legacy fallback if an older zip snapshot exists on Supabase
    const supa = getSupabaseConfig();
    if (supa) {
      const zipBuf = await supabaseGet(supa, LEGACY_CLOUD_ZIP);
      if (zipBuf) {
        await fs.writeFile(tmpZip, zipBuf);
        const result = await restoreWorkspaceFromZip(tmpZip);
        console.log(
          `[CambridgeAI] Restored legacy cloud archive (${result.documents} documents, ${result.notes} notes, ${result.restoredFiles} files).`
        );
      }
    }
  } catch (err) {
    console.warn('[CambridgeAI] Cloud restore skipped:', (err as Error).message);
  } finally {
    await fs.unlink(tmpDb).catch(() => undefined);
    await fs.unlink(tmpZip).catch(() => undefined);
  }
}

let syncTimer: NodeJS.Timeout | null = null;
let syncInFlight = false;
let syncQueued = false;

export async function runCloudSyncNow(): Promise<boolean> {
  if (!isCloudSyncEnabled()) return false;
  if (syncInFlight) {
    syncQueued = true;
    return false;
  }

  syncInFlight = true;
  const tmpDbCopy = path.join(os.tmpdir(), `cb-db-sync-${crypto.randomUUID()}.db`);
  try {
    checkpointDatabase();
    await fs.copyFile(DB_PATH, tmpDbCopy);
    const dbBytes = await fs.readFile(tmpDbCopy);
    await cloudPut(CLOUD_DB_KEY, dbBytes, 'Sync CambridgeAI study.db');
    return true;
  } catch (err) {
    console.warn('[CambridgeAI] Cloud DB sync error:', (err as Error).message);
    return false;
  } finally {
    await fs.unlink(tmpDbCopy).catch(() => undefined);
    syncInFlight = false;
    if (syncQueued) {
      syncQueued = false;
      scheduleCloudSync(1500);
    }
  }
}

export function scheduleCloudSync(delayMs = 3000): void {
  if (!isCloudSyncEnabled()) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void runCloudSyncNow();
  }, delayMs);
}
