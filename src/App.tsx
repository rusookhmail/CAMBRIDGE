import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Brain,
  CalendarRange,
  Clock,
  GraduationCap,
  HardDrive,
  Home,
  Menu,
  Moon,
  PenTool,
  PlaySquare,
  Search,
  Sparkles,
  StickyNote,
  Sun,
  X,
} from 'lucide-react';
import { DashboardSummary, StudyDocument, Subject } from './types';
import { apiFetch, onApiMutation } from './utils/api';
import { checkAndAutoRestoreFromVault, scheduleBrowserVaultMirror } from './utils/browserVault';
import { BackupModal } from './components/BackupModal';
import { DocumentViewerModal } from './components/DocumentViewerModal';
import { FocusStudioView, SidebarFocusWidget, useFocusTimer } from './components/FocusTimerWidget';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { StudyAssistantDrawer } from './components/StudyAssistantDrawer';
import { DashboardView, WorkspaceRoute } from './views/DashboardView';
import { EnglishWritingView } from './views/EnglishWritingView';
import { EssayStudioView } from './views/EssayStudioView';
import { ExamTipsView } from './views/ExamTipsView';
import { IqGamesView } from './views/IqGamesView';
import { LectureLibraryView } from './views/LectureLibraryView';
import { NotesLibraryView } from './views/NotesLibraryView';
import { StudyPlannerView } from './views/StudyPlannerView';
import { SubjectWorkspaceView } from './views/SubjectWorkspaceView';

