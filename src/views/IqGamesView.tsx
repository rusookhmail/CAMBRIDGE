import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Brain,
  CalendarRange,
  Check,
  CheckCircle2,
  Clock,
  Coffee,
  Eye,
  Flame,
  Grid3X3,
  Heart,
  HelpCircle,
  Lightbulb,
  Loader2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Shapes,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  IqGameId,
  IqGameScore,
  PlannerPayload,
  StudiedTopicQuizQuestion,
  StudyPlanItem,
} from '../types';
import { apiFetch, formatDateShort } from '../utils/api';
import { formatTimerClock, useFocusTimer } from '../components/FocusTimerWidget';

interface IqGamesViewProps {
  timer: ReturnType<typeof useFocusTimer>;
  onOpenFocusTimer: () => void;
  onOpenPlanner: () => void;
  onDataChanged: () => void;
}

const GAME_CATALOG: {
  id: IqGameId;
  title: string;
  modeLabel: string;
  desc: string;
  image: string;
  accentText: string;
  accentBorder: string;
  accentBg: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'sequence',
    title: 'Studied Topic Quiz Showdown',
    modeLabel: 'Study-Linked Quiz Blitz · Combo & Lifelines',
    desc: 'Fast-paced game-show quiz rounds crafted exclusively from topics you ticked as studied in your AI Study Planner—with 50/50, Clue Hints, and Streak Multipliers.',
    image: '/src/assets/images/curriculum_game_problem_solving_1796212594249.jpg',
    accentText: 'text-amber-300',
    accentBorder: 'hover:border-amber-400/50',
    accentBg: 'from-amber-500/20 via-teal-500/10 to-transparent',
    icon: Zap,
  },
  {
    id: 'matrix',
    title: 'Crystal Pattern Blitz',
    modeLabel: 'Visual IQ Induction · 3×3 Jewel Matrices',
    desc: 'Spot the hidden visual law across glowing geometric crystals—combining shape, vivid hues, rotation, and pearl dots with interactive pattern hints.',
    image: '/src/assets/images/iq_game_matrix_art_1796143544808.jpg',
    accentText: 'text-emerald-300',
    accentBorder: 'hover:border-emerald-400/50',
    accentBg: 'from-emerald-500/20 via-cyan-500/10 to-transparent',
    icon: Shapes,
  },
  {
    id: 'nback',
    title: 'Chromatic Memory Orbit',
    modeLabel: 'Memory Arcade · Relaxed 1-Back & 2-Back',
    desc: 'Spot when a glowing crystal returns to the same tile or repeats its color-letter from 1 step back—complete with a trail guide, pause, and gentle pacing.',
    image: '/src/assets/images/iq_game_nback_art_1796143545955.jpg',
    accentText: 'text-cyan-300',
    accentBorder: 'hover:border-cyan-400/50',
    accentBg: 'from-cyan-500/20 via-violet-500/10 to-transparent',
    icon: Grid3X3,
  },
  {
    id: 'spatial',
    title: 'Constellation Flip',
    modeLabel: 'Visual-Spatial Memory · Starry Chimp Challenge',
    desc: 'Memorise numbered cosmic crystals before they veil on click #1, then tap the constellation in ascending order with free Peek Hints and 3 Lives.',
    image: '/src/assets/images/iq_game_spatial_art_1796143546218.jpg',
    accentText: 'text-fuchsia-300',
    accentBorder: 'hover:border-fuchsia-400/50',
    accentBg: 'from-fuchsia-500/20 via-sky-500/10 to-transparent',
    icon: Sparkles,
  },
];

