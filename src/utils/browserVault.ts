import { apiFetch } from './api';

export interface BackupStatusPayload {
  dataDir: string;
  persistentConfigured: boolean;
  cloudSyncConfigured: boolean;
  cloudProvider?: 'supabase' | 'github' | null;
  cloudTarget?: string | null;
  sameRepoWarning?: boolean;
  lastAttemptAt?: string | null;
  lastSuccessAt?: string | null;
  lastError?: string | null;
  isRender: boolean;
  instanceId: string;
  isEmpty: boolean;
  documents: number;
  notes: number;
  vocabBooks: number;
}

interface VaultSnapshot {
  instanceId: string;
  updatedAt: number;
  itemCount: number;
  zipBlob: Blob;
}

const DB_NAME = 'cambridgeai_browser_vault_v1';
const STORE_NAME = 'snapshots';
const SNAPSHOT_KEY = 'latest';

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open browser vault'));
  });
}

export async function readVaultSnapshot(): Promise<VaultSnapshot | null> {
  try {
    const db = await openVaultDb();
    return await new Promise<VaultSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(SNAPSHOT_KEY);
      req.onsuccess = () => resolve((req.result as VaultSnapshot) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function writeVaultSnapshot(snapshot: VaultSnapshot): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(snapshot, SNAPSHOT_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore storage quota errors gracefully
  }
}

async function clearVaultSnapshot(): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(SNAPSHOT_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}

const attemptedRestoreInstances = new Set<string>();
let mirrorTimer: number | null = null;
let mirrorInFlight = false;

export async function checkAndAutoRestoreFromVault(): Promise<{
  restored: boolean;
  restoredFiles?: number;
  documents?: number;
  notes?: number;
}> {
  try {
    const status = await apiFetch<BackupStatusPayload>('/api/backup/status');
    const existing = await readVaultSnapshot();

    if (
      status.isEmpty &&
      existing &&
      existing.instanceId &&
      existing.instanceId !== status.instanceId &&
      existing.itemCount > 0 &&
      !attemptedRestoreInstances.has(status.instanceId)
    ) {
      attemptedRestoreInstances.add(status.instanceId);
      const formData = new FormData();
      formData.append('backup', existing.zipBlob, 'cambridgeai-auto-vault.zip');
      const res = await apiFetch<{ ok: boolean; restoredFiles: number; documents: number; notes: number }>(
        '/api/backup/restore',
        {
          method: 'POST',
          body: formData,
        }
      );
      return {
        restored: Boolean(res.ok),
        restoredFiles: res.restoredFiles,
        documents: res.documents,
        notes: res.notes,
      };
    }

    if (status.isEmpty && existing && existing.instanceId === status.instanceId) {
      await clearVaultSnapshot();
    }

    return { restored: false };
  } catch {
    return { restored: false };
  }
}

export function scheduleBrowserVaultMirror(delayMs = 1500): void {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return;
  if (mirrorTimer !== null) {
    window.clearTimeout(mirrorTimer);
  }
  mirrorTimer = window.setTimeout(async () => {
    mirrorTimer = null;
    if (mirrorInFlight) return;
    mirrorInFlight = true;
    try {
      const status = await apiFetch<BackupStatusPayload>('/api/backup/status');
      const existing = await readVaultSnapshot();

      if (status.isEmpty) {
        if (existing && existing.instanceId === status.instanceId) {
          await clearVaultSnapshot();
        }
        return;
      }

      const currentItemCount = status.documents + status.notes + status.vocabBooks + 1;
      if (
        existing &&
        existing.instanceId === status.instanceId &&
        existing.itemCount === currentItemCount
      ) {
        return;
      }

      const res = await fetch('/api/backup/export');
      if (!res.ok) return;
      const zipBlob = await res.blob();
      if (!zipBlob || zipBlob.size === 0) return;

      await writeVaultSnapshot({
        instanceId: status.instanceId,
        updatedAt: Date.now(),
        itemCount: currentItemCount,
        zipBlob,
      });
    } catch {
      // silent background mirror
    } finally {
      mirrorInFlight = false;
    }
  }, delayMs);
}
