import React, { useMemo, useState } from 'react';
import { Eye, EyeOff, Pin } from 'lucide-react';
import { CompiledTopicalPack, TopicalTemplateId } from '../types';

export interface TopicalTemplateOption {
  id: TopicalTemplateId;
  name: string;
  subtitle: string;
  swatch: string;
}

export const TOPICAL_TEMPLATES: TopicalTemplateOption[] = [
  {
    id: 'prism_studio',
    name: '1. Prism Studio',
    subtitle: 'Cobalt & sky headers paired with classic butter-yellow pinned sticky notes',
    swatch: 'from-indigo-600 via-sky-500 to-amber-300',
  },
  {
    id: 'citrus_botanical',
    name: '2. Botanical Citrus',
    subtitle: 'Emerald & tangerine frames paired with fresh mint-green ruled sticky notes',
    swatch: 'from-emerald-600 via-teal-500 to-orange-400',
  },
  {
    id: 'royal_editorial',
    name: '3. Royal Indigo & Gold',
    subtitle: 'Deep violet-cobalt cards paired with warm marigold-gold sticky notes',
    swatch: 'from-violet-700 via-purple-600 to-amber-400',
  },
  {
    id: 'coral_pop',
    name: '4. Coral & Aqua',
    subtitle: 'Coral-rose question sheets paired with crisp sky-aqua sticky notes',
    swatch: 'from-rose-600 via-orange-500 to-cyan-400',
  },
  {
    id: 'emerald_atelier',
    name: '5. Emerald & Apricot',
    subtitle: 'Teal-jade question panels paired with warm peach-apricot sticky notes',
    swatch: 'from-teal-700 via-emerald-500 to-orange-300',
  },
  {
    id: 'sunset_canvas',
    name: '6. Sunset Berry',
    subtitle: 'Berry-magenta & amber accents paired with pastel rose & lemon sticky notes',
    swatch: 'from-fuchsia-700 via-rose-500 to-amber-400',
  },
];

interface TemplateTheme {
  bannerGradient: string;
  outerCanvasBg: string;
  questionCardBg: string;
  questionTopStripes: string[];
  yearLabelColors: Record<string, string>;
  stickyPaperBg: string;
  stickyAltPaperBg?: string;
  stickyInk: string;
  stickySubInk: string;
  stickyRuleColor: string;
  stickyTapeBg: string;
  stickyFoldBg: string;
  answerBoxBg: string;
}

const DEFAULT_YEAR_COLORS: Record<string, string> = {
  '2026': 'bg-indigo-600 text-white',
  '2025': 'bg-sky-600 text-white',
  '2024': 'bg-teal-600 text-white',
  '2023': 'bg-emerald-600 text-white',
  '2022': 'bg-amber-600 text-white',
  '2021': 'bg-orange-600 text-white',
  '2020': 'bg-rose-600 text-white',
  Specimen: 'bg-purple-700 text-white',
};

