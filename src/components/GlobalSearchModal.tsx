import React, { useEffect, useState } from 'react';
import { FileText, Loader2, Search, StickyNote, X } from 'lucide-react';
import { StudyDocument, StudyNote } from '../types';
import { apiFetch } from '../utils/api';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  onOpenDocumentById: (docId: string) => void;
  onOpenNotes: () => void;
}

interface SearchResponse {
  pageMatches: {
    id: string;
    subject_id: string;
    section: string;
    category: string;
    title: string;
    year: string | null;
    session: string | null;
    page_number: number;
    snippet: string;
  }[];
  documents: StudyDocument[];
  notes: StudyNote[];
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  onClose,
  onOpenDocumentById,
  onOpenNotes,
}) => {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResponse | null>(null);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await apiFetch<SearchResponse>(`/api/documents/search?q=${encodeURIComponent(trimmed)}`);
        setResults(res);
      } catch {
        setResults(null);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4 bg-black/45 backdrop-blur-xs">
      <div className="w-full max-w-2xl bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search across uploaded PDFs, past papers, mark schemes, and notes…"
            className="flex-1 bg-transparent text-sm text-slate-800 dark:text-slate-100 focus:outline-none"
          />
          {loading && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
          <button
            onClick={onClose}
            aria-label="Close search"
            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-4 space-y-5">
          {!query.trim() ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
              Type a keyword, syllabus concept, year, or examiner term to search your entire study library.
            </p>
          ) : !results ? null : results.pageMatches.length === 0 &&
            results.documents.length === 0 &&
            results.notes.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
              No matching documents or notes found for “{query}”.
            </p>
          ) : (
            <>
              {results.pageMatches.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Document Page Matches
                  </div>
                  <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
                    {results.pageMatches.map((m, idx) => (
                      <button
                        key={`${m.id}-${m.page_number}-${idx}`}
                        onClick={() => {
                          onOpenDocumentById(m.id);
                          onClose();
                        }}
                        className="w-full text-left py-2.5 px-2 rounded-lg hover:bg-slate-100/75 dark:hover:bg-slate-800/60 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5 truncate">
                            <FileText className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                            {m.title}
                          </span>
                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 shrink-0">
                            Page {m.page_number}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">{m.snippet}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.notes.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Saved Notes</div>
                  <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
                    {results.notes.map((n) => (
                      <button
                        key={n.id}
                        onClick={() => {
                          onOpenNotes();
                          onClose();
                        }}
                        className="w-full text-left py-2.5 px-2 rounded-lg hover:bg-slate-100/75 dark:hover:bg-slate-800/60 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5 truncate">
                            <StickyNote className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                            {n.title}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">{n.category}</span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">{n.content}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