export default function App() {
  const [route, setRoute] = useState<WorkspaceRoute>({ view: 'dashboard' });
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cantabrigia-theme') !== 'light';
    } catch {
      return true;
    }
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [autoRestoring, setAutoRestoring] = useState(false);
  const [autoRestoreNotice, setAutoRestoreNotice] = useState<string | null>(null);
  const [viewingDocument, setViewingDocument] = useState<StudyDocument | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('cantabrigia-theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage restrictions
    }
  }, [darkMode]);

  const loadDashboard = useCallback(async () => {
    try {
      const data = await apiFetch<DashboardSummary>('/api/dashboard');
      setSummary(data);
      scheduleBrowserVaultMirror(2500);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    return onApiMutation(() => {
      scheduleBrowserVaultMirror(3000);
    });
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      setAutoRestoring(true);
      const result = await checkAndAutoRestoreFromVault();
      if (!active) return;
      setAutoRestoring(false);
      if (result.restored) {
        setAutoRestoreNotice(
          `Restored ${result.documents ?? 0} resources, ${result.notes ?? 0} notes, and ${result.restoredFiles ?? 0} uploaded files automatically after redeploy.`
        );
        await loadDashboard();
        return;
      }
      await loadDashboard();
    })();
    return () => {
      active = false;
    };
  }, [loadDashboard]);

  // Keyboard shortcut Cmd/Ctrl+K for global search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const focusTimer = useFocusTimer(loadDashboard);

  const subjects: Subject[] = summary?.subjects || [];
  const activeSubject: Subject | null =
    route.view === 'subject'
      ? subjects.find((s) => s.id === route.subjectId) || null
      : route.view === 'essay' && route.subjectId
      ? subjects.find((s) => s.id === route.subjectId) || null
      : null;

  const contextLabel = (() => {
    switch (route.view) {
      case 'dashboard':
        return 'Main Study Overview';
      case 'subject':
        return activeSubject ? `${activeSubject.name} (${activeSubject.code})` : 'Subject Workspace';
      case 'essay':
        return activeSubject ? `Essay Practice · ${activeSubject.name}` : 'AI Essay Practice Studio';
      case 'planner':
        return 'AI Study Planner';
      case 'lectures':
        return 'Lecture Library';
      case 'notes':
        return 'Stored AI Notes';
      case 'english':
        return 'Vocabulary & Academic English';
      case 'exam_tips':
        return 'Examination Tips & Strategies';
      case 'iq_games':
        return 'IQ Level Games';
      case 'focus':
        return 'Focus Timer';
    }
  })();

  const handleOpenDocumentById = async (docId: string) => {
    try {
      const results = await apiFetch<{ documents: StudyDocument[] }>(
        `/api/documents/search?q=`
      ).catch(() => null);
      void results;
      // Search across subjects to find the document metadata
      for (const s of subjects) {
        const list = await apiFetch<StudyDocument[]>(`/api/subjects/${s.id}/documents`);
        const match = list.find((d) => d.id === docId);
        if (match) {
          setViewingDocument(match);
          return;
        }
      }
    } catch {
      // ignore
    }
  };

  const handleSaveSummaryToNotes = async (doc: StudyDocument, summaryText: string) => {
    await apiFetch('/api/notes', {
      method: 'POST',
      body: JSON.stringify({
        subject_id: doc.subject_id,
        topic: doc.category,
        category: 'AI Summary',
        title: `Summary: ${doc.title}`,
        content: summaryText,
        source_ref: doc.title,
      }),
    });
    loadDashboard();
  };

  const navigateTo = (next: WorkspaceRoute) => {
    setRoute(next);
    setMobileNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navItemClass = (isActive: boolean) =>
    `w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium rounded-xl transition-all duration-150 whitespace-nowrap ${
      isActive
        ? 'bg-teal-600/12 text-teal-800 dark:bg-teal-500/18 dark:text-teal-300 shadow-[inset_0_0_0_1px_rgba(13,148,136,0.2)]'
        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/55 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
    }`;

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between p-4 space-y-6">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-1.5">
          <button
            onClick={() => navigateTo({ view: 'dashboard' })}
            className="text-left text-lg font-semibold font-display tracking-tight text-slate-800 dark:text-slate-100 whitespace-nowrap hover:text-teal-700 dark:hover:text-teal-300 transition-colors"
          >
            CambridgeAI
          </button>
          <button
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="space-y-5">
          <div className="space-y-1">
            <button onClick={() => navigateTo({ view: 'dashboard' })} className={navItemClass(route.view === 'dashboard')}>
              <Home className="w-4 h-4 shrink-0" />
              <span>Dashboard</span>
            </button>
          </div>

          <div className="space-y-1">
            <div className="px-3 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              AS Level Subjects
            </div>
            {subjects.map((subj) => {
              const active = route.view === 'subject' && route.subjectId === subj.id;
              return (
                <button
                  key={subj.id}
                  onClick={() => navigateTo({ view: 'subject', subjectId: subj.id })}
                  className={navItemClass(active)}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: subj.accent_color }}
                  />
                  <span className="truncate">{subj.name}</span>
                  <span className="ml-auto font-mono text-[11px] opacity-70">{subj.code}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-1">
            <div className="px-3 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              Practice & Library
            </div>
            <button onClick={() => navigateTo({ view: 'planner' })} className={navItemClass(route.view === 'planner')}>
              <CalendarRange className="w-4 h-4 shrink-0" />
              <span>AI Study Planner</span>
            </button>
            <button onClick={() => navigateTo({ view: 'essay' })} className={navItemClass(route.view === 'essay')}>
              <PenTool className="w-4 h-4 shrink-0" />
              <span>Essay Practice</span>
            </button>
            <button onClick={() => navigateTo({ view: 'lectures' })} className={navItemClass(route.view === 'lectures')}>
              <PlaySquare className="w-4 h-4 shrink-0" />
              <span>Lecture Library</span>
            </button>
            <button onClick={() => navigateTo({ view: 'notes' })} className={navItemClass(route.view === 'notes')}>
              <StickyNote className="w-4 h-4 shrink-0" />
              <span>Stored AI Notes</span>
            </button>
          </div>

          <div className="space-y-1">
            <div className="px-3 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              Academic Craft & Breaks
            </div>
            <button onClick={() => navigateTo({ view: 'english' })} className={navItemClass(route.view === 'english')}>
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>Vocabulary & English</span>
            </button>
            <button onClick={() => navigateTo({ view: 'exam_tips' })} className={navItemClass(route.view === 'exam_tips')}>
              <GraduationCap className="w-4 h-4 shrink-0" />
              <span>Exam Tips & Strategies</span>
            </button>
            <button
              onClick={() => navigateTo({ view: 'iq_games' })}
              className={navItemClass(route.view === 'iq_games')}
            >
              <Brain className="w-4 h-4 shrink-0" />
              <span>IQ Level Games</span>
            </button>
            <button onClick={() => navigateTo({ view: 'focus' })} className={navItemClass(route.view === 'focus')}>
              <Clock className="w-4 h-4 shrink-0" />
              <span>Focus Timer</span>
            </button>
          </div>
        </nav>
      </div>

      <div className="space-y-3 pt-4 border-t border-slate-200/80 dark:border-slate-800/80">
        <SidebarFocusWidget
          timer={focusTimer}
          onOpenFullTimer={() => navigateTo({ view: 'focus' })}
          onOpenIqGames={() => navigateTo({ view: 'iq_games' })}
        />
        <button
          onClick={() => setBackupOpen(true)}
          className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-xl border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors"
        >
          <span>Backup &amp; Restore</span>
          <HardDrive className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
        </button>
        <button
          onClick={() => setDarkMode((d) => !d)}
          className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-xl border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors"
        >
          <span>{darkMode ? 'Light Mode' : 'Dark Mode'}</span>
          {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-500" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen flex app-soft-canvas text-slate-800 dark:text-slate-100">
      {/* Ambient Non-Human Geometric & Aurora Cosmic Backdrop */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
        <div className="absolute -top-36 -left-28 w-[520px] h-[520px] rounded-full bg-teal-400/18 dark:bg-teal-500/12 blur-[120px] animate-aurora-a" />
        <div className="absolute top-1/3 -right-32 w-[560px] h-[560px] rounded-full bg-sky-400/16 dark:bg-indigo-500/12 blur-[130px] animate-aurora-b" />
        <div className="absolute -bottom-40 left-1/3 w-[480px] h-[480px] rounded-full bg-emerald-400/12 dark:bg-cyan-500/10 blur-[120px] animate-aurora-a" />

        {/* Slow rotating celestial rings & abstract crystal lattice (zero faces/humans) */}
        <svg
          className="absolute -top-24 right-[8%] w-[460px] h-[460px] text-teal-600/10 dark:text-teal-300/10 animate-orbit-slow"
          viewBox="0 0 400 400"
          fill="none"
        >
          <circle cx="200" cy="200" r="165" stroke="currentColor" strokeWidth="0.9" strokeDasharray="6 10" />
          <circle cx="200" cy="200" r="120" stroke="currentColor" strokeWidth="0.7" strokeDasharray="3 8" />
          <ellipse cx="200" cy="200" rx="185" ry="72" transform="rotate(-24 200 200)" stroke="currentColor" strokeWidth="0.8" />
          <circle cx="365" cy="200" r="3.5" fill="currentColor" />
          <circle cx="80" cy="200" r="2.5" fill="currentColor" />
        </svg>

        <svg
          className="hidden md:block absolute bottom-12 left-[22%] w-48 h-48 text-indigo-600/10 dark:text-sky-300/10 animate-float-gentle"
          viewBox="0 0 180 180"
          fill="none"
        >
          <polygon points="90,14 156,52 156,128 90,166 24,128 24,52" stroke="currentColor" strokeWidth="1" />
          <polygon points="90,34 138,62 138,118 90,146 42,118 42,62" stroke="currentColor" strokeWidth="0.7" strokeDasharray="4 6" />
          <line x1="90" y1="14" x2="90" y2="166" stroke="currentColor" strokeWidth="0.6" />
          <line x1="24" y1="52" x2="156" y2="128" stroke="currentColor" strokeWidth="0.6" />
          <line x1="156" y1="52" x2="24" y2="128" stroke="currentColor" strokeWidth="0.6" />
        </svg>
      </div>

      {/* Desktop Left Sidebar */}
      <aside className="relative z-10 hidden lg:block w-64 shrink-0 border-r border-slate-200/80 dark:border-slate-800/80 bg-[#F7FAFC]/90 dark:bg-[#0B111A]/85 backdrop-blur-md sticky top-0 h-screen overflow-y-auto">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex bg-slate-900/50 backdrop-blur-xs">
          <aside className="w-72 max-w-[85vw] bg-[#F7FAFC] dark:bg-[#0B111A] h-full border-r border-slate-200 dark:border-slate-800 overflow-y-auto">
            {sidebarContent}
          </aside>
          <div className="flex-1" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        {/* Top Navigation Bar (3-zone contract) */}
        <header className="sticky top-0 z-30 bg-[#EFF4F6]/80 dark:bg-[#080D14]/80 backdrop-blur-md border-b border-slate-200/75 dark:border-slate-800/80 px-4 sm:px-8 py-3 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 bg-[#F9FBFD] dark:bg-[#131B24]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              <button
                onClick={() => navigateTo({ view: 'dashboard' })}
                className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
              >
                Workspace
              </button>
              <span className="mx-2" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-slate-800 dark:text-slate-100">{contextLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => setSearchOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs rounded-xl bg-[#F8FAFC] dark:bg-[#131B24] border border-slate-200/90 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-teal-500/40 transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden sm:inline">Search Library</span>
              <span className="hidden md:inline font-mono text-[10px] text-slate-400">Ctrl+K</span>
            </button>

            <button
              onClick={() => setAssistantOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Ask Study Assistant
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 p-4 sm:p-8">
          {autoRestoreNotice && (
            <div className="max-w-7xl mx-auto mb-5 px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
              <span>{autoRestoreNotice}</span>
              <button
                onClick={() => setAutoRestoreNotice(null)}
                className="p-1 rounded-md hover:bg-emerald-200/50 dark:hover:bg-emerald-900/50"
                aria-label="Dismiss restore notice"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {(loading && !summary) || autoRestoring ? (
            <div className="max-w-7xl mx-auto py-20 text-center text-sm text-slate-500">
              {autoRestoring
                ? 'Restoring your saved resources and study progress…'
                : 'Loading your Cambridge AS Level workspace…'}
            </div>
          ) : (
            <>
              {route.view === 'dashboard' && (
                <DashboardView
                  summary={summary}
                  isBreakActive={focusTimer.isBreakActive}
                  onNavigate={navigateTo}
                  onOpenAssistant={() => setAssistantOpen(true)}
                  onRefresh={loadDashboard}
                />
              )}

              {route.view === 'subject' && activeSubject && (
                <SubjectWorkspaceView
                  key={activeSubject.id}
                  subject={activeSubject}
                  initialTab={route.tab}
                  onOpenDocument={setViewingDocument}
                  onNavigate={navigateTo}
                  onDataChanged={loadDashboard}
                />
              )}

              {route.view === 'planner' && (
                <StudyPlannerView
                  subjects={subjects}
                  onOpenSubjectSyllabus={(subjectId) =>
                    navigateTo({ view: 'subject', subjectId, tab: 'syllabus' })
                  }
                  onDataChanged={loadDashboard}
                />
              )}

              {route.view === 'essay' && (
                <EssayStudioView
                  subjects={subjects}
                  initialSubjectId={route.subjectId}
                  initialEssayId={route.essayId}
                  onDataChanged={loadDashboard}
                />
              )}

              {route.view === 'lectures' && (
                <LectureLibraryView subjects={subjects} onDataChanged={loadDashboard} />
              )}

              {route.view === 'notes' && (
                <NotesLibraryView
                  subjects={subjects}
                  initialMode={route.mode}
                  initialSubjectId={route.subjectId}
                  onOpenSubjectFolder={(subjectId) =>
                    navigateTo({ view: 'subject', subjectId, tab: 'library' })
                  }
                  onDataChanged={loadDashboard}
                />
              )}

              {route.view === 'english' && <EnglishWritingView />}

              {route.view === 'exam_tips' && <ExamTipsView />}

              {route.view === 'iq_games' && (
                <IqGamesView
                  timer={focusTimer}
                  onOpenFocusTimer={() => navigateTo({ view: 'focus' })}
                  onOpenPlanner={() => navigateTo({ view: 'planner' })}
                  onDataChanged={loadDashboard}
                />
              )}

              {route.view === 'focus' && (
                <FocusStudioView
                  timer={focusTimer}
                  subjects={subjects}
                  onOpenIqGames={() => navigateTo({ view: 'iq_games' })}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <DocumentViewerModal
        document={viewingDocument}
        onClose={() => setViewingDocument(null)}
        onDocumentUpdated={(updated) => setViewingDocument(updated)}
        onSaveSummaryToNotes={handleSaveSummaryToNotes}
      />

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onOpenDocumentById={handleOpenDocumentById}
        onOpenNotes={() => navigateTo({ view: 'notes' })}
      />

      <StudyAssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        activeSubject={activeSubject}
        subjects={subjects}
        contextLabel={contextLabel}
        onOpenDocumentById={handleOpenDocumentById}
        onNoteSaved={loadDashboard}
      />

      <BackupModal
        open={backupOpen}
        onClose={() => setBackupOpen(false)}
        onRestored={() => {
          loadDashboard();
          setRoute({ view: 'dashboard' });
        }}
      />
    </div>
  );
}
