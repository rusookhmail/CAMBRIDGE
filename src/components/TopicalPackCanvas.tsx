import React, { useMemo, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { CompiledTopicalPack, TopicalTemplateId } from '../types';
import {
  NotebookSplitShell,
  StickyTone,
  TornPaperclipStickyNote,
} from './NotebookSplitShell';

export interface TopicalTemplateOption {
  id: TopicalTemplateId;
  name: string;
  subtitle: string;
  swatch: string;
}

export const TOPICAL_TEMPLATES: TopicalTemplateOption[] = [
  {
    id: 'prism_studio',
    name: '1. Prism Studio (60/40)',
    subtitle: 'Cobalt & sky question sheet + butter torn sticky mark schemes (60%) & 40% margin pad',
    swatch: 'from-indigo-600 via-sky-500 to-amber-300',
  },
  {
    id: 'citrus_botanical',
    name: '2. Botanical Citrus (60/40)',
    subtitle: 'Emerald & amber question sheet + fresh mint torn sticky notes (60%) & 40% margin pad',
    swatch: 'from-emerald-600 via-teal-500 to-orange-400',
  },
  {
    id: 'royal_editorial',
    name: '3. Royal Indigo & Gold (60/40)',
    subtitle: 'Deep violet-cobalt sheet + marigold torn sticky mark schemes (60%) & 40% margin pad',
    swatch: 'from-violet-700 via-purple-600 to-amber-400',
  },
  {
    id: 'coral_pop',
    name: '4. Coral & Aqua (60/40)',
    subtitle: 'Coral-rose question sheet + crisp aqua torn sticky notes (60%) & 40% margin pad',
    swatch: 'from-rose-600 via-orange-500 to-cyan-400',
  },
  {
    id: 'emerald_atelier',
    name: '5. Emerald & Apricot (60/40)',
    subtitle: 'Teal-jade question sheet + warm apricot torn sticky notes (60%) & 40% margin pad',
    swatch: 'from-teal-700 via-emerald-500 to-orange-300',
  },
  {
    id: 'sunset_canvas',
    name: '6. Sunset Berry (60/40)',
    subtitle: 'Berry-magenta & amber sheet + pastel rose/lemon torn sticky notes (60%) & 40% margin pad',
    swatch: 'from-fuchsia-700 via-rose-500 to-amber-400',
  },
];

interface TemplateTheme {
  bannerGradient: string;
  primarySheetBg: string;
  marginSheetBg: string;
  questionCardBg: string;
  questionTopStripes: string[];
  yearLabelColors: Record<string, string>;
  stickyTone: StickyTone;
  stickyAltTone?: StickyTone;
  tearFillClass: string;
  holeFillClass: string;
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
    primarySheetBg: 'bg-[#F8FAFF] dark:bg-[#0B1220] text-slate-900 dark:text-slate-100',
    marginSheetBg: 'bg-white dark:bg-[#09101C] text-slate-900 dark:text-slate-100',
    questionCardBg: 'bg-white dark:bg-[#131C2E] border-indigo-200/80 dark:border-indigo-800/70',
    questionTopStripes: [
      'from-indigo-600 to-sky-400',
      'from-sky-500 to-teal-400',
      'from-violet-600 to-fuchsia-400',
    ],
    yearLabelColors: DEFAULT_YEAR_COLORS,
    stickyTone: 'butter',
    tearFillClass: 'fill-white dark:fill-[#131C2E]',
    holeFillClass: 'bg-white dark:bg-[#131C2E]',
  },
  citrus_botanical: {
    bannerGradient: 'bg-gradient-to-r from-emerald-700 via-teal-600 to-amber-500 text-white',
    primarySheetBg: 'bg-[#F5FBF8] dark:bg-[#0A1714] text-slate-900 dark:text-slate-100',
    marginSheetBg: 'bg-white dark:bg-[#081310] text-slate-900 dark:text-slate-100',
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
    stickyTone: 'mint',
    tearFillClass: 'fill-white dark:fill-[#10221C]',
    holeFillClass: 'bg-white dark:bg-[#10221C]',
  },
  royal_editorial: {
    bannerGradient: 'bg-gradient-to-r from-violet-800 via-indigo-700 to-purple-600 text-white',
    primarySheetBg: 'bg-[#F7F5FF] dark:bg-[#0F0E1F] text-slate-900 dark:text-slate-100',
    marginSheetBg: 'bg-white dark:bg-[#0C0B1A] text-slate-900 dark:text-slate-100',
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
    stickyTone: 'marigold',
    tearFillClass: 'fill-white dark:fill-[#17162B]',
    holeFillClass: 'bg-white dark:bg-[#17162B]',
  },
  coral_pop: {
    bannerGradient: 'bg-gradient-to-r from-rose-600 via-orange-500 to-amber-500 text-white',
    primarySheetBg: 'bg-[#FFF6F6] dark:bg-[#190F13] text-slate-900 dark:text-slate-100',
    marginSheetBg: 'bg-white dark:bg-[#140B0F] text-slate-900 dark:text-slate-100',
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
    stickyTone: 'aqua',
    tearFillClass: 'fill-white dark:fill-[#23151B]',
    holeFillClass: 'bg-white dark:bg-[#23151B]',
  },
  emerald_atelier: {
    bannerGradient: 'bg-gradient-to-r from-teal-800 via-emerald-600 to-cyan-600 text-white',
    primarySheetBg: 'bg-[#F3FAF9] dark:bg-[#091619] text-slate-900 dark:text-slate-100',
    marginSheetBg: 'bg-white dark:bg-[#071215] text-slate-900 dark:text-slate-100',
    questionCardBg: 'bg-white dark:bg-[#102026] border-teal-200/80 dark:border-teal-800/70',
    questionTopStripes: [
      'from-teal-700 to-cyan-400',
      'from-emerald-600 to-teal-400',
      'from-cyan-600 to-orange-400',
    ],
    yearLabelColors: DEFAULT_YEAR_COLORS,
    stickyTone: 'apricot',
    tearFillClass: 'fill-white dark:fill-[#102026]',
    holeFillClass: 'bg-white dark:bg-[#102026]',
  },
  sunset_canvas: {
    bannerGradient: 'bg-gradient-to-r from-fuchsia-700 via-rose-600 to-amber-500 text-white',
    primarySheetBg: 'bg-[#FDF5FF] dark:bg-[#180E1D] text-slate-900 dark:text-slate-100',
    marginSheetBg: 'bg-white dark:bg-[#130A17] text-slate-900 dark:text-slate-100',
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
    stickyTone: 'rose',
    stickyAltTone: 'butter',
    tearFillClass: 'fill-white dark:fill-[#221428]',
    holeFillClass: 'bg-white dark:bg-[#221428]',
  },
};

