import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, FileText, Loader2, Sparkles, X } from 'lucide-react';
import { CompiledNoteSpec, CompiledTopicalPack, StudyDocument } from '../types';
import { apiFetch, formatBytes, safeHref } from '../utils/api';
import { IllustratedNoteCanvas } from './IllustratedNoteCanvas';
import { MarkdownView } from './MarkdownView';
import { TopicalPackCanvas } from './TopicalPackCanvas';

interface DocumentViewerModalProps {
  document: StudyDocument | null;
  onClose: () => void;
  onDocumentUpdated?: (doc: StudyDocument) => void;
  onSaveSummaryToNotes?: (doc: StudyDocument, summary: string) => void;
}

export const DocumentViewerModal: React.FC<DocumentViewerModalProps> = ({
  document,
  onClose,
  onDocumentUpdated,
  onSaveSummaryToNotes,
}) => {
  const [tab, setTab] = useState<'illustrated' | 'preview' | 'text' | 'summary'>('preview');
  const [pages, setPages] = useState<{ page_number: number; content: string }[]>([]);
  const [loadingText, setLoadingText] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [error, setError] = useState('');

  const parsedVisualSpec = useMemo<CompiledNoteSpec | CompiledTopicalPack | null>(() => {
    if (!document?.illustrated_note_json) return null;
    try {
      return JSON.parse(document.illustrated_note_json) as CompiledNoteSpec | CompiledTopicalPack;
    } catch {
      return null;
    }
  }, [document?.illustrated_note_json]);

  const [notePatch, setNotePatch] = useState<Partial<CompiledNoteSpec>>({});
  const [topicalPatch, setTopicalPatch] = useState<Partial<CompiledTopicalPack>>({});

  useEffect(() => {
    setNotePatch({});
    setTopicalPatch({});
  }, [document?.id]);

  const isTopicalPack = Boolean(
    parsedVisualSpec &&
      ((parsedVisualSpec as CompiledTopicalPack).kind === 'topical_pack' ||
        Array.isArray((parsedVisualSpec as CompiledTopicalPack).questions))
  );

  const effectiveTopicalPack = useMemo<CompiledTopicalPack | null>(() => {
    if (!parsedVisualSpec || !isTopicalPack) return null;
    return { ...(parsedVisualSpec as CompiledTopicalPack), ...topicalPatch };
  }, [parsedVisualSpec, isTopicalPack, topicalPatch]);

  const effectiveNoteSpec = useMemo<CompiledNoteSpec | null>(() => {
    if (!parsedVisualSpec || isTopicalPack) return null;
    return { ...(parsedVisualSpec as CompiledNoteSpec), ...notePatch };
  }, [parsedVisualSpec, isTopicalPack, notePatch]);

  useEffect(() => {
    if (!document) return;
    setError('');
    setTab(document.illustrated_note_json ? 'illustrated' : document.url ? 'summary' : 'preview');
    if (document.file_path) {
      setLoadingText(true);
      apiFetch<{ pages: { page_number: number; content: string }[] }>(`/api/documents/${document.id}/text`)
        .then((res) => setPages(res.pages || []))
        .catch(() => setPages([]))
        .finally(() => setLoadingText(false));
    } else {
      setPages([]);
    }
  }, [document]);

  if (!document) return null;

  const handleGenerateSummary = async () => {
    setSummarizing(true);
    setError('');
    try {
      const res = await apiFetch<{ summary: string }>(`/api/documents/${document.id}/summarize`, {
        method: 'POST',
      });
      onDocumentUpdated?.({ ...document, summary: res.summary });
      setTab('summary');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSummarizing(false);
    }
  };

  const validExternalUrl = safeHref(document.url);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
      <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] w-full max-w-6xl h-[88vh] flex flex-col overflow-hidden shadow-xl">
        <div className="print:hidden flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200/80 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100 truncate">
              {document.title}
            </h3>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              <span>{document.category.replace('_', ' ')}</span>
              {document.year && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{document.year}</span>
                </>
              )}
              {document.session && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{document.session}</span>
                </>
              )}
              {document.page_count > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{document.page_count} pages</span>
                </>
              )}
              {document.file_size > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatBytes(document.file_size)}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {document.file_path && (
              <button
                onClick={handleGenerateSummary}
                disabled={summarizing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {summarizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {document.summary ? 'Refresh AI Summary' : 'AI Summary'}
              </button>
            )}
            <button
              onClick={onClose}
              aria-label="Close viewer"
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="print:hidden flex items-center justify-between px-6 py-2.5 bg-slate-100/75 dark:bg-slate-900/50 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-1 p-1 bg-slate-200/80/70 dark:bg-slate-800 rounded-lg">
            {parsedVisualSpec && (
              <button
                onClick={() => setTab('illustrated')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'illustrated'
                    ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {isTopicalPack ? 'Topical A4 Sheet' : 'A4 Study Paper'}
              </button>
            )}
            {document.file_path && (
              <button
                onClick={() => setTab('preview')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'preview'
                    ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Document Preview
              </button>
            )}
            {document.file_path && (
              <button
                onClick={() => setTab('text')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'text'
                    ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Extracted Text ({pages.length})
              </button>
            )}
            <button
              onClick={() => setTab('summary')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === 'summary'
                  ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Summary & Details
            </button>
          </div>

          {validExternalUrl && (
            <a
              href={validExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
            >
              Open Original Link
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>

        {error && (
          <div className="px-6 py-2.5 bg-red-50 dark:bg-red-950/30 border-b border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto bg-slate-100/60 dark:bg-[#0D131A]">
          {tab === 'illustrated' && parsedVisualSpec && (
            <div className="p-5 sm:p-7 max-w-6xl mx-auto">
              {effectiveTopicalPack ? (
                <TopicalPackCanvas
                  pack={effectiveTopicalPack}
                  onSwitchTemplate={(templateId) => setTopicalPatch((p) => ({ ...p, templateId }))}
                  onUpdatePack={(patch) => setTopicalPatch((p) => ({ ...p, ...patch }))}
                />
              ) : effectiveNoteSpec ? (
                <IllustratedNoteCanvas
                  spec={effectiveNoteSpec}
                  onSwitchTemplate={(templateId) => setNotePatch((p) => ({ ...p, templateId }))}
                  onUpdateSpec={(patch) => setNotePatch((p) => ({ ...p, ...patch }))}
                />
              ) : null}
            </div>
          )}

          {tab === 'preview' && document.file_path && (
            <iframe
              title={document.title}
              src={`/api/documents/${document.id}/file`}
              className="w-full h-full border-0"
            />
          )}

          {tab === 'text' && (
            <div className="p-6 max-w-3xl mx-auto space-y-5">
              {loadingText ? (
                <div className="flex items-center justify-center py-16 text-sm text-slate-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading extracted pages…
                </div>
              ) : pages.length === 0 ? (
                <div className="text-center py-16 text-sm text-slate-500">
                  <FileText className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  No extractable text layer was detected (this PDF may be scanned; Gemini can still inspect the PDF directly).
                </div>
              ) : (
                pages.map((p) => (
                  <div
                    key={p.page_number}
                    className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5"
                  >
                    <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mb-2">
                      Page {p.page_number}
                    </div>
                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                      {p.content}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'summary' && (
            <div className="p-6 max-w-3xl mx-auto space-y-4">
              {validExternalUrl && (
                <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Resource URL</div>
                  <a
                    href={validExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-teal-700 dark:text-teal-400 hover:underline break-all"
                  >
                    {validExternalUrl}
                  </a>
                </div>
              )}

              <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6">
                <div className="flex items-center justify-between gap-4 mb-3">
                  <h4 className="text-base font-semibold text-slate-800 dark:text-slate-100">Document Summary</h4>
                  {document.summary && onSaveSummaryToNotes && (
                    <button
                      onClick={() => onSaveSummaryToNotes(document, document.summary || '')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100/75 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      Save to Stored Notes
                    </button>
                  )}
                </div>
                {document.summary ? (
                  <MarkdownView content={document.summary} />
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    No summary generated yet. Click “AI Summary” above to generate a structured Cambridge AS Level overview of this file.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
