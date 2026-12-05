import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Brain, Check, CheckCircle2, Clock, Coffee, Pause, Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { FocusSession, FocusTodo, Subject } from '../types';
import { apiFetch } from '../utils/api';

export type TimerMode = 'focus' | 'break';

interface FocusTimerState {
  mode: TimerMode;
  focusMinutes: number;
  breakMinutes: number;
  durationMinutes: number;
  secondsLeft: number;
  running: boolean;
  label: string;
  subjectId: string;
}

function playSoftChime(freq = 528) {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 1.2);
  } catch {
    // audio context optional
  }
}

export function useFocusTimer(onSessionLogged?: () => void) {
  const [state, setState] = useState<FocusTimerState>({
    mode: 'focus',
    focusMinutes: 25,
    breakMinutes: 5,
    durationMinutes: 25,
    secondsLeft: 25 * 60,
    running: false,
    label: 'Cambridge AS Study',
    subjectId: '',
  });
  const [recentSessions, setRecentSessions] = useState<FocusSession[]>([]);
  const [totalMinutes, setTotalMinutes] = useState(0);
  const completedRef = useRef(false);

  const loadHistory = async () => {
    try {
      const data = await apiFetch<{ sessions: FocusSession[]; totalMinutes: number }>('/api/focus');
      setRecentSessions(data.sessions);
      setTotalMinutes(data.totalMinutes);
    } catch {
      // ignore transient
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  useEffect(() => {
    if (!state.running) return;
    const id = window.setInterval(() => {
      setState((prev) => {
        if (prev.secondsLeft <= 1) {
          if (!completedRef.current) {
            completedRef.current = true;
            if (prev.mode === 'focus') {
              playSoftChime(528);
              apiFetch('/api/focus', {
                method: 'POST',
                body: JSON.stringify({
                  subject_id: prev.subjectId || null,
                  duration_minutes: prev.focusMinutes,
                  label: prev.label,
                }),
              })
                .then(() => {
                  loadHistory();
                  onSessionLogged?.();
                })
                .catch(() => {});
              // Automatically enter earned Focus Break so IQ Break Games unlock
              return {
                ...prev,
                mode: 'break',
                durationMinutes: prev.breakMinutes,
                secondsLeft: prev.breakMinutes * 60,
                running: true,
              };
            } else {
              // Break finished -> return to Study mode and lock IQ Break Games
              playSoftChime(440);
              return {
                ...prev,
                mode: 'focus',
                durationMinutes: prev.focusMinutes,
                secondsLeft: prev.focusMinutes * 60,
                running: false,
              };
            }
          }
          return { ...prev, secondsLeft: 0, running: false };
        }
        completedRef.current = false;
        return { ...prev, secondsLeft: prev.secondsLeft - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [state.running, onSessionLogged]);

  const toggle = () => {
    completedRef.current = false;
    setState((p) => ({
      ...p,
      secondsLeft: p.secondsLeft === 0 ? p.durationMinutes * 60 : p.secondsLeft,
      running: !p.running,
    }));
  };

  const reset = () => {
    completedRef.current = false;
    setState((p) => ({ ...p, running: false, secondsLeft: p.durationMinutes * 60 }));
  };

  const setPreset = (minutes: number) => {
    completedRef.current = false;
    setState((p) =>
      p.mode === 'break'
        ? { ...p, running: false, breakMinutes: minutes, durationMinutes: minutes, secondsLeft: minutes * 60 }
        : { ...p, running: false, focusMinutes: minutes, durationMinutes: minutes, secondsLeft: minutes * 60 }
    );
  };

  const switchMode = (mode: TimerMode) => {
    completedRef.current = false;
    setState((p) => {
      const mins = mode === 'break' ? p.breakMinutes : p.focusMinutes;
      return {
        ...p,
        mode,
        running: false,
        durationMinutes: mins,
        secondsLeft: mins * 60,
      };
    });
  };

  const startBreak = (minutes?: number) => {
    completedRef.current = false;
    setState((p) => {
      const mins = minutes ?? p.breakMinutes;
      return {
        ...p,
        mode: 'break',
        breakMinutes: mins,
        durationMinutes: mins,
        secondsLeft: mins * 60,
        running: true,
      };
    });
  };

  const endBreak = () => {
    completedRef.current = false;
    setState((p) => ({
      ...p,
      mode: 'focus',
      durationMinutes: p.focusMinutes,
      secondsLeft: p.focusMinutes * 60,
      running: false,
    }));
  };

  const setLabel = (label: string) => setState((p) => ({ ...p, label }));
  const setSubjectId = (subjectId: string) => setState((p) => ({ ...p, subjectId }));

  const logNow = async () => {
    if (state.mode !== 'focus') return;
    const elapsed =
      Math.max(1, Math.round((state.focusMinutes * 60 - state.secondsLeft) / 60)) || state.focusMinutes;
    await apiFetch('/api/focus', {
      method: 'POST',
      body: JSON.stringify({
        subject_id: state.subjectId || null,
        duration_minutes: elapsed,
        label: state.label,
      }),
    });
    await loadHistory();
    onSessionLogged?.();
    reset();
  };

  const isBreakActive = state.mode === 'break' && state.running && state.secondsLeft > 0;

  return {
    state,
    isBreakActive,
    recentSessions,
    totalMinutes,
    toggle,
    reset,
    setPreset,
    switchMode,
    startBreak,
    endBreak,
    setLabel,
    setSubjectId,
    logNow,
  };
}

export function formatTimerClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface SidebarFocusWidgetProps {
  timer: ReturnType<typeof useFocusTimer>;
  onOpenFullTimer: () => void;
  onOpenIqGames?: () => void;
}

export const SidebarFocusWidget: React.FC<SidebarFocusWidgetProps> = ({
  timer,
  onOpenFullTimer,
  onOpenIqGames,
}) => {
  const isBreak = timer.state.mode === 'break';

  return (
    <div
      className={`p-3 rounded-lg border transition-colors ${
        isBreak
          ? 'bg-teal-50/70 dark:bg-teal-950/25 border-teal-200 dark:border-teal-900/60'
          : 'bg-slate-100/80 dark:bg-slate-900/80 border-slate-200/80 dark:border-slate-800'
      }`}
    >
      <div className="flex items-center justify-between mb-1.5">
        <button
          onClick={onOpenFullTimer}
          className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white transition-colors"
        >
          {isBreak ? (
            <Coffee className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
          ) : (
            <Clock className="w-3.5 h-3.5" />
          )}
          <span>{isBreak ? 'Focus Break' : 'Focus Timer'}</span>
        </button>
        <span className="font-mono text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">
          {formatTimerClock(timer.state.secondsLeft)}
        </span>
      </div>

      <div className="flex items-center gap-1.5 mt-2">
        <button
          onClick={timer.toggle}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 hover:opacity-90 transition-opacity whitespace-nowrap"
        >
          {timer.state.running ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
          {timer.state.running ? 'Pause' : 'Start'}
        </button>
        {isBreak && onOpenIqGames ? (
          <button
            onClick={onOpenIqGames}
            title="Play IQ Break Games"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 transition-colors whitespace-nowrap"
          >
            <Brain className="w-3 h-3" />
            IQ
          </button>
        ) : (
          <button
            onClick={timer.reset}
            aria-label="Reset timer"
            className="p-1.5 rounded-md border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};

interface FocusStudioViewProps {
  timer: ReturnType<typeof useFocusTimer>;
  subjects: Subject[];
  onOpenIqGames?: () => void;
}

export const FocusStudioView: React.FC<FocusStudioViewProps> = ({
  timer,
  subjects,
  onOpenIqGames,
}) => {
  const isBreak = timer.state.mode === 'break';
  const presets = isBreak ? [5, 10, 15] : [15, 25, 45, 60, 90];
  const progress =
    timer.state.durationMinutes > 0
      ? Math.round(
          ((timer.state.durationMinutes * 60 - timer.state.secondsLeft) /
            (timer.state.durationMinutes * 60)) *
            100
        )
      : 0;

  const [todos, setTodos] = useState<FocusTodo[]>([]);
  const [todoTitle, setTodoTitle] = useState('');
  const [todoSubjectId, setTodoSubjectId] = useState('');
  const [todoLoading, setTodoLoading] = useState(true);
  const [addingTodo, setAddingTodo] = useState(false);

  const loadTodos = useCallback(async () => {
    try {
      const list = await apiFetch<FocusTodo[]>('/api/todos');
      setTodos(list);
    } catch {
      // ignore transient fetch errors
    } finally {
      setTodoLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTodos();
  }, [loadTodos]);

  const handleAddTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = todoTitle.trim();
    if (!title || addingTodo) return;
    setAddingTodo(true);
    try {
      const created = await apiFetch<FocusTodo>('/api/todos', {
        method: 'POST',
        body: JSON.stringify({ title, subject_id: todoSubjectId || null }),
      });
      setTodos((prev) => [created, ...prev]);
      setTodoTitle('');
    } catch {
      // handled cleanly
    } finally {
      setAddingTodo(false);
    }
  };

  const handleToggleTodo = async (todo: FocusTodo) => {
    const nextCompleted = !todo.completed;
    setTodos((prev) => prev.map((t) => (t.id === todo.id ? { ...t, completed: nextCompleted } : t)));
    try {
      await apiFetch(`/api/todos/${todo.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ completed: nextCompleted }),
      });
    } catch {
      loadTodos();
    }
  };

  const handleDeleteTodo = async (todoId: string) => {
    setTodos((prev) => prev.filter((t) => t.id !== todoId));
    try {
      await apiFetch(`/api/todos/${todoId}`, { method: 'DELETE' });
    } catch {
      loadTodos();
    }
  };

  const completedTodos = todos.filter((t) => Boolean(t.completed)).length;

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div>
        <h1 className="text-3xl font-semibold font-display text-slate-800 dark:text-slate-100 tracking-tight">
          Focus Timer & Breaks
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Manage uninterrupted Cambridge AS Level study blocks. Completing a focus block or starting a Focus Break unlocks IQ Break Games until the break ends.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
        <div className="lg:col-span-3 bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Mode Switcher */}
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <button
                onClick={() => timer.switchMode('focus')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  !isBreak
                    ? 'bg-[#F9FBFD] dark:bg-[#131B24] text-slate-800 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Study Session
              </button>
              <button
                onClick={() => timer.switchMode('break')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  isBreak
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Focus Break
              </button>
            </div>

            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {timer.state.running ? (isBreak ? 'Break running' : 'Studying') : 'Paused / Ready'} ·{' '}
              {progress}%
            </span>
          </div>

          <div className="text-center py-6">
            <div className="font-mono text-6xl sm:text-7xl font-semibold tracking-tight tabular-nums text-slate-800 dark:text-slate-100">
              {formatTimerClock(timer.state.secondsLeft)}
            </div>
            <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden mt-6">
              <div
                className="h-full bg-teal-700 dark:bg-teal-500 transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {presets.map((m) => (
              <button
                key={m}
                onClick={() => timer.setPreset(m)}
                className={`px-3 py-1.5 text-xs font-mono font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  timer.state.durationMinutes === m
                    ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-500 dark:text-slate-950 dark:border-teal-500'
                    : 'border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100/75 dark:hover:bg-slate-800'
                }`}
              >
                {m}m
              </button>
            ))}
          </div>

          {!isBreak ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Subject Focus
                </label>
                <select
                  value={timer.state.subjectId}
                  onChange={(e) => timer.setSubjectId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                >
                  <option value="">General Study</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Session Goal
                </label>
                <input
                  type="text"
                  value={timer.state.label}
                  onChange={(e) => timer.setLabel(e.target.value)}
                  placeholder="e.g. 2024 Paper 2 Essay Practice"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                />
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-teal-50/60 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-900/60 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  IQ Break Games {timer.isBreakActive ? 'Unlocked' : 'Ready for Break'}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {timer.isBreakActive
                    ? 'Your Focus Break is active—play Matrix, Dual N-Back, Sequences, or Spatial Grid until the break ends.'
                    : 'Press Start Break below to unlock the IQ Break Games arena.'}
                </div>
              </div>
              {onOpenIqGames && timer.isBreakActive && (
                <button
                  onClick={onOpenIqGames}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap"
                >
                  <Brain className="w-3.5 h-3.5" />
                  Play IQ Games
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              onClick={timer.toggle}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 transition-colors whitespace-nowrap"
            >
              {timer.state.running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {timer.state.running
                ? isBreak
                  ? 'Pause Break'
                  : 'Pause Session'
                : isBreak
                ? 'Start Focus Break'
                : 'Start Focus Session'}
            </button>
            <button
              onClick={timer.reset}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100/75 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              Reset
            </button>
            {!isBreak ? (
              <button
                onClick={timer.logNow}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100/75 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4" />
                Log Now
              </button>
            ) : (
              <button
                onClick={timer.endBreak}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100/75 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                Back to Study
              </button>
            )}
          </div>
        </div>

        <div className="lg:col-span-2 bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-4">
          <div className="flex items-baseline justify-between border-b border-slate-200/80 dark:border-slate-800 pb-3">
            <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">To-Do List</h3>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {completedTodos}/{todos.length} done
            </span>
          </div>

          <form onSubmit={handleAddTodo} className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                value={todoTitle}
                onChange={(e) => setTodoTitle(e.target.value)}
                placeholder="Add a study task…"
                className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-slate-800 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={addingTodo || !todoTitle.trim()}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 disabled:opacity-50 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
            <select
              value={todoSubjectId}
              onChange={(e) => setTodoSubjectId(e.target.value)}
              className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            >
              <option value="">General Task</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </form>

          {todoLoading ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">Loading tasks…</p>
          ) : todos.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
              Add your study tasks above to keep track of what you want to finish during your focus block.
            </p>
          ) : (
            <div className="divide-y divide-slate-200/60 dark:divide-slate-800/80 max-h-80 overflow-y-auto pr-1">
              {todos.map((todo) => {
                const done = Boolean(todo.completed);
                const subj = subjects.find((s) => s.id === todo.subject_id);
                return (
                  <div key={todo.id} className="py-2.5 flex items-start justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleToggleTodo(todo)}
                      className="flex items-start gap-2.5 text-left min-w-0 flex-1 group"
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                          done
                            ? 'bg-teal-600 border-teal-600 text-white'
                            : 'border-slate-300 dark:border-slate-600 group-hover:border-teal-500'
                        }`}
                      >
                        {done && <Check className="w-3 h-3" />}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`text-xs font-medium leading-snug break-words ${
                            done
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : 'text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          {todo.title}
                        </div>
                        {subj && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {subj.name} ({subj.code})
                          </div>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTodo(todo.id)}
                      aria-label="Delete task"
                      className="p-1 text-slate-400 hover:text-red-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