const YEAR_SEQUENCE = ['2026', '2025', '2024', '2023', '2022', '2021', '2020', 'Specimen'];

interface TopicalPackCanvasProps {
  pack: CompiledTopicalPack;
  onSwitchTemplate?: (templateId: TopicalTemplateId) => void;
  onUpdatePack?: (patch: Partial<CompiledTopicalPack>) => void;
}

export const TopicalPackCanvas: React.FC<TopicalPackCanvasProps> = ({
  pack,
  onSwitchTemplate,
  onUpdatePack,
}) => {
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

  const headerBanner = (
    <div className={`p-5 sm:p-6 space-y-3 ${theme.bannerGradient}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-mono tracking-wide uppercase opacity-90">
          {pack.subjectName} ({pack.subjectCode}) · {pack.yearCoverage || '2026 → 2020 Sequence'} · 60/40 Sheet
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
        <div className="pt-1 flex flex-wrap items-center gap-2">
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
                {tpl.name.replace(/^\d+\.\s*/, '').replace(/\s*\(60\/40\)$/, '')}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <NotebookSplitShell
      headerBanner={headerBanner}
      paperStyle={pack.paperStyle || 'lined'}
      splitFlipped={Boolean(pack.splitFlipped)}
      marginScratchpad={pack.marginScratchpad || ''}
      onPaperStyleChange={(paperStyle) => onUpdatePack?.({ paperStyle })}
      onSplitFlippedChange={(splitFlipped) => onUpdatePack?.({ splitFlipped })}
      onMarginScratchpadChange={(marginScratchpad) => onUpdatePack?.({ marginScratchpad })}
      primarySheetClassName={theme.primarySheetBg}
      marginSheetClassName={theme.marginSheetBg}
    >
      <div className="space-y-5">
        {/* Year Sequence Navigation Bar (2026 -> 2025 -> ... -> 2020 -> Specimen) */}
        <div className="pb-3 border-b border-slate-200/75 dark:border-slate-800/75 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedYearFilter('ALL')}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                selectedYearFilter === 'ALL'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
            >
              All ({sortedQuestions.length})
            </button>
            {availableYears.map((yr) => {
              const yrCount = sortedQuestions.filter((q) => q.year === yr).length;
              const active = selectedYearFilter === yr;
              return (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setSelectedYearFilter(yr)}
                  className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-lg transition-colors whitespace-nowrap ${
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
            2026 → 2020
          </div>
        </div>

        {/* 60% Question Cards + Embedded Torn-Edge Paperclip Sticky Note Mark Schemes */}
        {visibleQuestions.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No topical questions extracted yet.
          </div>
        ) : (
          <div className="space-y-6">
            {visibleQuestions.map((q, idx) => {
              const stripe = theme.questionTopStripes[idx % theme.questionTopStripes.length];
              const yearStyle = theme.yearLabelColors[q.year] || 'bg-indigo-600 text-white';
              const stickyTone =
                idx % 2 === 1 && theme.stickyAltTone ? theme.stickyAltTone : theme.stickyTone;
              const isStickyHidden = hideAllStickyNotes && !revealedIds[q.id];

              return (
                <article
                  key={q.id || idx}
                  className={`rounded-2xl border overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.05)] ${theme.questionCardBg}`}
                >
                  <div className={`h-1.5 w-full bg-gradient-to-r ${stripe}`} />
                  <div className="p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70 dark:border-slate-800/70">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 text-xs font-mono font-bold rounded-md ${yearStyle}`}
                        >
                          {q.year}
                        </span>
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {idx + 1}. {q.questionNumber}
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

                    {/* Pinned Torn-Edge / Paperclip Mark Scheme Sticky Note */}
                    <TornPaperclipStickyNote
                      kind="mark_scheme"
                      title={q.stickyNoteMarkScheme.yearLabel || `${q.year} Mark Scheme`}
                      year={`Year ${q.year}`}
                      answerHighlight={q.stickyNoteMarkScheme.correctAnswer}
                      points={q.stickyNoteMarkScheme.markingPoints || []}
                      examinerTip={q.stickyNoteMarkScheme.examinerTip}
                      tone={stickyTone}
                      hiddenForSelfTest={isStickyHidden}
                      onReveal={() => setRevealedIds((prev) => ({ ...prev, [q.id]: true }))}
                      revealLabel={`Reveal ${q.year} Mark Scheme`}
                      tearFillClass={theme.tearFillClass}
                      holeFillClass={theme.holeFillClass}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </NotebookSplitShell>
  );
};
