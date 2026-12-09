import React, { useCallback, useEffect, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Flame,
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
import { DepthTarget, StudyDocument, Subject, SyllabusPriority, SyllabusTopic } from '../types';
import {
  apiFetch,
  formatBytes,
  formatDateShort,
  isPaperOneDocument,
  safeHref,
} from '../utils/api';
import { McqPracticeModal } from '../components/McqPracticeModal';
import { enqueueDocumentUpload, onBackgroundUploadComplete } from '../utils/uploadQueue';
import { WorkspaceRoute } from './DashboardView';

interface SubjectWorkspaceViewProps {
  subject: Subject;
  initialTab?: 'library' | 'syllabus' | 'past_papers' | 'extra';
  onOpenDocument: (doc: StudyDocument) => void;
  onNavigate: (route: WorkspaceRoute) => void;
  onDataChanged: () => void;
}

type PastPaperSectionKey = 'question_paper' | 'mark_scheme' | 'examiner_report' | 'specimen';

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
  const pvMatch = lower.match(/(?:qp|ms|er|gt|sp)[_\-\s](\d)(\d)?/);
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
    .replace(/\b(question[\s_-]*paper|mark(?:ing)?[\s_-]*scheme|examiner[\s_-]*report|specimen|qp|ms|er|sp)\b/gi, ' ')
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
  const [uploadingUrl, setUploadingUrl] = useState(false);
  const [analyzingBySubject, setAnalyzingBySubject] = useState<Record<string, boolean>>({});
  const [deletingIds, setDeletingIds] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Library upload state
  const [libCategory, setLibCategory] = useState('Textbook');

  // Past papers 4 clean sections: Past Year Papers, Marking Schemes, Examiner Reports, Specimen
  const [ppSection, setPpSection] = useState<PastPaperSectionKey>('question_paper');
  const [ppPaperNumber, setPpPaperNumber] = useState('Paper 1');
  const [ppExaminerYearRange, setPpExaminerYearRange] = useState('');
  const [ppSpecimenRole, setPpSpecimenRole] = useState<'Specimen Question Paper' | 'Specimen Mark Scheme'>(
    'Specimen Question Paper'
  );
  const [pairedQpId, setPairedQpId] = useState('');

  // Extra resources state
  const [extraMode, setExtraMode] = useState<'file' | 'url'>('file');
  const [extraCategory, setExtraCategory] = useState('Research Paper');
  const [extraUrlTitle, setExtraUrlTitle] = useState('');
  const [extraUrl, setExtraUrl] = useState('');
  const [extraUrlSummary, setExtraUrlSummary] = useState('');

  // Syllabus expanded accordion & priority filter
  const [expandedTopics, setExpandedTopics] = useState<Record<string, boolean>>({});
  const [priorityFilter, setPriorityFilter] = useState<'all' | SyllabusPriority>('all');
  const [prioritizingSyllabus, setPrioritizingSyllabus] = useState(false);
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

  // Refresh automatically whenever a background upload completes for this subject
  useEffect(() => {
    return onBackgroundUploadComplete((uploadedSubjectId) => {
      if (uploadedSubjectId === subject.id) {
        loadWorkspaceData();
      }
    });
  }, [subject.id, loadWorkspaceData]);

  const analyzingSyllabus = Boolean(analyzingBySubject[subject.id]);

  const handleFileUpload = (
    files: FileList | null,
    section: 'library' | 'syllabus' | 'past_paper' | 'extra',
    extraFields: Record<string, string> = {},
    inputEl?: HTMLInputElement | null,
    queueLabel?: string
  ) => {
    if (!files || files.length === 0) return;
    setError('');
    const label =
      queueLabel ||
      extraFields.paper_number ||
      extraFields.category ||
      (section === 'syllabus' ? 'Syllabus' : 'Study Files');

    enqueueDocumentUpload({
      subjectId: subject.id,
      subjectName: subject.name,
      section,
      label,
      files: Array.from(files),
      extraFields,
    });

    if (inputEl) inputEl.value = '';
  };

  const handleAddUrlResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extraUrlTitle.trim() || !extraUrl.trim()) return;
    setUploadingUrl(true);
    setError('');
    try {
      await apiFetch(`/api/subjects/${subject.id}/documents/url`, {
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
      setUploadingUrl(false);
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

  const handlePrioritizeSyllabusTopics = async () => {
    if (prioritizingSyllabus || syllabusTopics.length === 0) return;
    setPrioritizingSyllabus(true);
    setError('');
    try {
      const updated = await apiFetch<SyllabusTopic[]>(`/api/subjects/${subject.id}/syllabus/prioritize`, {
        method: 'POST',
      });
      setSyllabusTopics(updated);
      const firstHigh = updated.find((t) => t.priority === 'Very high') || updated[0];
      if (firstHigh) setExpandedTopics((prev) => ({ ...prev, [firstHigh.id]: true }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPrioritizingSyllabus(false);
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

  const ppQuestionPapers = pastPaperDocs.filter((d) => d.category === 'question_paper');
  const ppMarkSchemes = pastPaperDocs.filter((d) => d.category === 'mark_scheme');
  const ppExaminerReports = pastPaperDocs.filter((d) => d.category === 'examiner_report');
  const ppSpecimens = pastPaperDocs.filter((d) => d.category === 'specimen');
  const allPairableQps = pastPaperDocs.filter(
    (d) =>
      d.category === 'question_paper' ||
      (d.category === 'specimen' && !/mark/i.test(`${d.session || ''} ${d.title || ''}`))
  );

  const extraDocs = documents.filter(
    (d) =>
      d.section === 'extra' &&
      (!searchQuery || d.title.toLowerCase().includes(searchQuery.toLowerCase()) || d.category.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  // Strict 1-to-1 pair helper for Question Paper / Specimen -> Mark Scheme & Examiner Report
  const findPairedDocs = (qp: StudyDocument) => {
    const qpSig = extractCambridgeSig(qp);
    const qpBase = normalizeBaseName(qp.filename || qp.title);

    const matchSupport = (category: 'mark_scheme' | 'examiner_report') => {
      const candidates =
        category === 'mark_scheme'
          ? pastPaperDocs.filter(
              (d) =>
                d.category === 'mark_scheme' ||
                (d.category === 'specimen' && /mark/i.test(`${d.session || ''} ${d.title || ''}`))
            )
          : pastPaperDocs.filter((d) => d.category === category);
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
                  <Upload className="w-6 h-6 text-slate-400 mb-2" />
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-100">
                    Select PDF or Text Files
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Uploads run in background · You can switch tabs freely
                  </span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.txt,.md"
                    onChange={(e) =>
                      handleFileUpload(e.target.files, 'library', { category: libCategory }, e.currentTarget, libCategory)
                    }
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
                  <Upload className="w-5 h-5 text-slate-400 mb-1.5" />
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-100">
                    Upload Official Syllabus PDF
                  </span>
                  <input
                    type="file"
                    accept=".pdf"
                    onChange={(e) =>
                      handleFileUpload(e.target.files, 'syllabus', { category: 'Syllabus' }, e.currentTarget, 'Syllabus')
                    }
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
                      Extracted strictly from your uploaded Cambridge {subject.code} syllabus PDF · Highest-weightage exam topics highlighted
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {syllabusTopics.length} topics
                    </span>
                    {syllabusTopics.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={handlePrioritizeSyllabusTopics}
                          disabled={prioritizingSyllabus}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                        >
                          {prioritizingSyllabus ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Flame className="w-3 h-3" />
                          )}
                          {prioritizingSyllabus ? 'Scoring Importance…' : 'Highlight Priority Topics & Depth'}
                        </button>
                        <button
                          type="button"
                          onClick={handleClearSyllabusTopics}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                          Clear
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {syllabusTopics.length > 0 && (() => {
                  const veryHighCount = syllabusTopics.filter((t) => t.priority === 'Very high').length;
                  const highCount = syllabusTopics.filter((t) => (t.priority || 'High') === 'High').length;
                  const modCount = syllabusTopics.filter((t) => t.priority === 'Moderate').length;
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 px-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            { id: 'all' as const, label: `All (${syllabusTopics.length})` },
                            { id: 'Very high' as const, label: `Very high (${veryHighCount})` },
                            { id: 'High' as const, label: `High (${highCount})` },
                            { id: 'Moderate' as const, label: `Moderate (${modCount})` },
                          ]
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setPriorityFilter(f.id)}
                            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors tabular-nums ${
                              priorityFilter === f.id
                                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        Depth target scales Concept Notes 2× → 3.5× vs coursebook
                      </span>
                    </div>
                  );
                })()}

                {syllabusTopics.length === 0 ? (
                  <div className="py-12 text-center space-y-2">
                    <BookMarked className="w-8 h-8 mx-auto text-slate-400" />
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Upload your Cambridge {subject.code} syllabus PDF on the left and click “Analyse & Organise Topics with Gemini”.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {syllabusTopics
                      .filter((topic) =>
                        priorityFilter === 'all' ? true : (topic.priority || 'High') === priorityFilter
                      )
                      .map((topic) => {
                        const isOpen = !!expandedTopics[topic.id];
                        const priority = topic.priority || 'High';
                        const depth = (topic.depth_target || '2.5x') as DepthTarget;
                        const isVeryHigh = priority === 'Very high';
                        const isHigh = priority === 'High';
                        return (
                          <div
                            key={topic.id}
                            className={`rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden border transition-colors ${
                              isVeryHigh
                                ? 'border-amber-400/75 dark:border-amber-500/45 border-l-4 border-l-amber-500 bg-amber-50/35 dark:bg-amber-950/15'
                                : isHigh
                                ? 'border-teal-400/45 dark:border-teal-600/35 border-l-4 border-l-teal-600'
                                : 'border-slate-200/80 dark:border-slate-800/80'
                            }`}
                          >
                            <div className="px-4 py-3.5 bg-slate-100/75/70 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-3">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedTopics((prev) => ({ ...prev, [topic.id]: !prev[topic.id] }))
                                }
                                className="flex items-baseline gap-2.5 min-w-0 flex-1 text-left"
                              >
                                <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                                  {topic.topic_code}
                                </span>
                                <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                                  {topic.title}
                                </span>
                              </button>
                              <div className="flex flex-wrap items-center gap-3 shrink-0 text-xs">
                                <span
                                  className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
                                    isVeryHigh
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : isHigh
                                      ? 'text-teal-700 dark:text-teal-300'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {isVeryHigh && <Flame className="w-3.5 h-3.5 shrink-0" />}
                                  {priority} · {depth.replace('x', '×')} Depth
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onNavigate({
                                      view: 'notes',
                                      mode: 'compiler',
                                      flavor: 'illustrated',
                                      subjectId: subject.id,
                                      initialTopic: `${topic.topic_code}: ${topic.title}`,
                                      initialDepth: depth,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 transition-colors whitespace-nowrap"
                                >
                                  <Sparkles className="w-3 h-3" />
                                  Compile Notes
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedTopics((prev) => ({ ...prev, [topic.id]: !prev[topic.id] }))
                                  }
                                  className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                                >
                                  <span className="font-mono tabular-nums">{topic.subtopics.length}</span>
                                  {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>

                            {isOpen && (
                              <div className="p-4 space-y-4 bg-[#F9FBFD] dark:bg-[#131B24]">
                                {(topic.description || topic.priority_reason) && (
                                  <div className="space-y-1">
                                    {topic.description && (
                                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                        {topic.description}
                                      </p>
                                    )}
                                    {topic.priority_reason && (
                                      <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                                        Exam Focus: {topic.priority_reason}
                                      </p>
                                    )}
                                  </div>
                                )}
                                <div className="divide-y divide-slate-200/60 dark:divide-slate-800/80">
                                  {topic.subtopics.map((sub, i) => {
                                    const subPri = sub.priority || priority;
                                    const subDepth = (sub.depth_target || depth) as DepthTarget;
                                    const subVeryHigh = subPri === 'Very high';
                                    return (
                                      <div key={i} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <div className="text-sm font-medium text-slate-800 dark:text-slate-100">
                                            <span className="font-mono text-xs text-slate-500 mr-2">{sub.code}</span>
                                            {sub.title}
                                          </div>
                                          <div className="flex items-center gap-2.5 text-[11px]">
                                            <span
                                              className={`inline-flex items-center gap-1 font-mono font-semibold ${
                                                subVeryHigh
                                                  ? 'text-amber-700 dark:text-amber-300'
                                                  : subPri === 'High'
                                                  ? 'text-teal-700 dark:text-teal-300'
                                                  : 'text-slate-500 dark:text-slate-400'
                                              }`}
                                            >
                                              {subVeryHigh && <Flame className="w-3 h-3" />}
                                              {subPri} · {subDepth.replace('x', '×')}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                onNavigate({
                                                  view: 'notes',
                                                  mode: 'compiler',
                                                  flavor: 'illustrated',
                                                  subjectId: subject.id,
                                                  initialTopic: `${sub.code} ${sub.title}`.trim(),
                                                  initialDepth: subDepth,
                                                })
                                              }
                                              className="text-teal-700 dark:text-teal-300 hover:underline font-medium whitespace-nowrap"
                                            >
                                              Compile Deep Notes →
                                            </button>
                                          </div>
                                        </div>
                                        {sub.priority_reason && (
                                          <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
                                            {sub.priority_reason}
                                          </p>
                                        )}
                                        {sub.objectives?.length > 0 && (
                                          <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                                            {sub.objectives.map((obj, j) => (
                                              <li key={j}>{obj}</li>
                                            ))}
                                          </ul>
                                        )}
                                      </div>
                                    );
                                  })}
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

          {/* SECTION C: 4 CLEAN SECTIONS (PAST YEAR PAPERS, MARKING SCHEMES, EXAMINER REPORTS, SPECIMEN) */}
          {tab === 'past_papers' && (
            <div className="space-y-6">
              {/* 4 Clean Section Tabs + Topical Q&A Studio Shortcut */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { id: 'question_paper' as const, label: 'Past Year Papers', count: ppQuestionPapers.length },
                    { id: 'mark_scheme' as const, label: 'Marking Schemes', count: ppMarkSchemes.length },
                    { id: 'examiner_report' as const, label: 'Examiner Reports', count: ppExaminerReports.length },
                    { id: 'specimen' as const, label: 'Specimen', count: ppSpecimens.length },
                  ].map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setPpSection(sec.id)}
                      className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                        ppSection === sec.id
                          ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-500 dark:text-slate-950 dark:border-teal-500'
                          : 'bg-[#F9FBFD] dark:bg-[#131B24] border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100/75 dark:hover:bg-slate-800'
                      }`}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>{sec.label}</span>
                      <span className="font-mono opacity-75 tabular-nums">({sec.count})</span>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'notes', mode: 'compiler', subjectId: subject.id })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-indigo-700 text-white hover:bg-indigo-600 dark:bg-indigo-500 dark:text-slate-950 dark:hover:bg-indigo-400 transition-colors whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Compile Topical Q&amp;A (2026–2020)
                </button>
              </div>

              {/* Non-Blocking Upload Panel for the Active Past Papers Section */}
              <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                      {ppSection === 'question_paper'
                        ? 'Upload Past Year Question Papers (Combined 2020–2026 or Single)'
                        : ppSection === 'mark_scheme'
                        ? 'Upload Marking Schemes (Combined 2020–2026 or Single)'
                        : ppSection === 'examiner_report'
                        ? 'Upload Examiner Reports'
                        : 'Upload Specimen Papers & Specimen Mark Schemes'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Uploads run seamlessly in the background — pick Paper 1 or Paper 2 and queue multiple uploads across sections without waiting.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Paper Division</label>
                    <select
                      value={ppPaperNumber}
                      onChange={(e) => setPpPaperNumber(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                    >
                      <option value="Paper 1">Paper 1 (MCQ)</option>
                      <option value="Paper 2">Paper 2 (Essay / Structured)</option>
                      <option value="Paper 3">Paper 3</option>
                      <option value="Paper 4">Paper 4</option>
                      <option value="">Auto-detect from filename</option>
                    </select>
                  </div>

                  {ppSection === 'examiner_report' && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Year / Year Range (optional)
                      </label>
                      <input
                        type="text"
                        value={ppExaminerYearRange}
                        onChange={(e) => setPpExaminerYearRange(e.target.value)}
                        placeholder="e.g. 2020–2026 or 2025"
                        className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                      />
                    </div>
                  )}

                  {ppSection === 'specimen' && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Specimen Type</label>
                      <select
                        value={ppSpecimenRole}
                        onChange={(e) => setPpSpecimenRole(e.target.value as typeof ppSpecimenRole)}
                        className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                      >
                        <option value="Specimen Question Paper">Specimen Question Paper</option>
                        <option value="Specimen Mark Scheme">Specimen Mark Scheme</option>
                      </select>
                    </div>
                  )}

                  {(ppSection === 'mark_scheme' ||
                    ppSection === 'examiner_report' ||
                    (ppSection === 'specimen' && ppSpecimenRole === 'Specimen Mark Scheme')) && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Pair with Question Paper
                      </label>
                      <select
                        value={pairedQpId}
                        onChange={(e) => setPairedQpId(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                      >
                        <option value="">Auto-match or standalone</option>
                        {allPairableQps.map((qp) => (
                          <option key={qp.id} value={qp.id}>
                            {qp.paper_number ? `${qp.paper_number} · ` : ''}
                            {qp.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <label className="flex items-center justify-center gap-2 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg py-3.5 px-4 cursor-pointer hover:bg-slate-100/75 dark:hover:bg-slate-900/60 transition-colors">
                  <Upload className="w-4 h-4 text-slate-500" />
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-100">
                    Click to Upload PDF(s) into{' '}
                    {ppSection === 'question_paper'
                      ? `Past Year Papers (${ppPaperNumber || 'Auto'})`
                      : ppSection === 'mark_scheme'
                      ? `Marking Schemes (${ppPaperNumber || 'Auto'})`
                      : ppSection === 'examiner_report'
                      ? 'Examiner Reports'
                      : `Specimen (${ppSpecimenRole})`}
                  </span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf"
                    onChange={(e) =>
                      handleFileUpload(
                        e.target.files,
                        'past_paper',
                        {
                          category: ppSection,
                          paper_number: ppPaperNumber,
                          year:
                            ppSection === 'examiner_report'
                              ? ppExaminerYearRange.trim()
                              : ppSection === 'specimen'
                              ? 'Specimen'
                              : '',
                          specimenRole: ppSection === 'specimen' ? ppSpecimenRole : '',
                          pairedQpId:
                            ppSection === 'mark_scheme' ||
                            ppSection === 'examiner_report' ||
                            (ppSection === 'specimen' && ppSpecimenRole === 'Specimen Mark Scheme')
                              ? pairedQpId
                              : '',
                        },
                        e.currentTarget,
                        `${
                          ppSection === 'question_paper'
                            ? 'Past Papers'
                            : ppSection === 'mark_scheme'
                            ? 'Mark Schemes'
                            : ppSection === 'examiner_report'
                            ? 'Examiner Reports'
                            : 'Specimen'
                        } · ${ppPaperNumber || 'Auto'}`
                      )
                    }
                    className="hidden"
                  />
                </label>
              </div>

              {/* ACTIVE SECTION CONTENT */}
              {ppSection === 'question_paper' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {[
                    {
                      title: 'Paper 1 — Multiple Choice (MCQ)',
                      empty: 'No Paper 1 question papers uploaded yet.',
                      docs: ppQuestionPapers.filter((d) => isPaperOneDocument(d)),
                    },
                    {
                      title: 'Paper 2 & Structured Essay Papers',
                      empty: 'No Paper 2 / Essay question papers uploaded yet.',
                      docs: ppQuestionPapers.filter((d) => !isPaperOneDocument(d)),
                    },
                  ].map((group) => (
                    <div
                      key={group.title}
                      className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-slate-200/65 dark:border-slate-800 pb-2.5">
                        <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{group.title}</h4>
                        <span className="font-mono text-xs text-slate-500 tabular-nums">{group.docs.length}</span>
                      </div>

                      {group.docs.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">{group.empty}</p>
                      ) : (
                        <div className="space-y-3">
                          {group.docs.map((doc) => {
                            const paired = findPairedDocs(doc);
                            return (
                              <div
                                key={doc.id}
                                className="p-3.5 rounded-xl bg-slate-100/75 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 space-y-2"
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
                                  {doc.year && (
                                    <>
                                      <span className="font-mono">{doc.year}</span>
                                      <span aria-hidden="true">·</span>
                                    </>
                                  )}
                                  <span className="font-mono tabular-nums">
                                    {doc.page_count > 0 ? `${doc.page_count}p` : 'Indexing…'}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">{formatBytes(doc.file_size)}</span>
                                </div>

                                <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-800 space-y-1">
                                  <div className="flex items-center gap-1.5 text-[11px]">
                                    <Check className={`w-3 h-3 ${paired.ms ? 'text-teal-600' : 'text-slate-400'}`} />
                                    <span className={paired.ms ? 'text-slate-700 dark:text-slate-300' : 'text-slate-400'}>
                                      {paired.ms ? `Paired MS: ${paired.ms.title}` : 'No paired Mark Scheme yet'}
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
                                      className="mt-1.5 w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
                                    >
                                      <PenTool className="w-3 h-3" />
                                      Practise Essay from This Paper
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {(ppSection === 'mark_scheme' || ppSection === 'examiner_report' || ppSection === 'specimen') && (
                <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-200/65 dark:border-slate-800 pb-2.5">
                    <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {ppSection === 'mark_scheme'
                        ? 'Uploaded Marking Schemes'
                        : ppSection === 'examiner_report'
                        ? 'Uploaded Examiner Reports'
                        : 'Uploaded Specimen Papers & Mark Schemes'}
                    </h4>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      {(ppSection === 'mark_scheme'
                        ? ppMarkSchemes
                        : ppSection === 'examiner_report'
                        ? ppExaminerReports
                        : ppSpecimens
                      ).length}{' '}
                      files
                    </span>
                  </div>

                  {(() => {
                    const list =
                      ppSection === 'mark_scheme'
                        ? ppMarkSchemes
                        : ppSection === 'examiner_report'
                        ? ppExaminerReports
                        : ppSpecimens;

                    if (list.length === 0) {
                      return (
                        <p className="text-xs text-slate-500 dark:text-slate-400 py-10 text-center">
                          No{' '}
                          {ppSection === 'mark_scheme'
                            ? 'marking schemes'
                            : ppSection === 'examiner_report'
                            ? 'examiner reports'
                            : 'specimen files'}{' '}
                          uploaded yet.
                        </p>
                      );
                    }

                    return (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        {list.map((doc) => {
                          const explicitLinkedQpId = doc.linked_paper_key?.startsWith('qp:')
                            ? doc.linked_paper_key.slice(3)
                            : '';
                          const isSpecimenQp =
                            ppSection === 'specimen' && !/mark/i.test(`${doc.session || ''} ${doc.title || ''}`);
                          const paired = isSpecimenQp ? findPairedDocs(doc) : null;

                          return (
                            <div
                              key={doc.id}
                              className="p-3.5 rounded-xl bg-slate-100/75 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 space-y-2.5"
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
                                {ppSection === 'specimen' && doc.session && (
                                  <>
                                    <span>{doc.session}</span>
                                    <span aria-hidden="true">·</span>
                                  </>
                                )}
                                {doc.year && (
                                  <>
                                    <span className="font-mono">{doc.year}</span>
                                    <span aria-hidden="true">·</span>
                                  </>
                                )}
                                <span className="font-mono tabular-nums">
                                  {doc.page_count > 0 ? `${doc.page_count}p` : 'Indexing…'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">{formatBytes(doc.file_size)}</span>
                              </div>

                              {(!isSpecimenQp || ppSection !== 'specimen') && allPairableQps.length > 0 && (
                                <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-800">
                                  <select
                                    value={explicitLinkedQpId}
                                    onChange={(e) => handleUpdateDocPair(doc.id, e.target.value)}
                                    className="w-full px-2 py-1 text-[11px] rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                                  >
                                    <option value="">Pair with: Auto-match by filename</option>
                                    {allPairableQps.map((qp) => (
                                      <option key={qp.id} value={qp.id}>
                                        Paired to: {qp.paper_number ? `${qp.paper_number} · ` : ''}
                                        {qp.title}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              )}

                              {isSpecimenQp && paired && (
                                <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5">
                                  <div className="flex items-center gap-1.5 text-[11px]">
                                    <Check className={`w-3 h-3 ${paired.ms ? 'text-teal-600' : 'text-slate-400'}`} />
                                    <span className={paired.ms ? 'text-slate-700 dark:text-slate-300' : 'text-slate-400'}>
                                      {paired.ms ? `Paired MS: ${paired.ms.title}` : 'No paired Specimen MS yet'}
                                    </span>
                                  </div>
                                  {isPaperOneDocument(doc) ? (
                                    <button
                                      onClick={() => setActiveMcqPaper(doc)}
                                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md bg-indigo-700 text-white hover:bg-indigo-600 dark:bg-indigo-500 dark:text-slate-950 dark:hover:bg-indigo-400 transition-colors"
                                    >
                                      <ListChecks className="w-3 h-3" />
                                      Practice Specimen MCQs
                                    </button>
                                  ) : (
                                    <button
                                      onClick={() => handlePracticeFromPaper(doc.id)}
                                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
                                    >
                                      <PenTool className="w-3 h-3" />
                                      Practise Specimen Essay
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              )}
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
                    <Upload className="w-5 h-5 text-slate-400 mb-2" />
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-100">
                      Upload Articles, Books or Publications
                    </span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.txt,.md"
                      onChange={(e) =>
                        handleFileUpload(
                          e.target.files,
                          'extra',
                          { category: extraCategory },
                          e.currentTarget,
                          extraCategory
                        )
                      }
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
                      disabled={uploadingUrl}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {uploadingUrl ? 'Saving Link…' : 'Save Website Resource'}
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
