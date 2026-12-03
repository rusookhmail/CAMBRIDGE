import React, { useCallback, useEffect, useState } from 'react';
import {
  BookmarkPlus,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { VocabBook, VocabLesson, VocabWord } from '../types';
import { apiFetch, formatBytes } from '../utils/api';
import { MarkdownView } from '../components/MarkdownView';

const SENTENCE_FRAMES = [
  {
    purpose: 'Introducing Analytical Mechanisms (AO2)',
    frames: [
      'Consequently, a contraction in [X] precipitates a downward multiplier effect on [Y], thereby…',
      'This mechanism operates through [channel]; however, its magnitude is contingent upon…',
      'Rather than acting in isolation, [factor A] interacts with [factor B] to generate…',
    ],
  },
  {
    purpose: 'Signalling Sustained Evaluation (AO3)',
    frames: [
      'While this argument holds true under conditions of [X], it becomes less persuasive when [Y] is taken into account.',
      'In the short run, [policy] may yield immediate stabilisation; nevertheless, in the long run…',
      'The decisive criterion in weighing these competing interpretations is whether…',
    ],
  },
  {
    purpose: 'Critical Reasoning & Refutation (9694 / General)',
    frames: [
      'The author’s conclusion relies on the unstated assumption that…, which is vulnerable to the objection that…',
      'Even if one concedes the premise that [X], it does not logically follow that [Y], because…',
      'This analogy weakens upon closer scrutiny because [A] and [B] differ materially in…',
    ],
  },
];

export const EnglishWritingView: React.FC = () => {
  const [tab, setTab] = useState<'vocab_tutor' | 'word_deck' | 'structures' | 'grammar' | 'refiner'>('vocab_tutor');

  // Vocabulary Books & Words State
  const [books, setBooks] = useState<VocabBook[]>([]);
  const [words, setWords] = useState<VocabWord[]>([]);
  const [selectedBookFilter, setSelectedBookFilter] = useState('');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('');
  const [searchWord, setSearchWord] = useState('');
  const [uploadingBook, setUploadingBook] = useState(false);
  const [extractingBookId, setExtractingBookId] = useState<string | null>(null);

  // Interactive AI Lesson State
  const [lesson, setLesson] = useState<VocabLesson | null>(null);
  const [lessonWords, setLessonWords] = useState<{ id: string; word: string; meaning: string; book_title?: string }[]>([]);
  const [lessonFocus, setLessonFocus] = useState('');
  const [teachingLoading, setTeachingLoading] = useState(false);

  // Sentence practice per word
  const [practiceInputs, setPracticeInputs] = useState<Record<string, string>>({});
  const [practiceFeedback, setPracticeFeedback] = useState<Record<string, string>>({});
  const [checkingWord, setCheckingWord] = useState<string | null>(null);

  // Gemini Academic Refiner state
  const [draftSentence, setDraftSentence] = useState('');
  const [mode, setMode] = useState<'formal_english' | 'academic_vocabulary' | 'evaluative_phrasing' | 'grammar_check'>(
    'evaluative_phrasing'
  );
  const [subjectCtx, setSubjectCtx] = useState('Cambridge AS Level Economics / Humanities');
  const [refining, setRefining] = useState(false);
  const [refinedOutput, setRefinedOutput] = useState('');

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadVocabLibrary = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (selectedBookFilter) params.set('bookId', selectedBookFilter);
      if (selectedStatusFilter) params.set('status', selectedStatusFilter);
      if (searchWord.trim()) params.set('q', searchWord.trim());
      const [bookList, wordList] = await Promise.all([
        apiFetch<VocabBook[]>('/api/vocab/books'),
        apiFetch<VocabWord[]>(`/api/vocab/words${params.toString() ? `?${params.toString()}` : ''}`),
      ]);
      setBooks(bookList);
      setWords(wordList);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [selectedBookFilter, selectedStatusFilter, searchWord]);

  useEffect(() => {
    loadVocabLibrary();
  }, [loadVocabLibrary]);

  const handleUploadBooks = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingBook(true);
    setError('');
    try {
      const formData = new FormData();
      Array.from(files).forEach((f) => formData.append('files', f));
      const uploaded = await apiFetch<VocabBook[]>('/api/vocab/books/upload', {
        method: 'POST',
        body: formData,
      });
      await loadVocabLibrary();
      setNotice(`Uploaded ${uploaded.length} vocabulary book(s). Click "Extract Words with AI" to begin learning from them.`);
      setTimeout(() => setNotice(''), 4500);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadingBook(false);
    }
  };

  const handleExtractWords = async (bookId: string) => {
    setExtractingBookId(bookId);
    setError('');
    try {
      const res = await apiFetch<{ addedCount: number; startPage: number; endPage: number }>(
        `/api/vocab/books/${bookId}/extract`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      await loadVocabLibrary();
      setNotice(`Extracted ${res.addedCount} vocabulary words from pages ${res.startPage}–${res.endPage}.`);
      setTimeout(() => setNotice(''), 4000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setExtractingBookId(null);
    }
  };

  const handleDeleteBook = async (bookId: string) => {
    await apiFetch(`/api/vocab/books/${bookId}`, { method: 'DELETE' });
    if (selectedBookFilter === bookId) setSelectedBookFilter('');
    await loadVocabLibrary();
  };

  const handleStartLesson = async (specificWordIds?: string[]) => {
    setTeachingLoading(true);
    setError('');
    try {
      const res = await apiFetch<{
        lesson: VocabLesson;
        words: { id: string; word: string; meaning: string; book_title?: string }[];
      }>('/api/vocab/teach', {
        method: 'POST',
        body: JSON.stringify({
          bookId: selectedBookFilter || undefined,
          focusPrompt: lessonFocus.trim() || undefined,
          wordIds: specificWordIds,
        }),
      });
      setLesson(res.lesson);
      setLessonWords(res.words);
      setTab('vocab_tutor');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setTeachingLoading(false);
    }
  };

  const handleCheckPracticeSentence = async (wordStr: string, meaningStr: string, wordId?: string) => {
    const sentence = (practiceInputs[wordStr] || '').trim();
    if (!sentence) return;
    setCheckingWord(wordStr);
    setError('');
    try {
      const res = await apiFetch<{ feedback: string }>('/api/vocab/practice', {
        method: 'POST',
        body: JSON.stringify({
          wordId,
          word: wordStr,
          meaning: meaningStr,
          studentSentence: sentence,
        }),
      });
      setPracticeFeedback((prev) => ({ ...prev, [wordStr]: res.feedback }));
      await loadVocabLibrary();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCheckingWord(null);
    }
  };

  const handleUpdateMastery = async (wordId: string, mastery_status: VocabWord['mastery_status']) => {
    await apiFetch(`/api/vocab/words/${wordId}`, {
      method: 'PATCH',
      body: JSON.stringify({ mastery_status }),
    });
    setWords((prev) => prev.map((w) => (w.id === wordId ? { ...w, mastery_status } : w)));
  };

  const handleDeleteWord = async (wordId: string) => {
    await apiFetch(`/api/vocab/words/${wordId}`, { method: 'DELETE' });
    setWords((prev) => prev.filter((w) => w.id !== wordId));
  };

  const handleSaveLessonToNotes = async () => {
    if (!lesson) return;
    const content = `# ${lesson.lessonTitle}\n\n${lesson.narrativeIntroduction}\n\n${lesson.featuredWords
      .map(
        (fw) =>
          `## ${fw.word}\n- **Why it is memorable:** ${fw.whyItIsInteresting}\n- **Nuance & Register:** ${fw.nuanceAndContrast}`
      )
      .join('\n\n')}\n\n## Words in Action\n${lesson.miniStoryUsingAllWords}`;

    await apiFetch('/api/notes', {
      method: 'POST',
      body: JSON.stringify({
        subject_id: null,
        topic: 'Vocabulary Study',
        category: 'AI Summary',
        title: `Vocabulary Lesson: ${lesson.lessonTitle}`,
        content,
        source_ref: books.map((b) => b.title).join(', '),
      }),
    });
    setNotice('Saved lesson to Stored AI Notes.');
    setTimeout(() => setNotice(''), 2500);
  };

  const handleRefine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftSentence.trim()) return;
    setRefining(true);
    setError('');
    try {
      const res = await apiFetch<{ result: string }>('/api/english/upgrade', {
        method: 'POST',
        body: JSON.stringify({ draftSentence, mode, subjectContext: subjectCtx }),
      });
      setRefinedOutput(res.result);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRefining(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-slate-800">
        <div>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            British Examination System · Personal Vocabulary Books & Academic Craft
          </div>
          <h1 className="text-3xl font-semibold font-display text-slate-800 dark:text-slate-100 mt-1">
            Vocabulary & Academic English Writing
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Upload your own vocabulary book PDFs, learn words through engaging AI-taught lessons, and get live recommendations while drafting essays.
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs shrink-0">
          <div>
            <span className="text-slate-500 dark:text-slate-400">Uploaded Books</span>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-800 dark:text-slate-100">
              {books.length}
            </div>
          </div>
          <div className="h-7 w-px bg-slate-200/80 dark:bg-slate-800" />
          <div>
            <span className="text-slate-500 dark:text-slate-400">Words Extracted</span>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-800 dark:text-slate-100">
              {words.length}
            </div>
          </div>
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

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/80/60 dark:bg-slate-900 rounded-lg w-fit">
        {[
          { id: 'vocab_tutor', label: 'AI Vocabulary Tutor & PDFs' },
          { id: 'word_deck', label: `My Extracted Words (${words.length})` },
          { id: 'structures', label: 'Sentence Structures' },
          { id: 'grammar', label: 'Formal British English' },
          { id: 'refiner', label: 'AI Writing Refiner' },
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
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: UPLOAD VOCAB BOOKS & AI VOCABULARY TEACHER */}
      {tab === 'vocab_tutor' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Upload & Manage Vocabulary Book PDFs */}
          <div className="lg:col-span-4 space-y-5">
            <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                  Your Vocabulary Book PDFs
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Upload 2–3 (or more) vocabulary books. They are saved permanently and mined page-by-page by Gemini.
                </p>
              </div>

              <label className="flex flex-col items-center justify-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-5 text-center cursor-pointer hover:bg-slate-100/75 dark:hover:bg-slate-900/60 transition-colors">
                {uploadingBook ? (
                  <Loader2 className="w-5 h-5 animate-spin text-teal-700 mb-1.5" />
                ) : (
                  <Upload className="w-5 h-5 text-slate-400 mb-1.5" />
                )}
                <span className="text-xs font-medium text-slate-800 dark:text-slate-100">
                  {uploadingBook ? 'Uploading & Indexing PDF…' : 'Upload Vocabulary Book PDF(s)'}
                </span>
                <span className="text-[11px] text-slate-500 mt-0.5">Multiple PDFs supported · Up to 50 MB</span>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.txt"
                  disabled={uploadingBook}
                  onChange={(e) => handleUploadBooks(e.target.files)}
                  className="hidden"
                />
              </label>

              {books.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
                  No vocabulary books uploaded yet. Upload your first PDF above to get started.
                </p>
              ) : (
                <div className="space-y-3 pt-1">
                  {books.map((book) => (
                    <div
                      key={book.id}
                      className="p-3.5 rounded-xl bg-slate-100/75 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                            <span className="truncate">{book.title}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="font-mono tabular-nums">{book.page_count}p</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{formatBytes(book.file_size)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{book.word_count || 0} words</span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                            Processed up to page {book.extracted_up_to_page} / {Math.max(1, book.page_count)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <a
                            href={`/api/vocab/books/${book.id}/file`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Open PDF"
                            className="p-1 text-slate-500 hover:text-teal-700"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                          <button
                            onClick={() => handleDeleteBook(book.id)}
                            title="Delete book"
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <button
                        onClick={() => handleExtractWords(book.id)}
                        disabled={extractingBookId === book.id}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 hover:opacity-90 disabled:opacity-50"
                      >
                        {extractingBookId === book.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {extractingBookId === book.id
                          ? 'Extracting Words…'
                          : book.extracted_up_to_page > 0
                          ? 'Extract Next Batch of Pages'
                          : 'Extract Words with AI'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Interactive Engaging AI Vocabulary Tutor */}
          <div className="lg:col-span-8 space-y-5">
            <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
                    Interactive AI Vocabulary Lesson
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Gemini teaches words directly from your uploaded books using memorable stories, subtle contrasts, and AS Level essay practice.
                  </p>
                </div>
                {lesson && (
                  <button
                    onClick={handleSaveLessonToNotes}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100/75 dark:hover:bg-slate-800 shrink-0"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    Save Lesson to Notes
                  </button>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <select
                  value={selectedBookFilter}
                  onChange={(e) => setSelectedBookFilter(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                >
                  <option value="">All Uploaded Vocab Books</option>
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={lessonFocus}
                  onChange={(e) => setLessonFocus(e.target.value)}
                  placeholder="Optional focus (e.g. words for sharp evaluation, persuasion, contrast)…"
                  className="flex-1 px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                />
                <button
                  onClick={() => handleStartLesson()}
                  disabled={teachingLoading}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {teachingLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  {lesson ? 'Teach New Set of Words' : 'Teach Me Today’s Words'}
                </button>
              </div>

              {!lesson ? (
                <div className="py-12 text-center space-y-2 border-t border-slate-200/65 dark:border-slate-800">
                  <BookOpen className="w-8 h-8 mx-auto text-slate-400" />
                  <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                    {books.length === 0
                      ? 'Upload your vocabulary book PDFs on the left, extract your first batch of words, and click “Teach Me Today’s Words”.'
                      : words.length === 0
                      ? 'Click “Extract Words with AI” on your uploaded book, then start your interactive AI lesson here.'
                      : 'Click “Teach Me Today’s Words” above for an engaging, story-driven lesson built from your uploaded vocabulary books.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-6 pt-3 border-t border-slate-200/65 dark:border-slate-800">
                  <div className="p-5 rounded-xl bg-slate-100/75 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-2">
                    <h3 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
                      {lesson.lessonTitle}
                    </h3>
                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {lesson.narrativeIntroduction}
                    </p>
                  </div>

                  {/* Interactive Word Cards */}
                  <div className="space-y-4">
                    {lesson.featuredWords.map((fw, idx) => {
                      const matchedWordObj =
                        lessonWords.find((lw) => lw.word.toLowerCase() === fw.word.toLowerCase()) ||
                        words.find((w) => w.word.toLowerCase() === fw.word.toLowerCase());
                      return (
                        <div
                          key={idx}
                          className="p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-3"
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <div className="flex items-baseline gap-2.5">
                              <h4 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100">
                                {fw.word}
                              </h4>
                              {matchedWordObj && (
                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                  {matchedWordObj.meaning}
                                </span>
                              )}
                            </div>
                            {matchedWordObj?.book_title && (
                              <span className="text-[11px] font-mono text-slate-500">
                                {matchedWordObj.book_title}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs leading-relaxed">
                            <div className="p-3 rounded-lg bg-slate-100/75 dark:bg-slate-900/50">
                              <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                                Why It Sticks
                              </div>
                              <p className="text-slate-600 dark:text-slate-300">{fw.whyItIsInteresting}</p>
                            </div>
                            <div className="p-3 rounded-lg bg-slate-100/75 dark:bg-slate-900/50">
                              <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                                Nuance & Contrast
                              </div>
                              <p className="text-slate-600 dark:text-slate-300">{fw.nuanceAndContrast}</p>
                            </div>
                          </div>

                          {/* Practice Prompt */}
                          <div className="pt-2 space-y-2">
                            <div className="text-xs font-medium text-teal-800 dark:text-teal-300">
                              Try It Yourself: {fw.challengePrompt}
                            </div>
                            <div className="flex gap-2">
                              <input
                                type="text"
                                value={practiceInputs[fw.word] || ''}
                                onChange={(e) =>
                                  setPracticeInputs((prev) => ({ ...prev, [fw.word]: e.target.value }))
                                }
                                placeholder={`Write a Cambridge AS Level sentence using "${fw.word}"…`}
                                className="flex-1 px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                              />
                              <button
                                onClick={() =>
                                  handleCheckPracticeSentence(
                                    fw.word,
                                    matchedWordObj?.meaning || '',
                                    matchedWordObj?.id
                                  )
                                }
                                disabled={checkingWord === fw.word}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 disabled:opacity-50 shrink-0"
                              >
                                {checkingWord === fw.word ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Send className="w-3.5 h-3.5" />
                                )}
                                Check
                              </button>
                            </div>

                            {practiceFeedback[fw.word] && (
                              <div className="p-3.5 rounded-lg bg-teal-50/50 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-900">
                                <MarkdownView content={practiceFeedback[fw.word]} />
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Mini Story Putting All Words Together */}
                  <div className="p-5 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/60 space-y-2">
                    <div className="text-xs font-semibold text-amber-900 dark:text-amber-300">
                      All Words Alive in One Passage
                    </div>
                    <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                      {lesson.miniStoryUsingAllWords}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MY EXTRACTED VOCABULARY DECK */}
      {tab === 'word_deck' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={searchWord}
              onChange={(e) => setSearchWord(e.target.value)}
              placeholder="Search words, meanings, or AS Level contexts…"
              className="flex-1 min-w-[220px] px-3.5 py-2 text-xs rounded-lg bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800"
            />
            <select
              value={selectedBookFilter}
              onChange={(e) => setSelectedBookFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800"
            >
              <option value="">All Books</option>
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
            <select
              value={selectedStatusFilter}
              onChange={(e) => setSelectedStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800"
            >
              <option value="">All Mastery Levels</option>
              <option value="new">New</option>
              <option value="learning">Learning</option>
              <option value="mastered">Mastered</option>
            </select>
          </div>

          {words.length === 0 ? (
            <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-12 text-center text-sm text-slate-500">
              No vocabulary words extracted yet. Go to “AI Vocabulary Tutor & PDFs” to upload your books and extract words.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {words.map((w) => (
                <div
                  key={w.id}
                  className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 flex flex-col justify-between space-y-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-baseline gap-2">
                          <h3 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100">
                            {w.word}
                          </h3>
                          {w.part_of_speech && (
                            <span className="text-xs italic text-slate-500">{w.part_of_speech}</span>
                          )}
                          {w.pronunciation && (
                            <span className="text-xs font-mono text-slate-400">{w.pronunciation}</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {w.book_title}
                          {w.source_page ? ` · p.${w.source_page}` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <select
                          value={w.mastery_status}
                          onChange={(e) =>
                            handleUpdateMastery(w.id, e.target.value as VocabWord['mastery_status'])
                          }
                          className="px-2 py-1 text-[11px] font-medium rounded-md bg-slate-100 dark:bg-slate-800 border-0 cursor-pointer"
                        >
                          <option value="new">New</option>
                          <option value="learning">Learning</option>
                          <option value="mastered">Mastered</option>
                        </select>
                        <button
                          onClick={() => handleDeleteWord(w.id)}
                          className="p-1 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200">{w.meaning}</p>

                    {w.memory_hook && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Memory Hook: </span>
                        {w.memory_hook}
                      </p>
                    )}

                    {w.as_level_context && (
                      <p className="text-xs text-teal-800 dark:text-teal-300 leading-relaxed">
                        <span className="font-semibold">AS Essay Use: </span>
                        {w.as_level_context}
                      </p>
                    )}

                    {w.example_sentence && (
                      <p className="text-xs italic text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/65 dark:border-slate-800">
                        “{w.example_sentence}”
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-200/65 dark:border-slate-800 text-[11px] text-slate-500">
                    <span className="font-mono tabular-nums">Practised {w.times_practised}x</span>
                    <button
                      onClick={() => handleStartLesson([w.id])}
                      className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Teach & Practise This Word
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SENTENCE STRUCTURES */}
      {tab === 'structures' && (
        <div className="space-y-4">
          {SENTENCE_FRAMES.map((grp) => (
            <div
              key={grp.purpose}
              className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-3"
            >
              <h3 className="text-base font-semibold font-display text-slate-800 dark:text-slate-100">
                {grp.purpose}
              </h3>
              <ul className="space-y-2">
                {grp.frames.map((f, i) => (
                  <li
                    key={i}
                    className="p-3 rounded-lg bg-slate-100/75 dark:bg-slate-900/60 border border-slate-200/80/70 dark:border-slate-800 text-sm text-slate-700 dark:text-slate-300"
                  >
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {/* TAB 4: FORMAL BRITISH ENGLISH */}
      {tab === 'grammar' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[
            {
              title: 'British Spelling & Conventions',
              points: [
                'Consistently use -ise/-yse endings: analyse, subsidise, privatise, characterise, emphasise.',
                'Use British orthography: labour, behaviour, programme, equilibrium, centre, defence.',
                'Avoid colloquial contractions (write "cannot", "does not", "will not" instead of "can\'t" or "won\'t").',
                'Prefer impersonal academic constructions ("It may be argued that…") over casual first-person filler.',
              ],
            },
            {
              title: 'Punctuation for Analytical Precision',
              points: [
                'Semicolons (;): Link two closely related independent clauses—especially effective before conjunctive adverbs ("…shifts inward; consequently, real output contracts.").',
                'Colons (:): Introduce an explanation, definition, or formal list after a complete clause.',
                'Non-defining relative clauses: Set off supplementary remarks with paired commas.',
                'Signposting paragraphs: Open every body paragraph with a clear claim, trace the causal mechanism, and close with an evaluative caveat.',
              ],
            },
          ].map((card) => (
            <div
              key={card.title}
              className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-3"
            >
              <h3 className="text-base font-semibold font-display text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                {card.title}
              </h3>
              <ul className="list-disc pl-5 space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {card.points.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {/* TAB 5: AI ACADEMIC WRITING REFINER */}
      {tab === 'refiner' && (
        <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-5">
          <div>
            <h3 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100">
              AI Academic Writing & Register Refiner
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Paste a draft sentence or paragraph—Gemini refines its British academic style and weaves in fitting words from your uploaded vocabulary books.
            </p>
          </div>

          <form onSubmit={handleRefine} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Refinement Focus
                </label>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as typeof mode)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                >
                  <option value="evaluative_phrasing">Evaluative Phrasing (AO3)</option>
                  <option value="formal_english">Formal British Academic Register</option>
                  <option value="academic_vocabulary">Academic Vocabulary Upgrade</option>
                  <option value="grammar_check">Grammar & Punctuation Precision</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Subject Context
                </label>
                <input
                  type="text"
                  value={subjectCtx}
                  onChange={(e) => setSubjectCtx(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                />
              </div>
            </div>

            <textarea
              rows={4}
              required
              value={draftSentence}
              onChange={(e) => setDraftSentence(e.target.value)}
              placeholder="Paste a sentence or paragraph from your essay draft…"
              className="w-full p-3.5 text-sm rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
            />

            <button
              type="submit"
              disabled={refining}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {refining ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              Refine Academic English
            </button>
          </form>

          {refinedOutput && (
            <div className="p-5 rounded-xl bg-slate-100/75 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
              <MarkdownView content={refinedOutput} />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
