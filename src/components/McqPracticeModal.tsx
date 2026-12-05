import React, { useCallback, useEffect, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  Loader2,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import { PaperMcqSession, StudyDocument } from '../types';
import { apiFetch } from '../utils/api';

interface McqPracticeModalProps {
  paperDoc: StudyDocument | null;
  subjectName: string;
  subjectCode: string;
  onClose: () => void;
  onDataChanged: () => void;
}

const OPTION_KEYS: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];

export const McqPracticeModal: React.FC<McqPracticeModalProps> = ({
  paperDoc,
  subjectName,
  subjectCode,
  onClose,
  onDataChanged,
}) => {
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [session, setSession] = useState<PaperMcqSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, 'A' | 'B' | 'C' | 'D'>>({});
  const [attemptedNumbers, setAttemptedNumbers] = useState<number[]>([]);
  const [savingNotes, setSavingNotes] = useState(false);
  const [savedNotesMsg, setSavedNotesMsg] = useState('');

  const mcqKey = (q: PaperMcqSession['questions'][number]) => `${q.paperRef || ''}:${q.questionNumber}`;

  const loadMcqs = useCallback(
    async (docId: string, count: number, exclude: number[] = []) => {
      setLoading(true);
      setError('');
      setSavedNotesMsg('');
      try {
        const res = await apiFetch<PaperMcqSession>('/api/mcq/generate', {
          method: 'POST',
          body: JSON.stringify({
            qpDocId: docId,
            count,
            excludeNumbers: exclude,
          }),
        });
        setSession(res);
        setCurrentIndex(0);
        setAnswers({});
        setAttemptedNumbers((prev) => {
          const next = new Set(prev);
          res.questions.forEach((q) => next.add(q.questionNumber));
          return Array.from(next);
        });
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!paperDoc) {
      setSession(null);
      setAnswers({});
      setAttemptedNumbers([]);
      return;
    }
    loadMcqs(paperDoc.id, questionCount, []);
  }, [paperDoc, questionCount, loadMcqs]);

  if (!paperDoc) return null;

  const questions = session?.questions || [];
  const currentQ = questions[currentIndex];
  const answeredCount = questions.filter((q) => Boolean(answers[mcqKey(q)])).length;
  const correctCount = questions.filter(
    (q) => answers[mcqKey(q)] && answers[mcqKey(q)] === q.correctOption
  ).length;
  const wrongQuestions = questions.filter(
    (q) => answers[mcqKey(q)] && answers[mcqKey(q)] !== q.correctOption
  );

  const handleSelectOption = (option: 'A' | 'B' | 'C' | 'D') => {
    if (!currentQ) return;
    const key = mcqKey(currentQ);
    if (answers[key]) return;
    setAnswers((prev) => ({ ...prev, [key]: option }));
  };

  const handleSaveMistakesToNotes = async () => {
    if (!session || wrongQuestions.length === 0) return;
    setSavingNotes(true);
    setSavedNotesMsg('');
    try {
      const content = wrongQuestions
        .map(
          (q) =>
            `### Q${q.questionNumber} · ${q.topic}\n${q.questionText}\n- **Your Pick:** ${answers[mcqKey(q)]} | **Correct Answer:** ${q.correctOption}\n- **Explanation:** ${q.explanation}`
        )
        .join('\n\n');

      await apiFetch('/api/notes', {
        method: 'POST',
        body: JSON.stringify({
          subject_id: session.subjectId,
          topic: 'Paper 1 MCQ Review',
          category: 'MCQ Revision',
          title: `MCQ Mistakes: ${session.paperTitle}`,
          content,
          source_ref: session.paperTitle,
        }),
      });
      setSavedNotesMsg(`Saved ${wrongQuestions.length} missed question${wrongQuestions.length > 1 ? 's' : ''} to Stored AI Notes.`);
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingNotes(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs">
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-600/12 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <ListChecks className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {subjectName} ({subjectCode}) · Paper 1 MCQ Practice
                {session?.hasMarkScheme ? ' · Mark Scheme Paired' : ''}
              </div>
              <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100 truncate">
                {paperDoc.title}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <select
              value={questionCount}
              disabled={loading}
              onChange={(e) => setQuestionCount(Number(e.target.value))}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            >
              <option value={5}>5 MCQs</option>
              <option value={10}>10 MCQs</option>
              <option value={15}>15 MCQs</option>
            </select>

            <button
              onClick={() => loadMcqs(paperDoc.id, questionCount, attemptedNumbers)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-teal-500/40 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              New Set
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800"
              aria-label="Close MCQ practice"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
              <span>{error}</span>
              <button
                onClick={() => loadMcqs(paperDoc.id, questionCount, session ? attemptedNumbers : [])}
                disabled={loading}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-red-600 text-white hover:bg-red-500 font-medium transition-colors disabled:opacity-50"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-sm text-slate-500 dark:text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-teal-600 dark:text-teal-400" />
              <span>Extracting Paper 1 MCQs and matching mark scheme keys…</span>
            </div>
          ) : questions.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
              No MCQs could be extracted from this PDF. Check that the PDF has readable Paper 1 questions and try again.
            </div>
          ) : (
            <>
              {/* Score + Question Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  {questions.map((q, idx) => {
                    const chosen = answers[mcqKey(q)];
                    const isRight = chosen && chosen === q.correctOption;
                    const isWrong = chosen && chosen !== q.correctOption;
                    const active = idx === currentIndex;
                    return (
                      <button
                        key={`${mcqKey(q)}-${idx}`}
                        onClick={() => setCurrentIndex(idx)}
                        className={`px-2.5 py-1 text-xs font-mono rounded-lg border transition-colors ${
                          active
                            ? 'border-teal-600 bg-teal-600 text-white dark:border-teal-400 dark:bg-teal-500 dark:text-slate-950'
                            : isRight
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : isWrong
                            ? 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Q{q.questionNumber}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-3 text-xs font-mono">
                  <span className="text-slate-500 dark:text-slate-400">
                    Answered: {answeredCount}/{questions.length}
                  </span>
                  <span className="font-semibold text-teal-700 dark:text-teal-300">
                    Score: {correctCount}/{answeredCount || 0}
                  </span>
                </div>
              </div>

              {/* Active Question Card */}
              {currentQ && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-teal-700 dark:text-teal-300">
                      Question {currentQ.questionNumber}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 text-right">{currentQ.topic}</span>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-100/75 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">
                    {currentQ.questionText}
                  </div>

                  <div className="space-y-2.5">
                    {OPTION_KEYS.map((key) => {
                      const text =
                        key === 'A'
                          ? currentQ.optionA
                          : key === 'B'
                          ? currentQ.optionB
                          : key === 'C'
                          ? currentQ.optionC
                          : currentQ.optionD;
                      const qKey = mcqKey(currentQ);
                      const picked = answers[qKey];
                      const isLocked = Boolean(picked);
                      const isCorrectOption = key === currentQ.correctOption;
                      const isPicked = picked === key;

                      let styleClass =
                        'border-slate-200/90 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 hover:border-teal-500/50 text-slate-800 dark:text-slate-100';
                      if (isLocked) {
                        if (isCorrectOption) {
                          styleClass =
                            'border-emerald-500/60 bg-emerald-500/12 text-emerald-900 dark:text-emerald-200';
                        } else if (isPicked) {
                          styleClass =
                            'border-rose-500/60 bg-rose-500/12 text-rose-900 dark:text-rose-200';
                        } else {
                          styleClass =
                            'border-slate-200/60 dark:border-slate-800/60 bg-slate-100/40 dark:bg-slate-900/30 text-slate-500 dark:text-slate-400 opacity-75';
                        }
                      }

                      return (
                        <button
                          key={key}
                          onClick={() => handleSelectOption(key)}
                          disabled={isLocked}
                          className={`w-full flex items-start gap-3 p-3.5 rounded-xl border text-left transition-all ${styleClass}`}
                        >
                          <span className="w-6 h-6 rounded-md border border-current/25 flex items-center justify-center text-xs font-mono font-semibold shrink-0 mt-0.5">
                            {key}
                          </span>
                          <span className="text-sm leading-relaxed flex-1">{text}</span>
                          {isLocked && isCorrectOption && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-1" />
                          )}
                          {isLocked && isPicked && !isCorrectOption && (
                            <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-1" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {answers[mcqKey(currentQ)] && (
                    <div className="p-4 rounded-xl bg-teal-50/70 dark:bg-teal-950/25 border border-teal-200/80 dark:border-teal-900/60 space-y-1.5">
                      <div className="text-xs font-semibold text-teal-800 dark:text-teal-300">
                        {answers[mcqKey(currentQ)] === currentQ.correctOption
                          ? `Correct (${currentQ.correctOption})`
                          : `Correct Answer: ${currentQ.correctOption} (You selected ${answers[mcqKey(currentQ)]})`}
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        {currentQ.explanation}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Footer Controls */}
              <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                    disabled={currentIndex === 0}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Previous
                  </button>
                  <button
                    onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                    disabled={currentIndex >= questions.length - 1}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 disabled:opacity-40"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {wrongQuestions.length > 0 && (
                  <button
                    onClick={handleSaveMistakesToNotes}
                    disabled={savingNotes}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-teal-500/30 bg-teal-600/10 text-teal-800 dark:text-teal-300 hover:bg-teal-600/15 disabled:opacity-50"
                  >
                    {savingNotes ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                    Save {wrongQuestions.length} Mistake{wrongQuestions.length > 1 ? 's' : ''} to Notes
                  </button>
                )}
              </div>

              {savedNotesMsg && (
                <div className="px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
                  {savedNotesMsg}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
