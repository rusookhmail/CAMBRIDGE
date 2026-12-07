import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Columns,
  Edit3,
  FolderOpen,
  LayoutTemplate,
  Loader2,
  Maximize2,
  Plus,
  Save,
  Search,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
} from 'lucide-react';
import {
  CompiledNoteSpec,
  CompiledTopicalPack,
  IllustratedTemplateId,
  NoteCategory,
  StudyDocument,
  StudyNote,
  Subject,
  TopicalTemplateId,
} from '../types';
import { apiFetch, formatDateShort } from '../utils/api';
import { ILLUSTRATED_TEMPLATES, IllustratedNoteCanvas } from '../components/IllustratedNoteCanvas';
import { MarkdownView } from '../components/MarkdownView';
import { TOPICAL_TEMPLATES, TopicalPackCanvas } from '../components/TopicalPackCanvas';

interface NotesLibraryViewProps {
  subjects: Subject[];
  initialMode?: 'compiler' | 'archive';
  initialSubjectId?: string;
  onOpenSubjectFolder?: (subjectId: string) => void;
  onDataChanged: () => void;
}

const NOTE_CATEGORIES: NoteCategory[] = [
  'AI Summary',
  'Research Note',
  'Additional Knowledge',
  'Lecture Note',
  'Essay Feedback',
  'Personal Note',
];

const SUBJECT_FOLDER_OPTIONS = ['Personal Notes', 'Study Material', 'Textbook', 'Lecture PDF'];

const SUBJECT_TOPIC_SUGGESTIONS: Record<string, string[]> = {
  economics: [
    'Chapter 2.4: Price Elasticity of Demand (PED)',
    'Consumer & Producer Surplus and Market Failure',
    'Aggregate Demand, Monetary Policy & Inflation',
  ],
  'islamic-studies': [
    'Revelation, Preservation & Compilation of the Qur’an',
    'Hadith Authentication: Isnad & Matn Criteria',
    'The Rightly Guided Caliphs: Governance & Challenges',
  ],
  'thinking-skills': [
    'Evaluating Evidence, Credibility & Corroboration',
    'Necessary vs Sufficient Conditions & Logical Flaws',
    'Weighted Decision Matrices & Problem Solving',
  ],
};

