import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Loader2, UploadCloud, X } from 'lucide-react';
import { clearFinishedUploads, dismissUploadItem, useUploadQueue } from '../utils/uploadQueue';

export const UploadQueueDock: React.FC = () => {
  const items = useUploadQueue();
  const [collapsed, setCollapsed] = useState(false);

  if (items.length === 0) return null;

  const activeCount = items.filter((i) => i.status === 'uploading' || i.status === 'queued').length;

  return (
    <div className="fixed bottom-4 right-4 z-40 w-80 max-w-[calc(100vw-2rem)] bg-[#F9FBFD]/95 dark:bg-[#111A27]/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-700/80 rounded-2xl shadow-lg overflow-hidden">
      <div className="px-3.5 py-2.5 bg-slate-100/85 dark:bg-slate-900/90 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {activeCount > 0 ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600 dark:text-teal-400 shrink-0" />
          ) : (
            <UploadCloud className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
          )}
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
            {activeCount > 0 ? `Background Uploads (${activeCount} active)` : 'Uploads Complete'}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {activeCount === 0 && (
            <button
              type="button"
              onClick={clearFinishedUploads}
              aria-label="Clear upload list"
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand upload queue' : 'Collapse upload queue'}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="p-3 space-y-2.5 max-h-56 overflow-y-auto">
          {items.map((item) => (
            <div
              key={item.id}
              className="p-2.5 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {item.subjectName} · {item.label}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    {item.fileCount} {item.fileCount === 1 ? 'file' : 'files'} ·{' '}
                    {item.status === 'done'
                      ? 'Saved & indexing text'
                      : item.status === 'error'
                      ? 'Failed'
                      : item.status === 'uploading'
                      ? `${item.progress}%`
                      : 'Queued'}
                  </div>
                </div>

                {item.status === 'done' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : item.status === 'error' ? (
                  <button
                    type="button"
                    onClick={() => dismissUploadItem(item.id)}
                    aria-label="Dismiss failed upload"
                    className="text-red-500 hover:text-red-400 shrink-0"
                  >
                    <AlertCircle className="w-4 h-4" />
                  </button>
                ) : null}
              </div>

              {(item.status === 'uploading' || item.status === 'queued') && (
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-teal-600 dark:bg-teal-400 transition-all duration-200"
                    style={{ width: `${Math.max(4, item.progress)}%` }}
                  />
                </div>
              )}

              {item.status === 'error' && item.error && (
                <p className="text-[10px] text-red-600 dark:text-red-400 leading-snug">{item.error}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
