import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Brain,
  CalendarRange,
  Clock,
  FileCheck2,
  GraduationCap,
  Layers,
  PenTool,
  PlaySquare,
  Plus,
  Sparkles,
  StickyNote,
  X,
} from 'lucide-react';
import { DashboardSummary, Subject } from '../types';
import { apiFetch, formatDateShort } from '../utils/api';

export type WorkspaceRoute =
  | { view: 'dashboard' }
  | { view: 'subject'; subjectId: string; tab?: 'library' | 'syllabus' | 'past_papers' | 'extra' }
  | { view: 'essay'; subjectId?: string; essayId?: string }
  | { view: 'planner' }
  | { view: 'lectures' }
  | { view: 'notes'; mode?: 'compiler' | 'archive'; subjectId?: string }
  | { view: 'english' }
  | { view: 'exam_tips' }
  | { view: 'iq_games' }
  | { view: 'focus' };

interface DashboardViewProps {
  summary: DashboardSummary | null;
  isBreakActive?: boolean;
  onNavigate: (route: WorkspaceRoute) => void;
  onOpenAssistant: () => void;
  onRefresh: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  summary,
  isBreakActive = false,
  onNavigate,
  onOpenAssistant,
  onRefresh,
}) => {
  const [showAddSubject, setShowAddSubject] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newColor, setNewColor] = useState('#0F766E');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const subjects = summary?.subjects || [];
  const totals = summary?.totals || {
    documents: 0,
    notes: 0,
    essaysCompleted: 0,
    essaysInProgress: 0,
    lectures: 0,
    focusMinutes: 0,
    iqGamesPlayed: 0,
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim() || !newName.trim()) return;
    setCreating(true);
    setError('');
    try {
      const created = await apiFetch<Subject>('/api/subjects', {
        method: 'POST',
        body: JSON.stringify({
          code: newCode.trim(),
          name: newName.trim(),
          description: newDesc.trim(),
          accent_color: newColor,
        }),
      });
      setShowAddSubject(false);
      setNewCode('');
      setNewName('');
      setNewDesc('');
      onRefresh();
      onNavigate({ view: 'subject', subjectId: created.id });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const secondarySections = [
    {
      title: 'Intelligent AI Study Planner',
      desc: 'Chat with an AI planner that analyses your three syllabi and exam dates to illustrate your monthly goals and sync a live checklist.',
      meta: 'Planner chat · Illustrated monthly goals',
      icon: CalendarRange,
      actionLabel: 'Open Planner Chat',
      onClick: () => onNavigate({ view: 'planner' }),
    },
    {
      title: 'AI Essay Writing & Exam Practice',
      desc: '7-step Cambridge practice workflow from past-paper selection and marking analysis to colour-coded drafting and review.',
      meta: `${totals.essaysCompleted} completed · ${totals.essaysInProgress} in progress`,
      icon: PenTool,
      actionLabel: 'Open Essay Studio',
      onClick: () => onNavigate({ view: 'essay' }),
    },
    {
      title: 'Vocabulary & English Writing',
      desc: 'Upload your vocabulary book PDFs for engaging AI-taught word lessons, essay word coaching, and British academic phrasing.',
      meta: 'Uploaded vocab books · AI tutor & essay recommendations',
      icon: BookOpen,
      actionLabel: 'Open Vocabulary & Writing',
      onClick: () => onNavigate({ view: 'english' }),
    },
    {
      title: 'Examination Tips & Strategies',
      desc: 'Cambridge AS Level command words, AO1/AO2/AO3 balance, paper timings, and interactive mark pacing.',
      meta: '9708 · 9488 · 9694 paper guidance',
      icon: GraduationCap,
      actionLabel: 'View Strategies',
      onClick: () => onNavigate({ view: 'exam_tips' }),
    },
    {
      title: 'Lecture Library',
      desc: 'Organised YouTube lecture playlists with embedded playback and AI-generated Cambridge revision summaries.',
      meta: `${totals.lectures} saved lectures`,
      icon: PlaySquare,
      actionLabel: 'Open Lectures',
      onClick: () => onNavigate({ view: 'lectures' }),
    },
    {
      title: 'AI Notes Compiler & Archive',
      desc: 'Compile textbook-style illustrated study spreads onto selectable SVG templates, refine text or layout together, and save straight into any subject folder.',
      meta: `${totals.notes} stored notes · Illustrative templates`,
      icon: StickyNote,
      actionLabel: 'Open Notes Studio',
      onClick: () => onNavigate({ view: 'notes', mode: 'compiler' }),
    },
    {
      title: 'IQ Level Games',
      desc: 'Fun visual IQ arcade challenges plus a Studied Topic Quiz Showdown synced strictly to topics you tick in your Study Planner—unlocked on Focus Break.',
      meta: `${isBreakActive ? 'Break active · Unlocked' : 'Locked until Focus Break'} · ${totals.iqGamesPlayed} rounds played`,
      icon: Brain,
      actionLabel: isBreakActive ? 'Play IQ Level Games' : 'View Break Gate',
      onClick: () => onNavigate({ view: 'iq_games' }),
    },
    {
      title: 'Focus Timer',
      desc: 'Distraction-free study session timer with presets, goal tracking, and logged revision history.',
      meta: `${totals.focusMinutes} minutes logged`,
      icon: Clock,
      actionLabel: 'Open Timer',
      onClick: () => onNavigate({ view: 'focus' }),
    },
    {
      title: 'AI Study Assistant',
      desc: 'Ask questions grounded directly in your uploaded textbooks, syllabi, mark schemes, and personal notes.',
      meta: 'Resource-first citations · Gemini powered',
      icon: Sparkles,
      actionLabel: 'Ask Assistant',
      onClick: onOpenAssistant,
    },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-10">
      {/* Editorial Hero Header */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="space-y-2 max-w-2xl">
          <div className="text-xs font-medium text-teal-700 dark:text-teal-400">
            Cambridge Assessment International Education · AS Level Preparation
          </div>
          <h1 className="text-3xl sm:text-4xl font-semibold font-display text-slate-800 dark:text-slate-100 tracking-tight text-balance">
            Personal Study Workspace
          </h1>
          <p className="text-[15px] text-slate-600 dark:text-slate-400 leading-relaxed">
            Organise syllabi, textbooks, and past-paper mark schemes, practise structured examination essays, and build lasting revision notes across your subjects.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-6 text-sm bg-[#F9FBFD]/85 dark:bg-[#101722]/90 backdrop-blur-xs border border-slate-200/80 dark:border-slate-800/80 rounded-2xl px-5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Stored Resources</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-800 dark:text-slate-100">
              {totals.documents}
            </div>
          </div>
          <div className="h-8 w-px bg-slate-200/80 dark:bg-slate-800" />
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Essays Completed</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-800 dark:text-slate-100">
              {totals.essaysCompleted}
            </div>
          </div>
          <div className="h-8 w-px bg-slate-200/80 dark:bg-slate-800" />
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Saved Notes</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-800 dark:text-slate-100">
              {totals.notes}
            </div>
          </div>
          <div className="h-8 w-px bg-slate-200/80 dark:bg-slate-800" />
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Focus Logged</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-teal-700 dark:text-teal-400">
              {totals.focusMinutes}m
            </div>
          </div>
        </div>
      </section>

      {/* Three Prominent Subject Cards */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
              AS Level Subjects
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Dedicated libraries, syllabus trees, past papers (2021–2026), and AI practice per subject
            </p>
          </div>
          <button
            onClick={() => setShowAddSubject(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-xl border border-slate-200/90 dark:border-slate-700 bg-[#F9FBFD] dark:bg-[#131B24] text-slate-700 dark:text-slate-300 hover:border-teal-500/40 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Subject
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {subjects.map((subj) => (
            <div
              key={subj.id}
              className="group bg-[#F9FBFD] dark:bg-[#101722]/90 backdrop-blur-xs border border-slate-200/80 dark:border-slate-800/80 rounded-2xl overflow-hidden flex flex-col transition-all duration-200 hover:border-teal-500/35 shadow-[0_1px_3px_rgba(15,23,42,0.03)] hover:shadow-md"
            >
              <div className="relative h-44 bg-slate-100 dark:bg-slate-900 overflow-hidden">
                <img
                  src={subj.image_path}
                  alt={`${subj.name} (${subj.code}) study studio`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-900/20 to-transparent" />
                <div className="absolute bottom-3.5 left-4 right-4 flex items-end justify-between gap-3">
                  <div>
                    <div className="text-xs font-mono text-white/85 tabular-nums">
                      Cambridge AS · {subj.code}
                    </div>
                    <h3 className="text-2xl font-semibold font-display text-white leading-tight">
                      {subj.name}
                    </h3>
                  </div>
                </div>
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
                  {subj.description}
                </p>

                <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-200/70 dark:border-slate-800/80 text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Resources</div>
                    <div className="font-mono font-semibold text-sm text-slate-800 dark:text-slate-100 tabular-nums mt-0.5">
                      {subj.stats?.documents ?? 0}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Past Papers</div>
                    <div className="font-mono font-semibold text-sm text-slate-800 dark:text-slate-100 tabular-nums mt-0.5">
                      {subj.stats?.past_papers ?? 0}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Syllabus Topics</div>
                    <div className="font-mono font-semibold text-sm text-slate-800 dark:text-slate-100 tabular-nums mt-0.5">
                      {subj.stats?.syllabus_topics ?? 0}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => onNavigate({ view: 'subject', subjectId: subj.id })}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 transition-colors whitespace-nowrap"
                  >
                    Open Workspace
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => onNavigate({ view: 'essay', subjectId: subj.id })}
                    className="px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    Essay Practice
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Study Modules & Academic Tools */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
            Study Studios & Academic Tools
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Essay practice, lectures, centralised AI notes, academic English mastery, and timed cognitive break games
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {secondarySections.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.title}
                onClick={item.onClick}
                className="text-left bg-[#F9FBFD] dark:bg-[#101722]/90 backdrop-blur-xs border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-5 flex flex-col justify-between space-y-4 hover:border-teal-500/35 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-sm transition-all duration-200 group"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="p-2 rounded-xl bg-teal-500/10 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300">
                      <Icon className="w-4 h-4" />
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-600 group-hover:translate-x-0.5 transition-all" />
                  </div>
                  <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.desc}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400 truncate">{item.meta}</span>
                  <span className="font-medium text-teal-700 dark:text-teal-400 shrink-0 ml-2">
                    {item.actionLabel}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recent Activity Strip (Real DB items only) */}
      {summary && (summary.recentEssays.length > 0 || summary.recentNotes.length > 0) && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
          <div className="bg-[#F9FBFD] dark:bg-[#101722]/90 backdrop-blur-xs border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                Recent Essay Practice
              </h3>
              <button
                onClick={() => onNavigate({ view: 'essay' })}
                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
              >
                View All
              </button>
            </div>
            {summary.recentEssays.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-4">No essay sessions started yet.</p>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
                {summary.recentEssays.map((es) => (
                  <button
                    key={es.id}
                    onClick={() => onNavigate({ view: 'essay', subjectId: es.subject_id, essayId: es.id })}
                    className="w-full text-left py-3 hover:bg-slate-100/70 dark:hover:bg-slate-800/40 px-2 -mx-2 rounded-xl transition-colors"
                  >
                    <div className="text-sm font-medium text-slate-800 dark:text-slate-100 line-clamp-1">
                      {es.question_text}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-1">
                      <span>{es.year} {es.session}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{es.marks} marks</span>
                      <span aria-hidden="true">·</span>
                      <span>{es.status === 'completed' ? 'Completed' : 'In Progress'}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#F9FBFD] dark:bg-[#101722]/90 backdrop-blur-xs border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Layers className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                Recently Stored Notes
              </h3>
              <button
                onClick={() => onNavigate({ view: 'notes' })}
                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
              >
                View All
              </button>
            </div>
            {summary.recentNotes.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-4">No saved notes yet.</p>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
                {summary.recentNotes.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => onNavigate({ view: 'notes' })}
                    className="w-full text-left py-3 hover:bg-slate-100/70 dark:hover:bg-slate-800/40 px-2 -mx-2 rounded-xl transition-colors"
                  >
                    <div className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">
                      {n.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-1">
                      <span>{n.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{n.topic}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateShort(n.updated_at)}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Add Subject Modal (Extensibility) */}
      {showAddSubject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100">
                Add Cambridge AS Subject
              </h3>
              <button
                onClick={() => setShowAddSubject(false)}
                className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSubject} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Syllabus Code
                </label>
                <input
                  type="text"
                  required
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="e.g. 9093"
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Subject Name
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. English Language"
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Scope of AS Level topics and examination components…"
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Accent Colour
                </label>
                <div className="flex items-center gap-2">
                  {['#0D9488', '#0284C7', '#4F46E5', '#B45309', '#9F1239'].map((hex) => (
                    <button
                      type="button"
                      key={hex}
                      onClick={() => setNewColor(hex)}
                      className={`w-7 h-7 rounded-full border-2 ${
                        newColor === hex ? 'border-slate-800 dark:border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
              {error && <p className="text-xs text-red-600">{error}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddSubject(false)}
                  className="px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-medium rounded-xl bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {creating ? 'Creating…' : 'Create Subject'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