export const NotesLibraryView: React.FC<NotesLibraryViewProps> = ({
  subjects,
  initialMode = 'compiler',
  initialSubjectId,
  onOpenSubjectFolder,
  onDataChanged,
}) => {
  const [workspaceMode, setWorkspaceMode] = useState<'compiler' | 'archive'>(initialMode);

  // Archive state
  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [selectedNote, setSelectedNote] = useState<StudyNote | null>(null);
  const [archiveViewFormat, setArchiveViewFormat] = useState<'illustrated' | 'markdown'>('illustrated');
  const [editing, setEditing] = useState(false);
  const [filterSubject, setFilterSubject] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Plain archive manual editor state
  const [formTitle, setFormTitle] = useState('');
  const [formSubjectId, setFormSubjectId] = useState('');
  const [formTopic, setFormTopic] = useState('');
  const [formCategory, setFormCategory] = useState<NoteCategory>('Personal Note');
  const [formContent, setFormContent] = useState('');
  const [creatingNew, setCreatingNew] = useState(false);

  // AI Compiler mode: Topical Q&A Pack (2026-2020) vs Illustrated Concept Spread
  const [compilerFlavor, setCompilerFlavor] = useState<'topical' | 'illustrated'>('topical');
  const [compileSubjectId, setCompileSubjectId] = useState<string>(
    initialSubjectId || subjects[0]?.id || 'economics'
  );
  const [subjectDocs, setSubjectDocs] = useState<StudyDocument[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [topicPrompt, setTopicPrompt] = useState('');
  const [templateId, setTemplateId] = useState<IllustratedTemplateId>('textbook_spread');
  const [topicalTemplateId, setTopicalTemplateId] = useState<TopicalTemplateId>('prism_studio');
  const [compiledSpec, setCompiledSpec] = useState<CompiledNoteSpec | null>(null);
  const [compiledTopicalPack, setCompiledTopicalPack] = useState<CompiledTopicalPack | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [compiling, setCompiling] = useState(false);

  // Split vs Full preview + Text vs Template inspector
  const [previewLayout, setPreviewLayout] = useState<'split' | 'full'>('split');
  const [inspectorTab, setInspectorTab] = useState<'text' | 'template'>('text');

  // Edit conversation
  const [editInstruction, setEditInstruction] = useState('');
  const [applyingEdit, setApplyingEdit] = useState(false);
  const [editLog, setEditLog] = useState<{ role: 'user' | 'assistant'; text: string }[]>([]);

  // Save to subject folder state
  const [saveSubjectId, setSaveSubjectId] = useState<string>(
    initialSubjectId || subjects[0]?.id || 'economics'
  );
  const [saveFolderCategory, setSaveFolderCategory] = useState('Personal Notes');
  const [savingToFolder, setSavingToFolder] = useState(false);
  const [savedNotice, setSavedNotice] = useState<{ message: string; subjectId: string } | null>(null);
  const [compilerError, setCompilerError] = useState('');
  const archiveSaveTimerRef = useRef<number | null>(null);

  const persistArchiveSpecPatch = useCallback(
    (note: StudyNote, nextSpec: CompiledNoteSpec | CompiledTopicalPack) => {
      const updatedJson = JSON.stringify(nextSpec);
      const updatedNote: StudyNote = { ...note, illustrated_note_json: updatedJson };
      setSelectedNote(updatedNote);
      setNotes((prev) => prev.map((n) => (n.id === note.id ? updatedNote : n)));

      if (archiveSaveTimerRef.current) {
        window.clearTimeout(archiveSaveTimerRef.current);
      }
      archiveSaveTimerRef.current = window.setTimeout(() => {
        apiFetch<StudyNote>(`/api/notes/${note.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            title: note.title,
            content: note.content,
            topic: note.topic,
            category: note.category,
            subject_id: note.subject_id,
            illustrated_note_json: updatedJson,
          }),
        }).catch(() => undefined);
      }, 350);
    },
    []
  );

  useEffect(() => {
    setWorkspaceMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialSubjectId) {
      setCompileSubjectId(initialSubjectId);
      setSaveSubjectId(initialSubjectId);
    } else if (subjects.length > 0 && !subjects.some((s) => s.id === compileSubjectId)) {
      setCompileSubjectId(subjects[0].id);
      setSaveSubjectId(subjects[0].id);
    }
  }, [initialSubjectId, subjects, compileSubjectId]);

  // Load documents for selected compile subject
  useEffect(() => {
    if (!compileSubjectId) return;
    apiFetch<StudyDocument[]>(`/api/subjects/${compileSubjectId}/documents`)
      .then((docs) => {
        setSubjectDocs(docs.filter((d) => Boolean(d.file_path)));
        setSelectedDocIds([]);
      })
      .catch(() => setSubjectDocs([]));
  }, [compileSubjectId]);

  const loadNotes = useCallback(async () => {
    const params = new URLSearchParams();
    if (filterSubject) params.set('subjectId', filterSubject);
    if (filterCategory) params.set('category', filterCategory);
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    const data = await apiFetch<StudyNote[]>(`/api/notes${params.toString() ? `?${params.toString()}` : ''}`);
    setNotes(data);
    setSelectedNote((prev) => {
      if (creatingNew) return null;
      if (data.length === 0) return null;
      if (prev && data.some((n) => n.id === prev.id)) {
        return data.find((n) => n.id === prev.id) || data[0];
      }
      return data[0];
    });
  }, [filterSubject, filterCategory, searchQuery, creatingNew]);

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  const selectedParsedJson = useMemo<CompiledNoteSpec | CompiledTopicalPack | null>(() => {
    if (!selectedNote?.illustrated_note_json) return null;
    try {
      return JSON.parse(selectedNote.illustrated_note_json) as CompiledNoteSpec | CompiledTopicalPack;
    } catch {
      return null;
    }
  }, [selectedNote?.illustrated_note_json]);

  const selectedIsTopical = Boolean(
    selectedParsedJson &&
      ((selectedParsedJson as CompiledTopicalPack).kind === 'topical_pack' ||
        Array.isArray((selectedParsedJson as CompiledTopicalPack).questions))
  );

  const selectedNoteSpec = !selectedIsTopical ? (selectedParsedJson as CompiledNoteSpec | null) : null;
  const selectedTopicalPack = selectedIsTopical ? (selectedParsedJson as CompiledTopicalPack | null) : null;

  const activeCompiledPayload = compilerFlavor === 'topical' ? compiledTopicalPack : compiledSpec;

  const handleCompile = async (overrideTopic?: string) => {
    const promptToUse = (overrideTopic ?? topicPrompt).trim();
    if (!promptToUse || compiling) return;
    if (overrideTopic) setTopicPrompt(overrideTopic);

    setCompiling(true);
    setCompilerError('');
    setSavedNotice(null);
    try {
      if (compilerFlavor === 'topical') {
        const res = await apiFetch<{ topicalPack: CompiledTopicalPack }>('/api/notes/compile-topical', {
          method: 'POST',
          body: JSON.stringify({
            subjectId: compileSubjectId,
            topicPrompt: promptToUse,
            templateId: topicalTemplateId,
            documentIds: selectedDocIds,
          }),
        });
        setCompiledTopicalPack(res.topicalPack);
        setCompiledSpec(null);
        setEditingNoteId(null);
        setSaveSubjectId(compileSubjectId);
        setEditLog([
          {
            role: 'assistant',
            text: `Compiled "${res.topicalPack.title}" (${res.topicalPack.questions.length} questions sorted 2026 → 2020 with Sticky Note Mark Schemes) on the ${
              TOPICAL_TEMPLATES.find((t) => t.id === res.topicalPack.templateId)?.name || res.topicalPack.templateId
            } template.`,
          },
        ]);
      } else {
        const res = await apiFetch<{ noteSpec: CompiledNoteSpec }>('/api/notes/compile', {
          method: 'POST',
          body: JSON.stringify({
            subjectId: compileSubjectId,
            topicPrompt: promptToUse,
            templateId,
            documentIds: selectedDocIds,
          }),
        });
        setCompiledSpec(res.noteSpec);
        setCompiledTopicalPack(null);
        setEditingNoteId(null);
        setSaveSubjectId(compileSubjectId);
        setEditLog([
          {
            role: 'assistant',
            text: `Compiled "${res.noteSpec.title}" on the ${
              ILLUSTRATED_TEMPLATES.find((t) => t.id === res.noteSpec.templateId)?.name || res.noteSpec.templateId
            } template. Inspect the text and template on the left or ask me to change either below.`,
          },
        ]);
      }
    } catch (err) {
      setCompilerError((err as Error).message);
    } finally {
      setCompiling(false);
    }
  };

  const handleEditViaAi = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeCompiledPayload || !editInstruction.trim() || applyingEdit) return;
    const msg = editInstruction.trim();
    setEditInstruction('');
    setApplyingEdit(true);
    setCompilerError('');
    setEditLog((prev) => [...prev, { role: 'user', text: msg }]);

    try {
      if (compilerFlavor === 'topical' && compiledTopicalPack) {
        const res = await apiFetch<{ assistantReply: string; updatedPack: CompiledTopicalPack }>(
          '/api/notes/compile-topical/edit',
          {
            method: 'POST',
            body: JSON.stringify({
              currentPack: compiledTopicalPack,
              instruction: msg,
            }),
          }
        );
        setCompiledTopicalPack(res.updatedPack);
        setTopicalTemplateId(res.updatedPack.templateId);
        setEditLog((prev) => [...prev, { role: 'assistant', text: res.assistantReply }]);
      } else if (compiledSpec) {
        const res = await apiFetch<{ assistantReply: string; updatedNote: CompiledNoteSpec }>(
          '/api/notes/compile/edit',
          {
            method: 'POST',
            body: JSON.stringify({
              currentNote: compiledSpec,
              instruction: msg,
            }),
          }
        );
        setCompiledSpec(res.updatedNote);
        setTemplateId(res.updatedNote.templateId);
        setEditLog((prev) => [...prev, { role: 'assistant', text: res.assistantReply }]);
      }
    } catch (err) {
      setCompilerError((err as Error).message);
    } finally {
      setApplyingEdit(false);
    }
  };

  const handleSwitchTemplate = (nextTemplateId: IllustratedTemplateId) => {
    setTemplateId(nextTemplateId);
    setCompiledSpec((prev) => (prev ? { ...prev, templateId: nextTemplateId } : prev));
  };

  const handleSwitchTopicalTemplate = (nextTemplateId: TopicalTemplateId) => {
    setTopicalTemplateId(nextTemplateId);
    setCompiledTopicalPack((prev) => (prev ? { ...prev, templateId: nextTemplateId } : prev));
  };

  const handleSaveToSubjectFolder = async () => {
    if (!activeCompiledPayload || savingToFolder) return;
    setSavingToFolder(true);
    setCompilerError('');
    setSavedNotice(null);
    try {
      const res = await apiFetch<{ note: StudyNote; document: StudyDocument }>('/api/notes/compile/save', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: saveSubjectId,
          folderCategory: saveFolderCategory,
          noteSpec: activeCompiledPayload,
          existingNoteId: editingNoteId,
        }),
      });
      const subjName = subjects.find((s) => s.id === saveSubjectId)?.name || saveSubjectId;
      setEditingNoteId(res.note.id);
      setSavedNotice({
        message: `Saved "${res.note.title}" inside ${subjName} → Textbooks, Notes & Lectures (${saveFolderCategory}) and Stored AI Notes.`,
        subjectId: saveSubjectId,
      });
      await loadNotes();
      onDataChanged();
    } catch (err) {
      setCompilerError((err as Error).message);
    } finally {
      setSavingToFolder(false);
    }
  };

  const openNoteInCompiler = (note: StudyNote, spec: CompiledNoteSpec | CompiledTopicalPack) => {
    const isTopical =
      (spec as CompiledTopicalPack).kind === 'topical_pack' ||
      Array.isArray((spec as CompiledTopicalPack).questions);
    if (isTopical) {
      const tp = spec as CompiledTopicalPack;
      setCompilerFlavor('topical');
      setCompiledTopicalPack(tp);
      setCompiledSpec(null);
      setTopicalTemplateId(tp.templateId);
    } else {
      const il = spec as CompiledNoteSpec;
      setCompilerFlavor('illustrated');
      setCompiledSpec(il);
      setCompiledTopicalPack(null);
      setTemplateId(il.templateId);
    }
    setEditingNoteId(note.id);
    if (note.subject_id) {
      setCompileSubjectId(note.subject_id);
      setSaveSubjectId(note.subject_id);
    }
    setTopicPrompt(note.title);
    setEditLog([
      {
        role: 'assistant',
        text: `Loaded "${note.title}" into the studio. Edit text, switch color templates, or ask AI for revisions before saving.`,
      },
    ]);
    setWorkspaceMode('compiler');
  };

  // Manual Archive functions
  const startNewNote = () => {
    setWorkspaceMode('archive');
    setCreatingNew(true);
    setEditing(true);
    setSelectedNote(null);
    setFormTitle('');
    setFormSubjectId(subjects[0]?.id || '');
    setFormTopic('');
    setFormCategory('Personal Note');
    setFormContent('');
  };

  const startEditNote = (note: StudyNote) => {
    setCreatingNew(false);
    setEditing(true);
    setFormTitle(note.title);
    setFormSubjectId(note.subject_id || '');
    setFormTopic(note.topic);
    setFormCategory(note.category);
    setFormContent(note.content);
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formContent.trim()) return;
    if (creatingNew) {
      const created = await apiFetch<StudyNote>('/api/notes', {
        method: 'POST',
        body: JSON.stringify({
          subject_id: formSubjectId || null,
          topic: formTopic.trim(),
          category: formCategory,
          title: formTitle.trim(),
          content: formContent.trim(),
        }),
      });
      setCreatingNew(false);
      setEditing(false);
      setSelectedNote(created);
    } else if (selectedNote) {
      const updated = await apiFetch<StudyNote>(`/api/notes/${selectedNote.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          subject_id: formSubjectId || null,
          topic: formTopic.trim(),
          category: formCategory,
          title: formTitle.trim(),
          content: formContent.trim(),
        }),
      });
      setEditing(false);
      setSelectedNote(updated);
    }
    await loadNotes();
    onDataChanged();
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/notes/${id}`, { method: 'DELETE' });
    if (selectedNote?.id === id) setSelectedNote(null);
    await loadNotes();
    onDataChanged();
  };

  const suggestions = SUBJECT_TOPIC_SUGGESTIONS[compileSubjectId] || SUBJECT_TOPIC_SUGGESTIONS.economics;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header + Mode Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-slate-800">
        <div>
          <h1 className="text-3xl font-semibold font-display text-slate-800 dark:text-slate-100">
            AI Notes Compiler & Archive
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Compile textbook-grade notes onto illustrative SVG templates, inspect and refine text & layout together, and save straight into any subject folder.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setWorkspaceMode('compiler')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                workspaceMode === 'compiler'
                  ? 'bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI Notes Compiler
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('archive')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                workspaceMode === 'archive'
                  ? 'bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <StickyNote className="w-3.5 h-3.5" />
              Saved Notes ({notes.length})
            </button>
          </div>

          <button
            type="button"
            onClick={startNewNote}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Quick Manual Note
          </button>
        </div>
      </div>

      {workspaceMode === 'compiler' ? (
        <div className="space-y-6">
          {/* Step 1: Compilation Bar + Flavor Switcher */}
          <section className="bg-[#F9FBFD]/95 dark:bg-[#101722]/95 backdrop-blur-xs border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-slate-800">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setCompilerFlavor('topical')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    compilerFlavor === 'topical'
                      ? 'bg-indigo-700 text-white dark:bg-indigo-500 dark:text-slate-950 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Topical Q&amp;A Pack (2026 → 2020 + Sticky Notes)
                </button>
                <button
                  type="button"
                  onClick={() => setCompilerFlavor('illustrated')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    compilerFlavor === 'illustrated'
                      ? 'bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Illustrated Concept Notes
                </button>
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {compilerFlavor === 'topical'
                  ? 'Prioritised sequence: 2026 → 2025 → 2024 → 2023 → 2022 → 2021 → 2020'
                  : 'Textbook spreads with SVG charts & Cambridge Mark Scheme'}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
              <div className="lg:col-span-3 space-y-1.5">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Target AS Subject
                </label>
                <select
                  value={compileSubjectId}
                  onChange={(e) => setCompileSubjectId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-6 space-y-1.5">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  {compilerFlavor === 'topical'
                    ? 'Topic for 2026–2020 Question Paper & Sticky-Note Mark Scheme Pack'
                    : 'Chapter, Topic, or Compilation Instructions'}
                </label>
                <input
                  type="text"
                  value={topicPrompt}
                  onChange={(e) => setTopicPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCompile();
                    }
                  }}
                  placeholder={
                    compilerFlavor === 'topical'
                      ? 'e.g. Price Elasticity of Demand (PED) — extract 2026 first down to 2020'
                      : 'e.g. Chapter 2.4: Price Elasticity of Demand (PED) with Mexico Sugar Tax & 9708 Mark Scheme'
                  }
                  className="w-full px-3.5 py-2 text-xs sm:text-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="lg:col-span-3">
                <button
                  type="button"
                  onClick={() => handleCompile()}
                  disabled={compiling || !topicPrompt.trim()}
                  className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-xl disabled:opacity-50 transition-colors whitespace-nowrap ${
                    compilerFlavor === 'topical'
                      ? 'bg-indigo-700 text-white hover:bg-indigo-600 dark:bg-indigo-500 dark:text-slate-950 dark:hover:bg-indigo-400'
                      : 'bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400'
                  }`}
                >
                  {compiling ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {compiling
                    ? 'Compiling…'
                    : compilerFlavor === 'topical'
                    ? 'Compile Topical Pack (2026–2020)'
                    : 'Compile Notes & Template'}
                </button>
              </div>
            </div>

            {/* Topic starters */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">Try compiling:</span>
                {suggestions.map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    disabled={compiling}
                    onClick={() => handleCompile(sug)}
                    className="px-2.5 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-teal-500/45 hover:text-teal-700 dark:hover:text-teal-300 transition-colors"
                  >
                    {sug}
                  </button>
                ))}
              </div>
            </div>

            {subjectDocs.length > 0 && (
              <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {compilerFlavor === 'topical'
                    ? `Select Question Papers, Marking Schemes & Specimen files from ${
                        subjects.find((s) => s.id === compileSubjectId)?.name
                      } (up to 6 — leaves empty to auto-include uploaded past papers)`
                    : `Optional: Ground compilation in uploaded resources from ${
                        subjects.find((s) => s.id === compileSubjectId)?.name
                      } (select up to 6)`}
                </div>
                <div className="flex flex-wrap gap-2">
                  {subjectDocs.slice(0, 16).map((doc) => {
                    const checked = selectedDocIds.includes(doc.id);
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() =>
                          setSelectedDocIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== doc.id)
                              : prev.length < 6
                              ? [...prev, doc.id]
                              : prev
                          )
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded-lg border transition-colors ${
                          checked
                            ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-500 dark:text-slate-950 dark:border-teal-500'
                            : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                        <span className="truncate max-w-[200px]">{doc.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Template Row */}
            <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <LayoutTemplate className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                {compilerFlavor === 'topical'
                  ? 'Choose 1 of 6 Colorful Topical Question Paper & Sticky-Note Templates'
                  : 'Illustrative Template (pure text, tables & SVG charts — zero raster image generation)'}
              </div>

              {compilerFlavor === 'topical' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {TOPICAL_TEMPLATES.map((tpl) => {
                    const active = topicalTemplateId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleSwitchTopicalTemplate(tpl.id)}
                        className={`text-left p-3 rounded-xl border transition-colors ${
                          active
                            ? 'bg-indigo-500/12 border-indigo-500/60 text-slate-900 dark:text-white'
                            : 'border-slate-200/80 dark:border-slate-800 bg-slate-100/50 dark:bg-[#141D2B] text-slate-600 dark:text-slate-300 hover:border-indigo-500/35'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className={`w-4 h-4 rounded-full bg-gradient-to-br shrink-0 ${tpl.swatch}`} />
                          <span className="text-xs font-semibold">{tpl.name}</span>
                        </div>
                        <p className="text-[11px] opacity-80 leading-snug mt-1">{tpl.subtitle}</p>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {ILLUSTRATED_TEMPLATES.map((tpl) => {
                    const active = templateId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleSwitchTemplate(tpl.id)}
                        className={`text-left p-3 rounded-xl border transition-colors ${
                          active
                            ? 'bg-teal-500/12 border-teal-500/50 text-slate-900 dark:text-white'
                            : 'border-slate-200/80 dark:border-slate-800 bg-slate-100/50 dark:bg-[#141D2B] text-slate-600 dark:text-slate-300 hover:border-teal-500/35'
                        }`}
                      >
                        <div className="text-xs font-semibold">{tpl.name}</div>
                        <p className="text-[11px] opacity-80 leading-snug mt-1">{tpl.subtitle}</p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {compilerError && (
            <div className="px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300">
              {compilerError}
            </div>
          )}

          {savedNotice && (
            <div className="px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-3">
              <span>{savedNotice.message}</span>
              {onOpenSubjectFolder && (
                <button
                  type="button"
                  onClick={() => onOpenSubjectFolder(savedNotice.subjectId)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 font-medium whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Open Subject Folder
                </button>
              )}
            </div>
          )}

          {/* Step 2 & 3: Text + Template Inspector + AI Edit Chat + Preview Together */}
          {activeCompiledPayload && (
            <div className="space-y-4">
              {/* Preview Toolbar + Save to Subject Folder */}
              <div className="bg-[#F9FBFD]/95 dark:bg-[#101722]/95 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewLayout('split')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      previewLayout === 'split'
                        ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Columns className="w-3.5 h-3.5" />
                    Text + Template + Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewLayout('full')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      previewLayout === 'full'
                        ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Full Preview Together
                  </button>
                </div>

                {/* Save to Subject Folder Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={saveSubjectId}
                    onChange={(e) => setSaveSubjectId(e.target.value)}
                    aria-label="Destination Subject Folder"
                    className="px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                  </select>
                  <select
                    value={saveFolderCategory}
                    onChange={(e) => setSaveFolderCategory(e.target.value)}
                    aria-label="Subject Folder Category"
                    className="px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                  >
                    {SUBJECT_FOLDER_OPTIONS.map((cat) => (
                      <option key={cat} value={cat}>
                        Folder: {cat}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleSaveToSubjectFolder}
                    disabled={savingToFolder}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 disabled:opacity-50 whitespace-nowrap"
                  >
                    {savingToFolder ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    {savingToFolder ? 'Saving…' : 'Save to Subject Folder'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                {/* LEFT PANE: Text Content + Template Details + AI Edit Chat */}
                {previewLayout === 'split' && (
                  <div className="xl:col-span-5 bg-[#F9FBFD]/95 dark:bg-[#101722]/95 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl overflow-hidden flex flex-col">
                    <div className="px-4 py-3 border-b border-slate-200/75 dark:border-slate-800 flex items-center justify-between">
                      <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900">
                        <button
                          type="button"
                          onClick={() => setInspectorTab('text')}
                          className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                            inspectorTab === 'text'
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          Compiled Text
                        </button>
                        <button
                          type="button"
                          onClick={() => setInspectorTab('template')}
                          className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                            inspectorTab === 'template'
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          Template
                        </button>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        Live Synced
                      </span>
                    </div>

                    <div className="p-4 space-y-4 max-h-[540px] overflow-y-auto text-xs">
                      {inspectorTab === 'text' ? (
                        compilerFlavor === 'topical' && compiledTopicalPack ? (
                          <div className="space-y-4">
                            <div className="space-y-1.5">
                              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                Pack Title
                              </label>
                              <input
                                type="text"
                                value={compiledTopicalPack.title}
                                onChange={(e) =>
                                  setCompiledTopicalPack({ ...compiledTopicalPack, title: e.target.value })
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold"
                              />
                            </div>
                            <div className="space-y-1.5">
                              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                Overview Summary
                              </label>
                              <textarea
                                rows={3}
                                value={compiledTopicalPack.overviewSummary}
                                onChange={(e) =>
                                  setCompiledTopicalPack({ ...compiledTopicalPack, overviewSummary: e.target.value })
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 leading-relaxed"
                              />
                            </div>
                            <div className="space-y-2">
                              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                Questions &amp; Sticky Notes ({compiledTopicalPack.questions.length})
                              </div>
                              {compiledTopicalPack.questions.map((q, qIdx) => (
                                <div
                                  key={q.id || qIdx}
                                  className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5"
                                >
                                  <div className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                                    [{q.year}] {q.questionNumber} · {q.paperVariant}
                                  </div>
                                  <textarea
                                    rows={2}
                                    value={q.questionText}
                                    onChange={(e) => {
                                      const next = [...compiledTopicalPack.questions];
                                      next[qIdx] = { ...q, questionText: e.target.value };
                                      setCompiledTopicalPack({ ...compiledTopicalPack, questions: next });
                                    }}
                                    className="w-full px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                                  />
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : compiledSpec ? (
                          <div className="space-y-4">
                            <div className="space-y-1.5">
                              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                Title & Chapter Badge
                              </label>
                              <div className="grid grid-cols-3 gap-2">
                                <input
                                  type="text"
                                  value={compiledSpec.chapterBadge}
                                  onChange={(e) =>
                                    setCompiledSpec({ ...compiledSpec, chapterBadge: e.target.value })
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                                />
                                <input
                                  type="text"
                                  value={compiledSpec.title}
                                  onChange={(e) =>
                                    setCompiledSpec({ ...compiledSpec, title: e.target.value })
                                  }
                                  className="col-span-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold"
                                />
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                Core Definition
                              </label>
                              <textarea
                                rows={3}
                                value={compiledSpec.coreDefinition}
                                onChange={(e) =>
                                  setCompiledSpec({ ...compiledSpec, coreDefinition: e.target.value })
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 leading-relaxed"
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                Formula / Core Principle
                              </label>
                              <input
                                type="text"
                                value={compiledSpec.formulaOrPrinciple}
                                onChange={(e) =>
                                  setCompiledSpec({ ...compiledSpec, formulaOrPrinciple: e.target.value })
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                Real-World Case Study ({compiledSpec.realWorldCaseStudy.title})
                              </label>
                              <textarea
                                rows={3}
                                value={compiledSpec.realWorldCaseStudy.narrative}
                                onChange={(e) =>
                                  setCompiledSpec({
                                    ...compiledSpec,
                                    realWorldCaseStudy: {
                                      ...compiledSpec.realWorldCaseStudy,
                                      narrative: e.target.value,
                                    },
                                  })
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 leading-relaxed"
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                Scholar&apos;s Lens Quote
                              </label>
                              <textarea
                                rows={2}
                                value={compiledSpec.scholarsLens.quoteOrPrinciple}
                                onChange={(e) =>
                                  setCompiledSpec({
                                    ...compiledSpec,
                                    scholarsLens: {
                                      ...compiledSpec.scholarsLens,
                                      quoteOrPrinciple: e.target.value,
                                    },
                                  })
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                              />
                            </div>

                            {compiledSpec.stickyNotes && compiledSpec.stickyNotes.length > 0 && (
                              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                  Pinned Sticky Notes ({compiledSpec.stickyNotes.length})
                                </div>
                                {compiledSpec.stickyNotes.map((sn, snIdx) => (
                                  <div
                                    key={sn.id || snIdx}
                                    className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5"
                                  >
                                    <div className="font-mono text-[10px] font-semibold text-teal-700 dark:text-teal-300 uppercase">
                                      {sn.kind.replace('_', ' ')} {sn.year ? `· ${sn.year}` : ''}
                                    </div>
                                    <input
                                      type="text"
                                      value={sn.title}
                                      onChange={(e) => {
                                        const next = [...(compiledSpec.stickyNotes || [])];
                                        next[snIdx] = { ...sn, title: e.target.value };
                                        setCompiledSpec({ ...compiledSpec, stickyNotes: next });
                                      }}
                                      className="w-full px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-semibold"
                                    />
                                    <textarea
                                      rows={2}
                                      value={sn.content}
                                      onChange={(e) => {
                                        const next = [...(compiledSpec.stickyNotes || [])];
                                        next[snIdx] = { ...sn, content: e.target.value };
                                        setCompiledSpec({ ...compiledSpec, stickyNotes: next });
                                      }}
                                      className="w-full px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                                    />
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : null
                      ) : (
                        <div className="space-y-2.5">
                          <div className="text-slate-500 dark:text-slate-400">
                            Switch color template immediately without losing your compiled questions, 60/40 margin sheet, or text:
                          </div>
                          {compilerFlavor === 'topical'
                            ? TOPICAL_TEMPLATES.map((tpl) => (
                                <button
                                  key={tpl.id}
                                  type="button"
                                  onClick={() => handleSwitchTopicalTemplate(tpl.id)}
                                  className={`w-full text-left p-3 rounded-xl border transition-colors ${
                                    compiledTopicalPack?.templateId === tpl.id
                                      ? 'bg-indigo-500/12 border-indigo-500/60 text-slate-900 dark:text-white'
                                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100/60 dark:hover:bg-slate-800/50'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 font-semibold">
                                    <span className={`w-3.5 h-3.5 rounded-full bg-gradient-to-br ${tpl.swatch}`} />
                                    {tpl.name}
                                  </div>
                                  <div className="text-[11px] opacity-80 mt-0.5">{tpl.subtitle}</div>
                                </button>
                              ))
                            : ILLUSTRATED_TEMPLATES.map((tpl) => (
                                <button
                                  key={tpl.id}
                                  type="button"
                                  onClick={() => handleSwitchTemplate(tpl.id)}
                                  className={`w-full text-left p-3 rounded-xl border transition-colors ${
                                    compiledSpec?.templateId === tpl.id
                                      ? 'bg-teal-500/12 border-teal-500/50 text-slate-900 dark:text-white'
                                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100/60 dark:hover:bg-slate-800/50'
                                  }`}
                                >
                                  <div className="font-semibold">{tpl.name}</div>
                                  <div className="text-[11px] opacity-80 mt-0.5">{tpl.subtitle}</div>
                                </button>
                              ))}
                        </div>
                      )}
                    </div>

                    {/* AI Edit Chat inside Left Inspector */}
                    <div className="border-t border-slate-200/80 dark:border-slate-800 bg-[#F4F8FA]/80 dark:bg-[#0D141F]/90 p-4 space-y-3">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-teal-500" />
                        Ask AI to Edit Text or Change Template
                      </div>

                      {editLog.length > 0 && (
                        <div className="max-h-36 overflow-y-auto space-y-2 pr-1">
                          {editLog.map((entry, idx) => (
                            <div
                              key={idx}
                              className={`text-[11px] px-3 py-2 rounded-xl ${
                                entry.role === 'user'
                                  ? 'bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950 ml-6'
                                  : 'bg-white dark:bg-[#141D2B] border border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-300 mr-4'
                              }`}
                            >
                              {entry.text}
                            </div>
                          ))}
                        </div>
                      )}

                      <form onSubmit={handleEditViaAi} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editInstruction}
                          onChange={(e) => setEditInstruction(e.target.value)}
                          placeholder={
                            compilerFlavor === 'topical'
                              ? 'e.g. Expand 2026 sticky note bullets, or switch to Sunset Berry…'
                              : 'e.g. Add a sticky note with a 2026 question or Economist statistic…'
                          }
                          className="flex-1 px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                        />
                        <button
                          type="submit"
                          disabled={applyingEdit || !editInstruction.trim()}
                          className="px-3.5 py-2 rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 disabled:opacity-50 text-xs font-medium inline-flex items-center gap-1 shrink-0"
                        >
                          {applyingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                          Apply
                        </button>
                      </form>
                    </div>
                  </div>
                )}

                {/* RIGHT PANE (or FULL): Combined Preview */}
                <div className={`${previewLayout === 'split' ? 'xl:col-span-7' : 'xl:col-span-12'} space-y-4`}>
                  {compilerFlavor === 'topical' && compiledTopicalPack ? (
                    <TopicalPackCanvas
                      pack={compiledTopicalPack}
                      onSwitchTemplate={handleSwitchTopicalTemplate}
                      onUpdatePack={(patch) =>
                        setCompiledTopicalPack((prev) => (prev ? { ...prev, ...patch } : prev))
                      }
                    />
                  ) : compiledSpec ? (
                    <IllustratedNoteCanvas
                      spec={compiledSpec}
                      onUpdateSpec={(patch) =>
                        setCompiledSpec((prev) => (prev ? { ...prev, ...patch } : prev))
                      }
                    />
                  ) : null}

                  {previewLayout === 'full' && (
                    <form
                      onSubmit={handleEditViaAi}
                      className="bg-[#F9FBFD]/95 dark:bg-[#101722]/95 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center gap-3"
                    >
                      <span className="text-xs font-semibold text-teal-700 dark:text-teal-300 flex items-center gap-1.5 shrink-0">
                        <Sparkles className="w-3.5 h-3.5" />
                        Edit Preview:
                      </span>
                      <input
                        type="text"
                        value={editInstruction}
                        onChange={(e) => setEditInstruction(e.target.value)}
                        placeholder="Ask AI to edit any question, sticky note, or switch color template…"
                        className="flex-1 min-w-[220px] px-3.5 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={applyingEdit || !editInstruction.trim()}
                        className="px-4 py-2 rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 disabled:opacity-50 text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
                      >
                        {applyingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                        Update Preview
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </div>
          )}

          {!activeCompiledPayload && !compiling && (
            <div className="bg-[#F9FBFD]/80 dark:bg-[#101722]/85 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
              <BookOpen className="w-8 h-8 text-teal-500 mx-auto" />
              <h3 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100">
                {compilerFlavor === 'topical'
                  ? 'Ready to Compile 2026 → 2020 Topical Questions & Sticky-Note Mark Schemes'
                  : 'Ready to Compile Textbook-Grade Illustrated Notes'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
                {compilerFlavor === 'topical'
                  ? 'Pick a subject, enter a syllabus topic, and select any of the 6 colorful sticky-note templates. Questions are extracted with 2026 first down to 2020 last, paired alongside year-stamped sticky-note mark schemes.'
                  : 'Pick a subject and enter any syllabus topic above (or click one of the starter topics). AI compiles the text directly onto an illustrated spread with tables, SVG diagrams, Scholar’s Lens, and Cambridge Mark Scheme notes.'}
              </p>
            </div>
          )}
        </div>
      ) : (
        /* SAVED NOTES ARCHIVE */
        <div className="space-y-5">
          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search notes by title, topic, or content…"
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800"
              />
            </div>
            <select
              value={filterSubject}
              onChange={(e) => setFilterSubject(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800"
            >
              <option value="">All Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800"
            >
              <option value="">All Categories</option>
              {NOTE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Notes List */}
            <div className="lg:col-span-4 bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-4 space-y-2 max-h-[68vh] overflow-y-auto">
              {notes.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <StickyNote className="w-7 h-7 mx-auto text-slate-400" />
                  <p className="text-xs text-slate-500">
                    No notes stored matching your filter. Compile illustrated notes or save notes from anywhere in your workspace.
                  </p>
                </div>
              ) : (
                notes.map((n) => {
                  const subj = subjects.find((s) => s.id === n.subject_id);
                  return (
                    <button
                      key={n.id}
                      onClick={() => {
                        setCreatingNew(false);
                        setEditing(false);
                        setSelectedNote(n);
                        setArchiveViewFormat(n.illustrated_note_json ? 'illustrated' : 'markdown');
                      }}
                      className={`w-full text-left p-3.5 rounded-lg border transition-colors ${
                        selectedNote?.id === n.id && !creatingNew
                          ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                          : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-100/75 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="text-sm font-medium text-slate-800 dark:text-slate-100 line-clamp-1">
                        {n.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5 mt-1">
                        <span>{subj ? subj.code : 'General'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{n.illustrated_note_json ? 'Illustrated Spread' : n.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateShort(n.updated_at)}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Note Detail / Editor */}
            <div className="lg:col-span-8 bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6">
              {editing ? (
                <form onSubmit={handleSaveManual} className="space-y-4">
                  <h3 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100">
                    {creatingNew ? 'Create New Study Note' : 'Edit Study Note'}
                  </h3>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="Note title"
                    className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <select
                      value={formSubjectId}
                      onChange={(e) => setFormSubjectId(e.target.value)}
                      className="px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                    >
                      <option value="">General / Cross-Subject</option>
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={formTopic}
                      onChange={(e) => setFormTopic(e.target.value)}
                      placeholder="Syllabus topic"
                      className="px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                    />
                    <select
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value as NoteCategory)}
                      className="px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                    >
                      {NOTE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    rows={12}
                    required
                    value={formContent}
                    onChange={(e) => setFormContent(e.target.value)}
                    placeholder="Write Markdown notes…"
                    className="w-full p-3.5 text-sm leading-relaxed rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(false);
                        setCreatingNew(false);
                      }}
                      className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200/80 dark:border-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800"
                    >
                      Save Note
                    </button>
                  </div>
                </form>
              ) : !selectedNote ? (
                <div className="py-16 text-center text-sm text-slate-500">
                  Select a note from the left or switch to “AI Notes Compiler” to generate an illustrated study spread.
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200/65 dark:border-slate-800">
                    <div>
                      <h2 className="text-2xl font-semibold font-display text-slate-800 dark:text-slate-100">
                        {selectedNote.title}
                      </h2>
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 mt-1">
                        <span>{subjects.find((s) => s.id === selectedNote.subject_id)?.name || 'General'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{selectedNote.topic || 'General'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{selectedNote.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>Updated {formatDateShort(selectedNote.updated_at)}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {selectedParsedJson && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setArchiveViewFormat((v) => (v === 'illustrated' ? 'markdown' : 'illustrated'))
                            }
                            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100/75 dark:hover:bg-slate-800"
                          >
                            {archiveViewFormat === 'illustrated'
                              ? 'View Text Only'
                              : selectedIsTopical
                              ? 'View Topical Sticky-Note Template'
                              : 'View Illustrated Spread'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openNoteInCompiler(selectedNote, selectedParsedJson)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Edit Text / Template
                          </button>
                        </>
                      )}
                      {!selectedParsedJson && (
                        <button
                          onClick={() => startEditNote(selectedNote)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100/75 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                      )}
                      <button
                        onClick={() => handleDelete(selectedNote.id)}
                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {selectedParsedJson && archiveViewFormat === 'illustrated' ? (
                    selectedIsTopical && selectedTopicalPack ? (
                      <TopicalPackCanvas
                        pack={selectedTopicalPack}
                        onSwitchTemplate={(nextTpl) =>
                          persistArchiveSpecPatch(selectedNote, { ...selectedTopicalPack, templateId: nextTpl })
                        }
                        onUpdatePack={(patch) =>
                          persistArchiveSpecPatch(selectedNote, { ...selectedTopicalPack, ...patch })
                        }
                      />
                    ) : selectedNoteSpec ? (
                      <IllustratedNoteCanvas
                        spec={selectedNoteSpec}
                        onUpdateSpec={(patch) =>
                          persistArchiveSpecPatch(selectedNote, { ...selectedNoteSpec, ...patch })
                        }
                      />
                    ) : (
                      <MarkdownView content={selectedNote.content} />
                    )
                  ) : (
                    <MarkdownView content={selectedNote.content} />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
