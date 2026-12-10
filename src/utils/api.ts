const mutationListeners = new Set<() => void>();

export function onApiMutation(listener: () => void): () => void {
  mutationListeners.add(listener);
  return () => {
    mutationListeners.delete(listener);
  };
}

export function notifyApiMutation(): void {
  mutationListeners.forEach((cb) => cb());
}

let lastCloudSyncError: string | null = null;

export function consumeLastCloudSyncError(): string | null {
  const err = lastCloudSyncError;
  lastCloudSyncError = null;
  return err;
}

const AI_RETRYABLE_PREFIXES = [
  '/api/mcq/',
  '/api/essays/',
  '/api/notes/compile',
  '/api/assistant/chat',
  '/api/english/upgrade',
  '/api/vocab/teach',
  '/api/vocab/practice',
  '/api/vocab/books/',
  '/api/iq-games/topic-quiz',
  '/api/planner/generate',
  '/api/planner/chat',
];

function isRetryableAiEndpoint(url: string, method: string): boolean {
  if (method === 'DELETE' || url.includes('/upload')) return false;
  if (AI_RETRYABLE_PREFIXES.some((prefix) => url.startsWith(prefix))) return true;
  if (url.endsWith('/summarize') || url.endsWith('/syllabus/analyze') || url.endsWith('/syllabus/prioritize')) {
    return true;
  }
  return false;
}

export async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const method = (options?.method || 'GET').toUpperCase();
  const canAutoRetryTransient =
    !(options?.body instanceof FormData) &&
    !url.includes('/upload') &&
    (isRetryableAiEndpoint(url, method) || method === 'GET' || method === 'POST' || method === 'PUT');

  const retryDelays = [2000, 4000, 6000];
  let res: Response;
  let attempt = 0;
  while (true) {
    res = await fetch(url, {
      ...options,
      headers: {
        ...(options?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(options?.headers || {}),
      },
    });
    if ((res.status === 503 || res.status === 502 || res.status === 504) && canAutoRetryTransient && attempt < retryDelays.length) {
      const waitMs = retryDelays[attempt];
      attempt += 1;
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }
    break;
  }

  const syncHeader = res.headers.get('X-Cloud-Sync-Error');
  lastCloudSyncError = syncHeader ? syncHeader.trim() : null;

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }

  if (method !== 'GET' && method !== 'HEAD' && !url.startsWith('/api/backup/')) {
    mutationListeners.forEach((cb) => cb());
  }

  return data as T;
}

export function safeHref(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDateShort(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function isPaperOneDocument(doc: {
  paper_number?: string | null;
  variant?: string | null;
  title?: string | null;
  filename?: string | null;
}): boolean {
  const paper = (doc.paper_number || '').trim().toLowerCase();
  if (/^paper\s*[2-9]\b/.test(paper) || /^[2-9]$/.test(paper)) {
    return false;
  }
  if (paper === '1' || /^paper\s*1\b/.test(paper) || /\bp1\b/.test(paper)) {
    return true;
  }

  const variant = (doc.variant || '').trim();
  if (/^1\d?$/.test(variant)) {
    return true;
  }

  const combined = `${doc.title || ''} ${doc.filename || ''}`.toLowerCase();
  if (/(?:^|[_\-\s])(?:qp|ms|er|gt)[_\-\s]?1\d?(?:[_\-\s.]|$)/.test(combined)) {
    return true;
  }
  if (/\bpaper[\s_-]*1\b/.test(combined)) {
    return true;
  }
  return false;
}
