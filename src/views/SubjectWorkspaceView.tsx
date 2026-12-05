import React, { useCallback, useEffect, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  Link2,
  ListChecks,
  Loader2,
  PenTool,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { StudyDocument, Subject, SyllabusTopic } from '../types';
import {
  apiFetch,
  consumeLastCloudSyncError,
  formatBytes,
  formatDateShort,
  isPaperOneDocument,
  safeHref,
} from '../utils/api';
import { McqPracticeModal } from '../components/McqPracticeModal';
import { WorkspaceRoute } from './DashboardView';

interface SubjectWorkspaceViewProps {
  subject: Subject;
  initialTab?: 'library' | 'syllabus' | 'past_papers' | 'extra';
  onOpenDocument: (doc: StudyDocument) => void;
  onNavigate: (route: WorkspaceRoute) => void;
  onDataChanged: () => void;
}

const YEARS = ['Compiled Pack', '2026', '2025', '2024', '2023', '2022', '2021'];
const LIBRARY_CATEGORIES = ['Textbook', 'Personal Notes', 'Lecture PDF', 'Study Material', 'Other'];
const EXTRA_CATEGORIES = ['Economics Article', 'Research Paper', 'Book', 'Academic Publication', 'Website', 'Other'];

function extractCambridgeSig(doc: StudyDocument): string | null {
  if (doc.linked_paper_key?.startsWith('sig:')) {
    return doc.linked_paper_key.slice(4);
  }
  const lower = `${doc.filename || ''} ${doc.title || ''}`.toLowerCase();
  const codeMatch = lower.match(/\b(9\d{3})[_\-\s]/);
  const subjCode = codeMatch ? codeMatch[1] : '';
  const sessionMatch = lower.match(/(?:^|[_\-\s])([smw])(\d{2})(?:[_\-\s\.]|$)/);
  const pvMatch = lower.match(/(?:qp|ms|er|gt)[_\-\s](\d)(\d)?/);
  if (sessionMatch && pvMatch) {
    const token = `${sessionMatch[1]}${sessionMatch[2]}`;
    const variant = pvMatch[2] ? `${pvMatch[1]}${pvMatch[2]}` : pvMatch[1];
    return subjCode ? `${subjCode}_${token}_${variant}` : `${token}_${variant}`;
  }
  if (sessionMatch && doc.category === 'examiner_report') {
    const token = `${sessionMatch[1]}${sessionMatch[2]}`;
    return subjCode ? `${subjCode}_${token}_er` : `${token}_er`;
  }
  return null;
}

function normalizeBaseName(raw: string | null | undefined): string {
  return (raw || '')
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/\b(question[\s_-]*paper|mark(?:ing)?[\s_-]*scheme|examiner[\s_-]*report|qp|ms|er)\b/gi, ' ')
    .replace(/[^a-z0-9]+/g, '');
}

