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

function stripWrappingQuotes(value: string | undefined): string {
  const s = (value || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function getSupabaseConfig() {
  const url = stripWrappingQuotes(process.env.SUPABASE_URL).replace(/\/+$/, '');
  const key = stripWrappingQuotes(process.env.SUPABASE_SERVICE_KEY);
  const bucket = (stripWrappingQuotes(process.env.SUPABASE_BUCKET) || 'cambridgeai-backups').replace(
    /[^a-zA-Z0-9_-]/g,
    ''
  );
  if (!url || !key) return null;
  return { url, key, bucket };
}

interface GithubConfig {
  owner: string;
  repo: string;
  token: string;
  branch: string;
  sameRepoAsDeploy: boolean;
}

function getGithubConfig(): GithubConfig | null {
  let repoRaw = stripWrappingQuotes(process.env.GITHUB_STORAGE_REPO);
  const token = stripWrappingQuotes(process.env.GITHUB_STORAGE_TOKEN);
  const explicitBranch = stripWrappingQuotes(process.env.GITHUB_STORAGE_BRANCH);
  if (!repoRaw || !token) return null;

  repoRaw = repoRaw
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/\.git(?:\/.*)?$/i, '')
    .replace(/\/(?:tree|blob)\/.*$/i, '')
    .replace(/^\/+|\/+$/g, '');

  const parts = repoRaw
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;
  const [owner, repo] = parts;
  if (!owner || !repo) return null;

  const deploySlug = stripWrappingQuotes(process.env.RENDER_GIT_REPO_SLUG).toLowerCase();
  const sameRepoAsDeploy = Boolean(deploySlug && deploySlug === `${owner}/${repo}`.toLowerCase());
  const branch = explicitBranch || (sameRepoAsDeploy ? 'cambridgeai-data' : '');

  return { owner, repo, token, branch, sameRepoAsDeploy };
}

export function isCloudSyncEnabled(): boolean {
  return getSupabaseConfig() !== null || getGithubConfig() !== null;
}

const syncDiagnostics: {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
} = {
  lastAttemptAt: null,
  lastSuccessAt: null,
  lastError: null,
};

function recordSyncSuccess() {
  const now = new Date().toISOString();
  syncDiagnostics.lastAttemptAt = now;
  syncDiagnostics.lastSuccessAt = now;
  syncDiagnostics.lastError = null;
}

function recordSyncFailure(err: unknown) {
  syncDiagnostics.lastAttemptAt = new Date().toISOString();
  syncDiagnostics.lastError = err instanceof Error ? err.message : String(err);
}

export function getCloudSyncDiagnostics() {
  const supa = getSupabaseConfig();
  const gh = getGithubConfig();
  return {
    cloudTarget: supa
      ? `Supabase (${supa.bucket})`
      : gh
      ? `${gh.owner}/${gh.repo}${gh.branch ? ` (${gh.branch})` : ''}`
      : null,
    sameRepoWarning: Boolean(gh?.sameRepoAsDeploy),
    lastAttemptAt: syncDiagnostics.lastAttemptAt,
    lastSuccessAt: syncDiagnostics.lastSuccessAt,
    lastError: syncDiagnostics.lastError,
  };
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
const ensuredGithubBranches = new Set<string>();

function enqueueGithubWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = githubWriteQueue.then(task, task);
  githubWriteQueue = next.catch(() => undefined);
  return next;
}

async function parseGithubError(res: Response): Promise<string> {
  const raw = await res.text().catch(() => res.statusText);
  try {
    const parsed = JSON.parse(raw) as { message?: string };
    return parsed.message || raw || res.statusText;
  } catch {
    return raw || res.statusText;
  }
}

async function ensureGithubBranchExists(cfg: GithubConfig): Promise<void> {
  if (!cfg.branch) return;
  const cacheKey = `${cfg.owner}/${cfg.repo}#${cfg.branch}`;
  if (ensuredGithubBranches.has(cacheKey)) return;

  const refRes = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${encodeURIComponent(cfg.branch)}`,
    {
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'CambridgeAI-App',
      },
      signal: AbortSignal.timeout(10000),
    }
  );
  if (refRes.ok) {
    ensuredGithubBranches.add(cacheKey);
    return;
  }
  if (refRes.status !== 404) {
    return;
  }

  const repoRes = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}`, {
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'CambridgeAI-App',
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!repoRes.ok) return;
  const repoInfo = (await repoRes.json().catch(() => null)) as { default_branch?: string } | null;
  const defaultBranch = repoInfo?.default_branch;
  if (!defaultBranch) return;

  const baseRefRes = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${encodeURIComponent(defaultBranch)}`,
    {
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'CambridgeAI-App',
      },
      signal: AbortSignal.timeout(10000),
    }
  );
  if (!baseRefRes.ok) return;
  const baseRef = (await baseRefRes.json().catch(() => null)) as { object?: { sha?: string } } | null;
  const baseSha = baseRef?.object?.sha;
  if (!baseSha) return;

  const createRes = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/refs`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'CambridgeAI-App',
    },
    body: JSON.stringify({
      ref: `refs/heads/${cfg.branch}`,
      sha: baseSha,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (createRes.ok || createRes.status === 422) {
    ensuredGithubBranches.add(cacheKey);
  }
}

async function githubGetSha(cfg: GithubConfig, remotePath: string): Promise<string | null> {
  const cleanPath = remotePath.replace(/^\/+/, '');
  const slashIdx = cleanPath.lastIndexOf('/');
  const parentDir = slashIdx >= 0 ? cleanPath.slice(0, slashIdx) : '';
  const fileName = slashIdx >= 0 ? cleanPath.slice(slashIdx + 1) : cleanPath;
  const ref = cfg.branch ? `?ref=${encodeURIComponent(cfg.branch)}` : '';

  const encodedParent = parentDir
    ? parentDir.split('/').map(encodeURIComponent).join('/')
    : '';
  const dirUrl = encodedParent
    ? `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${encodedParent}${ref}`
    : `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents${ref}`;

  const dirRes = await fetch(dirUrl, {
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'CambridgeAI-App',
    },
    signal: AbortSignal.timeout(12000),
  });

  if (dirRes.ok) {
    const entries = (await dirRes.json().catch(() => null)) as
      | { name?: string; path?: string; sha?: string }[]
      | null;
    if (Array.isArray(entries)) {
      const match = entries.find((e) => e.path === cleanPath || e.name === fileName);
      if (match?.sha) return match.sha;
      if (entries.length < 1000) return null;
    }
  } else if (dirRes.status === 404) {
    return null;
  }

  const encoded = cleanPath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${encoded}${ref}`, {
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'CambridgeAI-App',
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) return null;
  const json = (await res.json().catch(() => null)) as { sha?: string } | null;
  return json?.sha || null;
}

async function githubPut(cfg: GithubConfig, remotePath: string, data: Buffer, commitMessage: string) {
  return enqueueGithubWrite(async () => {
    await ensureGithubBranchExists(cfg);
    const cleanPath = remotePath.replace(/^\/+/, '');
    const encoded = cleanPath.split('/').map(encodeURIComponent).join('/');
    const existingSha = await githubGetSha(cfg, cleanPath);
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
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) {
      const msg = await parseGithubError(res);
      throw new Error(`GitHub upload failed (${res.status}): ${msg}`);
    }
  });
}

async function githubGet(cfg: GithubConfig, remotePath: string): Promise<Buffer | null> {
  const cleanPath = remotePath.replace(/^\/+/, '');
  const encoded = cleanPath.split('/').map(encodeURIComponent).join('/');
  const ref = cfg.branch ? `?ref=${encodeURIComponent(cfg.branch)}` : '';
  const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${encoded}${ref}`, {
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github.raw',
      'User-Agent': 'CambridgeAI-App',
    },
    signal: AbortSignal.timeout(45000),
  });
  if (res.ok) {
    const arr = await res.arrayBuffer();
    return arr.byteLength > 0 ? Buffer.from(arr) : null;
  }

  if (res.status === 403 || res.status === 422) {
    const sha = await githubGetSha(cfg, cleanPath);
    if (!sha) return null;
    const blobRes = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/blobs/${encodeURIComponent(sha)}`,
      {
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          Accept: 'application/vnd.github.raw',
          'User-Agent': 'CambridgeAI-App',
        },
        signal: AbortSignal.timeout(45000),
      }
    );
    if (!blobRes.ok) return null;
    const arr = await blobRes.arrayBuffer();
    return arr.byteLength > 0 ? Buffer.from(arr) : null;
  }

  return null;
}

async function githubDelete(cfg: GithubConfig, remotePath: string) {
  return enqueueGithubWrite(async () => {
    const cleanPath = remotePath.replace(/^\/+/, '');
    const existingSha = await githubGetSha(cfg, cleanPath);
    if (!existingSha) return;
    const encoded = cleanPath.split('/').map(encodeURIComponent).join('/');
    const body: Record<string, string> = {
      message: `Remove ${cleanPath}`,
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
    recordSyncSuccess();
    return;
  }
  const gh = getGithubConfig();
  if (gh) {
    await githubPut(gh, remotePath, data, message);
    recordSyncSuccess();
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

export function syncUploadFileToCloud(storedPath: string): Promise<boolean> {
  if (!isCloudSyncEnabled()) return Promise.resolve(false);
  let ok = false;
  const run = uploadSyncQueue
    .then(async () => {
      try {
        const safePath = resolveSafeUploadPath(storedPath);
        const remoteKey = toRemoteUploadKey(safePath);
        if (!remoteKey) return;
        const stat = await fs.stat(safePath);
        if (getGithubConfig() && !getSupabaseConfig() && stat.size > 24 * 1024 * 1024) {
          throw new Error(
            'File exceeds GitHub 24 MB single-file cloud sync limit; kept on local server only.'
          );
        }
        const data = await fs.readFile(safePath);
        await cloudPut(remoteKey, data, `Upload ${remoteKey}`);
        ok = true;
      } catch (err) {
        recordSyncFailure(err);
        console.warn('[CambridgeAI] Cloud file sync failed:', (err as Error).message);
      }
    })
    .catch(() => undefined);
  uploadSyncQueue = run;
  return run.then(() => ok);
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
      recordSyncSuccess();
      console.log(`[CambridgeAI] Restored study.db from cloud (${docCount} documents, ${noteCount} notes).`);
      return;
    }

    const supa = getSupabaseConfig();
    if (supa) {
      const zipBuf = await supabaseGet(supa, LEGACY_CLOUD_ZIP);
      if (zipBuf) {
        await fs.writeFile(tmpZip, zipBuf);
        const result = await restoreWorkspaceFromZip(tmpZip);
        recordSyncSuccess();
        console.log(
          `[CambridgeAI] Restored legacy cloud archive (${result.documents} documents, ${result.notes} notes, ${result.restoredFiles} files).`
        );
      }
    }
  } catch (err) {
    recordSyncFailure(err);
    console.warn('[CambridgeAI] Cloud restore skipped:', (err as Error).message);
  } finally {
    await fs.unlink(tmpDb).catch(() => undefined);
    await fs.unlink(tmpZip).catch(() => undefined);
  }
}

let syncTimer: NodeJS.Timeout | null = null;
let syncInFlight: Promise<boolean> | null = null;
let syncQueued = false;

export async function runCloudSyncNow(): Promise<boolean> {
  if (!isCloudSyncEnabled()) return false;
  if (syncInFlight) {
    syncQueued = true;
    return syncInFlight;
  }

  syncInFlight = (async () => {
    const tmpDbCopy = path.join(os.tmpdir(), `cb-db-sync-${crypto.randomUUID()}.db`);
    try {
      checkpointDatabase();
      await fs.copyFile(DB_PATH, tmpDbCopy);
      const dbBytes = await fs.readFile(tmpDbCopy);
      await cloudPut(CLOUD_DB_KEY, dbBytes, 'Sync CambridgeAI study.db');
      return true;
    } catch (err) {
      recordSyncFailure(err);
      console.warn('[CambridgeAI] Cloud DB sync error:', (err as Error).message);
      return false;
    } finally {
      await fs.unlink(tmpDbCopy).catch(() => undefined);
    }
  })();

  try {
    return await syncInFlight;
  } finally {
    syncInFlight = null;
    if (syncQueued) {
      syncQueued = false;
      scheduleCloudSync(1000);
    }
  }
}

export async function syncAllWorkspaceToCloud(): Promise<{
  ok: boolean;
  error: string | null;
  syncedFiles: number;
  totalLocalFiles: number;
}> {
  if (!isCloudSyncEnabled()) {
    return { ok: false, error: 'External cloud storage is not configured.', syncedFiles: 0, totalLocalFiles: 0 };
  }

  const localFiles = await collectFilesRecursively(UPLOAD_ROOT);
  const gh = getGithubConfig();
  let syncedFiles = 0;

  for (const filePath of localFiles) {
    const remoteKey = toRemoteUploadKey(filePath);
    if (!remoteKey) continue;
    if (gh) {
      const existingSha = await githubGetSha(gh, remoteKey).catch(() => null);
      if (existingSha) {
        syncedFiles += 1;
        continue;
      }
    }
    const ok = await syncUploadFileToCloud(filePath);
    if (!ok) {
      return {
        ok: false,
        error: syncDiagnostics.lastError || 'Failed to upload file to cloud storage.',
        syncedFiles,
        totalLocalFiles: localFiles.length,
      };
    }
    syncedFiles += 1;
  }

  const dbOk = await runCloudSyncNow();
  return {
    ok: dbOk,
    error: dbOk ? null : syncDiagnostics.lastError || 'Failed to sync workspace database.',
    syncedFiles,
    totalLocalFiles: localFiles.length,
  };
}

export function scheduleCloudSync(delayMs = 1500): void {
  if (!isCloudSyncEnabled()) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void runCloudSyncNow();
  }, delayMs);
}
