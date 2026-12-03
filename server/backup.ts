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
// OPTIONAL FREE CLOUD AUTO-SYNC (SUPABASE STORAGE)
// ==================================================

const CLOUD_OBJECT_NAME = 'cambridgeai-workspace.zip';

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_KEY?.trim();
  const bucket = (process.env.SUPABASE_BUCKET?.trim() || 'cambridgeai-backups').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!url || !key) return null;
  return { url, key, bucket };
}

export function isCloudSyncEnabled(): boolean {
  return getSupabaseConfig() !== null;
}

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
  }).catch(() => undefined);
}

export async function restoreFromCloudIfNeeded(): Promise<void> {
  const cfg = getSupabaseConfig();
  if (!cfg || !isWorkspaceEmpty()) return;

  const tmpZip = path.join(os.tmpdir(), `cb-cloud-pull-${crypto.randomUUID()}.zip`);
  try {
    await ensureSupabaseBucket(cfg);
    const res = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${CLOUD_OBJECT_NAME}`, {
      headers: {
        Authorization: `Bearer ${cfg.key}`,
        apikey: cfg.key,
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return;

    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0) return;
    await fs.writeFile(tmpZip, Buffer.from(arr));
    const result = await restoreWorkspaceFromZip(tmpZip);
    console.log(
      `[CambridgeAI] Auto-restored workspace from cloud sync (${result.documents} documents, ${result.notes} notes, ${result.restoredFiles} files).`
    );
  } catch (err) {
    console.warn('[CambridgeAI] Cloud restore skipped:', (err as Error).message);
  } finally {
    await fs.unlink(tmpZip).catch(() => undefined);
  }
}

let syncTimer: NodeJS.Timeout | null = null;
let syncInFlight = false;
let syncQueued = false;

export async function runCloudSyncNow(): Promise<boolean> {
  const cfg = getSupabaseConfig();
  if (!cfg) return false;
  if (syncInFlight) {
    syncQueued = true;
    return false;
  }

  syncInFlight = true;
  const tmpZip = path.join(os.tmpdir(), `cb-cloud-push-${crypto.randomUUID()}.zip`);
  try {
    await ensureSupabaseBucket(cfg);
    await createWorkspaceZip(tmpZip);
    const fileBytes = await fs.readFile(tmpZip);
    const res = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${CLOUD_OBJECT_NAME}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.key}`,
        apikey: cfg.key,
        'x-upsert': 'true',
        'Content-Type': 'application/zip',
      },
      body: fileBytes,
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => res.statusText);
      console.warn('[CambridgeAI] Cloud sync upload failed:', res.status, msg);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[CambridgeAI] Cloud sync error:', (err as Error).message);
    return false;
  } finally {
    await fs.unlink(tmpZip).catch(() => undefined);
    syncInFlight = false;
    if (syncQueued) {
      syncQueued = false;
      scheduleCloudSync(1500);
    }
  }
}

export function scheduleCloudSync(delayMs = 4000): void {
  if (!isCloudSyncEnabled()) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void runCloudSyncNow();
  }, delayMs);
}
