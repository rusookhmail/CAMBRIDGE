import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookmarkPlus,
  Calendar,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  FileText,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { MarkdownView } from '../components/MarkdownView';
import {
  ExamSchedule,
  IllustratedMonthGoal,
  PlannerPayload,
  Subject,
} from '../types';
import { apiFetch, formatDateShort } from '../utils/api';

interface StudyPlannerViewProps {
  subjects: Subject[];
  onOpenSubjectSyllabus: (subjectId: string) => void;
  onDataChanged: () => void;
}

function daysBetween(fromIso: string, toIso: string): number | null {
  if (!fromIso || !toIso) return null;
  const a = new Date(`${fromIso}T00:00:00Z`).getTime();
  const b = new Date(`${toIso}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

function getPhaseStyle(phase: IllustratedMonthGoal['phase']) {
  switch (phase) {
    case 'foundation':
      return { label: 'Foundation Phase', color: '#14B8A6', textClass: 'text-teal-600 dark:text-teal-300' };
    case 'revision':
      return { label: 'Exam Revision Sprint', color: '#F59E0B', textClass: 'text-amber-600 dark:text-amber-300' };
    default:
      return { label: 'Consolidation Phase', color: '#38BDF8', textClass: 'text-sky-600 dark:text-sky-300' };
  }
}

const IllustratedMonthsVisual: React.FC<{
  months: IllustratedMonthGoal[];
  subjects: Subject[];
}> = ({ months, subjects }) => {
  if (!months || months.length === 0) return null;

  const getSubjectColor = (sid: string) => {
    const found = subjects.find((s) => s.id === sid);
    if (found?.accent_color) return found.accent_color;
    if (sid.includes('econ')) return '#0F766E';
    if (sid.includes('islam')) return '#B45309';
    return '#4F46E5';
  };

  return (
    <div className="mt-4 pt-4 border-t border-slate-200/70 dark:border-slate-800/80 space-y-5">
      {/* Visual SVG Constellation Timeline */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span>Monthly Goals Roadmap Illustration</span>
          <span className="font-mono tabular-nums">{months.length} months mapped</span>
        </div>
        <div className="overflow-x-auto pb-1">
          <div className="min-w-[440px] relative pt-2 pb-1">
            <svg
              className="w-full h-16 overflow-visible"
              viewBox={`0 0 ${Math.max(460, months.length * 130)} 64`}
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="planner-arc-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#14B8A6" />
                  <stop offset="50%" stopColor="#38BDF8" />
                  <stop offset="100%" stopColor="#F59E0B" />
                </linearGradient>
              </defs>
              {months.length > 1 && (
                <path
                  d={months
                    .map((_, idx) => {
                      const totalW = Math.max(460, months.length * 130);
                      const x = 44 + (idx * (totalW - 88)) / Math.max(1, months.length - 1);
                      const y = idx % 2 === 0 ? 22 : 34;
                      if (idx === 0) return `M ${x} ${y}`;
                      const prevX = 44 + ((idx - 1) * (totalW - 88)) / Math.max(1, months.length - 1);
                      const prevY = (idx - 1) % 2 === 0 ? 22 : 34;
                      const midX = (prevX + x) / 2;
                      return `C ${midX} ${prevY}, ${midX} ${y}, ${x} ${y}`;
                    })
                    .join(' ')}
                  fill="none"
                  stroke="url(#planner-arc-grad)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  opacity="0.75"
                />
              )}
              {months.map((m, idx) => {
                const totalW = Math.max(460, months.length * 130);
                const x =
                  months.length === 1
                    ? totalW / 2
                    : 44 + (idx * (totalW - 88)) / Math.max(1, months.length - 1);
                const y = idx % 2 === 0 ? 22 : 34;
                const phase = getPhaseStyle(m.phase);
                return (
                  <g key={m.monthKey + idx}>
                    <circle cx={x} cy={y} r="10" fill={phase.color} opacity="0.18" />
                    <circle cx={x} cy={y} r="5.5" fill={phase.color} />
                    <text
                      x={x}
                      y={y + 22}
                      textAnchor="middle"
                      className="fill-slate-600 dark:fill-slate-300 text-[10px] font-medium"
                    >
                      {m.monthLabel.split(' ')[0]} {m.monthLabel.split(' ')[1]?.slice(2) ? `'${m.monthLabel.split(' ')[1].slice(2)}` : ''}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </div>

      {/* Illustrated Monthly Breakdowns */}
      <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
        {months.map((month, idx) => {
          const phase = getPhaseStyle(month.phase);
          const totalShare = Math.max(
            1,
            month.subjectBreakdown.reduce((sum, s) => sum + (s.sharePercent || 0), 0)
          );

          return (
            <div key={month.monthKey + idx} className="py-4 first:pt-1 last:pb-1 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className={`font-semibold ${phase.textClass}`}>{phase.label}</span>
                    <span className="text-slate-400" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      ~{month.targetHours}h target
                    </span>
                  </div>
                  <h4 className="text-base font-semibold font-display text-slate-800 dark:text-slate-100 mt-0.5">
                    {month.monthLabel}
                  </h4>
                </div>
              </div>

              <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                {month.headlineGoal}
              </p>

              {/* Proportional Subject Effort Bar */}
              {month.subjectBreakdown.length > 0 && (
                <div className="space-y-1.5">
                  <div className="w-full h-2.5 rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
                    {month.subjectBreakdown.map((sb, sIdx) => {
                      const widthPct = Math.max(8, Math.round(((sb.sharePercent || 0) / totalShare) * 100));
                      return (
                        <div
                          key={sb.subjectId + sIdx}
                          title={`${sb.subjectName}: ${sb.sharePercent}%`}
                          style={{
                            width: `${widthPct}%`,
                            backgroundColor: getSubjectColor(sb.subjectId),
                          }}
                          className="h-full transition-all duration-300"
                        />
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {month.subjectBreakdown.map((sb, sIdx) => (
                      <span key={sb.subjectId + sIdx} className="inline-flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: getSubjectColor(sb.subjectId) }}
                        />
                        <span className="text-slate-700 dark:text-slate-300 font-medium">
                          {sb.subjectName}
                        </span>
                        <span className="font-mono tabular-nums">{sb.sharePercent}%</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Subject-by-Subject Monthly Goals */}
              <div className="space-y-2 pt-1">
                {month.subjectBreakdown.map((sb, sIdx) => (
                  <div
                    key={sb.subjectId + sIdx}
                    className="flex items-start gap-2.5 text-xs"
                  >
                    <span
                      className="w-2 h-2 rounded-full mt-1.5 shrink-0"
                      style={{ backgroundColor: getSubjectColor(sb.subjectId) }}
                    />
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-slate-800 dark:text-slate-100">
                        <span className="font-semibold">{sb.subjectName}: </span>
                        <span className="text-slate-600 dark:text-slate-300">{sb.monthlyGoal}</span>
                      </div>
                      {sb.keyTopics && sb.keyTopics.length > 0 && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Topics: {sb.keyTopics.join(' · ')}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {month.checkpointTarget && (
                <div className="flex items-start gap-2 text-xs text-teal-700 dark:text-teal-300 pt-1">
                  <Target className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    <span className="font-semibold">Month Checkpoint: </span>
                    {month.checkpointTarget}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const StudyPlannerView: React.FC<StudyPlannerViewProps> = ({
  subjects,
  onOpenSubjectSyllabus,
  onDataChanged,
}) => {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [data, setData] = useState<PlannerPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [sendingChat, setSendingChat] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [savingDates, setSavingDates] = useState(false);
  const [showExamPanel, setShowExamPanel] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [scheduleDraft, setScheduleDraft] = useState<
    Record<string, { exam_date: string; paper_label: string; target_grade: string }>
  >({});
  const [startDate, setStartDate] = useState(todayIso);
  const [hoursPerWeek, setHoursPerWeek] = useState(18);

  const [filterSubject, setFilterSubject] = useState<string>('all');
  const [filterMonth, setFilterMonth] = useState<string>('all');

  const loadPlanner = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await apiFetch<PlannerPayload>('/api/planner');
      setData(payload);

      const nextDraft: Record<string, { exam_date: string; paper_label: string; target_grade: string }> = {};
      const defaultExamYear = new Date().getMonth() >= 7 ? new Date().getFullYear() + 1 : new Date().getFullYear();
      const defaultDates: Record<string, string> = {
        economics: `${defaultExamYear}-05-06`,
        'islamic-studies': `${defaultExamYear}-05-12`,
        'thinking-skills': `${defaultExamYear}-05-18`,
      };

      for (const s of subjects) {
        const saved = payload.examDates.find((e) => e.subject_id === s.id);
        nextDraft[s.id] = {
          exam_date: saved?.exam_date || defaultDates[s.id] || `${defaultExamYear}-05-15`,
          paper_label: saved?.paper_label || 'AS Level Papers 1 & 2',
          target_grade: saved?.target_grade || 'A',
        };
      }
      setScheduleDraft(nextDraft);

      if (payload.activePlan) {
        setStartDate(payload.activePlan.start_date || todayIso);
        setHoursPerWeek(payload.activePlan.hours_per_week || 18);
      }
      if (payload.examDates.length === 0) {
        setShowExamPanel(true);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [subjects, todayIso]);

  useEffect(() => {
    if (subjects.length > 0) loadPlanner();
  }, [subjects, loadPlanner]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [data?.messages?.length, sendingChat]);

  const buildSchedulesArray = (): ExamSchedule[] =>
    subjects
      .map((s) => {
        const entry = scheduleDraft[s.id];
        return {
          subject_id: s.id,
          exam_date: entry?.exam_date || '',
          paper_label: entry?.paper_label || 'All AS Level Papers',
          target_grade: entry?.target_grade || 'A',
          notes: '',
        };
      })
      .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.exam_date));

  const handleSaveDates = async () => {
    setSavingDates(true);
    setError('');
    try {
      const updated = await apiFetch<PlannerPayload>('/api/planner/exams', {
        method: 'PUT',
        body: JSON.stringify({ schedules: buildSchedulesArray() }),
      });
      setData(updated);
      setNotice('Examination dates saved.');
      setTimeout(() => setNotice(''), 2500);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingDates(false);
    }
  };

  const handleGeneratePlan = async () => {
    const schedules = buildSchedulesArray();
    if (schedules.length === 0) {
      setError('Please pick at least one valid exam date before generating your monthly plan.');
      return;
    }
    setGenerating(true);
    setError('');
    try {
      const updated = await apiFetch<PlannerPayload>('/api/planner/generate', {
        method: 'POST',
        body: JSON.stringify({
          startDate,
          hoursPerWeek,
          schedules,
        }),
      });
      setData(updated);
      setFilterMonth('all');
      setFilterSubject('all');
      setShowExamPanel(false);
      setNotice('Monthly goals illustrated in chat and checklist updated.');
      setTimeout(() => setNotice(''), 3500);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  const handleSendChat = async (overrideMessage?: string) => {
    const msg = (overrideMessage ?? chatInput).trim();
    if (!msg || sendingChat) return;

    if (!overrideMessage) setChatInput('');
    setSendingChat(true);
    setError('');

    try {
      // Save any drafted exam dates first if none are stored yet
      if ((data?.examDates.length ?? 0) === 0) {
        const drafted = buildSchedulesArray();
        if (drafted.length > 0) {
          await apiFetch('/api/planner/exams', {
            method: 'PUT',
            body: JSON.stringify({ schedules: drafted }),
          });
        }
      }

      const updated = await apiFetch<PlannerPayload>('/api/planner/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: msg,
          startDate,
          hoursPerWeek,
        }),
      });
      setData(updated);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSendingChat(false);
    }
  };

  const handleClearChat = async () => {
    try {
      const updated = await apiFetch<PlannerPayload>('/api/planner/chat', { method: 'DELETE' });
      setData(updated);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleToggleItem = async (itemId: string, current: boolean) => {
    const nextCompleted = !current;
    setData((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((it) =>
              it.id === itemId ? { ...it, completed: nextCompleted } : it
            ),
          }
        : prev
    );
    try {
      await apiFetch(`/api/planner/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({ completed: nextCompleted }),
      });
    } catch {
      loadPlanner();
    }
  };

  const handleSavePlanToNotes = async () => {
    if (!data?.activePlan) return;
    const monthsMap = new Map<string, { label: string; focus: string; items: typeof data.items }>();
    for (const item of data.items) {
      const cur = monthsMap.get(item.month_key) || {
        label: item.month_label,
        focus: item.milestone_focus,
        items: [],
      };
      cur.items.push(item);
      monthsMap.set(item.month_key, cur);
    }

    const mdLines: string[] = [
      `# ${data.activePlan.title}`,
      '',
      data.activePlan.summary,
      '',
      `> Strategy: ${data.activePlan.strategy_notes}`,
      '',
    ];
    for (const [, m] of monthsMap) {
      mdLines.push(`## ${m.label}`);
      if (m.focus) mdLines.push(`*Milestone:* ${m.focus}`, '');
      for (const it of m.items) {
        const subj = subjects.find((s) => s.id === it.subject_id);
        mdLines.push(
          `- [${it.completed ? 'x' : ' '}] **${subj ? `${subj.name} (${subj.code})` : it.subject_id}** — ${it.syllabus_topic_code} ${it.topic_title}: ${it.study_focus} *(Practice: ${it.past_paper_practice})*`
        );
      }
      mdLines.push('');
    }

    await apiFetch('/api/notes', {
      method: 'POST',
      body: JSON.stringify({
        subject_id: null,
        topic: 'Exam Preparation Roadmap',
        category: 'AI Summary',
        title: data.activePlan.title,
        content: mdLines.join('\n'),
        source_ref: `Start ${data.activePlan.start_date} · ${data.activePlan.hours_per_week}h/wk`,
      }),
    });
    setNotice('Monthly roadmap saved to Stored AI Notes.');
    setTimeout(() => setNotice(''), 2800);
    onDataChanged();
  };

  const monthsList = useMemo(() => {
    if (!data) return [];
    const seen = new Map<string, { monthKey: string; monthLabel: string; milestoneFocus: string }>();
    for (const item of data.items) {
      if (!seen.has(item.month_key)) {
        seen.set(item.month_key, {
          monthKey: item.month_key,
          monthLabel: item.month_label,
          milestoneFocus: item.milestone_focus,
        });
      }
    }
    return Array.from(seen.values());
  }, [data]);

  const progressStats = useMemo(() => {
    const items = data?.items || [];
    const total = items.length;
    const done = items.filter((i) => i.completed).length;
    const perSubject = subjects.map((s) => {
      const subItems = items.filter((i) => i.subject_id === s.id);
      const subDone = subItems.filter((i) => i.completed).length;
      return {
        subject: s,
        total: subItems.length,
        done: subDone,
        pct: subItems.length > 0 ? Math.round((subDone / subItems.length) * 100) : 0,
      };
    });
    return {
      total,
      done,
      pct: total > 0 ? Math.round((done / total) * 100) : 0,
      perSubject,
    };
  }, [data, subjects]);

  const visibleMonths = useMemo(() => {
    if (!data) return [];
    return monthsList
      .filter((m) => filterMonth === 'all' || m.monthKey === filterMonth)
      .map((m) => ({
        ...m,
        items: data.items.filter(
          (it) =>
            it.month_key === m.monthKey &&
            (filterSubject === 'all' || it.subject_id === filterSubject)
        ),
      }))
      .filter((m) => m.items.length > 0);
  }, [data, monthsList, filterMonth, filterSubject]);

  const starterPrompts = [
    'Illustrate my monthly goals across Economics, Islamic Studies, and Thinking Skills up to exam day.',
    'How should I split my study hours each month so all three syllabi finish before timed past-paper revision?',
    'Build a monthly roadmap giving extra practice time to Economics 9708 essays.',
    'What are my priority goals and checkpoints for this current month?',
  ];

  if (loading && !data) {
    return (
      <div className="max-w-7xl mx-auto py-16 text-center text-sm text-slate-400">
        Loading your Cambridge AS Study Planner…
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Compact Observatory Banner */}
      <div className="relative rounded-2xl overflow-hidden border border-slate-200/80 dark:border-slate-800/80 h-44 bg-slate-900 shadow-sm">
        <img
          src="/src/assets/images/ai_study_planner_art_1796143547246.jpg"
          alt="Cosmic observatory with aurora constellations"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/15" />
        <div className="absolute bottom-4 left-6 right-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="text-xs font-medium text-teal-300">
              Conversational Syllabus Strategist · Visual Monthly Goals
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold font-display text-white tracking-tight text-balance">
              AI Study Planner Chat
            </h1>
            <p className="text-xs sm:text-sm text-slate-200/90 leading-relaxed">
              Chat with your planner to set exam dates, analyse your syllabi, and visually illustrate your monthly goals across all three subjects.
            </p>
          </div>

          {progressStats.total > 0 && (
            <div className="px-4 py-2 rounded-xl bg-slate-900/75 backdrop-blur-md border border-white/10 text-right shrink-0">
              <div className="text-[11px] text-slate-300">Checklist Mastery</div>
              <div className="font-mono text-lg font-semibold tabular-nums text-teal-300">
                {progressStats.done} / {progressStats.total} ({progressStats.pct}%)
              </div>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-4 py-3 rounded-xl bg-teal-500/10 border border-teal-500/30 text-xs text-teal-700 dark:text-teal-300">
          {notice}
        </div>
      )}

      {/* Compact Exam Dates & Syllabus Strip (Collapsible) */}
      <section className="bg-[#F9FBFD]/90 dark:bg-[#101722]/90 backdrop-blur-xs border border-slate-200/80 dark:border-slate-800/80 rounded-2xl px-5 py-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <CalendarRange className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Exam Dates & Syllabi:
            </span>
            {subjects.map((subj) => {
              const draft = scheduleDraft[subj.id];
              const daysLeft = draft?.exam_date ? daysBetween(startDate, draft.exam_date) : null;
              const status = data?.syllabusStatus.find((st) => st.subject_id === subj.id);
              return (
                <div key={subj.id} className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: subj.accent_color }}
                  />
                  <span className="font-medium text-slate-800 dark:text-slate-100">{subj.name}</span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {draft?.exam_date || 'Unset'}
                    {daysLeft !== null && daysLeft >= 0 ? ` (${daysLeft}d)` : ''}
                  </span>
                  {status && status.topic_count > 0 && (
                    <span className="text-[11px] text-teal-700 dark:text-teal-400">
                      · {status.topic_count} topics
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowExamPanel((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {showExamPanel ? (
                <>
                  Hide Setup <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  Edit Exam Dates <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleGeneratePlan}
              disabled={generating}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 disabled:opacity-50 whitespace-nowrap"
            >
              {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {generating ? 'Building Roadmap…' : 'Generate & Illustrate Plan'}
            </button>
          </div>
        </div>

        {showExamPanel && (
          <div className="pt-4 border-t border-slate-200/70 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Or simply tell the chat box below your exam dates in plain English—AI detects and saves them automatically.
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                  <span>Start Date</span>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-100"
                  />
                </label>
                <label className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                  <span>Hours / Week</span>
                  <input
                    type="number"
                    min={3}
                    max={70}
                    value={hoursPerWeek}
                    onChange={(e) => setHoursPerWeek(Math.max(3, Math.min(70, Number(e.target.value) || 15)))}
                    className="w-16 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono tabular-nums text-slate-800 dark:text-slate-100"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleSaveDates}
                  disabled={savingDates}
                  className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingDates ? 'Saving…' : 'Save Dates'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 divide-y md:divide-y-0 md:divide-x divide-slate-200/70 dark:divide-slate-800">
              {subjects.map((subj, idx) => {
                const status = data?.syllabusStatus.find((st) => st.subject_id === subj.id);
                const draft = scheduleDraft[subj.id] || {
                  exam_date: '',
                  paper_label: 'AS Level Papers 1 & 2',
                  target_grade: 'A',
                };
                return (
                  <div
                    key={subj.id}
                    className={`space-y-2.5 ${idx > 0 ? 'pt-3 md:pt-0 md:pl-4' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {subj.name} ({subj.code})
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenSubjectSyllabus(subj.id)}
                        className="inline-flex items-center gap-1 text-[11px] text-teal-700 dark:text-teal-400 hover:underline"
                      >
                        <FileText className="w-3 h-3" />
                        {status?.topic_count
                          ? `${status.topic_count} topics`
                          : status?.has_syllabus_doc
                          ? 'Syllabus PDF ready'
                          : 'Upload Syllabus PDF'}
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="date"
                        value={draft.exam_date}
                        onChange={(e) =>
                          setScheduleDraft((p) => ({
                            ...p,
                            [subj.id]: { ...draft, exam_date: e.target.value },
                          }))
                        }
                        className="col-span-2 px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                      />
                      <select
                        value={draft.target_grade}
                        onChange={(e) =>
                          setScheduleDraft((p) => ({
                            ...p,
                            [subj.id]: { ...draft, target_grade: e.target.value },
                          }))
                        }
                        className="px-2 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                      >
                        {['A', 'B', 'C', 'Distinction'].map((g) => (
                          <option key={g} value={g}>
                            Grade {g}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Main Split Workspace: Focal Chat Box (7 cols) + Live Checklist (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT / PRIMARY: Conversational AI Study Planner Chat Box */}
        <section className="xl:col-span-7 bg-[#F9FBFD]/95 dark:bg-[#101722]/95 backdrop-blur-xs border border-slate-200/80 dark:border-slate-800/80 rounded-2xl flex flex-col overflow-hidden shadow-[0_2px_10px_rgba(15,23,42,0.06)]">
          {/* Chat Header */}
          <div className="px-5 py-3.5 border-b border-slate-200/75 dark:border-slate-800/80 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-xl bg-teal-500/12 text-teal-700 dark:text-teal-300 shrink-0">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-semibold font-display text-slate-800 dark:text-slate-100 truncate">
                  Study Planner Mentor Chat
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Ask to illustrate monthly goals, rebalance subjects, or plan weekly exam prep
                </p>
              </div>
            </div>
            {(data?.messages?.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={handleClearChat}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Chat
              </button>
            )}
          </div>

          {/* Chat Message Stream */}
          <div className="flex-1 p-5 space-y-5 overflow-y-auto min-h-[440px] max-h-[680px]">
            {(!data?.messages || data.messages.length === 0) && (
              <div className="py-6 space-y-6">
                <div className="max-w-xl space-y-2">
                  <div className="text-xs font-medium text-teal-700 dark:text-teal-400">
                    Ready to map Economics 9708 · Islamic Studies 9488 · Thinking Skills 9694
                  </div>
                  <h3 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
                    Tell me your exam dates or ask me to illustrate your monthly goals
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Every response draws a visual timeline, monthly study hour allocation across your three subjects, syllabus goals, and end-of-month checkpoints—and keeps your checklist synced on the right.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {starterPrompts.map((promptText) => (
                    <button
                      key={promptText}
                      type="button"
                      onClick={() => handleSendChat(promptText)}
                      disabled={sendingChat}
                      className="text-left p-3.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-100/60 dark:bg-[#141D2B] hover:border-teal-500/45 transition-colors text-xs text-slate-700 dark:text-slate-200 leading-relaxed flex items-start justify-between gap-2 group"
                    >
                      <span>{promptText}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-teal-500 shrink-0 mt-0.5" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {data?.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'user' ? (
                  <div className="max-w-[85%] px-4 py-2.5 rounded-2xl rounded-br-sm bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950 text-xs sm:text-sm leading-relaxed shadow-xs">
                    {msg.content}
                  </div>
                ) : (
                  <div className="w-full px-5 py-4 rounded-2xl rounded-bl-sm bg-slate-100/75 dark:bg-[#141D2B] border border-slate-200/80 dark:border-slate-800/90 space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pb-1">
                      <span className="font-semibold text-teal-700 dark:text-teal-300 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" />
                        Study Planner AI
                      </span>
                      {msg.created_at && (
                        <span className="font-mono tabular-nums">{formatDateShort(msg.created_at)}</span>
                      )}
                    </div>

                    <MarkdownView
                      content={msg.content}
                      className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed"
                    />

                    {msg.illustratedMonths && msg.illustratedMonths.length > 0 && (
                      <IllustratedMonthsVisual months={msg.illustratedMonths} subjects={subjects} />
                    )}
                  </div>
                )}
              </div>
            ))}

            {sendingChat && (
              <div className="flex justify-start">
                <div className="px-4 py-3 rounded-2xl bg-slate-100/75 dark:bg-[#141D2B] border border-slate-200/80 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-500" />
                  Analysing syllabi and illustrating your monthly goals…
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Quick Actions + Composer */}
          <div className="p-4 border-t border-slate-200/75 dark:border-slate-800/80 bg-[#F4F8FA]/80 dark:bg-[#0D141F]/90 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                'Illustrate all monthly goals',
                'Rebalance for weak topics',
                'Focus final month on past papers',
              ].map((quick) => (
                <button
                  key={quick}
                  type="button"
                  disabled={sendingChat}
                  onClick={() => handleSendChat(quick)}
                  className="px-2.5 py-1 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-teal-500/40 hover:text-teal-700 dark:hover:text-teal-300 transition-colors whitespace-nowrap"
                >
                  {quick}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendChat();
              }}
              className="flex items-end gap-2.5"
            >
              <textarea
                rows={2}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendChat();
                  }
                }}
                placeholder="Ask about your monthly goals, give exam dates, or adjust subject hours…"
                className="flex-1 px-3.5 py-2.5 text-xs sm:text-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-500 resize-none"
              />
              <button
                type="submit"
                disabled={sendingChat || !chatInput.trim()}
                className="px-4 py-2.5 rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 disabled:opacity-50 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 h-[42px]"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </form>
          </div>
        </section>

        {/* RIGHT: Live Synced Monthly Checklist & Subject Mastery */}
        <section className="xl:col-span-5 bg-[#F9FBFD]/95 dark:bg-[#101722]/95 backdrop-blur-xs border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-5 space-y-5 shadow-[0_2px_10px_rgba(15,23,42,0.06)]">
          <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-200/75 dark:border-slate-800/80">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-teal-700 dark:text-teal-400">
                Live Syllabus Checklist
              </div>
              <h2 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100 truncate">
                {data?.activePlan ? data.activePlan.title : 'Monthly Goals Checklist'}
              </h2>
            </div>
            {data?.activePlan && (
              <button
                type="button"
                onClick={handleSavePlanToNotes}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                Save Note
              </button>
            )}
          </div>

          {!data?.activePlan || data.items.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <Calendar className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
                No monthly checklist saved yet
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                Ask the Study Planner Chat on the left to build your monthly plan, or click “Generate & Illustrate Plan” above.
              </p>
            </div>
          ) : (
            <>
              {/* Subject Progress Bars */}
              <div className="space-y-2.5">
                {progressStats.perSubject.map(({ subject, total, done, pct }) => (
                  <div key={subject.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: subject.accent_color }}
                        />
                        {subject.name} ({subject.code})
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        {done}/{total} · {pct}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full transition-all duration-300 rounded-full"
                        style={{ width: `${pct}%`, backgroundColor: subject.accent_color }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Filter Tabs */}
              <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setFilterSubject('all')}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-lg transition-colors whitespace-nowrap ${
                      filterSubject === 'all'
                        ? 'bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    All Subjects
                  </button>
                  {subjects.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      onClick={() => setFilterSubject(s.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-lg transition-colors whitespace-nowrap ${
                        filterSubject === s.id
                          ? 'bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setFilterMonth('all')}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-lg transition-colors whitespace-nowrap ${
                      filterMonth === 'all'
                        ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    All Months ({monthsList.length})
                  </button>
                  {monthsList.map((m) => (
                    <button
                      type="button"
                      key={m.monthKey}
                      onClick={() => setFilterMonth(m.monthKey)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-lg transition-colors whitespace-nowrap ${
                        filterMonth === m.monthKey
                          ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {m.monthLabel}
                    </button>
                  ))}
                </div>
              </div>

              {/* Checkable Items Stream */}
              <div className="space-y-5 max-h-[540px] overflow-y-auto pr-1">
                {visibleMonths.map((month) => {
                  const monthDone = month.items.filter((i) => i.completed).length;
                  return (
                    <div key={month.monthKey} className="space-y-2.5">
                      <div className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-slate-200/70 dark:border-slate-800">
                        <h3 className="text-sm font-semibold font-display text-slate-800 dark:text-slate-100">
                          {month.monthLabel}
                        </h3>
                        <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {monthDone}/{month.items.length} done
                        </span>
                      </div>

                      <div className="divide-y divide-slate-200/60 dark:divide-slate-800/80">
                        {month.items.map((item) => {
                          const subj = subjects.find((s) => s.id === item.subject_id);
                          return (
                            <div
                              key={item.id}
                              className={`py-2.5 flex items-start gap-2.5 transition-opacity ${
                                item.completed ? 'opacity-65' : ''
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleToggleItem(item.id, item.completed)}
                                aria-label={`Mark ${item.topic_title} as ${item.completed ? 'incomplete' : 'complete'}`}
                                className="mt-0.5 shrink-0"
                              >
                                {item.completed ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                                ) : (
                                  <Circle className="w-4 h-4 text-slate-400 hover:text-teal-500" />
                                )}
                              </button>
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: subj?.accent_color || '#14B8A6' }}
                                  />
                                  <span className="font-medium text-slate-700 dark:text-slate-200">
                                    {subj?.name || item.subject_id}
                                  </span>
                                  {item.syllabus_topic_code && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono">{item.syllabus_topic_code}</span>
                                    </>
                                  )}
                                  {item.priority === 'revision' && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-amber-600 dark:text-amber-400 font-medium">
                                        Past-Paper Revision
                                      </span>
                                    </>
                                  )}
                                </div>
                                <div
                                  className={`text-xs font-semibold ${
                                    item.completed
                                      ? 'line-through text-slate-500'
                                      : 'text-slate-800 dark:text-slate-100'
                                  }`}
                                >
                                  {item.topic_title}
                                </div>
                                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                                  {item.study_focus}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