const TEMPLATE_THEMES: Record<TopicalTemplateId, TemplateTheme> = {
  prism_studio: {
    bannerGradient: 'bg-gradient-to-r from-indigo-700 via-blue-600 to-sky-500 text-white',
    outerCanvasBg: 'bg-[#F3F7FF] dark:bg-[#0B1220] border-indigo-200/80 dark:border-indigo-900/60',
    questionCardBg: 'bg-white dark:bg-[#131C2E] border-indigo-200/80 dark:border-indigo-800/70',
    questionTopStripes: [
      'from-indigo-600 to-sky-400',
      'from-sky-500 to-teal-400',
      'from-violet-600 to-fuchsia-400',
    ],
    yearLabelColors: DEFAULT_YEAR_COLORS,
    stickyPaperBg: 'bg-[#FEF3B0] border-[#EAB308]/55',
    stickyInk: 'text-[#3B2600]',
    stickySubInk: 'text-[#713F12]',
    stickyRuleColor: 'rgba(180, 120, 20, 0.14)',
    stickyTapeBg: 'bg-sky-300/70 border-sky-400/50',
    stickyFoldBg: 'bg-[#FDE047]',
    answerBoxBg: 'bg-[#FDE68A]/85 border-[#D97706]/40 text-[#451A03]',
  },
  citrus_botanical: {
    bannerGradient: 'bg-gradient-to-r from-emerald-700 via-teal-600 to-amber-500 text-white',
    outerCanvasBg: 'bg-[#F3FBF7] dark:bg-[#0A1714] border-emerald-200/80 dark:border-emerald-900/60',
    questionCardBg: 'bg-white dark:bg-[#10221C] border-emerald-200/80 dark:border-emerald-800/70',
    questionTopStripes: [
      'from-emerald-600 to-teal-400',
      'from-amber-500 to-orange-400',
      'from-teal-600 to-lime-500',
    ],
    yearLabelColors: {
      ...DEFAULT_YEAR_COLORS,
      '2026': 'bg-emerald-700 text-white',
      '2025': 'bg-teal-600 text-white',
      '2024': 'bg-orange-600 text-white',
    },
    stickyPaperBg: 'bg-[#DCFCE7] border-[#22C55E]/45',
    stickyInk: 'text-[#052E16]',
    stickySubInk: 'text-[#166534]',
    stickyRuleColor: 'rgba(21, 128, 61, 0.13)',
    stickyTapeBg: 'bg-amber-300/75 border-amber-400/60',
    stickyFoldBg: 'bg-[#BBF7D0]',
    answerBoxBg: 'bg-[#BBF7D0]/85 border-[#16A34A]/35 text-[#052E16]',
  },
  royal_editorial: {
    bannerGradient: 'bg-gradient-to-r from-violet-800 via-indigo-700 to-purple-600 text-white',
    outerCanvasBg: 'bg-[#F6F4FF] dark:bg-[#0F0E1F] border-violet-200/80 dark:border-violet-900/60',
    questionCardBg: 'bg-white dark:bg-[#17162B] border-violet-200/80 dark:border-violet-800/70',
    questionTopStripes: [
      'from-violet-700 to-amber-400',
      'from-indigo-700 to-purple-400',
      'from-purple-700 to-rose-400',
    ],
    yearLabelColors: {
      ...DEFAULT_YEAR_COLORS,
      '2026': 'bg-violet-700 text-white',
      '2025': 'bg-indigo-700 text-white',
    },
    stickyPaperBg: 'bg-[#FDE68A] border-[#F59E0B]/50',
    stickyInk: 'text-[#311502]',
    stickySubInk: 'text-[#78350F]',
    stickyRuleColor: 'rgba(180, 83, 9, 0.14)',
    stickyTapeBg: 'bg-violet-300/75 border-violet-400/50',
    stickyFoldBg: 'bg-[#FCD34D]',
    answerBoxBg: 'bg-[#FEF3C7]/90 border-[#D97706]/35 text-[#451A03]',
  },
  coral_pop: {
    bannerGradient: 'bg-gradient-to-r from-rose-600 via-orange-500 to-amber-500 text-white',
    outerCanvasBg: 'bg-[#FFF5F5] dark:bg-[#190F13] border-rose-200/80 dark:border-rose-900/60',
    questionCardBg: 'bg-white dark:bg-[#23151B] border-rose-200/80 dark:border-rose-800/70',
    questionTopStripes: [
      'from-rose-600 to-orange-400',
      'from-orange-500 to-amber-400',
      'from-pink-600 to-cyan-400',
    ],
    yearLabelColors: {
      ...DEFAULT_YEAR_COLORS,
      '2026': 'bg-rose-600 text-white',
      '2025': 'bg-orange-600 text-white',
    },
    stickyPaperBg: 'bg-[#CFFAFE] border-[#06B6D4]/45',
    stickyInk: 'text-[#083344]',
    stickySubInk: 'text-[#155E75]',
    stickyRuleColor: 'rgba(8, 145, 178, 0.14)',
    stickyTapeBg: 'bg-rose-300/75 border-rose-400/50',
    stickyFoldBg: 'bg-[#A5F3FC]',
    answerBoxBg: 'bg-[#A5F3FC]/80 border-[#0891B2]/35 text-[#083344]',
  },
  emerald_atelier: {
    bannerGradient: 'bg-gradient-to-r from-teal-800 via-emerald-600 to-cyan-600 text-white',
    outerCanvasBg: 'bg-[#F1FAF9] dark:bg-[#091619] border-teal-200/80 dark:border-teal-900/60',
    questionCardBg: 'bg-white dark:bg-[#102026] border-teal-200/80 dark:border-teal-800/70',
    questionTopStripes: [
      'from-teal-700 to-cyan-400',
      'from-emerald-600 to-teal-400',
      'from-cyan-600 to-orange-400',
    ],
    yearLabelColors: DEFAULT_YEAR_COLORS,
    stickyPaperBg: 'bg-[#FFEDD5] border-[#F97316]/45',
    stickyInk: 'text-[#431407]',
    stickySubInk: 'text-[#9A3412]',
    stickyRuleColor: 'rgba(194, 65, 12, 0.12)',
    stickyTapeBg: 'bg-teal-300/75 border-teal-400/50',
    stickyFoldBg: 'bg-[#FED7AA]',
    answerBoxBg: 'bg-[#FED7AA]/80 border-[#EA580C]/35 text-[#431407]',
  },
  sunset_canvas: {
    bannerGradient: 'bg-gradient-to-r from-fuchsia-700 via-rose-600 to-amber-500 text-white',
    outerCanvasBg: 'bg-[#FDF4FF] dark:bg-[#180E1D] border-fuchsia-200/80 dark:border-fuchsia-900/60',
    questionCardBg: 'bg-white dark:bg-[#221428] border-fuchsia-200/80 dark:border-fuchsia-800/70',
    questionTopStripes: [
      'from-fuchsia-600 to-rose-400',
      'from-rose-600 to-amber-400',
      'from-purple-600 to-fuchsia-400',
    ],
    yearLabelColors: {
      ...DEFAULT_YEAR_COLORS,
      '2026': 'bg-fuchsia-700 text-white',
      '2025': 'bg-rose-600 text-white',
    },
    stickyPaperBg: 'bg-[#FCE7F3] border-[#EC4899]/45',
    stickyAltPaperBg: 'bg-[#FEF9C3] border-[#EAB308]/50',
    stickyInk: 'text-[#3B0764]',
    stickySubInk: 'text-[#831843]',
    stickyRuleColor: 'rgba(190, 24, 93, 0.12)',
    stickyTapeBg: 'bg-amber-300/80 border-amber-400/55',
    stickyFoldBg: 'bg-[#FBCFE8]',
    answerBoxBg: 'bg-[#FBCFE8]/75 border-[#DB2777]/35 text-[#500724]',
  },
};

