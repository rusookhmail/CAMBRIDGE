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

const YEARS = ['2026', '2025', '2024', '2023', '2022', '2021'];
const LIBRARY_CATEGORIES = ['Textbook', 'Personal Notes', 'Lecture PDF', 'Study Material', 'Other'];
const EXTRA_CATEGORIES = ['Economics Article', 'Research Paper', 'Book', 'Academic Publication', 'Website', 'Other'];
const SESSIONS = ['May/June', 'Oct/Nov', 'Feb/March'];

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
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Library upload state
  const [libCategory, setLibCategory] = useState('Textbook');

  // Past papers state
  const [selectedYear, setSelectedYear] = useState('2024');
  const [ppCategory, setPpCategory] = useState<'question_paper' | 'mark_scheme' | 'examiner_report'>('question_paper');
  const [ppSession, setPpSession] = useState('May/June');
  const [ppPaperNumber, setPpPaperNumber] = useState('Paper 2');
  const [ppVariant, setPpVariant] = useState('22');
  const [autoParseCambridge, setAutoParseCambridge] = useState(true);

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

      await apiFetch<StudyDocument[]>(`/api/subjects/${targetSubjectId}/documents/upload`, {
        method: 'POST',
        body: formData,
      });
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
    try {
      await apiFetch(`/api/documents/${docId}`, { method: 'DELETE' });
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
      onDataChanged();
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
  const yearPapers = pastPaperDocs.filter((d) => d.year === selectedYear);
  const extraDocs = documents.filter(
    (d) =>
      d.section === 'extra' &&
      (!searchQuery || d.title.toLowerCase().includes(searchQuery.toLowerCase()) || d.category.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  // Pair helper for Question Paper -> Mark Scheme & Examiner Report
  const findPairedDocs = (qp: StudyDocument) => {
    const ms = pastPaperDocs.find(
      (d) =>
        d.category === 'mark_scheme' &&
        ((qp.linked_paper_key && d.linked_paper_key === qp.linked_paper_key) ||
          (d.year === qp.year && d.session === qp.session && d.paper_number === qp.paper_number))
    );
    const er = pastPaperDocs.find(
      (d) => d.category === 'examiner_report' && d.year === qp.year && (!qp.session || d.session === qp.session)
    );
    return { ms, er };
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
            { id: 'syllabus', label: 'B. Syllabus', count: syllabusTopics.length },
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
                            aria-label="Delete document"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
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
                            className="text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                      Structured AS Level Syllabus Map
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Used by the AI to classify past-paper questions and guide essay revision
                    </p>
                  </div>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {syllabusTopics.length} topics
                  </span>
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
                </div>
              </div>

              {/* Upload Bar for Selected Year */}
              <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                      Upload {selectedYear} Cambridge Papers
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Keep Question Papers, Mark Schemes, and Examiner Reports as separate PDFs. Cambridge codes like <span className="font-mono">9708_s24_qp_22.pdf</span> are auto-paired automatically.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={autoParseCambridge}
                      onChange={(e) => setAutoParseCambridge(e.target.checked)}
                      className="rounded"
                    />
                    Auto-detect session & variant from filename
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Session</label>
                    <select
                      value={ppSession}
                      onChange={(e) => setPpSession(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                    >
                      {SESSIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Paper</label>
                    <input
                      type="text"
                      value={ppPaperNumber}
                      onChange={(e) => setPpPaperNumber(e.target.value)}
                      placeholder="Paper 2"
                      className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Variant</label>
                    <input
                      type="text"
                      value={ppVariant}
                      onChange={(e) => setPpVariant(e.target.value)}
                      placeholder="22"
                      className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                    />
                  </div>
                </div>

                <label className="flex items-center justify-center gap-2 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg py-3.5 px-4 cursor-pointer hover:bg-slate-100/75 dark:hover:bg-slate-900/60 transition-colors">
                  {isUploadingSection('past_paper') ? <Loader2 className="w-4 h-4 animate-spin text-teal-700" /> : <Upload className="w-4 h-4 text-slate-500" />}
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-100">
                    {isUploadingSection('past_paper') ? 'Uploading & Indexing PDFs…' : `Upload Multiple PDFs into ${selectedYear}`}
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
                          year: autoParseCambridge ? '' : selectedYear,
                          category: autoParseCambridge ? '' : ppCategory,
                          session: autoParseCambridge ? '' : ppSession,
                          paper_number: autoParseCambridge ? '' : ppPaperNumber,
                          variant: autoParseCambridge ? '' : ppVariant,
                          autoParseCambridge: String(autoParseCambridge),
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
                            return (
                              <div
                                key={doc.id}
                                className="p-3 rounded-lg bg-slate-100/75 dark:bg-slate-900/70 border border-slate-200/80/80 dark:border-slate-800 space-y-2"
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
                                    className="text-slate-400 hover:text-red-600 shrink-0"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                                  <span>{doc.session || 'Session N/A'}</span>
                                  {doc.paper_number && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>{doc.paper_number}</span>
                                    </>
                                  )}
                                  {doc.variant && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono">v{doc.variant}</span>
                                    </>
                                  )}
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">{doc.page_count}p</span>
                                </div>

                                {paired && (
                                  <div className="pt-1.5 border-t border-slate-200/80/70 dark:border-slate-800 space-y-1">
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
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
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