export const SubjectWorkspaceView: React.FC<SubjectWorkspaceViewProps> = ({
  subject,
  initialTab = 'library',
  onOpenDocument,
  onNavigate,
  onDataChanged,
}) => {
  const [tab, setTab] = useState<'library' | 'syllabus' | 'past_papers' | 'extra'>(initialTab);
  const [documents, setDocuments] = useState<StudyDocument[]>([]);
  const [syllabusTopics, setSyllabusTopics] = useState<SyllabusTopic[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadingSections, setUploadingSections] = useState<Record<string, boolean>>({});
  const [analyzingBySubject, setAnalyzingBySubject] = useState<Record<string, boolean>>({});
  const [deletingIds, setDeletingIds] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Library upload state
  const [libCategory, setLibCategory] = useState('Textbook');

  // Past papers state (default 2026, no session/variant clutter)
  const [selectedYear, setSelectedYear] = useState('2026');
  const [ppCategory, setPpCategory] = useState<'question_paper' | 'mark_scheme' | 'examiner_report'>('question_paper');
  const [ppPaperNumber, setPpPaperNumber] = useState('');
  const [pairedQpId, setPairedQpId] = useState('');

  // Extra resources state
  const [extraMode, setExtraMode] = useState<'file' | 'url'>('file');
  const [extraCategory, setExtraCategory] = useState('Research Paper');
  const [extraUrlTitle, setExtraUrlTitle] = useState('');
  const [extraUrl, setExtraUrl] = useState('');
  const [extraUrlSummary, setExtraUrlSummary] = useState('');

  // Syllabus expanded accordion
  const [expandedTopics, setExpandedTopics] = useState<Record<string, boolean>>({});
  const [activeMcqPaper, setActiveMcqPaper] = useState<StudyDocument | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, subject.id]);

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [docs, topics] = await Promise.all([
        apiFetch<StudyDocument[]>(`/api/subjects/${subject.id}/documents`),
        apiFetch<SyllabusTopic[]>(`/api/subjects/${subject.id}/syllabus`),
      ]);
      setDocuments(docs);
      setSyllabusTopics(topics);
      if (topics.length > 0) {
        setExpandedTopics({ [topics[0].id]: true });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [subject.id]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  const isUploadingSection = (sec: 'library' | 'syllabus' | 'past_paper' | 'extra') =>
    Boolean(uploadingSections[`${subject.id}:${sec}`]);
  const analyzingSyllabus = Boolean(analyzingBySubject[subject.id]);

  const handleFileUpload = async (
    files: FileList | null,
    section: 'library' | 'syllabus' | 'past_paper' | 'extra',
    extraFields: Record<string, string> = {},
    inputEl?: HTMLInputElement | null
  ) => {
    if (!files || files.length === 0) return;
    const targetSubjectId = subject.id;
    const uploadKey = `${targetSubjectId}:${section}`;
    setUploadingSections((prev) => ({ ...prev, [uploadKey]: true }));
    setError('');
    try {
      const formData = new FormData();
      Array.from(files).forEach((f) => formData.append('files', f));
      formData.append('section', section);
      Object.entries(extraFields).forEach(([k, v]) => formData.append(k, v));

      const created = await apiFetch<StudyDocument[]>(`/api/subjects/${targetSubjectId}/documents/upload`, {
        method: 'POST',
        body: formData,
      });
      if (section === 'past_paper' && Array.isArray(created) && created[0]?.year === 'Compiled Pack') {
        setSelectedYear('Compiled Pack');
      }
      const syncErr = consumeLastCloudSyncError();
      await loadWorkspaceData();
      onDataChanged();
      if (syncErr) {
        setError(`Saved locally, but cloud backup failed: ${syncErr}`);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      if (inputEl) inputEl.value = '';
      setUploadingSections((prev) => {
        const next = { ...prev };
        delete next[uploadKey];
        return next;
      });
    }
  };

  const handleAddUrlResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extraUrlTitle.trim() || !extraUrl.trim()) return;
    const targetSubjectId = subject.id;
    const uploadKey = `${targetSubjectId}:extra`;
    setUploadingSections((prev) => ({ ...prev, [uploadKey]: true }));
    setError('');
    try {
      await apiFetch(`/api/subjects/${targetSubjectId}/documents/url`, {
        method: 'POST',
        body: JSON.stringify({
          title: extraUrlTitle.trim(),
          url: extraUrl.trim(),
          category: extraCategory,
          summary: extraUrlSummary.trim(),
        }),
      });
      setExtraUrlTitle('');
      setExtraUrl('');
      setExtraUrlSummary('');
      await loadWorkspaceData();
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadingSections((prev) => {
        const next = { ...prev };
        delete next[uploadKey];
        return next;
      });
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    if (deletingIds[docId]) return;
    setDeletingIds((prev) => ({ ...prev, [docId]: true }));
    setError('');
    try {
      await apiFetch(`/api/documents/${docId}`, { method: 'DELETE' });
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
      onDataChanged();
    } catch (err) {
      const msg = (err as Error).message || '';
      if (/not found/i.test(msg)) {
        setDocuments((prev) => prev.filter((d) => d.id !== docId));
        onDataChanged();
      } else {
        setError(msg);
      }
    } finally {
      setDeletingIds((prev) => {
        const next = { ...prev };
        delete next[docId];
        return next;
      });
    }
  };

  const handleUpdateDocPair = async (docId: string, nextQpId: string) => {
    setError('');
    try {
      const updated = await apiFetch<StudyDocument>(`/api/documents/${docId}`, {
        method: 'PATCH',
        body: JSON.stringify({ pairedQpId: nextQpId }),
      });
      setDocuments((prev) => prev.map((d) => (d.id === docId ? updated : d)));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAnalyzeSyllabus = async (docId?: string) => {
    const targetSubjectId = subject.id;
    setAnalyzingBySubject((prev) => ({ ...prev, [targetSubjectId]: true }));
    setError('');
    try {
      const topics = await apiFetch<SyllabusTopic[]>(`/api/subjects/${targetSubjectId}/syllabus/analyze`, {
        method: 'POST',
        body: JSON.stringify({ documentId: docId }),
      });
      setSyllabusTopics(topics);
      if (topics.length > 0) setExpandedTopics({ [topics[0].id]: true });
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAnalyzingBySubject((prev) => {
        const next = { ...prev };
        delete next[targetSubjectId];
        return next;
      });
    }
  };

  const handleClearSyllabusTopics = async () => {
    setError('');
    try {
      await apiFetch(`/api/subjects/${subject.id}/syllabus`, { method: 'DELETE' });
      setSyllabusTopics([]);
      setExpandedTopics({});
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handlePracticeFromPaper = async (qpDocId: string) => {
    try {
      const created = await apiFetch<{ id: string }>('/api/essays/random-question', {
        method: 'POST',
        body: JSON.stringify({ subjectId: subject.id, specificQpDocId: qpDocId }),
      });
      onNavigate({ view: 'essay', subjectId: subject.id, essayId: created.id });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const libraryDocs = documents.filter(
    (d) =>
      d.section === 'library' &&
      (!searchQuery || d.title.toLowerCase().includes(searchQuery.toLowerCase()) || d.category.toLowerCase().includes(searchQuery.toLowerCase()))
  );
  const syllabusDocs = documents.filter((d) => d.section === 'syllabus');
  const pastPaperDocs = documents.filter((d) => d.section === 'past_paper');
  const unsortedPastPapers = pastPaperDocs.filter((d) => !d.year || !YEARS.includes(d.year));
  const yearPapers =
    selectedYear === 'Other' ? unsortedPastPapers : pastPaperDocs.filter((d) => d.year === selectedYear);
  const yearQuestionPapers = yearPapers.filter((d) => d.category === 'question_paper');
  const extraDocs = documents.filter(
    (d) =>
      d.section === 'extra' &&
      (!searchQuery || d.title.toLowerCase().includes(searchQuery.toLowerCase()) || d.category.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  // Strict 1-to-1 pair helper for Question Paper -> Mark Scheme & Examiner Report
  const findPairedDocs = (qp: StudyDocument) => {
    const qpSig = extractCambridgeSig(qp);
    const qpBase = normalizeBaseName(qp.filename || qp.title);

    const matchSupport = (category: 'mark_scheme' | 'examiner_report') => {
      const candidates = pastPaperDocs.filter((d) => d.category === category);
      const explicit = candidates.find((d) => d.linked_paper_key === `qp:${qp.id}`);
      if (explicit) return explicit;

      const unpinned = candidates.filter(
        (d) => !d.linked_paper_key || !d.linked_paper_key.startsWith('qp:')
      );

      if (qpSig) {
        if (category === 'mark_scheme') {
          const sigMatch = unpinned.find((d) => {
            const cSig = extractCambridgeSig(d);
            return Boolean(cSig && cSig === qpSig);
          });
          if (sigMatch) return sigMatch;
        } else {
          const qpSessionPrefix = qpSig.replace(/_[^_]+$/, '');
          const erSigMatch = unpinned.find((d) => {
            const cSig = extractCambridgeSig(d);
            return Boolean(cSig && cSig.startsWith(`${qpSessionPrefix}_`));
          });
          if (erSigMatch) return erSigMatch;
        }
      }

      if (qpBase.length >= 4) {
        const titleMatch = unpinned.find((d) => {
          if (qp.year && d.year && qp.year !== d.year) return false;
          const cSig = extractCambridgeSig(d);
          if (qpSig && cSig && qpSig !== cSig) return false;
          return normalizeBaseName(d.filename || d.title) === qpBase;
        });
        if (titleMatch) return titleMatch;
      }

      return undefined;
    };

    return {
      ms: matchSupport('mark_scheme'),
      er: matchSupport('examiner_report'),
    };
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Subject Header */}
      <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
            <span>Cambridge International AS Level</span>
            <span aria-hidden="true">·</span>
            <span>Syllabus {subject.code}</span>
          </div>
          <h1 className="text-3xl font-semibold font-display text-slate-800 dark:text-slate-100">
            {subject.name}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">{subject.description}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            onClick={() => onNavigate({ view: 'essay', subjectId: subject.id })}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
          >
            <PenTool className="w-3.5 h-3.5" />
            Practise Past-Paper Essay
          </button>
        </div>
      </div>

      {/* Section Tabs (A, B, C, D) */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/80/60 dark:bg-slate-900 rounded-lg">
          {[
            { id: 'library', label: 'A. Textbooks, Notes & Lectures', count: documents.filter((d) => d.section === 'library').length },
            { id: 'syllabus', label: 'B. Syllabus', count: syllabusDocs.length },
            { id: 'past_papers', label: 'C. Past Year Papers', count: pastPaperDocs.length },
            { id: 'extra', label: 'D. Extra Resources', count: documents.filter((d) => d.section === 'extra').length },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'bg-[#F9FBFD] dark:bg-[#131B24] text-slate-800 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t.label} <span className="font-mono opacity-70 ml-1 tabular-nums">({t.count})</span>
            </button>
          ))}
        </div>

        {(tab === 'library' || tab === 'extra') && (
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter documents…"
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800 focus:outline-none"
            />
          </div>
        )}
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-16 flex items-center justify-center text-sm text-slate-500 gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading {subject.name} workspace…
        </div>
      ) : (
        <>
          {/* SECTION A: TEXTBOOKS, NOTES & LECTURES */}
          {tab === 'library' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
                <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                  Upload Study Documents
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Uploaded textbooks, personal notes, and lecture PDFs are stored permanently and indexed page-by-page for search and AI citations.
                </p>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Document Category
                  </label>
                  <select
                    value={libCategory}
                    onChange={(e) => setLibCategory(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                  >
                    {LIBRARY_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex flex-col items-center justify-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center cursor-pointer hover:bg-slate-100/75 dark:hover:bg-slate-900/60 transition-colors">
                  {isUploadingSection('library') ? (
                    <Loader2 className="w-6 h-6 animate-spin text-teal-700 mb-2" />
                  ) : (
                    <Upload className="w-6 h-6 text-slate-400 mb-2" />
                  )}
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-100">
                    {isUploadingSection('library') ? 'Uploading & Indexing PDF…' : 'Select PDF or Text Files'}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Multiple files supported · Max 50 MB each
                  </span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.txt,.md"
                    disabled={isUploadingSection('library')}
                    onChange={(e) => handleFileUpload(e.target.files, 'library', { category: libCategory }, e.currentTarget)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="lg:col-span-2 bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                      Personal Document Library
                    </h3>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {libraryDocs.length} files
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'notes', mode: 'compiler', subjectId: subject.id })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-teal-600/30 dark:border-teal-400/30 text-teal-700 dark:text-teal-300 hover:bg-teal-500/10 transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Compile Illustrated Notes
                  </button>
                </div>

                {libraryDocs.length === 0 ? (
                  <div className="text-center py-12 space-y-2">
                    <BookOpen className="w-8 h-8 mx-auto text-slate-400" />
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      No textbooks, lecture PDFs, or personal notes uploaded yet.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
                    {libraryDocs.map((doc) => (
                      <div key={doc.id} className="py-3.5 flex items-center justify-between gap-4">
                        <button
                          onClick={() => onOpenDocument(doc)}
                          className="text-left min-w-0 flex-1 group"
                        >
                          <div className="text-sm font-medium text-slate-800 dark:text-slate-100 group-hover:text-teal-700 dark:group-hover:text-teal-400 truncate flex items-center gap-2">
                            <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                            <span className="truncate">{doc.title}</span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 mt-0.5 pl-6">
                            <span>{doc.category}</span>
                            {doc.illustrated_note_json && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-teal-700 dark:text-teal-300 font-medium">
                                  Illustrated Spread
                                </span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{doc.page_count} pages</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{formatBytes(doc.file_size)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatDateShort(doc.created_at)}</span>
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => onOpenDocument(doc)}
                            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100/75 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            Open
                          </button>
                          <button
                            onClick={() => handleDeleteDoc(doc.id)}
                            disabled={Boolean(deletingIds[doc.id])}
                            aria-label="Delete document"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors disabled:opacity-50"
                          >
                            {deletingIds[doc.id] ? (
                              <Loader2 className="w-4 h-4 animate-spin text-red-500" />
                            ) : (
                              <Trash2 className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION B: SYLLABUS */}
          {tab === 'syllabus' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
                <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                  Official Cambridge Syllabus
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Upload the official Cambridge International AS Level {subject.name} ({subject.code}) syllabus PDF. Gemini extracts and structures every AS Level topic and subtopic as the primary reference for your subject.
                </p>

                <label className="flex flex-col items-center justify-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-5 text-center cursor-pointer hover:bg-slate-100/75 dark:hover:bg-slate-900/60 transition-colors">
                  {isUploadingSection('syllabus') ? (
                    <Loader2 className="w-5 h-5 animate-spin text-teal-700 mb-1.5" />
                  ) : (
                    <Upload className="w-5 h-5 text-slate-400 mb-1.5" />
                  )}
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-100">
                    {isUploadingSection('syllabus') ? 'Uploading Syllabus…' : 'Upload Official Syllabus PDF'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf"
                    disabled={isUploadingSection('syllabus')}
                    onChange={(e) => handleFileUpload(e.target.files, 'syllabus', { category: 'Syllabus' }, e.currentTarget)}
                    className="hidden"
                  />
                </label>

                {syllabusDocs.length > 0 && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-200/65 dark:border-slate-800">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Uploaded Syllabus Files
                    </div>
                    {syllabusDocs.map((doc) => (
                      <div
                        key={doc.id}
                        className="p-3 rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            onClick={() => onOpenDocument(doc)}
                            className="text-xs font-medium text-slate-800 dark:text-slate-100 hover:underline truncate text-left"
                          >
                            {doc.title}
                          </button>
                          <button
                            onClick={() => handleDeleteDoc(doc.id)}
                            disabled={Boolean(deletingIds[doc.id])}
                            aria-label="Delete syllabus"
                            className="text-slate-400 hover:text-red-600 disabled:opacity-50"
                          >
                            {deletingIds[doc.id] ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-red-500" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                        <button
                          onClick={() => handleAnalyzeSyllabus(doc.id)}
                          disabled={analyzingSyllabus}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
                        >
                          {analyzingSyllabus ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          {analyzingSyllabus ? 'Analysing Syllabus…' : 'Analyse & Organise Topics with Gemini'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-2 bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                      Structured AS Level Syllabus Map
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Extracted strictly from your uploaded Cambridge {subject.code} syllabus PDF (no outside textbook topics added)
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {syllabusTopics.length} topics
                    </span>
                    {syllabusTopics.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearSyllabusTopics}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                        Clear Topics
                      </button>
                    )}
                  </div>
                </div>

                {syllabusTopics.length === 0 ? (
                  <div className="py-12 text-center space-y-2">
                    <BookMarked className="w-8 h-8 mx-auto text-slate-400" />
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Upload your Cambridge {subject.code} syllabus PDF on the left and click “Analyse & Organise Topics with Gemini”.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {syllabusTopics.map((topic) => {
                      const isOpen = !!expandedTopics[topic.id];
                      return (
                        <div
                          key={topic.id}
                          className="border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden"
                        >
                          <button
                            onClick={() =>
                              setExpandedTopics((prev) => ({ ...prev, [topic.id]: !prev[topic.id] }))
                            }
                            className="w-full px-4 py-3.5 bg-slate-100/75/70 dark:bg-slate-900/60 flex items-center justify-between gap-3 text-left"
                          >
                            <div className="flex items-baseline gap-2.5 min-w-0">
                              <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                                {topic.topic_code}
                              </span>
                              <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                                {topic.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 text-xs text-slate-500">
                              <span className="font-mono tabular-nums">{topic.subtopics.length} subtopics</span>
                              {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                            </div>
                          </button>

                          {isOpen && (
                            <div className="p-4 space-y-4 bg-[#F9FBFD] dark:bg-[#131B24]">
                              {topic.description && (
                                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                  {topic.description}
                                </p>
                              )}
                              <div className="divide-y divide-slate-200/60 dark:divide-slate-800/80">
                                {topic.subtopics.map((sub, i) => (
                                  <div key={i} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                                    <div className="text-sm font-medium text-slate-800 dark:text-slate-100">
                                      <span className="font-mono text-xs text-slate-500 mr-2">{sub.code}</span>
                                      {sub.title}
                                    </div>
                                    {sub.objectives?.length > 0 && (
                                      <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                                        {sub.objectives.map((obj, j) => (
                                          <li key={j}>{obj}</li>
                                        ))}
                                      </ul>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION C: PAST YEAR PAPERS (2026–2021) */}
          {tab === 'past_papers' && (
            <div className="space-y-6">
              {/* Year Folders Strip */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  {YEARS.map((yr) => {
                    const count = pastPaperDocs.filter((d) => d.year === yr).length;
                    return (
                      <button
                        key={yr}
                        onClick={() => setSelectedYear(yr)}
                        className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                          selectedYear === yr
                            ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-500 dark:text-slate-950 dark:border-teal-500'
                            : 'bg-[#F9FBFD] dark:bg-[#131B24] border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100/75 dark:hover:bg-slate-800'
                        }`}
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span className="font-mono">{yr}</span>
                        <span className="font-mono opacity-75 tabular-nums">({count})</span>
                      </button>
                    );
                  })}
                  {unsortedPastPapers.length > 0 && (
                    <button
                      onClick={() => setSelectedYear('Other')}
                      className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                        selectedYear === 'Other'
                          ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-500 dark:text-slate-950 dark:border-teal-500'
                          : 'bg-[#F9FBFD] dark:bg-[#131B24] border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100/75 dark:hover:bg-slate-800'
                      }`}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span className="font-mono">Other</span>
                      <span className="font-mono opacity-75 tabular-nums">({unsortedPastPapers.length})</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Upload Bar for Selected Year */}
              <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                    Upload {selectedYear === 'Compiled Pack' ? 'Compiled Multi-Year Pack' : selectedYear === 'Other' ? '2026' : selectedYear} Cambridge Papers
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedYear === 'Compiled Pack'
                      ? 'Upload combined multi-year PDFs (e.g. Paper 1 Pack, Paper 2 Pack, Mark Scheme Pack). Pair the MS Pack to its Question Paper Pack 1-to-1 and the AI automatically samples papers across every year and variant.'
                      : 'Upload Question Papers, Mark Schemes, and Examiner Reports as separate PDFs—or switch to Compiled Pack for combined multi-year PDFs.'}
                  </p>
                </div>

                <div className={`grid grid-cols-1 gap-3 ${ppCategory === 'question_paper' ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Document Type</label>
                    <select
                      value={ppCategory}
                      onChange={(e) => setPpCategory(e.target.value as typeof ppCategory)}
                      className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                    >
                      <option value="question_paper">1. Question Paper</option>
                      <option value="mark_scheme">2. Mark Scheme</option>
                      <option value="examiner_report">3. Examiner Report</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Paper</label>
                    <select
                      value={ppPaperNumber}
                      onChange={(e) => setPpPaperNumber(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                    >
                      <option value="">Auto-detect from filename</option>
                      <option value="Paper 1">Paper 1 (MCQ)</option>
                      <option value="Paper 2">Paper 2 (Essay)</option>
                      <option value="Paper 3">Paper 3</option>
                      <option value="Paper 4">Paper 4</option>
                    </select>
                  </div>
                  {ppCategory !== 'question_paper' && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Pair with Question Paper</label>
                      <select
                        value={pairedQpId}
                        onChange={(e) => setPairedQpId(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                      >
                        <option value="">Auto-match by filename only</option>
                        {yearQuestionPapers.map((qp) => (
                          <option key={qp.id} value={qp.id}>
                            {qp.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <label className="flex items-center justify-center gap-2 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg py-3.5 px-4 cursor-pointer hover:bg-slate-100/75 dark:hover:bg-slate-900/60 transition-colors">
                  {isUploadingSection('past_paper') ? <Loader2 className="w-4 h-4 animate-spin text-teal-700" /> : <Upload className="w-4 h-4 text-slate-500" />}
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-100">
                    {isUploadingSection('past_paper')
                      ? 'Uploading & Indexing PDFs…'
                      : `Upload PDF(s) into ${selectedYear === 'Other' ? '2026' : selectedYear}`}
                  </span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf"
                    disabled={isUploadingSection('past_paper')}
                    onChange={(e) =>
                      handleFileUpload(
                        e.target.files,
                        'past_paper',
                        {
                          year: selectedYear === 'Other' ? '2026' : selectedYear,
                          category: ppCategory,
                          paper_number: ppPaperNumber,
                          pairedQpId: ppCategory !== 'question_paper' ? pairedQpId : '',
                        },
                        e.currentTarget
                      )
                    }
                    className="hidden"
                  />
                </label>
              </div>

              {/* Three Category Columns for the Selected Year */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {[
                  { key: 'question_paper', title: '1. Question Papers', empty: `No ${selectedYear} question papers uploaded.` },
                  { key: 'mark_scheme', title: '2. Mark Schemes', empty: `No ${selectedYear} mark schemes uploaded.` },
                  { key: 'examiner_report', title: '3. Examiner Reports', empty: `No ${selectedYear} examiner reports uploaded.` },
                ].map((col) => {
                  const items = yearPapers.filter((d) => d.category === col.key);
                  return (
                    <div
                      key={col.key}
                      className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-slate-200/65 dark:border-slate-800 pb-2.5">
                        <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{col.title}</h4>
                        <span className="font-mono text-xs text-slate-500 tabular-nums">{items.length}</span>
                      </div>

                      {items.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">{col.empty}</p>
                      ) : (
                        <div className="space-y-3">
                          {items.map((doc) => {
                            const paired = col.key === 'question_paper' ? findPairedDocs(doc) : null;
                            const explicitLinkedQpId = doc.linked_paper_key?.startsWith('qp:')
                              ? doc.linked_paper_key.slice(3)
                              : '';
                            return (
                              <div
                                key={doc.id}
                                className="p-3 rounded-lg bg-slate-100/75 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 space-y-2"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <button
                                    onClick={() => onOpenDocument(doc)}
                                    className="text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:text-teal-700 dark:hover:text-teal-400 break-all"
                                  >
                                    {doc.title}
                                  </button>
                                  <button
                                    onClick={() => handleDeleteDoc(doc.id)}
                                    disabled={Boolean(deletingIds[doc.id])}
                                    aria-label="Delete document"
                                    className="text-slate-400 hover:text-red-600 shrink-0 disabled:opacity-50"
                                  >
                                    {deletingIds[doc.id] ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin text-red-500" />
                                    ) : (
                                      <Trash2 className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>

                                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                                  {doc.paper_number && <span>{doc.paper_number}</span>}
                                  {doc.paper_number && <span aria-hidden="true">·</span>}
                                  <span className="font-mono tabular-nums">{doc.page_count}p</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">{formatBytes(doc.file_size)}</span>
                                </div>

                                {col.key !== 'question_paper' && yearQuestionPapers.length > 0 && (
                                  <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-800">
                                    <select
                                      value={explicitLinkedQpId}
                                      onChange={(e) => handleUpdateDocPair(doc.id, e.target.value)}
                                      className="w-full px-2 py-1 text-[11px] rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                                    >
                                      <option value="">Pair with: Auto-match by filename</option>
                                      {yearQuestionPapers.map((qp) => (
                                        <option key={qp.id} value={qp.id}>
                                          Paired to: {qp.title}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )}

                                {paired && (
                                  <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-800 space-y-1">
                                    <div className="flex items-center gap-1.5 text-[11px]">
                                      <Check className={`w-3 h-3 ${paired.ms ? 'text-teal-600' : 'text-slate-400'}`} />
                                      <span className={paired.ms ? 'text-slate-700 dark:text-slate-300' : 'text-slate-400'}>
                                        {paired.ms ? `Paired MS: ${paired.ms.title}` : 'No paired Mark Scheme yet'}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 text-[11px]">
                                      <Check className={`w-3 h-3 ${paired.er ? 'text-teal-600' : 'text-slate-400'}`} />
                                      <span className={paired.er ? 'text-slate-700 dark:text-slate-300' : 'text-slate-400'}>
                                        {paired.er ? `Linked ER: ${paired.er.title}` : 'No linked Examiner Report yet'}
                                      </span>
                                    </div>
                                    {isPaperOneDocument(doc) ? (
                                      <button
                                        onClick={() => setActiveMcqPaper(doc)}
                                        className="mt-1.5 w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md bg-indigo-700 text-white hover:bg-indigo-600 dark:bg-indigo-500 dark:text-slate-950 dark:hover:bg-indigo-400 transition-colors"
                                      >
                                        <ListChecks className="w-3 h-3" />
                                        Practice MCQs
                                      </button>
                                    ) : (
                                      <button
                                        onClick={() => handlePracticeFromPaper(doc.id)}
                                        className="mt-1.5 w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 hover:opacity-90"
                                      >
                                        <PenTool className="w-3 h-3" />
                                        Practise Essay from This Paper
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* SECTION D: EXTRA RESOURCES */}
          {tab === 'extra' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">Add Extra Resource</h3>
                  <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                    <button
                      onClick={() => setExtraMode('file')}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded ${
                        extraMode === 'file' ? 'bg-white dark:bg-slate-900 shadow-xs' : 'text-slate-500'
                      }`}
                    >
                      PDF / Book
                    </button>
                    <button
                      onClick={() => setExtraMode('url')}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded ${
                        extraMode === 'url' ? 'bg-white dark:bg-slate-900 shadow-xs' : 'text-slate-500'
                      }`}
                    >
                      Website / URL
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Resource Category
                  </label>
                  <select
                    value={extraCategory}
                    onChange={(e) => setExtraCategory(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                  >
                    {EXTRA_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                {extraMode === 'file' ? (
                  <label className="flex flex-col items-center justify-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center cursor-pointer hover:bg-slate-100/75 dark:hover:bg-slate-900/60 transition-colors">
                    {isUploadingSection('extra') ? <Loader2 className="w-5 h-5 animate-spin text-teal-700 mb-2" /> : <Upload className="w-5 h-5 text-slate-400 mb-2" />}
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-100">
                      {isUploadingSection('extra') ? 'Uploading Resource…' : 'Upload Articles, Books or Publications'}
                    </span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.txt,.md"
                      disabled={isUploadingSection('extra')}
                      onChange={(e) => handleFileUpload(e.target.files, 'extra', { category: extraCategory }, e.currentTarget)}
                      className="hidden"
                    />
                  </label>
                ) : (
                  <form onSubmit={handleAddUrlResource} className="space-y-3">
                    <input
                      type="text"
                      required
                      value={extraUrlTitle}
                      onChange={(e) => setExtraUrlTitle(e.target.value)}
                      placeholder="Article or publication title"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                    />
                    <input
                      type="url"
                      required
                      value={extraUrl}
                      onChange={(e) => setExtraUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                    />
                    <textarea
                      rows={3}
                      value={extraUrlSummary}
                      onChange={(e) => setExtraUrlSummary(e.target.value)}
                      placeholder="Why this resource is useful for your syllabus…"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                    />
                    <button
                      type="submit"
                      disabled={isUploadingSection('extra')}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {isUploadingSection('extra') ? 'Saving Link…' : 'Save Website Resource'}
                    </button>
                  </form>
                )}
              </div>

              <div className="lg:col-span-2 bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                    Saved Extra Reading & Research
                  </h3>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">{extraDocs.length} items</span>
                </div>

                {extraDocs.length === 0 ? (
                  <div className="py-12 text-center space-y-2">
                    <Globe className="w-8 h-8 mx-auto text-slate-400" />
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Save academic articles, books, research papers, or economist websites here.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
                    {extraDocs.map((doc) => {
                      const validUrl = safeHref(doc.url);
                      return (
                        <div key={doc.id} className="py-3.5 flex items-start justify-between gap-4">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-2">
                              {validUrl ? (
                                <Link2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                              ) : (
                                <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <button
                                onClick={() => onOpenDocument(doc)}
                                className="text-sm font-medium text-slate-800 dark:text-slate-100 hover:text-teal-700 dark:hover:text-teal-400 text-left truncate"
                              >
                                {doc.title}
                              </button>
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 pl-6">
                              <span>{doc.category}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatDateShort(doc.created_at)}</span>
                              {validUrl && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <a
                                    href={validUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline"
                                  >
                                    Visit Link <ExternalLink className="w-3 h-3" />
                                  </a>
                                </>
                              )}
                            </div>
                            {doc.summary && (
                              <p className="text-xs text-slate-600 dark:text-slate-400 pl-6 line-clamp-2">{doc.summary}</p>
                            )}
                          </div>
                          <button
                            onClick={() => handleDeleteDoc(doc.id)}
                            disabled={Boolean(deletingIds[doc.id])}
                            aria-label="Delete resource"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 transition-colors disabled:opacity-50"
                          >
                            {deletingIds[doc.id] ? (
                              <Loader2 className="w-4 h-4 animate-spin text-red-500" />
                            ) : (
                              <Trash2 className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      <McqPracticeModal
        paperDoc={activeMcqPaper}
        subjectName={subject.name}
        subjectCode={subject.code}
        onClose={() => setActiveMcqPaper(null)}
        onDataChanged={onDataChanged}
      />
    </div>
  );
};