const YEAR_SEQUENCE = ['2026', '2025', '2024', '2023', '2022', '2021', '2020', 'Specimen'];

interface TopicalPackCanvasProps {
  pack: CompiledTopicalPack;
  onSwitchTemplate?: (templateId: TopicalTemplateId) => void;
}

export const TopicalPackCanvas: React.FC<TopicalPackCanvasProps> = ({ pack, onSwitchTemplate }) => {
  const [selectedYearFilter, setSelectedYearFilter] = useState<string>('ALL');
  const [hideAllStickyNotes, setHideAllStickyNotes] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  const theme = TEMPLATE_THEMES[pack.templateId] || TEMPLATE_THEMES.prism_studio;

  const sortedQuestions = useMemo(() => {
    const rank = (yr: string) => {
      const idx = YEAR_SEQUENCE.indexOf(yr);
      return idx === -1 ? 99 : idx;
    };
    return [...(pack.questions || [])].sort((a, b) => rank(a.year) - rank(b.year));
  }, [pack.questions]);

  const availableYears = useMemo(() => {
    const present = Array.from(new Set(sortedQuestions.map((q) => q.year)));
    return present.sort((a, b) => {
      const ia = YEAR_SEQUENCE.indexOf(a);
      const ib = YEAR_SEQUENCE.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [sortedQuestions]);

  const visibleQuestions = useMemo(() => {
    if (selectedYearFilter === 'ALL') return sortedQuestions;
    return sortedQuestions.filter((q) => q.year === selectedYearFilter);
  }, [sortedQuestions, selectedYearFilter]);

  return (
    <div className={`rounded-2xl border overflow-hidden shadow-xs ${theme.outerCanvasBg}`}>
      {/* Colorful Header Banner */}
      <div className={`p-6 sm:p-7 space-y-3 ${theme.bannerGradient}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-mono tracking-wide uppercase opacity-90">
            {pack.subjectName} ({pack.subjectCode}) · {pack.yearCoverage || '2026 → 2020 Sequence'}
          </div>
          <button
            type="button"
            onClick={() => {
              setHideAllStickyNotes((v) => !v);
              setRevealedIds({});
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/18 hover:bg-white/28 text-white transition-colors whitespace-nowrap shrink-0 backdrop-blur-xs"
          >
            {hideAllStickyNotes ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            {hideAllStickyNotes ? 'Show All Sticky Mark Schemes' : 'Self-Test Mode (Hide Sticky Notes)'}
          </button>
        </div>

        <h2 className="text-2xl sm:text-3xl font-bold font-display leading-tight">
          {pack.title}
        </h2>

        {pack.overviewSummary && (
          <p className="text-xs sm:text-sm opacity-95 max-w-3xl leading-relaxed">
            {pack.overviewSummary}
          </p>
        )}

        {/* Quick 6-Template Color Swatch Bar */}
        {onSwitchTemplate && (
          <div className="pt-2 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium opacity-85 mr-1">Color Template:</span>
            {TOPICAL_TEMPLATES.map((tpl) => {
              const active = pack.templateId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => onSwitchTemplate(tpl.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg transition-all whitespace-nowrap ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'bg-white/15 text-white hover:bg-white/25'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full bg-gradient-to-br ${tpl.swatch}`} />
                  {tpl.name.replace(/^\d+\.\s*/, '')}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Year Sequence Navigation Bar (2026 -> 2025 -> ... -> 2020 -> Specimen) */}
      <div className="px-5 sm:px-6 py-3 border-b border-slate-200/70 dark:border-slate-800/70 bg-white/75 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedYearFilter('ALL')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              selectedYearFilter === 'ALL'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
            }`}
          >
            All Years ({sortedQuestions.length})
          </button>
          {availableYears.map((yr) => {
            const yrCount = sortedQuestions.filter((q) => q.year === yr).length;
            const active = selectedYearFilter === yr;
            return (
              <button
                key={yr}
                type="button"
                onClick={() => setSelectedYearFilter(yr)}
                className={`px-3 py-1.5 text-xs font-mono font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? theme.yearLabelColors[yr] || 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                {yr} ({yrCount})
              </button>
            );
          })}
        </div>
        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
          Ordered newest first: 2026 → 2020
        </div>
      </div>

      {/* Questions + Pinned Sticky Note Mark Schemes */}
      <div className="p-5 sm:p-6 space-y-6">
        {visibleQuestions.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No topical questions extracted yet.
          </div>
        ) : (
          visibleQuestions.map((q, idx) => {
            const stripe = theme.questionTopStripes[idx % theme.questionTopStripes.length];
            const yearStyle = theme.yearLabelColors[q.year] || 'bg-indigo-600 text-white';
            const stickyBg =
              idx % 2 === 1 && theme.stickyAltPaperBg ? theme.stickyAltPaperBg : theme.stickyPaperBg;
            const isStickyHidden = hideAllStickyNotes && !revealedIds[q.id];

            return (
              <div key={q.id || idx} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* QUESTION PAPER SHEET (LEFT 7 COLS) */}
                <article
                  className={`lg:col-span-7 rounded-2xl border overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.05)] ${theme.questionCardBg}`}
                >
                  <div className={`h-1.5 w-full bg-gradient-to-r ${stripe}`} />
                  <div className="p-5 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70 dark:border-slate-800/70">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 text-xs font-mono font-bold rounded-md ${yearStyle}`}
                        >
                          {q.year}
                        </span>
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {q.questionNumber}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {q.paperVariant} · {q.session}
                        </span>
                      </div>
                      <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                        [{q.marks}]
                      </span>
                    </div>

                    <div className="text-[11px] font-medium text-teal-700 dark:text-teal-300">
                      {q.topicTag}
                    </div>

                    <div className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-line">
                      {q.questionText}
                    </div>
                  </div>
                </article>

                {/* PINNED STICKY NOTE MARK SCHEME (RIGHT 5 COLS) */}
                <aside className="lg:col-span-5 relative pt-2">
                  {/* Masking Tape Strip at Top Center */}
                  <div
                    aria-hidden="true"
                    className={`w-20 h-4 mx-auto -mb-2 relative z-10 rounded-xs border -rotate-1 ${theme.stickyTapeBg}`}
                  />

                  <div
                    style={{
                      backgroundImage: `repeating-linear-gradient(transparent, transparent 27px, ${theme.stickyRuleColor} 28px)`,
                    }}
                    className={`relative rounded-xl border p-5 shadow-[0_6px_16px_rgba(15,23,42,0.10)] lg:-rotate-[0.6deg] hover:rotate-0 transition-transform ${stickyBg} ${theme.stickyInk}`}
                  >
                    {/* Sticky Note Header */}
                    <div className="flex items-center justify-between gap-2 pb-2 mb-3 border-b border-black/10">
                      <div className="flex items-center gap-1.5">
                        <Pin className="w-3.5 h-3.5 shrink-0 opacity-75" />
                        <span className="text-xs font-mono font-bold uppercase tracking-wide">
                          {q.stickyNoteMarkScheme.yearLabel || `${q.year} Mark Scheme`}
                        </span>
                      </div>
                      <span className={`text-[11px] font-mono font-semibold ${theme.stickySubInk}`}>
                        Year {q.year}
                      </span>
                    </div>

                    {isStickyHidden ? (
                      <div className="py-5 text-center space-y-2.5">
                        <p className={`text-xs ${theme.stickySubInk}`}>
                          Mark scheme sticky note hidden for self-testing.
                        </p>
                        <button
                          type="button"
                          onClick={() => setRevealedIds((prev) => ({ ...prev, [q.id]: true }))}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900/90 text-white hover:bg-slate-900 transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Reveal {q.year} Mark Scheme
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {q.stickyNoteMarkScheme.correctAnswer && (
                          <div className={`px-3 py-2 rounded-lg border text-xs font-semibold ${theme.answerBoxBg}`}>
                            Answer: {q.stickyNoteMarkScheme.correctAnswer}
                          </div>
                        )}

                        {q.stickyNoteMarkScheme.markingPoints?.length > 0 && (
                          <ul className="space-y-1.5 text-xs leading-relaxed pl-4 list-disc">
                            {q.stickyNoteMarkScheme.markingPoints.map((pt, pIdx) => (
                              <li key={pIdx}>{pt}</li>
                            ))}
                          </ul>
                        )}

                        {q.stickyNoteMarkScheme.examinerTip && (
                          <div className={`pt-2 border-t border-black/10 text-[11px] leading-snug ${theme.stickySubInk}`}>
                            <span className="font-semibold">Examiner Note: </span>
                            {q.stickyNoteMarkScheme.examinerTip}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Subtle Corner Curl Accent */}
                    <div
                      aria-hidden="true"
                      className={`absolute bottom-0 right-0 w-4 h-4 rounded-tl-md opacity-75 ${theme.stickyFoldBg}`}
                    />
                  </div>
                </aside>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