function playTone(freq: number, duration = 0.09, enabled = true, type: OscillatorType = 'sine') {
  if (!enabled) return;
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.045, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch {
    // audio optional
  }
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ============================================================================
// GAME 1: STUDIED TOPIC QUIZ SHOWDOWN (STRICTLY TICKED STUDY PLAN TOPICS)
// ============================================================================
const StudiedTopicQuizGame: React.FC<{
  banner: string;
  soundOn: boolean;
  allPlanItems: StudyPlanItem[];
  studiedItems: StudyPlanItem[];
  onTogglePlanItem: (itemId: string, nextCompleted: boolean) => Promise<void>;
  onOpenPlanner: () => void;
  onComplete: (payload: {
    game_id: IqGameId;
    score: number;
    max_score: number;
    level_reached: number;
    accuracy: number;
    details: string;
  }) => void;
}> = ({
  banner,
  soundOn,
  allPlanItems,
  studiedItems,
  onTogglePlanItem,
  onOpenPlanner,
  onComplete,
}) => {
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [questions, setQuestions] = useState<StudiedTopicQuizQuestion[]>([]);
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [quizError, setQuizError] = useState('');
  const [started, setStarted] = useState(false);

  const [idx, setIdx] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [points, setPoints] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [lives, setLives] = useState(3);
  const [pickedIdx, setPickedIdx] = useState<number | null>(null);
  const [eliminated, setEliminated] = useState<number[]>([]);
  const [showClue, setShowClue] = useState(false);
  const [finished, setFinished] = useState(false);

  // If user has no ticked topics at all, render clear helpful guide + quick toggle if plan exists
  if (studiedItems.length === 0 && !started) {
    return (
      <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl overflow-hidden">
        <div className="relative h-28 bg-slate-950 overflow-hidden">
          <img src={banner} alt="Studied Topic Quiz Showdown" referrerPolicy="no-referrer" className="w-full h-full object-cover opacity-80" />
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/60 to-transparent" />
          <div className="absolute inset-0 px-6 flex items-center justify-between">
            <div>
              <div className="text-amber-300 text-xs font-medium">Study-Synced Quiz Section</div>
              <h2 className="text-white text-lg font-semibold font-display">Studied Topic Quiz Showdown</h2>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-500/25 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-200">
              <Lightbulb className="w-4 h-4 text-amber-400" />
              {allPlanItems.length === 0
                ? 'Hint: You haven’t created a Study Plan yet!'
                : 'Hint: Tick at least one studied topic to unlock your Quiz!'}
            </div>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {allPlanItems.length === 0
                ? 'To make sure we only quiz you on topics you have actually studied, this showdown reads ticked topics from your AI Study Planner. Nothing is planned yet—follow the 3 quick steps below to get started!'
                : `Your Study Plan currently has ${allPlanItems.length} planned topics, and 0 marked as studied yet. Tick off any topic you’ve finished studying (right below or in AI Study Planner) to unlock fun game-show rounds exclusively on what you’ve studied!`}
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
              <div className="p-3 rounded-xl bg-white/75 dark:bg-[#131D2D] border border-slate-200/70 dark:border-slate-800 text-xs space-y-1">
                <div className="font-semibold text-teal-700 dark:text-teal-300">1. Plan Your Months</div>
                <p className="text-slate-600 dark:text-slate-400">Open AI Study Planner, enter your exam dates, and generate your monthly study roadmap.</p>
              </div>
              <div className="p-3 rounded-xl bg-white/75 dark:bg-[#131D2D] border border-slate-200/70 dark:border-slate-800 text-xs space-y-1">
                <div className="font-semibold text-amber-700 dark:text-amber-300">2. Tick What You Studied</div>
                <p className="text-slate-600 dark:text-slate-400">Check off topics you complete. Only ticked topics are ever selected for quiz questions.</p>
              </div>
              <div className="p-3 rounded-xl bg-white/75 dark:bg-[#131D2D] border border-slate-200/70 dark:border-slate-800 text-xs space-y-1">
                <div className="font-semibold text-emerald-700 dark:text-emerald-300">3. Play the Showdown</div>
                <p className="text-slate-600 dark:text-slate-400">Come back here for rapid-fire 50/50, clue hints, and combo multipliers on your studied chapters!</p>
              </div>
            </div>
          </div>

          {allPlanItems.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Quick Tick: Already studied any of these planned topics? Click to mark as studied right now:
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                {allPlanItems.slice(0, 8).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onTogglePlanItem(item.id, true)}
                    className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141E2E] hover:border-emerald-400 text-left transition-colors"
                  >
                    <span className="w-4 h-4 rounded border border-slate-300 dark:border-slate-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                        {item.syllabus_topic_code ? `${item.syllabus_topic_code} · ` : ''}
                        {item.topic_title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.subject_id} · {item.month_label}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onOpenPlanner}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
            >
              <CalendarRange className="w-4 h-4" />
              Open AI Study Planner
            </button>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Or switch back to play the 3 pure visual IQ arcade games anytime during your Focus Break!
            </span>
          </div>
        </div>
      </div>
    );
  }

  const startQuiz = async () => {
    setLoadingQuiz(true);
    setQuizError('');
    try {
      const targetIds = selectedTopicIds.length > 0 ? selectedTopicIds : studiedItems.map((i) => i.id);
      const res = await apiFetch<{ questions: StudiedTopicQuizQuestion[] }>('/api/iq-games/topic-quiz', {
        method: 'POST',
        body: JSON.stringify({ itemIds: targetIds, questionCount: 6 }),
      });
      if (!res.questions || res.questions.length === 0) {
        throw new Error('Could not generate questions for your studied topics.');
      }
      setQuestions(res.questions);
      setIdx(0);
      setCorrect(0);
      setPoints(0);
      setStreak(0);
      setBestStreak(0);
      setLives(3);
      setPickedIdx(null);
      setEliminated([]);
      setShowClue(false);
      setFinished(false);
      setStarted(true);
    } catch (err) {
      setQuizError((err as Error).message);
    } finally {
      setLoadingQuiz(false);
    }
  };

  if (!started) {
    return (
      <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl overflow-hidden">
        <div className="relative h-28 bg-slate-950 overflow-hidden">
          <img src={banner} alt="Studied Topic Quiz" referrerPolicy="no-referrer" className="w-full h-full object-cover opacity-80" />
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/60 to-transparent" />
          <div className="absolute inset-0 px-6 flex items-center justify-between">
            <div>
              <div className="text-amber-300 text-xs font-medium">Quiz Section · Strictly From Your Ticked Topics</div>
              <h2 className="text-white text-lg font-semibold font-display">Studied Topic Quiz Showdown</h2>
            </div>
            <span className="font-mono text-xs text-emerald-300 bg-slate-950/70 px-3 py-1.5 rounded-xl border border-white/10">
              {studiedItems.length} Studied Topics Ready
            </span>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                Choose which ticked Study Planner topics to include (leave blank to mix all {studiedItems.length}):
              </div>
              <button
                type="button"
                onClick={onOpenPlanner}
                className="text-xs font-medium text-teal-700 dark:text-teal-300 hover:underline"
              >
                Manage Ticked Topics in Planner
              </button>
            </div>
            <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-1">
              {studiedItems.map((item) => {
                const picked = selectedTopicIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      setSelectedTopicIds((prev) =>
                        picked ? prev.filter((id) => id !== item.id) : [...prev, item.id]
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs transition-colors ${
                      picked
                        ? 'bg-amber-500/20 border-amber-400 text-amber-900 dark:text-amber-100 font-medium'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141E2E] text-slate-700 dark:text-slate-300 hover:border-amber-400/50'
                    }`}
                  >
                    {picked && <Check className="w-3.5 h-3.5 text-amber-500" />}
                    <span>
                      {item.subject_id} · {item.topic_title}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {quizError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
              {quizError}
            </div>
          )}

          <button
            type="button"
            onClick={startQuiz}
            disabled={loadingQuiz}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 disabled:opacity-50"
          >
            {loadingQuiz ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {loadingQuiz ? 'Building Your Game Showdown…' : 'Start 6-Round Topic Showdown'}
          </button>
        </div>
      </div>
    );
  }

  if (finished) {
    const totalQ = questions.length || 1;
    return (
      <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl overflow-hidden">
        <div className="relative h-36 overflow-hidden">
          <img src={banner} alt="Quiz Showdown Complete" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#101722] via-slate-950/50 to-transparent" />
        </div>
        <div className="p-8 text-center space-y-4">
          <Trophy className="w-9 h-9 mx-auto text-amber-400" />
          <h2 className="text-2xl font-semibold font-display text-slate-800 dark:text-slate-100">
            {lives <= 0 ? 'Showdown Ended — Out of Hearts!' : 'Studied Topic Showdown Complete!'}
          </h2>
          <div className="font-mono text-3xl font-semibold tabular-nums text-amber-400">
            {correct} / {totalQ} · {Math.round((correct / totalQ) * 100)}%
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Showdown Score: <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{points} pts</span> · Peak Streak:{' '}
            <span className="font-mono font-semibold">{bestStreak}×</span>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={startQuiz}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Play Fresh Round
            </button>
            <button
              onClick={() => setStarted(false)}
              className="px-4 py-2.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Change Ticked Topics
            </button>
          </div>
        </div>
      </div>
    );
  }

  const cur = questions[idx];

  const handlePick = (optIdx: number) => {
    if (pickedIdx !== null || eliminated.includes(optIdx)) return;
    setPickedIdx(optIdx);
    if (optIdx === cur.correctIndex) {
      playTone(720, 0.1, soundOn);
      const ns = streak + 1;
      setStreak(ns);
      setBestStreak((b) => Math.max(b, ns));
      setCorrect((c) => c + 1);
      setPoints((p) => p + 100 * Math.min(3, ns));
    } else {
      playTone(210, 0.15, soundOn);
      setStreak(0);
      setLives((l) => Math.max(0, l - 1));
    }
  };

  const handleFiftyFifty = () => {
    if (pickedIdx !== null || eliminated.length > 0) return;
    const wrongIndices = shuffle([0, 1, 2, 3].filter((i) => i !== cur.correctIndex)).slice(0, 2);
    setEliminated(wrongIndices);
  };

  const handleNext = () => {
    if (lives <= 0 || idx + 1 >= questions.length) {
      setFinished(true);
      const totalQ = questions.length || 1;
      onComplete({
        game_id: 'sequence',
        score: correct,
        max_score: totalQ,
        level_reached: Math.max(1, bestStreak),
        accuracy: Math.round((correct / totalQ) * 100),
        details: `Topic Showdown · ${points} pts · Streak ${bestStreak}×`,
      });
      return;
    }
    setIdx((i) => i + 1);
    setPickedIdx(null);
    setEliminated([]);
    setShowClue(false);
  };

  return (
    <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl overflow-hidden">
      <div className="relative h-28 bg-slate-950 overflow-hidden">
        <img src={banner} alt="Quiz Showdown" referrerPolicy="no-referrer" className="w-full h-full object-cover opacity-80" />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/60 to-transparent" />
        <div className="absolute inset-0 px-6 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <div className="text-amber-300 font-medium">
              {cur.subjectName} · {cur.topicCode ? `${cur.topicCode} ` : ''}
              {cur.topicTitle}
            </div>
            <div className="text-white text-base font-semibold font-display">Studied Topic Quiz Showdown</div>
          </div>
          <div className="flex items-center gap-3 font-mono tabular-nums text-slate-100 bg-slate-950/70 px-3.5 py-1.5 rounded-xl border border-white/10">
            <span>Q {idx + 1}/{questions.length}</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-300 font-semibold">{points} pts</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-0.5">
              {[0, 1, 2].map((h) => (
                <Heart
                  key={h}
                  className={`w-3.5 h-3.5 ${h < lives ? 'text-rose-400 fill-rose-400' : 'text-slate-600'}`}
                />
              ))}
            </span>
            <span className="text-emerald-300 inline-flex items-center gap-0.5">
              <Flame className="w-3.5 h-3.5" />
              {Math.max(1, streak)}×
            </span>
          </div>
        </div>
      </div>

      <div className="p-6 space-y-5">
        <div className="p-5 rounded-2xl bg-slate-100/80 dark:bg-[#141E2E] border border-slate-200 dark:border-slate-800 space-y-3">
          <p className="text-base font-semibold text-slate-800 dark:text-slate-100 leading-relaxed">
            {cur.question}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pickedIdx !== null || eliminated.length > 0}
              onClick={handleFiftyFifty}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 disabled:opacity-45"
            >
              50 / 50 Lifeline
            </button>
            <button
              type="button"
              onClick={() => setShowClue((c) => !c)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-500/30 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              {showClue ? 'Hide Clue' : 'Clue Hint'}
            </button>
          </div>
          {showClue && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-800 dark:text-amber-200">
              {cur.hint}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {cur.options.map((opt, oIdx) => {
            const isRemoved = eliminated.includes(oIdx);
            const isAns = oIdx === cur.correctIndex;
            const isPicked = pickedIdx === oIdx;
            let cls =
              'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#131D2D] hover:border-amber-400 text-slate-800 dark:text-slate-100';
            if (isRemoved) {
              cls = 'border-slate-200/40 dark:border-slate-800/40 opacity-30 line-through cursor-not-allowed';
            } else if (pickedIdx !== null) {
              if (isAns) cls = 'border-emerald-400 bg-emerald-500/15 text-emerald-900 dark:text-emerald-100';
              else if (isPicked) cls = 'border-rose-400 bg-rose-500/15 text-rose-900 dark:text-rose-100';
            }
            return (
              <button
                key={oIdx}
                onClick={() => handlePick(oIdx)}
                disabled={pickedIdx !== null || isRemoved}
                className={`p-4 rounded-xl border text-left transition-colors text-xs sm:text-sm font-medium flex items-start gap-2.5 ${cls}`}
              >
                <span className="font-mono text-xs opacity-65 mt-0.5">{String.fromCharCode(65 + oIdx)}.</span>
                <span>{opt}</span>
              </button>
            );
          })}
        </div>

        {pickedIdx !== null && (
          <div className="p-4 rounded-xl bg-slate-100/80 dark:bg-[#141E2E] border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold">
              {pickedIdx === cur.correctIndex ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span className="text-emerald-600 dark:text-emerald-300">
                    Bingo! +{100 * Math.min(3, Math.max(1, streak))} pts
                  </span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-rose-400" />
                  <span className="text-rose-600 dark:text-rose-300">
                    Correct Answer: {cur.options[cur.correctIndex]}
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{cur.funExplanation}</p>
            <button
              onClick={handleNext}
              className="px-4 py-2 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
            >
              {lives <= 0 || idx + 1 >= questions.length ? 'Finish Showdown' : 'Next Round'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// GAME 2: CRYSTAL PATTERN BLITZ (FUN VISUAL RAVEN MATRIX IQ GAME)
// ============================================================================
type GlyphShape = 'circle' | 'triangle' | 'square' | 'diamond' | 'hexagon';
type GlyphFill = 'outline' | 'solid' | 'striped';
type GlyphHue = { name: string; stroke: string };

const MATRIX_HUES: GlyphHue[] = [
  { name: 'Emerald', stroke: '#34D399' },
  { name: 'Cyan', stroke: '#22D3EE' },
  { name: 'Amber', stroke: '#FBBF24' },
  { name: 'Violet', stroke: '#A78BFA' },
  { name: 'Coral', stroke: '#FB7185' },
];

interface MatrixCell {
  shape: GlyphShape;
  hueIdx: number;
  rotation: number;
  dots: number;
  fill: GlyphFill;
}

interface MatrixPuzzle {
  grid: (MatrixCell | null)[][];
  answer: MatrixCell;
  options: MatrixCell[];
  hintText: string;
  ruleSummary: string;
}

function cellKey(c: MatrixCell): string {
  return `${c.shape}|${c.hueIdx}|${((c.rotation % 360) + 360) % 360}|${c.dots}|${c.fill}`;
}

function generateMatrixPuzzle(level: number): MatrixPuzzle {
  const shapes = shuffle<GlyphShape>(['circle', 'triangle', 'square', 'diamond', 'hexagon']).slice(0, 3);
  const hueOrder = shuffle([0, 1, 2, 3, 4]).slice(0, 3);
  const fills: GlyphFill[] = shuffle(['outline', 'solid', 'striped']);
  const rotStep = level >= 3 ? 90 : 0;
  const startRot = level >= 2 ? shuffle([0, 90, 180])[0] : 0;
  const dotOrder = shuffle([1, 2, 3]);

  const grid: (MatrixCell | null)[][] = [];
  let answerCell: MatrixCell = {
    shape: shapes[0],
    hueIdx: hueOrder[0],
    rotation: 0,
    dots: 1,
    fill: fills[0],
  };

  for (let r = 0; r < 3; r++) {
    const row: (MatrixCell | null)[] = [];
    for (let c = 0; c < 3; c++) {
      const shape = shapes[(r + c) % 3];
      const hueIdx = hueOrder[c];
      const rotation = level >= 2 ? (startRot + c * 90 + r * rotStep) % 360 : 0;
      const dots = dotOrder[r];
      const fill = level >= 3 ? fills[(r + c) % 3] : fills[0];
      const cell: MatrixCell = { shape, hueIdx, rotation, dots, fill };
      if (r === 2 && c === 2) {
        answerCell = cell;
        row.push(null);
      } else {
        row.push(cell);
      }
    }
    grid.push(row);
  }

  const distractors = new Map<string, MatrixCell>();
  const ansKey = cellKey(answerCell);
  const tryAdd = (cand: MatrixCell) => {
    const k = cellKey(cand);
    if (k !== ansKey && !distractors.has(k)) distractors.set(k, cand);
  };

  for (const s of shapes) tryAdd({ ...answerCell, shape: s });
  for (const h of hueOrder) tryAdd({ ...answerCell, hueIdx: h });
  for (const d of [1, 2, 3]) tryAdd({ ...answerCell, dots: d });
  for (const f of fills) tryAdd({ ...answerCell, fill: f });
  for (const rotDelta of [90, 180]) tryAdd({ ...answerCell, rotation: (answerCell.rotation + rotDelta) % 360 });

  while (distractors.size < 5) {
    tryAdd({
      shape: shapes[Math.floor(Math.random() * 3)],
      hueIdx: hueOrder[Math.floor(Math.random() * 3)],
      rotation: level >= 2 ? (startRot + Math.floor(Math.random() * 4) * 90) % 360 : 0,
      dots: dotOrder[Math.floor(Math.random() * 3)],
      fill: level >= 3 ? fills[Math.floor(Math.random() * 3)] : fills[0],
    });
  }

  const options = shuffle([answerCell, ...Array.from(distractors.values()).slice(0, 5)]);
  const hueNames = hueOrder.map((idx) => MATRIX_HUES[idx].name).join(', ');
  const hintText = `Look across Row 3 for which shape is missing, match Column 3's color (${MATRIX_HUES[answerCell.hueIdx].name}), and keep Row 3's dot count (${answerCell.dots} dot${answerCell.dots > 1 ? 's' : ''}).`;
  const ruleSummary = `Shapes cycle diagonally across rows/columns; columns lock colors (${hueNames}); each row shares its inner dot count (${dotOrder.join(' / ')})${
    level >= 2 ? '; white pointer rotates +90° across columns' : ''
  }.`;

  return { grid, answer: answerCell, options, hintText, ruleSummary };
}

const MatrixGlyphSvg: React.FC<{ cell: MatrixCell; size?: number }> = ({ cell, size = 66 }) => {
  const uid = React.useId();
  const hue = MATRIX_HUES[cell.hueIdx] || MATRIX_HUES[0];
  const fillStyle =
    cell.fill === 'solid' ? hue.stroke : cell.fill === 'striped' ? `url(#stripe-${uid})` : 'none';

  const dotPositions: [number, number][] =
    cell.dots === 1
      ? [[50, 50]]
      : cell.dots === 2
      ? [
          [41, 50],
          [59, 50],
        ]
      : [
          [50, 40],
          [40, 57],
          [60, 57],
        ];

  return (
    <svg viewBox="0 0 100 100" width={size} height={size}>
      <defs>
        <pattern id={`stripe-${uid}`} width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
          <line x1="0" y1="0" x2="0" y2="8" stroke={hue.stroke} strokeWidth="3.2" strokeOpacity="0.65" />
        </pattern>
      </defs>
      <g transform={`rotate(${cell.rotation} 50 50)`}>
        {cell.shape === 'circle' && (
          <circle cx="50" cy="50" r="27" fill={fillStyle} fillOpacity={cell.fill === 'solid' ? 0.25 : 1} stroke={hue.stroke} strokeWidth="3.5" />
        )}
        {cell.shape === 'square' && (
          <rect x="24" y="24" width="52" height="52" rx="6" fill={fillStyle} fillOpacity={cell.fill === 'solid' ? 0.25 : 1} stroke={hue.stroke} strokeWidth="3.5" />
        )}
        {cell.shape === 'triangle' && (
          <polygon points="50,18 80,74 20,74" fill={fillStyle} fillOpacity={cell.fill === 'solid' ? 0.25 : 1} stroke={hue.stroke} strokeWidth="3.5" strokeLinejoin="round" />
        )}
        {cell.shape === 'diamond' && (
          <polygon points="50,16 82,50 50,84 18,50" fill={fillStyle} fillOpacity={cell.fill === 'solid' ? 0.25 : 1} stroke={hue.stroke} strokeWidth="3.5" strokeLinejoin="round" />
        )}
        {cell.shape === 'hexagon' && (
          <polygon points="50,18 78,34 78,66 50,82 22,66 22,34" fill={fillStyle} fillOpacity={cell.fill === 'solid' ? 0.25 : 1} stroke={hue.stroke} strokeWidth="3.5" strokeLinejoin="round" />
        )}
        <line x1="50" y1="9" x2="50" y2="23" stroke="#F8FAFC" strokeWidth="4" strokeLinecap="round" />
      </g>
      {dotPositions.map(([cx, cy], idx) => (
        <circle key={idx} cx={cx} cy={cy} r="4.3" fill="#F8FAFC" stroke={hue.stroke} strokeWidth="1.5" />
      ))}
    </svg>
  );
};

const CrystalMatrixGame: React.FC<{
  banner: string;
  soundOn: boolean;
  onComplete: (payload: {
    game_id: IqGameId;
    score: number;
    max_score: number;
    level_reached: number;
    accuracy: number;
    details: string;
  }) => void;
}> = ({ banner, soundOn, onComplete }) => {
  const TOTAL_ROUNDS = 8;
  const [round, setRound] = useState(1);
  const [score, setScore] = useState(0);
  const [tier, setTier] = useState(1);
  const [lives, setLives] = useState(3);
  const [puzzle, setPuzzle] = useState<MatrixPuzzle>(() => generateMatrixPuzzle(1));
  const [pickedIdx, setPickedIdx] = useState<number | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [finished, setFinished] = useState(false);

  const handlePick = (idx: number) => {
    if (pickedIdx !== null || finished) return;
    setPickedIdx(idx);
    if (cellKey(puzzle.options[idx]) === cellKey(puzzle.answer)) {
      playTone(680, 0.1, soundOn);
      setScore((s) => s + 1);
    } else {
      playTone(220, 0.14, soundOn);
      setLives((l) => Math.max(0, l - 1));
    }
  };

  const handleNext = () => {
    if (lives <= 0 || round >= TOTAL_ROUNDS) {
      setFinished(true);
      onComplete({
        game_id: 'matrix',
        score,
        max_score: TOTAL_ROUNDS,
        level_reached: tier,
        accuracy: Math.round((score / TOTAL_ROUNDS) * 100),
        details: `Tier ${tier} Crystal Matrices`,
      });
      return;
    }
    const nextRound = round + 1;
    const nextTier = Math.min(3, Math.floor((nextRound - 1) / 3) + 1);
    setRound(nextRound);
    setTier(nextTier);
    setPuzzle(generateMatrixPuzzle(nextTier));
    setPickedIdx(null);
    setShowHint(false);
  };

  const handleRestart = () => {
    setRound(1);
    setScore(0);
    setTier(1);
    setLives(3);
    setPuzzle(generateMatrixPuzzle(1));
    setPickedIdx(null);
    setShowHint(false);
    setFinished(false);
  };

  if (finished) {
    return (
      <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl overflow-hidden">
        <div className="relative h-36 overflow-hidden">
          <img src={banner} alt="Crystal matrix" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#101722] via-slate-950/50 to-transparent" />
        </div>
        <div className="p-8 text-center space-y-4">
          <Trophy className="w-9 h-9 mx-auto text-emerald-400" />
          <h2 className="text-2xl font-semibold font-display text-slate-800 dark:text-slate-100">
            Crystal Pattern Blitz Complete
          </h2>
          <div className="font-mono text-3xl font-semibold tabular-nums text-emerald-400">
            {score} / {TOTAL_ROUNDS} ({Math.round((score / TOTAL_ROUNDS) * 100)}%)
          </div>
          <button
            onClick={handleRestart}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Play Again
          </button>
        </div>
      </div>
    );
  }

  const isCorrect = pickedIdx !== null && cellKey(puzzle.options[pickedIdx]) === cellKey(puzzle.answer);

  return (
    <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl overflow-hidden">
      <div className="relative h-28 bg-slate-950 overflow-hidden">
        <img src={banner} alt="Crystal matrix backdrop" referrerPolicy="no-referrer" className="w-full h-full object-cover opacity-75" />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/60 to-transparent" />
        <div className="absolute inset-0 px-6 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-emerald-200 text-sm">
            Which glowing crystal completes the bottom-right cell?
          </span>
          <div className="flex items-center gap-3 font-mono tabular-nums text-slate-200 bg-slate-950/70 px-3.5 py-1.5 rounded-xl border border-white/10">
            <span>Puzzle {round}/{TOTAL_ROUNDS} · Tier {tier}</span>
            <span className="inline-flex items-center gap-0.5">
              {[0, 1, 2].map((h) => (
                <Heart key={h} className={`w-3.5 h-3.5 ${h < lives ? 'text-rose-400 fill-rose-400' : 'text-slate-600'}`} />
              ))}
            </span>
          </div>
        </div>
      </div>

      <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-6 flex flex-col items-center space-y-3">
          <div className="grid grid-cols-3 gap-3 p-3.5 rounded-2xl bg-slate-900 border border-slate-800 shadow-inner">
            {puzzle.grid.flatMap((row, r) =>
              row.map((cell, c) => (
                <div
                  key={`${r}-${c}`}
                  className="w-22 h-22 sm:w-24 sm:h-24 rounded-xl bg-[#131D2D] border border-slate-700/70 flex items-center justify-center"
                >
                  {cell ? (
                    <MatrixGlyphSvg cell={cell} size={64} />
                  ) : (
                    <span className="font-mono text-2xl font-semibold text-teal-300">?</span>
                  )}
                </div>
              ))
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowHint((h) => !h)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <HelpCircle className="w-3.5 h-3.5 text-emerald-400" />
            {showHint ? 'Hide Pattern Hint' : 'Reveal Pattern Hint'}
          </button>
          {showHint && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-800 dark:text-emerald-200 max-w-md text-center">
              {puzzle.hintText}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 space-y-4">
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Select the matching crystal tile:
          </div>
          <div className="grid grid-cols-3 gap-3">
            {puzzle.options.map((opt, idx) => {
              const isAns = cellKey(opt) === cellKey(puzzle.answer);
              const isPicked = pickedIdx === idx;
              let borderClass = 'border-slate-700/70 bg-[#131D2D] hover:border-teal-400';
              if (pickedIdx !== null) {
                if (isAns) borderClass = 'border-emerald-400 bg-emerald-950/50';
                else if (isPicked) borderClass = 'border-rose-400 bg-rose-950/50';
              }
              return (
                <button
                  key={idx}
                  onClick={() => handlePick(idx)}
                  disabled={pickedIdx !== null}
                  className={`relative p-3 rounded-xl border flex flex-col items-center justify-center transition-colors ${borderClass}`}
                >
                  <span className="absolute top-1.5 left-2 font-mono text-[10px] text-slate-400">
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <MatrixGlyphSvg cell={opt} size={60} />
                </button>
              );
            })}
          </div>

          {pickedIdx !== null && (
            <div className="p-4 rounded-xl bg-slate-100/80 dark:bg-[#141E2E] border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                {isCorrect ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span className="text-emerald-600 dark:text-emerald-300">Correct Pattern!</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4 text-rose-400" />
                    <span className="text-rose-600 dark:text-rose-300">Not Quite</span>
                  </>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{puzzle.ruleSummary}</p>
              <button
                onClick={handleNext}
                className="px-4 py-2 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
              >
                {lives <= 0 || round >= TOTAL_ROUNDS ? 'Finish Round' : 'Next Matrix'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// GAME 3: CHROMATIC MEMORY ORBIT (FUN 1-BACK & 2-BACK ARCADE)
// ============================================================================
interface NBackTrial {
  pos: number;
  letter: string;
}

const NBACK_LETTERS = ['C', 'H', 'K', 'L', 'Q', 'R', 'S', 'T'];
const NBACK_PALETTE: Record<string, string> = {
  C: 'from-cyan-500 to-teal-500 border-cyan-300',
  H: 'from-violet-500 to-indigo-500 border-violet-300',
  K: 'from-emerald-500 to-teal-500 border-emerald-300',
  L: 'from-amber-400 to-orange-500 border-amber-200',
  Q: 'from-rose-500 to-pink-500 border-rose-300',
  R: 'from-sky-400 to-blue-600 border-sky-200',
  S: 'from-fuchsia-500 to-purple-600 border-fuchsia-300',
  T: 'from-lime-400 to-emerald-500 border-lime-200',
};

const ChromaticOrbitNBackGame: React.FC<{
  banner: string;
  soundOn: boolean;
  onComplete: (payload: {
    game_id: IqGameId;
    score: number;
    max_score: number;
    level_reached: number;
    accuracy: number;
    details: string;
  }) => void;
}> = ({ banner, soundOn, onComplete }) => {
  const TOTAL_TRIALS = 10;
  const [nLevel, setNLevel] = useState<1 | 2>(1);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [trials, setTrials] = useState<NBackTrial[]>([]);
  const [step, setStep] = useState(-1);
  const [posClaimed, setPosClaimed] = useState(false);
  const [letterClaimed, setLetterClaimed] = useState(false);
  const [hits, setHits] = useState(0);
  const [misses, setMisses] = useState(0);
  const [opportunities, setOpportunities] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [finished, setFinished] = useState(false);
  const [stepTick, setStepTick] = useState(0);

  const stepDurationMs = nLevel === 1 ? 3400 : 2900;

  const stepRef = useRef(step);
  stepRef.current = step;
  const trialsRef = useRef(trials);
  trialsRef.current = trials;
  const posClaimedRef = useRef(posClaimed);
  posClaimedRef.current = posClaimed;
  const letterClaimedRef = useRef(letterClaimed);
  letterClaimedRef.current = letterClaimed;

  const startSession = () => {
    const seq: NBackTrial[] = [];
    const smallerAlphabet = nLevel === 1 ? NBACK_LETTERS.slice(0, 5) : NBACK_LETTERS;
    let opp = 0;
    for (let i = 0; i < TOTAL_TRIALS; i++) {
      let pos = Math.floor(Math.random() * 9);
      let letter = smallerAlphabet[Math.floor(Math.random() * smallerAlphabet.length)];
      if (i >= nLevel && Math.random() < 0.4) pos = seq[i - nLevel].pos;
      if (i >= nLevel && Math.random() < 0.4) letter = seq[i - nLevel].letter;
      if (i >= nLevel) {
        if (pos === seq[i - nLevel].pos) opp++;
        if (letter === seq[i - nLevel].letter) opp++;
      }
      seq.push({ pos, letter });
    }
    // Guarantee at least 3 enjoyable match moments
    if (opp < 3 && seq.length > nLevel + 1) {
      seq[nLevel].pos = seq[0].pos;
      seq[nLevel + 1].letter = seq[1].letter;
      opp += 2;
    }
    setTrials(seq);
    setOpportunities(Math.max(1, opp));
    setStep(0);
    setStepTick(0);
    setHits(0);
    setMisses(0);
    setPosClaimed(false);
    setLetterClaimed(false);
    setFeedback('Watch the first crystal appear…');
    setPaused(false);
    setFinished(false);
    setRunning(true);
  };

  const advanceStep = useCallback(() => {
    setStep((prev) => {
      const next = prev + 1;
      if (next >= TOTAL_TRIALS) {
        setRunning(false);
        setFinished(true);
        return prev;
      }
      setPosClaimed(false);
      setLetterClaimed(false);
      setStepTick(0);
      setFeedback('');
      return next;
    });
  }, []);

  useEffect(() => {
    if (!running || paused || finished) return;
    const tickMs = 100;
    const totalTicks = Math.round(stepDurationMs / tickMs);
    const interval = window.setInterval(() => {
      setStepTick((prev) => {
        if (prev + 1 >= totalTicks) {
          advanceStep();
          return 0;
        }
        return prev + 1;
      });
    }, tickMs);
    return () => window.clearInterval(interval);
  }, [running, paused, finished, stepDurationMs, advanceStep]);

  const recordedRef = useRef(false);
  useEffect(() => {
    if (finished && !recordedRef.current) {
      recordedRef.current = true;
      const acc = Math.min(100, Math.round((hits / Math.max(1, opportunities)) * 100));
      onComplete({
        game_id: 'nback',
        score: hits,
        max_score: opportunities,
        level_reached: nLevel,
        accuracy: acc,
        details: `${nLevel}-Back Orbit · ${hits}/${opportunities} matches`,
      });
    }
    if (!finished) recordedRef.current = false;
  }, [finished, hits, opportunities, nLevel, onComplete]);

  const checkMatch = useCallback(
    (kind: 'pos' | 'letter') => {
      const s = stepRef.current;
      const list = trialsRef.current;
      if (!running || s < nLevel) return;
      const cur = list[s];
      const back = list[s - nLevel];

      if (kind === 'pos') {
        if (posClaimedRef.current) return;
        setPosClaimed(true);
        if (cur.pos === back.pos) {
          playTone(720, 0.08, soundOn);
          setHits((h) => h + 1);
          setFeedback('Nice catch — Same Tile!');
        } else {
          playTone(260, 0.1, soundOn);
          setMisses((m) => m + 1);
          setFeedback('Different tile from last comparison — keep going!');
        }
      } else {
        if (letterClaimedRef.current) return;
        setLetterClaimed(true);
        if (cur.letter === back.letter) {
          playTone(860, 0.08, soundOn);
          setHits((h) => h + 1);
          setFeedback('Great memory — Same Color & Letter!');
        } else {
          playTone(260, 0.1, soundOn);
          setMisses((m) => m + 1);
          setFeedback('Different symbol — no points lost!');
        }
      }
    },
    [running, nLevel, soundOn]
  );

  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'a') checkMatch('pos');
      if (e.key.toLowerCase() === 'l') checkMatch('letter');
      if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running, checkMatch]);

  const currentTrial = step >= 0 && trials[step] ? trials[step] : null;
  const previousTrial = nLevel === 1 && step >= 1 && trials[step - 1] ? trials[step - 1] : null;
  const activeTileStyle = currentTrial ? NBACK_PALETTE[currentTrial.letter] || NBACK_PALETTE.C : '';
  const stepProgressPct = Math.min(100, Math.round((stepTick / Math.max(1, Math.round(stepDurationMs / 100))) * 100));

  return (
    <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl overflow-hidden">
      <div className="relative h-28 bg-slate-950 overflow-hidden">
        <img src={banner} alt="Chromatic Orbit N-Back" referrerPolicy="no-referrer" className="w-full h-full object-cover opacity-80" />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/60 to-transparent" />
        <div className="absolute inset-0 px-6 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <div className="text-cyan-300 font-medium">Chromatic Memory Orbit ({nLevel}-Back)</div>
            <div className="text-white text-sm font-semibold font-display">
              {nLevel === 1
                ? 'Tap a button whenever the tile or letter matches the turn right before this!'
                : 'Tap whenever the tile or letter matches 2 turns back!'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {([1, 2] as (1 | 2)[]).map((n) => (
              <button
                key={n}
                disabled={running}
                onClick={() => setNLevel(n)}
                className={`px-3 py-1 rounded-lg text-xs font-medium border ${
                  nLevel === n
                    ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                    : 'bg-slate-900/70 text-slate-200 border-white/15 disabled:opacity-50'
                }`}
              >
                {n}-Back {n === 1 ? '(Easy)' : '(Pro)'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="p-6">
        {!running && !finished ? (
          <div className="py-10 text-center space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto leading-relaxed">
              {nLevel === 1
                ? '1-Back Warm-Up: Just remember the previous crystal (shown with a soft dotted ring on the grid) and tap Same Tile or Same Letter if it repeats. You can pause or skip ahead anytime.'
                : '2-Back Pro: Remember the crystal from two turns earlier. Press buttons below or keys A (Tile) and L (Letter).'}
            </p>
            <button
              onClick={startSession}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
            >
              <Play className="w-4 h-4" />
              Start {nLevel}-Back Orbit ({TOTAL_TRIALS} Turns)
            </button>
          </div>
        ) : finished ? (
          <div className="py-8 text-center space-y-4">
            <Trophy className="w-9 h-9 mx-auto text-cyan-400" />
            <h3 className="text-2xl font-semibold font-display text-slate-800 dark:text-slate-100">
              Memory Orbit Complete!
            </h3>
            <div className="font-mono text-3xl font-semibold tabular-nums text-cyan-400">
              {hits} / {opportunities} Matches ({Math.min(100, Math.round((hits / Math.max(1, opportunities)) * 100))}%)
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Extra guesses: {misses} · Total Score: {hits} pts
            </p>
            <button
              onClick={startSession}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Play Again
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-6 flex flex-col items-center space-y-3">
              <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-inner">
                {Array.from({ length: 9 }).map((_, cellIdx) => {
                  const active = currentTrial?.pos === cellIdx;
                  const wasPrev = previousTrial?.pos === cellIdx && !active;
                  return (
                    <div
                      key={cellIdx}
                      className={`w-20 h-20 rounded-xl border flex flex-col items-center justify-center font-mono text-2xl font-bold transition-all duration-150 ${
                        active
                          ? `bg-gradient-to-br ${activeTileStyle} text-slate-950 scale-105`
                          : wasPrev
                          ? 'bg-[#131D2D] border-dashed border-cyan-400/60 text-cyan-300/70'
                          : 'bg-[#131D2D] border-slate-800 text-transparent'
                      }`}
                    >
                      {active ? (
                        currentTrial.letter
                      ) : wasPrev ? (
                        <span className="text-[10px] font-sans font-medium tracking-wide">
                          prev ({previousTrial.letter})
                        </span>
                      ) : (
                        ''
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="w-64 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-cyan-500 transition-all duration-100"
                  style={{ width: `${stepProgressPct}%` }}
                />
              </div>
            </div>

            <div className="md:col-span-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  Turn {step + 1}/{TOTAL_TRIALS} · Hits {hits}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPaused((p) => !p)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                    {paused ? 'Resume' : 'Pause'}
                  </button>
                  <button
                    type="button"
                    onClick={advanceStep}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Next Turn
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={step < nLevel || posClaimed}
                  onClick={() => checkMatch('pos')}
                  className={`py-4 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                    posClaimed
                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-700 dark:text-cyan-200'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131D2D] hover:border-cyan-400 disabled:opacity-40'
                  }`}
                >
                  Same Tile (Key A)
                </button>
                <button
                  type="button"
                  disabled={step < nLevel || letterClaimed}
                  onClick={() => checkMatch('letter')}
                  className={`py-4 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                    letterClaimed
                      ? 'border-violet-400 bg-violet-500/20 text-violet-700 dark:text-violet-200'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131D2D] hover:border-violet-400 disabled:opacity-40'
                  }`}
                >
                  Same Letter (Key L)
                </button>
              </div>
              <div className="min-h-6 text-xs font-medium text-teal-600 dark:text-teal-300">
                {paused ? 'Paused — take your time, then click Resume.' : feedback}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// GAME 4: CONSTELLATION FLIP (CHIMP TEST — ZERO GEOMETRY, PURE FUN IQ GAME)
// ============================================================================
const NODE_HUES = [
  'from-cyan-400 to-teal-500 border-cyan-200 text-slate-950',
  'from-amber-400 to-orange-500 border-amber-200 text-slate-950',
  'from-fuchsia-400 to-purple-500 border-fuchsia-200 text-slate-950',
  'from-emerald-400 to-teal-500 border-emerald-200 text-slate-950',
  'from-sky-400 to-indigo-500 border-sky-200 text-slate-950',
];

const ConstellationFlipGame: React.FC<{
  banner: string;
  soundOn: boolean;
  onComplete: (payload: {
    game_id: IqGameId;
    score: number;
    max_score: number;
    level_reached: number;
    accuracy: number;
    details: string;
  }) => void;
}> = ({ banner, soundOn, onComplete }) => {
  const TOTAL_CELLS = 20; // 5x4 grid
  const [level, setLevel] = useState(1); // Level 1 starts super friendly with 4 nodes!
  const [lives, setLives] = useState(3);
  const [nodes, setNodes] = useState<Record<number, number>>({});
  const [nextExpected, setNextExpected] = useState(1);
  const [veiled, setVeiled] = useState(false);
  const [peekActive, setPeekActive] = useState(false);
  const [peeksLeft, setPeeksLeft] = useState(1);
  const [roundWon, setRoundWon] = useState(false);
  const [finished, setFinished] = useState(false);

  const countForLevel = (lv: number) => Math.min(11, lv + 3);

  const setupLevel = useCallback((lv: number) => {
    const count = countForLevel(lv);
    const chosenCells = shuffle(Array.from({ length: TOTAL_CELLS }, (_, i) => i)).slice(0, count);
    const map: Record<number, number> = {};
    chosenCells.forEach((cellIdx, i) => {
      map[cellIdx] = i + 1;
    });
    setNodes(map);
    setNextExpected(1);
    setVeiled(false);
    setPeekActive(false);
    setPeeksLeft(1);
    setRoundWon(false);
  }, []);

  useEffect(() => {
    setupLevel(1);
  }, [setupLevel]);

  const handleTap = (cellIdx: number) => {
    if (finished || roundWon) return;
    const num = nodes[cellIdx];
    if (!num || num < nextExpected) return;

    if (num === nextExpected) {
      playTone(540 + num * 45, 0.08, soundOn);
      if (num === 1) setVeiled(true);
      const total = countForLevel(level);
      if (num === total) {
        setRoundWon(true);
      } else {
        setNextExpected(num + 1);
      }
    } else {
      playTone(200, 0.15, soundOn);
      const nextLives = lives - 1;
      setLives(nextLives);
      if (nextLives <= 0) {
        setFinished(true);
        const cleared = Math.max(0, level - 1);
        onComplete({
          game_id: 'spatial',
          score: cleared,
          max_score: 8,
          level_reached: level,
          accuracy: Math.min(100, Math.round((cleared / Math.max(1, level)) * 100)),
          details: `Constellation Flip · Reached ${countForLevel(level)} orbs`,
        });
      } else {
        setupLevel(level);
      }
    }
  };

  const handlePeek = () => {
    if (!veiled || peeksLeft <= 0 || peekActive) return;
    setPeeksLeft((p) => p - 1);
    setPeekActive(true);
    setTimeout(() => setPeekActive(false), 900);
  };

  const handleNextLevel = () => {
    const nextLv = level + 1;
    if (nextLv > 8) {
      setFinished(true);
      onComplete({
        game_id: 'spatial',
        score: 8,
        max_score: 8,
        level_reached: 8,
        accuracy: 100,
        details: `Constellation Flip · Cleared all 8 levels!`,
      });
      return;
    }
    setLevel(nextLv);
    setupLevel(nextLv);
  };

  const handleRestart = () => {
    setLevel(1);
    setLives(3);
    setFinished(false);
    setupLevel(1);
  };

  if (finished) {
    return (
      <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl overflow-hidden">
        <div className="relative h-36 overflow-hidden">
          <img src={banner} alt="Constellation Flip" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#101722] via-slate-950/50 to-transparent" />
        </div>
        <div className="p-8 text-center space-y-4">
          <Trophy className="w-9 h-9 mx-auto text-fuchsia-400" />
          <h2 className="text-2xl font-semibold font-display text-slate-800 dark:text-slate-100">
            Constellation Flip Complete!
          </h2>
          <div className="font-mono text-3xl font-semibold tabular-nums text-fuchsia-400">
            Level {level} · {countForLevel(level)} Orbs
          </div>
          <button
            onClick={handleRestart}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Play Again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl overflow-hidden">
      <div className="relative h-28 bg-slate-950 overflow-hidden">
        <img src={banner} alt="Constellation Flip" referrerPolicy="no-referrer" className="w-full h-full object-cover opacity-80" />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/60 to-transparent" />
        <div className="absolute inset-0 px-6 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <div className="text-fuchsia-300 font-medium">Constellation Flip · Level {level}/8</div>
            <div className="text-white text-sm font-semibold font-display">
              Tap 1 first—remaining crystals hide, then tap them in order!
            </div>
          </div>
          <div className="flex items-center gap-3 font-mono tabular-nums text-slate-100 bg-slate-950/70 px-3.5 py-1.5 rounded-xl border border-white/10">
            <span>{countForLevel(level)} Orbs</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-0.5">
              {[0, 1, 2].map((h) => (
                <Heart key={h} className={`w-3.5 h-3.5 ${h < lives ? 'text-rose-400 fill-rose-400' : 'text-slate-600'}`} />
              ))}
            </span>
          </div>
        </div>
      </div>

      <div className="p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 dark:text-slate-300">
            Next orb to tap: <span className="font-mono font-bold text-fuchsia-500 dark:text-fuchsia-300">#{nextExpected}</span>
          </div>
          {veiled && !roundWon && (
            <button
              type="button"
              disabled={peeksLeft <= 0 || peekActive}
              onClick={handlePeek}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-fuchsia-400/35 text-fuchsia-700 dark:text-fuchsia-300 hover:bg-fuchsia-500/10 disabled:opacity-40"
            >
              <Eye className="w-3.5 h-3.5" />
              Peek Numbers ({peeksLeft} left)
            </button>
          )}
        </div>

        <div className="grid grid-cols-5 gap-3 max-w-lg mx-auto p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-inner">
          {Array.from({ length: TOTAL_CELLS }).map((_, cellIdx) => {
            const num = nodes[cellIdx];
            const alreadyCleared = num !== undefined && num < nextExpected;
            const visibleNumber = num !== undefined && (!veiled || peekActive || roundWon);
            const hueCls = num ? NODE_HUES[(num - 1) % NODE_HUES.length] : '';

            if (!num || alreadyCleared) {
              return (
                <div
                  key={cellIdx}
                  className="h-14 sm:h-16 rounded-xl bg-[#111927] border border-slate-800/50 flex items-center justify-center"
                >
                  {alreadyCleared && <Check className="w-4 h-4 text-emerald-500/60" />}
                </div>
              );
            }

            return (
              <button
                key={cellIdx}
                type="button"
                onClick={() => handleTap(cellIdx)}
                className={`h-14 sm:h-16 rounded-xl border font-mono text-lg font-bold transition-transform hover:scale-105 flex items-center justify-center ${
                  visibleNumber
                    ? `bg-gradient-to-br ${hueCls}`
                    : 'bg-[#1D283A] border-fuchsia-400/45 text-transparent hover:border-fuchsia-300'
                }`}
              >
                {visibleNumber ? num : '✦'}
              </button>
            );
          })}
        </div>

        {roundWon && (
          <div className="text-center space-y-3 pt-1">
            <div className="text-sm font-semibold text-emerald-600 dark:text-emerald-300">
              Level {level} Cleared! Ready for {countForLevel(level + 1)} orbs?
            </div>
            <button
              onClick={handleNextLevel}
              className="px-5 py-2.5 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
            >
              {level >= 8 ? 'Finish Challenge' : `Next Level (${countForLevel(level + 1)} Orbs)`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// MAIN VIEW COMPONENT: IQ LEVEL GAMES
// ============================================================================
export const IqGamesView: React.FC<IqGamesViewProps> = ({
  timer,
  onOpenFocusTimer,
  onOpenPlanner,
  onDataChanged,
}) => {
  const [selectedGame, setSelectedGame] = useState<IqGameId | null>(null);
  const [scores, setScores] = useState<IqGameScore[]>([]);
  const [planner, setPlanner] = useState<PlannerPayload | null>(null);
  const [soundOn, setSoundOn] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const [scoreData, plannerData] = await Promise.all([
        apiFetch<IqGameScore[]>('/api/iq-games/scores'),
        apiFetch<PlannerPayload>('/api/planner'),
      ]);
      setScores(scoreData);
      setPlanner(plannerData);
    } catch {
      // ignore transient
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleTogglePlanItem = async (itemId: string, nextCompleted: boolean) => {
    await apiFetch(`/api/planner/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed: nextCompleted }),
    });
    await loadData();
    onDataChanged();
  };

  const recordScore = useCallback(
    async (payload: {
      game_id: IqGameId;
      score: number;
      max_score: number;
      level_reached: number;
      accuracy: number;
      details: string;
    }) => {
      try {
        await apiFetch('/api/iq-games/scores', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await loadData();
        onDataChanged();
      } catch {
        // ignore
      }
    },
    [loadData, onDataChanged]
  );

  const bestByGame = useMemo(() => {
    const map: Partial<Record<IqGameId, IqGameScore>> = {};
    for (const s of scores) {
      const cur = map[s.game_id];
      if (!cur || s.score > cur.score || (s.score === cur.score && s.accuracy > cur.accuracy)) {
        map[s.game_id] = s;
      }
    }
    return map;
  }, [scores]);

  const allPlanItems = planner?.items || [];
  const studiedItems = useMemo(() => allPlanItems.filter((i) => i.completed), [allPlanItems]);

  // STRICT LOCK: Games only unlock while a Focus Break is actively running!
  const isBreakActive = timer.isBreakActive;

  if (!isBreakActive) {
    const isStudyingNow = timer.state.mode === 'focus' && timer.state.running;
    const isBreakPaused = timer.state.mode === 'break' && !timer.state.running && timer.state.secondsLeft > 0;

    return (
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-8 space-y-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-2 max-w-xl">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-teal-700 dark:text-teal-300">
                <Lock className="w-3.5 h-3.5" />
                <span>Focus Break Required · Study Protection Active</span>
              </div>
              <h1 className="text-3xl font-semibold font-display text-slate-800 dark:text-slate-100 tracking-tight text-balance">
                IQ Level Games
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Vibrant visual IQ games plus a gamified Topic Quiz Showdown built strictly from topics you’ve ticked in your AI Study Planner—unlocked when a Focus Break begins.
              </p>
            </div>

            <div className="px-5 py-3.5 rounded-2xl bg-slate-100/80 dark:bg-[#151F2E] border border-slate-200 dark:border-slate-800 text-right shrink-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {isStudyingNow
                  ? 'Study Session Remaining'
                  : isBreakPaused
                  ? 'Focus Break Paused'
                  : 'Focus Timer Ready'}
              </div>
              <div className="font-mono text-2xl font-semibold tabular-nums text-slate-800 dark:text-slate-100 mt-0.5">
                {formatTimerClock(timer.state.secondsLeft)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-200/70 dark:border-slate-800">
            {isStudyingNow ? (
              <>
                <button
                  onClick={onOpenFocusTimer}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
                >
                  <Clock className="w-3.5 h-3.5" />
                  Open Focus Timer
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Finish your study block to unlock Focus Break automatically.
                </span>
              </>
            ) : isBreakPaused ? (
              <>
                <button
                  onClick={timer.toggle}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
                >
                  <Play className="w-3.5 h-3.5" />
                  Resume Focus Break ({formatTimerClock(timer.state.secondsLeft)})
                </button>
                <button
                  onClick={onOpenFocusTimer}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Clock className="w-3.5 h-3.5" />
                  Open Focus Timer
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => timer.startBreak(5)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
                >
                  <Coffee className="w-3.5 h-3.5" />
                  Start 5m Focus Break
                </button>
                <button
                  onClick={() => timer.startBreak(10)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Start 10m Break
                </button>
                <button
                  onClick={onOpenFocusTimer}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Clock className="w-3.5 h-3.5" />
                  Open Focus Timer
                </button>
              </>
            )}
          </div>
        </div>

        {/* Helpful Study-Plan Status Hint while locked */}
        <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-300">
              <Lightbulb className="w-4 h-4" />
              {studiedItems.length > 0
                ? `Study-Synced Quiz Ready (${studiedItems.length} ticked topics)`
                : allPlanItems.length === 0
                ? 'Getting Started Hint: Your Study Planner is Empty'
                : `Getting Started Hint: 0 of ${allPlanItems.length} Planned Topics Ticked Yet`}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {studiedItems.length > 0
                ? 'Your Studied Topic Quiz Showdown will only pull questions from the topics you have checked off as studied.'
                : 'Create your monthly study plan in AI Study Planner and tick topics as you study them—only ticked topics appear in the Quiz Showdown!'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPlanner}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <CalendarRange className="w-3.5 h-3.5" />
            Open AI Study Planner
          </button>
        </div>

        {/* Locked Previews */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {GAME_CATALOG.map((g) => {
            const best = bestByGame[g.id];
            return (
              <div
                key={g.id}
                className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl overflow-hidden opacity-85"
              >
                <div className="relative h-40 bg-slate-950 overflow-hidden">
                  <img src={g.image} alt={g.title} referrerPolicy="no-referrer" className="w-full h-full object-cover brightness-75 saturate-110" />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent" />
                  <div className="absolute top-3 right-3 p-2 rounded-xl bg-slate-950/70 backdrop-blur-xs border border-white/10 text-slate-200">
                    <Lock className="w-3.5 h-3.5" />
                  </div>
                  <div className="absolute bottom-3 left-4 right-4">
                    <div className={`text-[11px] font-medium ${g.accentText}`}>{g.modeLabel}</div>
                    <h3 className="text-lg font-semibold font-display text-white">{g.title}</h3>
                  </div>
                </div>
                <div className="p-4 space-y-2">
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{g.desc}</p>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums pt-1">
                    {best ? `Personal Best: ${best.score}/${best.max_score} · ${best.accuracy}%` : 'Start a Focus Break to unlock'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const activeMeta = GAME_CATALOG.find((g) => g.id === selectedGame);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Focus Break Countdown Bar */}
      <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3">
          {selectedGame ? (
            <button
              onClick={() => setSelectedGame(null)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              All Games
            </button>
          ) : (
            <Brain className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          )}
          <div>
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              {activeMeta ? activeMeta.title : 'IQ Level Games'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Focus Break Active · Automatically locks when timer reaches 00:00
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSoundOn((s) => !s)}
            aria-label={soundOn ? 'Mute sound effects' : 'Enable sound effects'}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white"
          >
            {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>
          <div className="text-right">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Break Remaining</div>
            <div className="font-mono text-base font-semibold tabular-nums text-teal-600 dark:text-teal-400">
              {formatTimerClock(timer.state.secondsLeft)}
            </div>
          </div>
          <button
            onClick={timer.endBreak}
            className="px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            End Break
          </button>
        </div>
      </div>

      {!selectedGame ? (
        <>
          {/* Study-Synced Guidance Banner */}
          <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-300">
                <Lightbulb className="w-4 h-4" />
                {studiedItems.length > 0
                  ? `Quiz Showdown Synced · ${studiedItems.length} Studied Topics Ticked`
                  : allPlanItems.length === 0
                  ? 'New Here? Hint: Create a Study Plan to Unlock Topic Quizzes!'
                  : `Hint: ${allPlanItems.length} Topics Planned, 0 Ticked as Studied Yet`}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {studiedItems.length > 0
                  ? `Ready to quiz you strictly on: ${studiedItems
                      .slice(0, 4)
                      .map((i) => i.topic_title)
                      .join(', ')}${studiedItems.length > 4 ? ` (+${studiedItems.length - 4} more)` : ''}.`
                  : 'You haven’t marked any studied topics yet! Play the 3 visual IQ arcade games anytime, or open AI Study Planner to plan & tick studied topics so our Quiz Showdown quizzes you only on what you know.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenPlanner}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <CalendarRange className="w-3.5 h-3.5" />
              {studiedItems.length > 0 ? 'Update Ticked Topics' : 'Open AI Study Planner'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {GAME_CATALOG.map((game) => {
              const Icon = game.icon;
              const best = bestByGame[game.id];
              return (
                <div
                  key={game.id}
                  className={`group bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 ${game.accentBorder} rounded-2xl overflow-hidden flex flex-col justify-between transition-all duration-200 shadow-sm hover:shadow-md`}
                >
                  <div>
                    <div className="relative h-48 bg-slate-950 overflow-hidden">
                      <img
                        src={game.image}
                        alt={game.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/30 to-transparent" />
                      <div className={`absolute inset-0 bg-gradient-to-br ${game.accentBg}`} />
                      <div className="absolute bottom-3.5 left-5 right-5 flex items-end justify-between gap-3">
                        <div>
                          <div className={`text-xs font-medium ${game.accentText}`}>{game.modeLabel}</div>
                          <h2 className="text-xl font-semibold font-display text-white mt-0.5">{game.title}</h2>
                        </div>
                        <div className="p-2 rounded-xl bg-slate-950/60 backdrop-blur-xs border border-white/10 text-white shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                      </div>
                    </div>

                    <p className="p-5 pb-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{game.desc}</p>
                  </div>

                  <div className="px-5 py-4 border-t border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between gap-3">
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {game.id === 'sequence'
                        ? studiedItems.length > 0
                          ? `${studiedItems.length} ticked topics ready`
                          : 'Needs 1+ ticked topic'
                        : best
                        ? `Best: ${best.score}/${best.max_score} · ${best.accuracy}%`
                        : 'Ready to play'}
                    </span>
                    <button
                      onClick={() => setSelectedGame(game.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {game.id === 'sequence' && studiedItems.length === 0 ? 'See How to Unlock' : 'Play Now'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {scores.length > 0 && (
            <div className="bg-[#F9FBFD] dark:bg-[#101722] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                <Trophy className="w-4 h-4 text-amber-400" />
                Recent IQ Game Scores
              </div>
              <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
                {scores.slice(0, 8).map((sc) => (
                  <div key={sc.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-100">
                        {sc.game_id === 'sequence'
                          ? 'Topic Quiz Showdown'
                          : sc.game_id === 'matrix'
                          ? 'Crystal Pattern Blitz'
                          : sc.game_id === 'nback'
                          ? 'Chromatic Memory Orbit'
                          : 'Constellation Flip'}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400">{sc.details}</span>
                    </div>
                    <div className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      {sc.score}/{sc.max_score} · {sc.accuracy}% · {formatDateShort(sc.played_at)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {selectedGame === 'sequence' && (
            <StudiedTopicQuizGame
              banner={activeMeta!.image}
              soundOn={soundOn}
              allPlanItems={allPlanItems}
              studiedItems={studiedItems}
              onTogglePlanItem={handleTogglePlanItem}
              onOpenPlanner={onOpenPlanner}
              onComplete={recordScore}
            />
          )}
          {selectedGame === 'matrix' && (
            <CrystalMatrixGame banner={activeMeta!.image} soundOn={soundOn} onComplete={recordScore} />
          )}
          {selectedGame === 'nback' && (
            <ChromaticOrbitNBackGame banner={activeMeta!.image} soundOn={soundOn} onComplete={recordScore} />
          )}
          {selectedGame === 'spatial' && (
            <ConstellationFlipGame banner={activeMeta!.image} soundOn={soundOn} onComplete={recordScore} />
          )}
        </>
      )}
    </div>
  );
};
