import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  ExternalLink,
  FileSearch,
  History,
  Loader2,
  Plus,
  Shuffle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  EssayDraftSnapshot,
  EssayElementTag,
  EssayParagraphBlock,
  EssaySession,
  Subject,
  VocabEssayRecommendation,
} from '../types';
import { apiFetch, formatDateShort, safeHref } from '../utils/api';
import { MarkdownView } from '../components/MarkdownView';

interface EssayStudioViewProps {
  subjects: Subject[];
  initialSubjectId?: string;
  initialEssayId?: string;
  onDataChanged: () => void;
}

const STEPS = [
  { num: 1, label: 'Question' },
  { num: 2, label: 'Marking' },
  { num: 3, label: 'Research' },
  { num: 4, label: 'Outline' },
  { num: 5, label: 'Write Essay' },
  { num: 6, label: 'AI Review' },
  { num: 7, label: 'Related & Knowledge' },
];

const TAG_META: Record<
  EssayElementTag,
  { label: string; badgeClass: string; blockBg: string; barColor: string }
> = {
  neutral: {
    label: 'Intro / Conclusion',
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    blockBg: 'bg-[#F9FBFD] dark:bg-[#131B24] border-slate-200/80 dark:border-slate-800',
    barColor: 'bg-slate-400',
  },
  knowledge: {
    label: 'Knowledge (AO1)',
    badgeClass: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300',
    blockBg: 'bg-sky-50/40 dark:bg-sky-950/15 border-sky-200 dark:border-sky-900/60',
    barColor: 'bg-sky-600',
  },
  analysis: {
    label: 'Analysis (AO2)',
    badgeClass: 'bg-teal-100 text-teal-900 dark:bg-teal-950/60 dark:text-teal-300',
    blockBg: 'bg-teal-50/40 dark:bg-teal-950/15 border-teal-200 dark:border-teal-900/60',
    barColor: 'bg-teal-600',
  },
  evaluation: {
    label: 'Evaluation (AO3)',
    badgeClass: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300',
    blockBg: 'bg-amber-50/40 dark:bg-amber-950/15 border-amber-200 dark:border-amber-900/60',
    barColor: 'bg-amber-600',
  },
  evidence: {
    label: 'Evidence / Examples',
    badgeClass: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300',
    blockBg: 'bg-indigo-50/40 dark:bg-indigo-950/15 border-indigo-200 dark:border-indigo-900/60',
    barColor: 'bg-indigo-600',
  },
};

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export const EssayStudioView: React.FC<EssayStudioViewProps> = ({
  subjects,
  initialSubjectId,
  initialEssayId,
  onDataChanged,
}) => {
  const [selectedSubjectId, setSelectedSubjectId] = useState(
    initialSubjectId || subjects[0]?.id || 'economics'
  );
  const [sessions, setSessions] = useState<EssaySession[]>([]);
  const [activeEssay, setActiveEssay] = useState<EssaySession | null>(null);
  const [step, setStep] = useState<number>(1);
  const [loadingList, setLoadingList] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Writing editor local state
  const [draftBlocks, setDraftBlocks] = useState<EssayParagraphBlock[]>([]);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [showMarkSchemeInline, setShowMarkSchemeInline] = useState(true);
  const [vocabRecs, setVocabRecs] = useState<VocabEssayRecommendation[]>([]);
  const [loadingVocabRecs, setLoadingVocabRecs] = useState(false);
  const [vocabRecError, setVocabRecError] = useState('');
  const [activeParagraphIdx, setActiveParagraphIdx] = useState<number>(0);
  const [copiedWord, setCopiedWord] = useState<string | null>(null);
  const autosaveTimer = useRef<number | null>(null);

  const loadSessions = useCallback(async (subjId?: string, pickId?: string) => {
    setLoadingList(true);
    try {
      const qs = subjId ? `?subjectId=${encodeURIComponent(subjId)}` : '';
      const list = await apiFetch<EssaySession[]>(`/api/essays${qs}`);
      setSessions(list);
      if (pickId) {
        const found = list.find((s) => s.id === pickId) || (await apiFetch<EssaySession>(`/api/essays/${pickId}`));
        setActiveEssay(found);
        setDraftBlocks(found.draft_blocks || []);
      } else if (list.length > 0 && !activeEssay) {
        setActiveEssay(list[0]);
        setDraftBlocks(list[0].draft_blocks || []);
      }
    } catch {
      // ignore initial
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (initialSubjectId) setSelectedSubjectId(initialSubjectId);
  }, [initialSubjectId]);

  useEffect(() => {
    loadSessions(selectedSubjectId, initialEssayId);
  }, [selectedSubjectId, initialEssayId, loadSessions]);

  const selectSession = (sess: EssaySession) => {
    setActiveEssay(sess);
    setDraftBlocks(sess.draft_blocks || []);
    setSaveState('saved');
    setStep(1);
    setError('');
    setVocabRecs([]);
    setVocabRecError('');
    setActiveParagraphIdx(0);
  };

  // Autosave draft blocks in Step 5
  const persistDraft = useCallback(
    async (blocks: EssayParagraphBlock[], saveSnapshot = false, snapshotLabel?: string) => {
      if (!activeEssay) return;
      setSaveState('saving');
      try {
        const res = await apiFetch<{ saved: boolean; draft_history: EssayDraftSnapshot[] }>(
          `/api/essays/${activeEssay.id}/draft`,
          {
            method: 'PUT',
            body: JSON.stringify({ draft_blocks: blocks, saveSnapshot, snapshotLabel }),
          }
        );
        setActiveEssay((prev) =>
          prev ? { ...prev, draft_blocks: blocks, draft_history: res.draft_history } : prev
        );
        setSaveState('saved');
        if (saveSnapshot) {
          setNotice('Draft revision snapshot saved.');
          setTimeout(() => setNotice(''), 2500);
        }
      } catch {
        setSaveState('unsaved');
      }
    },
    [activeEssay]
  );

  const handleBlocksChange = (nextBlocks: EssayParagraphBlock[]) => {
    setDraftBlocks(nextBlocks);
    setSaveState('unsaved');
    if (autosaveTimer.current) window.clearTimeout(autosaveTimer.current);
    autosaveTimer.current = window.setTimeout(() => {
      persistDraft(nextBlocks, false);
    }, 900);
  };

  // Actions for Steps 1–7
  const handlePickRandomQuestion = async () => {
    setBusyAction('random');
    setError('');
    try {
      const created = await apiFetch<EssaySession>('/api/essays/random-question', {
        method: 'POST',
        body: JSON.stringify({ subjectId: selectedSubjectId }),
      });
      setSessions((prev) => [created, ...prev]);
      setActiveEssay(created);
      setDraftBlocks(created.draft_blocks || []);
      setVocabRecs([]);
      setVocabRecError('');
      setActiveParagraphIdx(0);
      setStep(1);
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunStep2 = async () => {
    if (!activeEssay) return;
    setBusyAction('understand');
    setError('');
    try {
      const res = await apiFetch<{ understanding: EssaySession['understanding'] }>(
        `/api/essays/${activeEssay.id}/understand`,
        { method: 'POST' }
      );
      setActiveEssay((p) => (p ? { ...p, understanding: res.understanding } : p));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunStep3 = async () => {
    if (!activeEssay) return;
    setBusyAction('research');
    setError('');
    try {
      const res = await apiFetch<{ research_plan: EssaySession['research_plan'] }>(
        `/api/essays/${activeEssay.id}/research`,
        { method: 'POST' }
      );
      setActiveEssay((p) => (p ? { ...p, research_plan: res.research_plan } : p));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunStep4 = async () => {
    if (!activeEssay) return;
    setBusyAction('outline');
    setError('');
    try {
      const res = await apiFetch<{ outline: EssaySession['outline'] }>(
        `/api/essays/${activeEssay.id}/outline`,
        { method: 'POST' }
      );
      setActiveEssay((p) => (p ? { ...p, outline: res.outline } : p));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunStep6Review = async () => {
    if (!activeEssay) return;
    await persistDraft(draftBlocks, true, 'Pre-Review Snapshot');
    setBusyAction('review');
    setError('');
    try {
      const res = await apiFetch<{ review: EssaySession['review'] }>(`/api/essays/${activeEssay.id}/review`, {
        method: 'POST',
      });
      setActiveEssay((p) => (p ? { ...p, review: res.review } : p));
      setStep(6);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleFillGaps = async () => {
    if (!activeEssay) return;
    setBusyAction('fill_gaps');
    setError('');
    try {
      const res = await apiFetch<{ review: EssaySession['review'] }>(`/api/essays/${activeEssay.id}/fill-gaps`, {
        method: 'POST',
      });
      setActiveEssay((p) => (p ? { ...p, review: res.review } : p));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleCompleteEssay = async () => {
    if (!activeEssay) return;
    await persistDraft(draftBlocks, true, 'Completed Essay');
    setBusyAction('complete');
    setError('');
    try {
      const res = await apiFetch<{ status: 'completed'; related_questions: EssaySession['related_questions'] }>(
        `/api/essays/${activeEssay.id}/complete`,
        { method: 'POST' }
      );
      setActiveEssay((p) =>
        p ? { ...p, status: 'completed', related_questions: res.related_questions } : p
      );
      setSessions((prev) =>
        prev.map((s) => (s.id === activeEssay.id ? { ...s, status: 'completed' } : s))
      );
      setStep(7);
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveToNotes = async (title: string, content: string, category: string) => {
    if (!activeEssay) return;
    await apiFetch('/api/notes', {
      method: 'POST',
      body: JSON.stringify({
        subject_id: activeEssay.subject_id,
        topic: activeEssay.syllabus_topic || 'Essay Practice',
        category,
        title,
        content,
        source_ref: `${activeEssay.year} ${activeEssay.session} ${activeEssay.paper_number}`,
      }),
    });
    setNotice(`Saved "${title}" to Stored AI Notes.`);
    setTimeout(() => setNotice(''), 2800);
    onDataChanged();
  };

  const handleDeleteEssay = async (id: string) => {
    await apiFetch(`/api/essays/${id}`, { method: 'DELETE' });
    const remaining = sessions.filter((s) => s.id !== id);
    setSessions(remaining);
    if (activeEssay?.id === id) {
      setActiveEssay(remaining[0] || null);
      setDraftBlocks(remaining[0]?.draft_blocks || []);
      setVocabRecs([]);
      setVocabRecError('');
    }
    onDataChanged();
  };

  const handleRecommendVocab = async () => {
    if (!activeEssay) return;
    setLoadingVocabRecs(true);
    setVocabRecError('');
    try {
      const res = await apiFetch<{ recommendations: VocabEssayRecommendation[] }>(
        `/api/essays/${activeEssay.id}/recommend-vocab`,
        {
          method: 'POST',
          body: JSON.stringify({ draft_blocks: draftBlocks }),
        }
      );
      setVocabRecs(res.recommendations || []);
    } catch (err) {
      setVocabRecError((err as Error).message);
    } finally {
      setLoadingVocabRecs(false);
    }
  };

  const handleCopyVocabWord = async (word: string) => {
    try {
      await navigator.clipboard.writeText(word);
      setCopiedWord(word);
      setTimeout(() => setCopiedWord((curr) => (curr === word ? null : curr)), 1800);
    } catch {
      // ignore clipboard permission fallback
    }
  };

  const handleInsertVocabIntoParagraph = (word: string) => {
    if (draftBlocks.length === 0) return;
    const targetIdx = Math.min(Math.max(activeParagraphIdx, 0), draftBlocks.length - 1);
    const current = draftBlocks[targetIdx];
    const existing = current.content || '';
    const needsSpace = existing.length > 0 && !/\s$/.test(existing);
    const updated = `${existing}${needsSpace ? ' ' : ''}${word}`;
    const next = [...draftBlocks];
    next[targetIdx] = { ...current, content: updated };
    handleBlocksChange(next);
    setNotice(`Inserted "${word}" into Paragraph P${targetIdx + 1}.`);
    setTimeout(() => setNotice(''), 2200);
  };

  // Word count & colour-coded element balance calculations
  const balanceStats = useMemo(() => {
    const counts: Record<EssayElementTag, number> = {
      neutral: 0,
      knowledge: 0,
      analysis: 0,
      evaluation: 0,
      evidence: 0,
    };
    let total = 0;
    for (const b of draftBlocks) {
      const wc = countWords(b.content);
      counts[b.tag] = (counts[b.tag] || 0) + wc;
      total += wc;
    }
    return { counts, total };
  }, [draftBlocks]);

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Studio Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-slate-800">
        <div>
          <h1 className="text-3xl font-semibold font-display text-slate-800 dark:text-slate-100">
            AI Essay Writing & Examination Practice
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Structured 7-step Cambridge AS Level practice grounded in your uploaded Past Papers, Mark Schemes, and Examiner Reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={selectedSubjectId}
            onChange={(e) => {
              setSelectedSubjectId(e.target.value);
              setActiveEssay(null);
            }}
            className="px-3 py-2 text-xs font-medium rounded-lg bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-700"
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code})
              </option>
            ))}
          </select>

          <button
            onClick={handlePickRandomQuestion}
            disabled={busyAction === 'random'}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {busyAction === 'random' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Shuffle className="w-3.5 h-3.5" />}
            New Random Exam Question
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="px-4 py-2.5 rounded-lg bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-xs text-teal-800 dark:text-teal-300">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-6 items-start">
        {/* Session History Sidebar */}
        <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200/65 dark:border-slate-800 pb-2.5">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Practice Sessions ({activeSubject?.code})
            </h3>
            <span className="font-mono text-xs text-slate-500 tabular-nums">{sessions.length}</span>
          </div>

          {loadingList ? (
            <div className="py-6 text-center text-xs text-slate-500">Loading sessions…</div>
          ) : sessions.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <FileSearch className="w-7 h-7 mx-auto text-slate-400" />
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Click “New Random Exam Question” to draw an essay question from your uploaded {activeSubject?.name} past papers.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[65vh] overflow-y-auto pr-1">
              {sessions.map((sess) => (
                <div
                  key={sess.id}
                  className={`p-3 rounded-lg border transition-colors ${
                    activeEssay?.id === sess.id
                      ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                      : 'bg-slate-100/75/50 dark:bg-slate-900/40 border-slate-200/80/70 dark:border-slate-800 hover:bg-slate-100/75 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button onClick={() => selectSession(sess)} className="text-left flex-1 min-w-0">
                      <div className="text-xs font-medium text-slate-800 dark:text-slate-100 line-clamp-2">
                        {sess.question_text}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-1.5">
                        <span className="font-mono">{sess.year}</span>
                        <span aria-hidden="true">·</span>
                        <span>{sess.marks}m</span>
                        <span aria-hidden="true">·</span>
                        <span>{sess.status === 'completed' ? 'Completed' : 'Draft'}</span>
                      </div>
                    </button>
                    <button
                      onClick={() => handleDeleteEssay(sess.id)}
                      className="text-slate-400 hover:text-red-600 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Main 7-Step Workspace */}
        <div className="xl:col-span-3 space-y-5">
          {!activeEssay ? (
            <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-12 text-center space-y-4">
              <Sparkles className="w-9 h-9 mx-auto text-teal-700 dark:text-teal-400" />
              <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
                Begin a Cambridge AS Level Essay Session
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
                Select a subject above and draw a genuine examination question from your uploaded past papers. You will review the official mark scheme, build a grounded research plan, outline your argument, draft with AO element colour-coding, and receive examiner-aligned feedback.
              </p>
              <button
                onClick={handlePickRandomQuestion}
                disabled={busyAction === 'random'}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {busyAction === 'random' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shuffle className="w-4 h-4" />}
                Draw Random Question from Past Papers
              </button>
            </div>
          ) : (
            <>
              {/* 7-Step Navigation Bar */}
              <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-2 flex flex-wrap items-center gap-1">
                {STEPS.map((s) => (
                  <button
                    key={s.num}
                    onClick={() => setStep(s.num)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      step === s.num
                        ? 'bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="font-mono text-[11px] opacity-80">{s.num}.</span>
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>

              {/* STEP 1: RANDOM EXAMINATION QUESTION */}
              {step === 1 && (
                <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200/65 dark:border-slate-800">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-100">
                        {activeEssay.syllabus_topic || 'Syllabus Topic'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{activeEssay.year}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeEssay.session}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {activeEssay.paper_number} (Variant {activeEssay.variant})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono font-semibold text-teal-700 dark:text-teal-400">
                        {activeEssay.marks} marks
                      </span>
                    </div>
                  </div>

                  <div className="p-5 rounded-xl bg-slate-100/75 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
                      Original Examination Question
                    </div>
                    <p className="text-lg font-display leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-wrap">
                      {activeEssay.question_text}
                    </p>
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                        Official Mark Scheme & Examiner Report Extract
                      </h3>
                      <button
                        onClick={() => setShowMarkSchemeInline((v) => !v)}
                        className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
                      >
                        {showMarkSchemeInline ? 'Hide Mark Scheme' : 'Show Mark Scheme'}
                      </button>
                    </div>

                    {showMarkSchemeInline && (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2">
                          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Official Mark Scheme
                          </div>
                          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400 whitespace-pre-wrap">
                            {activeEssay.mark_scheme_extract || 'No paired mark scheme uploaded for this paper.'}
                          </p>
                        </div>
                        <div className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2">
                          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Examiner Report Commentary
                          </div>
                          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400 whitespace-pre-wrap">
                            {activeEssay.examiner_report_extract || 'No paired examiner report uploaded for this session.'}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      onClick={() => {
                        setStep(2);
                        if (!activeEssay.understanding) handleRunStep2();
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
                    >
                      Proceed to Step 2: Marking Requirements
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 2: UNDERSTANDING MARKING REQUIREMENTS */}
              {step === 2 && (
                <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-5">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
                        Step 2: Understanding Marking Requirements
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Grounded strictly in your uploaded official Mark Scheme and Examiner Report
                      </p>
                    </div>
                    <button
                      onClick={handleRunStep2}
                      disabled={busyAction === 'understand'}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {busyAction === 'understand' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {activeEssay.understanding ? 'Regenerate Analysis' : 'Analyse Marking Criteria'}
                    </button>
                  </div>

                  {!activeEssay.understanding ? (
                    <div className="py-10 text-center text-sm text-slate-500">
                      Click “Analyse Marking Criteria” to break down AO1 Knowledge, AO2 Analysis, AO3 Evaluation, and examiner pitfalls before writing.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                        {activeEssay.understanding.sourceNote}
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {[
                          { title: 'What the Question Requires', items: activeEssay.understanding.questionRequirements },
                          { title: 'Expected Knowledge (AO1)', items: activeEssay.understanding.knowledgeExpected },
                          { title: 'Required Analysis (AO2)', items: activeEssay.understanding.analysisRequired },
                          { title: 'Required Evaluation (AO3)', items: activeEssay.understanding.evaluationRequired },
                          { title: 'What Distinguishes Top-Band Answers', items: activeEssay.understanding.topBandDifferentiators },
                          { title: 'Common Examiner Mistakes', items: activeEssay.understanding.commonExaminerMistakes },
                        ].map((block) => (
                          <div
                            key={block.title}
                            className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-100/75/60 dark:bg-slate-900/40 space-y-2"
                          >
                            <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                              {block.title}
                            </h4>
                            <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                              {(block.items || []).map((it, i) => (
                                <li key={i}>{it}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end pt-2">
                    <button
                      onClick={() => {
                        setStep(3);
                        if (!activeEssay.research_plan) handleRunStep3();
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
                    >
                      Proceed to Step 3: Research Plan
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 3: RESEARCH & RESEARCH PLAN */}
              {step === 3 && (
                <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
                        Step 3: Research & Research Plan
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Structured research strategy paired with verified real-world clickable academic & institutional links
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {activeEssay.research_plan && (
                        <button
                          onClick={() =>
                            handleSaveToNotes(
                              `Research Plan: ${activeEssay.question_text.slice(0, 60)}…`,
                              `${activeEssay.research_plan?.overview}\n\nVerified Sources:\n${activeEssay.research_plan?.verifiedSources
                                .map((s) => `- [${s.title}](${s.url})`)
                                .join('\n')}`,
                              'Research Note'
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100/75 dark:hover:bg-slate-800"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          Save Research to Notes
                        </button>
                      )}
                      <button
                        onClick={handleRunStep3}
                        disabled={busyAction === 'research'}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        {busyAction === 'research' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {activeEssay.research_plan ? 'Refresh Research Plan' : 'Generate Research Plan'}
                      </button>
                    </div>
                  </div>

                  {!activeEssay.research_plan ? (
                    <div className="py-10 text-center text-sm text-slate-500">
                      Click “Generate Research Plan” to break down research areas and retrieve verified external sources.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                      <div className="lg:col-span-2">
                        <MarkdownView content={activeEssay.research_plan.overview} />
                      </div>
                      <div className="space-y-3">
                        <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          Verified Clickable Sources
                        </h4>
                        {activeEssay.research_plan.verifiedSources.length === 0 ? (
                          <p className="text-xs text-slate-500">No external grounding links returned for this query.</p>
                        ) : (
                          <div className="space-y-2">
                            {activeEssay.research_plan.verifiedSources.map((src, i) => {
                              const href = safeHref(src.url);
                              if (!href) return null;
                              return (
                                <a
                                  key={i}
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="block p-3 rounded-lg border border-slate-200/80 dark:border-slate-800 hover:border-teal-600/50 transition-colors"
                                >
                                  <div className="text-xs font-medium text-teal-700 dark:text-teal-400 flex items-center justify-between gap-2">
                                    <span className="truncate">{src.title}</span>
                                    <ExternalLink className="w-3 h-3 shrink-0" />
                                  </div>
                                  {src.domain && (
                                    <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">
                                      {src.domain}
                                    </div>
                                  )}
                                </a>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end pt-2">
                    <button
                      onClick={() => {
                        setStep(4);
                        if (!activeEssay.outline) handleRunStep4();
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
                    >
                      Proceed to Step 4: Essay Outline
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 4: ESSAY OUTLINE */}
              {step === 4 && (
                <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-5">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
                        Step 4: Structured Essay Outline
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Brainstorming skeleton to guide your own independent writing (full essay is never auto-written)
                      </p>
                    </div>
                    <button
                      onClick={handleRunStep4}
                      disabled={busyAction === 'outline'}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {busyAction === 'outline' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {activeEssay.outline ? 'Regenerate Outline' : 'Generate Essay Outline'}
                    </button>
                  </div>

                  {!activeEssay.outline ? (
                    <div className="py-10 text-center text-sm text-slate-500">
                      Click “Generate Essay Outline” to structure your introduction, arguments, counterarguments, evaluation, and conclusion.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="p-4 rounded-xl bg-slate-100/75 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                        <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Thesis & Evaluative Direction
                        </div>
                        <p className="text-sm text-slate-800 dark:text-slate-100">
                          {activeEssay.outline.thesisDirection}
                        </p>
                      </div>

                      <div className="space-y-3">
                        {activeEssay.outline.sections.map((sec, idx) => (
                          <div
                            key={idx}
                            className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2"
                          >
                            <div className="flex items-baseline justify-between gap-2">
                              <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                                {sec.sectionTitle}
                              </h4>
                              <span className="text-xs text-slate-500 dark:text-slate-400">{sec.purpose}</span>
                            </div>
                            <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                              {sec.brainstormingPoints.map((pt, j) => (
                                <li key={j}>{pt}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end pt-2">
                    <button
                      onClick={() => setStep(5)}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
                    >
                      Proceed to Step 5: Write Essay
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 5: MY ESSAY WRITING SPACE */}
              {step === 5 && (
                <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200/65 dark:border-slate-800">
                    <div>
                      <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
                        Step 5: My Essay Writing Space
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Tag paragraphs by AO element to inspect your essay’s analytical and evaluative balance
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums mr-1">
                        {balanceStats.total} words ·{' '}
                        {saveState === 'saving'
                          ? 'Saving…'
                          : saveState === 'unsaved'
                          ? 'Editing…'
                          : 'Autosaved'}
                      </span>
                      <button
                        onClick={() => persistDraft(draftBlocks, true)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100/75 dark:hover:bg-slate-800"
                      >
                        Save Snapshot
                      </button>
                      <button
                        onClick={() => setShowHistoryDrawer((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100/75 dark:hover:bg-slate-800"
                      >
                        <History className="w-3.5 h-3.5" />
                        Drafts ({activeEssay.draft_history?.length || 0})
                      </button>
                    </div>
                  </div>

                  {/* Question reminder */}
                  <div className="px-4 py-2.5 rounded-lg bg-slate-100/75 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                    <span className="font-semibold">Prompt ({activeEssay.marks}m): </span>
                    {activeEssay.question_text}
                  </div>

                  {/* Colour-Coded Balance Bar */}
                  <div className="space-y-2 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-100/75/40 dark:bg-slate-900/30">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-100">
                        Essay Element Balance
                      </span>
                      <div className="flex flex-wrap items-center gap-3">
                        {(Object.keys(TAG_META) as EssayElementTag[]).map((tagKey) => {
                          const wc = balanceStats.counts[tagKey] || 0;
                          const pct = balanceStats.total > 0 ? Math.round((wc / balanceStats.total) * 100) : 0;
                          return (
                            <span key={tagKey} className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                              <span className={`w-2 h-2 rounded-xs ${TAG_META[tagKey].barColor}`} />
                              <span>{TAG_META[tagKey].label}:</span>
                              <span className="font-mono tabular-nums font-medium">{pct}%</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden flex">
                      {(Object.keys(TAG_META) as EssayElementTag[]).map((tagKey) => {
                        const wc = balanceStats.counts[tagKey] || 0;
                        const pct = balanceStats.total > 0 ? (wc / balanceStats.total) * 100 : 0;
                        if (pct <= 0) return null;
                        return (
                          <div
                            key={tagKey}
                            className={`h-full ${TAG_META[tagKey].barColor} transition-all`}
                            style={{ width: `${pct}%` }}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Previous Drafts Drawer */}
                  {showHistoryDrawer && (
                    <div className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-100/75 dark:bg-slate-900/60 space-y-2">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        Previous Draft Snapshots
                      </div>
                      {!activeEssay.draft_history || activeEssay.draft_history.length === 0 ? (
                        <p className="text-xs text-slate-500">No snapshots saved yet. Click “Save Snapshot” to record a version.</p>
                      ) : (
                        <div className="divide-y divide-slate-200/80 dark:divide-slate-800 max-h-48 overflow-y-auto">
                          {activeEssay.draft_history.map((snap) => (
                            <div key={snap.id} className="py-2 flex items-center justify-between gap-3">
                              <div className="text-xs">
                                <span className="font-medium text-slate-800 dark:text-slate-100">{snap.label}</span>
                                <span className="text-slate-500 ml-2 font-mono tabular-nums">
                                  {snap.wordCount} words · {formatDateShort(snap.savedAt)}
                                </span>
                              </div>
                              <button
                                onClick={() => {
                                  handleBlocksChange(snap.blocks);
                                  setShowHistoryDrawer(false);
                                }}
                                className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800"
                              >
                                Restore Version
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Paragraph Blocks */}
                  <div className="space-y-4">
                    {draftBlocks.map((block, index) => {
                      const meta = TAG_META[block.tag] || TAG_META.neutral;
                      return (
                        <div key={block.id} className={`p-4 rounded-xl border transition-colors ${meta.blockBg} space-y-2.5`}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              <span className="font-mono text-xs text-slate-500 shrink-0">P{index + 1}</span>
                              <input
                                type="text"
                                value={block.heading || ''}
                                onChange={(e) => {
                                  const next = [...draftBlocks];
                                  next[index] = { ...block, heading: e.target.value };
                                  handleBlocksChange(next);
                                }}
                                placeholder="Section / argument label (optional)"
                                className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none min-w-0 flex-1"
                              />
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <select
                                value={block.tag}
                                onChange={(e) => {
                                  const next = [...draftBlocks];
                                  next[index] = { ...block, tag: e.target.value as EssayElementTag };
                                  handleBlocksChange(next);
                                }}
                                className={`px-2 py-1 text-[11px] font-medium rounded-md border-0 cursor-pointer ${meta.badgeClass}`}
                              >
                                {(Object.keys(TAG_META) as EssayElementTag[]).map((tk) => (
                                  <option key={tk} value={tk}>
                                    {TAG_META[tk].label}
                                  </option>
                                ))}
                              </select>
                              <button
                                onClick={() => {
                                  if (index === 0) return;
                                  const next = [...draftBlocks];
                                  [next[index - 1], next[index]] = [next[index], next[index - 1]];
                                  handleBlocksChange(next);
                                }}
                                disabled={index === 0}
                                className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                                title="Move paragraph up"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  if (index === draftBlocks.length - 1) return;
                                  const next = [...draftBlocks];
                                  [next[index + 1], next[index]] = [next[index], next[index + 1]];
                                  handleBlocksChange(next);
                                }}
                                disabled={index === draftBlocks.length - 1}
                                className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                                title="Move paragraph down"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              {draftBlocks.length > 1 && (
                                <button
                                  onClick={() => handleBlocksChange(draftBlocks.filter((_, i) => i !== index))}
                                  className="p-1 text-slate-400 hover:text-red-600"
                                  title="Delete paragraph"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <textarea
                            rows={4}
                            value={block.content}
                            onFocus={() => setActiveParagraphIdx(index)}
                            onChange={(e) => {
                              const next = [...draftBlocks];
                              next[index] = { ...block, content: e.target.value };
                              handleBlocksChange(next);
                            }}
                            placeholder="Write your paragraph here in formal British academic English…"
                            className="w-full bg-white/80 dark:bg-slate-950/50 rounded-lg p-3 text-[15px] leading-relaxed text-slate-800 dark:text-slate-100 border border-slate-200/80/80 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600/25 resize-y"
                          />
                          <div className="text-right font-mono text-[11px] text-slate-500 tabular-nums">
                            {countWords(block.content)} words
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Vocabulary Coach from Uploaded Books */}
                  <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-100/75/60 dark:bg-slate-900/40 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                          <BookOpen className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                          Vocabulary Coach (From Your Uploaded Books)
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Gemini matches precision words from your uploaded vocabulary PDFs to your question and current paragraphs (active paragraph: P{Math.min(activeParagraphIdx + 1, Math.max(draftBlocks.length, 1))}).
                        </p>
                      </div>
                      <button
                        onClick={handleRecommendVocab}
                        disabled={loadingVocabRecs}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-teal-700/30 dark:border-teal-500/30 bg-[#F9FBFD] dark:bg-[#131B24] text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 disabled:opacity-50"
                      >
                        {loadingVocabRecs ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {vocabRecs.length > 0 ? 'Refresh Word Suggestions' : 'Recommend Words for My Draft'}
                      </button>
                    </div>

                    {vocabRecError && (
                      <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-300">
                        {vocabRecError}
                      </div>
                    )}

                    {vocabRecs.length === 0 && !vocabRecError && !loadingVocabRecs && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Click “Recommend Words for My Draft” while writing to pull exact vocabulary words from your uploaded books with suggested usage for your paragraphs.
                      </p>
                    )}

                    {vocabRecs.length > 0 && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {vocabRecs.map((rec, i) => (
                          <div
                            key={`${rec.word}-${i}`}
                            className="p-4 rounded-xl bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-base font-semibold font-display text-slate-800 dark:text-slate-100">
                                  {rec.word}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {rec.bookTitle} · {rec.targetParagraph}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleCopyVocabWord(rec.word)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100/75 dark:hover:bg-slate-800"
                                  title="Copy word"
                                >
                                  {copiedWord === rec.word ? (
                                    <Check className="w-3 h-3 text-teal-600" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  {copiedWord === rec.word ? 'Copied' : 'Copy'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleInsertVocabIntoParagraph(rec.word)}
                                  disabled={draftBlocks.length === 0}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-40"
                                  title={`Insert into Paragraph P${Math.min(activeParagraphIdx + 1, Math.max(draftBlocks.length, 1))}`}
                                >
                                  <Plus className="w-3 h-3" />
                                  P{Math.min(activeParagraphIdx + 1, Math.max(draftBlocks.length, 1))}
                                </button>
                              </div>
                            </div>
                            <p className="text-xs text-slate-700 dark:text-slate-300">
                              <span className="font-medium text-slate-800 dark:text-slate-100">Meaning: </span>
                              {rec.meaning}
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-400">
                              <span className="font-medium text-slate-800 dark:text-slate-100">Why it fits: </span>
                              {rec.whyItFits}
                            </p>
                            <div className="p-2.5 rounded-lg bg-slate-100/75 dark:bg-slate-900/60 border border-slate-200/80/70 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 italic">
                              “{rec.suggestedUsage}”
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <button
                      onClick={() =>
                        handleBlocksChange([
                          ...draftBlocks,
                          { id: crypto.randomUUID(), tag: 'analysis', heading: '', content: '' },
                        ])
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100/75 dark:hover:bg-slate-800"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Paragraph
                    </button>

                    <button
                      onClick={handleRunStep6Review}
                      disabled={busyAction === 'review'}
                      className="inline-flex items-center gap-2 px-5 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {busyAction === 'review' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      Request AI Examiner Review
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 6: AI ESSAY REVIEW */}
              {step === 6 && (
                <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
                        Step 6: AI Examiner Review
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Diagnostic comparison against your official Mark Scheme & Examiner Report (without rewriting your essay)
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {activeEssay.review && (
                        <button
                          onClick={() =>
                            handleSaveToNotes(
                              `Essay Feedback: ${activeEssay.question_text.slice(0, 50)}…`,
                              `${activeEssay.review?.overallAssessment}\n\nMissing Arguments:\n${activeEssay.review?.missingArguments.join('\n- ')}\n\nImprovement Suggestions:\n${activeEssay.review?.improvementSuggestions.join('\n- ')}`,
                              'Essay Feedback'
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200/80 dark:border-slate-700"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          Save Feedback to Notes
                        </button>
                      )}
                      <button
                        onClick={handleRunStep6Review}
                        disabled={busyAction === 'review'}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        {busyAction === 'review' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {activeEssay.review ? 'Re-evaluate Draft' : 'Run AI Review'}
                      </button>
                    </div>
                  </div>

                  {!activeEssay.review ? (
                    <div className="py-10 text-center text-sm text-slate-500">
                      Draft your essay in Step 5 and click “Run AI Review” for examiner-grade feedback.
                    </div>
                  ) : (
                    <div className="space-y-5">
                      <div className="p-4 rounded-xl bg-slate-100/75 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-2">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          Overall Assessment
                        </div>
                        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                          {activeEssay.review.overallAssessment}
                        </p>
                        <div className="pt-2 text-xs text-slate-600 dark:text-slate-400">
                          <span className="font-semibold">Introduction & Conclusion: </span>
                          {activeEssay.review.introConclusionFeedback}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {[
                          { title: 'Strengths', items: activeEssay.review.strengths },
                          { title: 'Missing Arguments', items: activeEssay.review.missingArguments },
                          { title: 'Weak Explanations', items: activeEssay.review.weakExplanations },
                          { title: 'Insufficient Analysis', items: activeEssay.review.insufficientAnalysis },
                          { title: 'Missing Evaluation', items: activeEssay.review.missingEvaluation },
                          { title: 'Unsupported Claims', items: activeEssay.review.unsupportedClaims },
                          { title: 'Irrelevant Material', items: activeEssay.review.irrelevantMaterial },
                          { title: 'Specific Improvement Suggestions', items: activeEssay.review.improvementSuggestions },
                        ].map((card) => (
                          <div
                            key={card.title}
                            className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2"
                          >
                            <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                              {card.title}
                            </h4>
                            {!card.items || card.items.length === 0 ? (
                              <p className="text-xs text-slate-400">None flagged.</p>
                            ) : (
                              <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                {card.items.map((it, idx) => (
                                  <li key={idx}>{it}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Request Additional Arguments for Gaps */}
                      <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                              Targeted Gap-Filling Explanations
                            </h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Request conceptual explanations for missing arguments or evaluation angles so you can strengthen your own draft.
                            </p>
                          </div>
                          <button
                            onClick={handleFillGaps}
                            disabled={busyAction === 'fill_gaps'}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100/75 dark:hover:bg-slate-800"
                          >
                            {busyAction === 'fill_gaps' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" />
                            )}
                            Request Additional Arguments for Gaps
                          </button>
                        </div>

                        {activeEssay.review.gapFillSuggestions && activeEssay.review.gapFillSuggestions.length > 0 && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {activeEssay.review.gapFillSuggestions.map((g, idx) => (
                              <div
                                key={idx}
                                className="p-4 rounded-xl bg-teal-50/40 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-900 space-y-2"
                              >
                                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                  {g.gapTitle}
                                </div>
                                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                                  {g.argumentExplanation}
                                </p>
                                <p className="text-[11px] text-teal-800 dark:text-teal-300">
                                  <span className="font-semibold">How to integrate: </span>
                                  {g.howToIntegrate}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200/80 dark:border-slate-800">
                        <button
                          onClick={() => setStep(5)}
                          className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200/80 dark:border-slate-700"
                        >
                          Return to Editor & Revise Draft
                        </button>
                        <button
                          onClick={handleCompleteEssay}
                          disabled={busyAction === 'complete'}
                          className="inline-flex items-center gap-2 px-5 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 disabled:opacity-50"
                        >
                          {busyAction === 'complete' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          Mark Essay Completed & Find Related Questions
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 7: RELATED EXAMINATION QUESTIONS & ADDITIONAL KNOWLEDGE */}
              {step === 7 && (
                <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
                        Step 7: Related Examination Questions & Additional Knowledge
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Recurring past-paper themes from your uploaded library and deeper comparative knowledge building
                      </p>
                    </div>
                    <button
                      onClick={handleCompleteEssay}
                      disabled={busyAction === 'complete'}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {busyAction === 'complete' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {activeEssay.related_questions ? 'Refresh Related Analysis' : 'Mark Completed & Search Library'}
                    </button>
                  </div>

                  {!activeEssay.related_questions ? (
                    <div className="py-10 text-center text-sm text-slate-500">
                      Click “Mark Completed & Search Library” to scan all your uploaded past papers for recurring questions and build comparative concept notes.
                    </div>
                  ) : (
                    <div className="space-y-8">
                      {/* Category A: Similar Examination Questions */}
                      <div className="space-y-3">
                        <h3 className="text-base font-semibold font-display text-slate-800 dark:text-slate-100">
                          Category A: Similar Examination Questions in Your Library
                        </h3>
                        {activeEssay.related_questions.similarQuestions.length === 0 ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800">
                            No matching questions were found in other uploaded Question Papers yet. Upload additional past-year question papers under Past Year Papers to expand cross-year discovery.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {activeEssay.related_questions.similarQuestions.map((sq, idx) => (
                              <div
                                key={idx}
                                className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2"
                              >
                                <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                                    {sq.year}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>{sq.session}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{sq.paperVariant}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{sq.syllabusTopic}</span>
                                </div>
                                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                                  “{sq.originalQuestion}”
                                </p>
                                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                  {sq.relationshipExplanation}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Category B: Additional Knowledge */}
                      <div className="space-y-4">
                        <h3 className="text-base font-semibold font-display text-slate-800 dark:text-slate-100">
                          Category B: Additional Knowledge & Comparative Overview
                        </h3>
                        {activeEssay.related_questions.additionalKnowledge.map((ak, idx) => {
                          const formattedForNote = `## ${ak.conceptTitle}\n\n**Definition:** ${ak.definition}\n\n**Background:** ${ak.background}\n\n**Important Facts:**\n${ak.importantFacts.map((f) => `- ${f}`).join('\n')}\n\n**Main Arguments:**\n${ak.mainArguments.map((a) => `- ${a}`).join('\n')}\n\n**Relevant Examples:**\n${ak.relevantExamples.map((e) => `- ${e}`).join('\n')}\n\n**Similarities & Differences:** ${ak.similaritiesAndDifferences}\n\n**Exam Insights:** ${ak.examRelevantInsights}`;

                          return (
                            <div
                              key={idx}
                              className="p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-100/75/50 dark:bg-slate-900/40 space-y-4"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <h4 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100">
                                  {ak.conceptTitle}
                                </h4>
                                <button
                                  onClick={() => handleSaveToNotes(ak.conceptTitle, formattedForNote, 'Additional Knowledge')}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
                                >
                                  <BookmarkPlus className="w-3.5 h-3.5" />
                                  Save to Personal Notes
                                </button>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs leading-relaxed">
                                <div className="space-y-1">
                                  <div className="font-semibold text-slate-800 dark:text-slate-200">Definition</div>
                                  <p className="text-slate-600 dark:text-slate-300">{ak.definition}</p>
                                </div>
                                <div className="space-y-1">
                                  <div className="font-semibold text-slate-800 dark:text-slate-200">Background</div>
                                  <p className="text-slate-600 dark:text-slate-300">{ak.background}</p>
                                </div>
                                <div className="space-y-1">
                                  <div className="font-semibold text-slate-800 dark:text-slate-200">Important Facts</div>
                                  <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                                    {ak.importantFacts.map((f, j) => (
                                      <li key={j}>{f}</li>
                                    ))}
                                  </ul>
                                </div>
                                <div className="space-y-1">
                                  <div className="font-semibold text-slate-800 dark:text-slate-200">Main Arguments</div>
                                  <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                                    {ak.mainArguments.map((a, j) => (
                                      <li key={j}>{a}</li>
                                    ))}
                                  </ul>
                                </div>
                                <div className="space-y-1">
                                  <div className="font-semibold text-slate-800 dark:text-slate-200">Relevant Examples</div>
                                  <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                                    {ak.relevantExamples.map((ex, j) => (
                                      <li key={j}>{ex}</li>
                                    ))}
                                  </ul>
                                </div>
                                <div className="space-y-2">
                                  <div>
                                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                                      Similarities & Differences
                                    </div>
                                    <p className="text-slate-600 dark:text-slate-300">{ak.similaritiesAndDifferences}</p>
                                  </div>
                                  <div>
                                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                                      Examination-Relevant Insights
                                    </div>
                                    <p className="text-slate-600 dark:text-slate-300">{ak.examRelevantInsights}</p>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
