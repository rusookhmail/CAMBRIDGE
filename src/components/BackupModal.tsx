import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Download,
  HardDrive,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, formatBytes } from '../utils/api';
import { BackupStatusPayload, readVaultSnapshot } from '../utils/browserVault';

interface BackupModalProps {
  open: boolean;
  onClose: () => void;
  onRestored: () => void;
}

export const BackupModal: React.FC<BackupModalProps> = ({ open, onClose, onRestored }) => {
  const [status, setStatus] = useState<BackupStatusPayload | null>(null);
  const [vaultInfo, setVaultInfo] = useState<{ updatedAt: number; size: number } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setMessage(null);
    apiFetch<BackupStatusPayload>('/api/backup/status')
      .then(setStatus)
      .catch(() => undefined);
    readVaultSnapshot()
      .then((snap) => {
        if (snap) {
          setVaultInfo({ updatedAt: snap.updatedAt, size: snap.zipBlob.size });
        } else {
          setVaultInfo(null);
        }
      })
      .catch(() => undefined);
  }, [open]);

  if (!open) return null;

  const handleDownloadBackup = async () => {
    setDownloading(true);
    setMessage(null);
    try {
      const res = await fetch('/api/backup/export');
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Export failed' }));
        throw new Error(err.error || 'Export failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cambridgeai-backup-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMessage({ type: 'success', text: 'Full backup archive downloaded.' });
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setDownloading(false);
    }
  };

  const handleRestoreFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setRestoring(true);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.append('backup', file);
      const res = await apiFetch<{ ok: boolean; restoredFiles: number; documents: number; notes: number }>(
        '/api/backup/restore',
        {
          method: 'POST',
          body: formData,
        }
      );
      setMessage({
        type: 'success',
        text: `Restored ${res.documents} resources, ${res.notes} notes, and ${res.restoredFiles} uploaded files.`,
      });
      const updated = await apiFetch<BackupStatusPayload>('/api/backup/status').catch(() => null);
      if (updated) setStatus(updated);
      onRestored();
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
      setRestoring(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
      <div className="w-full max-w-lg bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-600/12 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 flex items-center justify-center">
              <HardDrive className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                Auto-Persistence &amp; Backups
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Automatic protection against Render container resets
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800"
            aria-label="Close backup modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="space-y-2.5">
            <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/25 border border-teal-200/80 dark:border-teal-900/60 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-teal-800 dark:text-teal-300">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Browser Auto-Vault (Zero-Config Active)
                </span>
                {vaultInfo && (
                  <span className="font-mono text-[11px] text-teal-700 dark:text-teal-400">
                    {formatBytes(vaultInfo.size)} cached
                  </span>
                )}
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                This browser automatically keeps a local mirror of your uploaded PDFs and study data. If Render wipes on a push, opening CambridgeAI automatically restores everything.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                  <Cloud className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  Free Cloud Auto-Sync (Cross-Device)
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {status?.cloudSyncConfigured ? 'Connected' : 'Optional'}
                </span>
              </div>
              {status?.cloudSyncConfigured ? (
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  Changes sync automatically to your free Supabase Storage bucket and restore automatically on server startup across any device.
                </p>
              ) : (
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  For cross-device automatic sync on Render Free tier (no credit card), add <code className="font-mono text-teal-700 dark:text-teal-300">SUPABASE_URL</code> and <code className="font-mono text-teal-700 dark:text-teal-300">SUPABASE_SERVICE_KEY</code> in Render Environment Variables.
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <button
              onClick={handleDownloadBackup}
              disabled={downloading || restoring}
              className="flex flex-col items-start gap-1.5 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 hover:border-teal-500/40 transition-colors text-left disabled:opacity-60"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />}
                Export Backup (.zip)
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Download a portable file copy anytime.
              </p>
            </button>

            <label className="cursor-pointer flex flex-col items-start gap-1.5 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 hover:border-teal-500/40 transition-colors text-left">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                {restoring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />}
                Restore Backup (.zip)
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <Upload className="w-3 h-3" />
                Load a saved archive file
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip"
                disabled={restoring || downloading}
                className="hidden"
                onChange={(e) => handleRestoreFile(e.target.files)}
              />
            </label>
          </div>

          {message && (
            <div
              className={`px-4 py-3 rounded-xl border text-xs flex items-center gap-2 ${
                message.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              }`}
            >
              {message.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{message.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
