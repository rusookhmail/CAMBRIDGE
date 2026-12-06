import { useEffect, useState } from 'react';
import { notifyApiMutation } from './api';

export interface BackgroundUploadItem {
  id: string;
  subjectId: string;
  subjectName: string;
  section: string;
  label: string;
  fileCount: number;
  progress: number;
  status: 'queued' | 'uploading' | 'done' | 'error';
  error?: string;
}

interface InternalJob {
  id: string;
  formData: FormData;
  url: string;
}

let queueItems: BackgroundUploadItem[] = [];
const pendingJobs: InternalJob[] = [];
let activeCount = 0;
const MAX_CONCURRENT = 2;

const listeners = new Set<() => void>();
const completionListeners = new Set<(subjectId: string) => void>();

function emit() {
  const snapshot = [...queueItems];
  listeners.forEach((fn) => fn());
  void snapshot;
}

export function subscribeUploadQueue(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function onBackgroundUploadComplete(fn: (subjectId: string) => void): () => void {
  completionListeners.add(fn);
  return () => {
    completionListeners.delete(fn);
  };
}

export function getUploadQueueSnapshot(): BackgroundUploadItem[] {
  return queueItems;
}

export function dismissUploadItem(id: string) {
  queueItems = queueItems.filter((item) => item.id !== id);
  emit();
}

export function clearFinishedUploads() {
  queueItems = queueItems.filter((item) => item.status === 'queued' || item.status === 'uploading');
  emit();
}

function updateItem(id: string, patch: Partial<BackgroundUploadItem>) {
  queueItems = queueItems.map((item) => (item.id === id ? { ...item, ...patch } : item));
  emit();
}

function processNext() {
  while (activeCount < MAX_CONCURRENT && pendingJobs.length > 0) {
    const job = pendingJobs.shift()!;
    const item = queueItems.find((i) => i.id === job.id);
    if (!item) continue;

    activeCount += 1;
    updateItem(job.id, { status: 'uploading', progress: 4 });

    const xhr = new XMLHttpRequest();
    xhr.open('POST', job.url, true);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.max(5, Math.min(96, Math.round((ev.loaded / ev.total) * 95)));
        updateItem(job.id, { progress: pct });
      }
    };

    xhr.onload = () => {
      activeCount = Math.max(0, activeCount - 1);
      if (xhr.status >= 200 && xhr.status < 300) {
        updateItem(job.id, { status: 'done', progress: 100 });
        const finished = queueItems.find((i) => i.id === job.id);
        if (finished) {
          completionListeners.forEach((cb) => cb(finished.subjectId));
        }
        notifyApiMutation();
        setTimeout(() => {
          dismissUploadItem(job.id);
        }, 5500);
      } else {
        let msg = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText) as { error?: string };
          if (parsed?.error) msg = parsed.error;
        } catch {
          // keep status message
        }
        updateItem(job.id, { status: 'error', error: msg });
      }
      processNext();
    };

    xhr.onerror = () => {
      activeCount = Math.max(0, activeCount - 1);
      updateItem(job.id, { status: 'error', error: 'Network interruption during upload.' });
      processNext();
    };

    xhr.send(job.formData);
  }
}

export function enqueueDocumentUpload(params: {
  subjectId: string;
  subjectName: string;
  section: 'library' | 'syllabus' | 'past_paper' | 'extra';
  label: string;
  files: File[];
  extraFields?: Record<string, string>;
}) {
  if (params.files.length === 0) return;

  const id = `up-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const formData = new FormData();
  params.files.forEach((file) => formData.append('files', file));
  formData.append('section', params.section);
  if (params.extraFields) {
    Object.entries(params.extraFields).forEach(([k, v]) => {
      if (v !== undefined) formData.append(k, v);
    });
  }

  queueItems = [
    ...queueItems,
    {
      id,
      subjectId: params.subjectId,
      subjectName: params.subjectName,
      section: params.section,
      label: params.label,
      fileCount: params.files.length,
      progress: 0,
      status: 'queued',
    },
  ];
  pendingJobs.push({
    id,
    formData,
    url: `/api/subjects/${params.subjectId}/documents/upload`,
  });

  emit();
  processNext();
}

export function useUploadQueue(): BackgroundUploadItem[] {
  const [items, setItems] = useState<BackgroundUploadItem[]>(() => getUploadQueueSnapshot());
  useEffect(() => {
    const sync = () => setItems([...getUploadQueueSnapshot()]);
    sync();
    return subscribeUploadQueue(sync);
  }, []);
  return items;
}
