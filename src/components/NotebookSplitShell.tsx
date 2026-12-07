import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Eye, Grid3X3, GripHorizontal, Rows3, Square } from 'lucide-react';
import { NoteStickyKind, NotebookPaperStyle } from '../types';

export const PAPER_STYLE_OPTIONS: {
  id: NotebookPaperStyle;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'lined', label: 'Lined', icon: Rows3 },
  { id: 'graph', label: 'Graph', icon: Grid3X3 },
  { id: 'dotted', label: 'Dotted', icon: GripHorizontal },
  { id: 'blank', label: 'Blank', icon: Square },
];

export type StickyTone =
  | 'slate'
  | 'butter'
  | 'mint'
  | 'marigold'
  | 'aqua'
  | 'apricot'
  | 'rose';

const STICKY_TONE_CLASSES: Record<
  StickyTone,
  {
    bg: string;
    ink: string;
    subInk: string;
    divider: string;
    tagBg: string;
  }
> = {
  slate: {
    bg: 'bg-[#DFE2E5] dark:bg-[#232A34]',
    ink: 'text-[#1E242B] dark:text-slate-100',
    subInk: 'text-[#475569] dark:text-slate-300',
    divider: 'border-slate-400/45 dark:border-slate-600/60',
    tagBg: 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900',
  },
  butter: {
    bg: 'bg-[#FEF3B0] dark:bg-[#3A3316]',
    ink: 'text-[#3B2600] dark:text-amber-50',
    subInk: 'text-[#713F12] dark:text-amber-200',
    divider: 'border-amber-700/20 dark:border-amber-400/25',
    tagBg: 'bg-amber-900 text-amber-50 dark:bg-amber-300 dark:text-amber-950',
  },
  mint: {
    bg: 'bg-[#DCFCE7] dark:bg-[#143324]',
    ink: 'text-[#052E16] dark:text-emerald-50',
    subInk: 'text-[#166534] dark:text-emerald-200',
    divider: 'border-emerald-700/20 dark:border-emerald-400/25',
    tagBg: 'bg-emerald-800 text-white dark:bg-emerald-300 dark:text-emerald-950',
  },
  marigold: {
    bg: 'bg-[#FDE68A] dark:bg-[#3B2C12]',
    ink: 'text-[#311502] dark:text-amber-50',
    subInk: 'text-[#78350F] dark:text-amber-200',
    divider: 'border-amber-800/20 dark:border-amber-400/25',
    tagBg: 'bg-violet-800 text-white dark:bg-amber-300 dark:text-amber-950',
  },
  aqua: {
    bg: 'bg-[#CFFAFE] dark:bg-[#12303B]',
    ink: 'text-[#083344] dark:text-cyan-50',
    subInk: 'text-[#155E75] dark:text-cyan-200',
    divider: 'border-cyan-700/20 dark:border-cyan-400/25',
    tagBg: 'bg-cyan-900 text-white dark:bg-cyan-300 dark:text-cyan-950',
  },
  apricot: {
    bg: 'bg-[#FFEDD5] dark:bg-[#382115]',
    ink: 'text-[#431407] dark:text-orange-50',
    subInk: 'text-[#9A3412] dark:text-orange-200',
    divider: 'border-orange-700/20 dark:border-orange-400/25',
    tagBg: 'bg-teal-800 text-white dark:bg-orange-300 dark:text-orange-950',
  },
  rose: {
    bg: 'bg-[#FCE7F3] dark:bg-[#3A192D]',
    ink: 'text-[#3B0764] dark:text-pink-50',
    subInk: 'text-[#831843] dark:text-pink-200',
    divider: 'border-rose-700/20 dark:border-rose-400/25',
    tagBg: 'bg-fuchsia-800 text-white dark:bg-pink-300 dark:text-pink-950',
  },
};

const KIND_LABELS: Record<NoteStickyKind, string> = {
  topical_question: 'Topical Question',
  specimen_question: 'Specimen Question',
  examiner_report: 'Examiner Report',
  economist_insight: 'Essay & Economist Insight',
  mark_scheme: 'Mark Scheme',
};

export function stickyToneForKind(kind?: NoteStickyKind): StickyTone {
  switch (kind) {
    case 'topical_question':
      return 'butter';
    case 'specimen_question':
      return 'aqua';
    case 'examiner_report':
      return 'rose';
    case 'economist_insight':
      return 'mint';
    case 'mark_scheme':
      return 'apricot';
    default:
      return 'slate';
  }
}

interface TornPaperclipStickyNoteProps {
  title: string;
  kind?: NoteStickyKind;
  year?: string;
  sourceLabel?: string;
  content?: string;
  points?: string[];
  answerHighlight?: string;
  examinerTip?: string;
  tone?: StickyTone;
  hiddenForSelfTest?: boolean;
  onReveal?: () => void;
  revealLabel?: string;
  tearFillClass?: string;
  holeFillClass?: string;
}

export const TornPaperclipStickyNote: React.FC<TornPaperclipStickyNoteProps> = ({
  title,
  kind,
  year,
  sourceLabel,
  content,
  points = [],
  answerHighlight,
  examinerTip,
  tone,
  hiddenForSelfTest = false,
  onReveal,
  revealLabel = 'Reveal Sticky Note',
  tearFillClass = 'fill-white dark:fill-[#0F1723]',
  holeFillClass = 'bg-white dark:bg-[#0F1723]',
}) => {
  const resolvedTone = tone || stickyToneForKind(kind);
  const style = STICKY_TONE_CLASSES[resolvedTone];

  return (
    <div className="relative pt-3.5 pb-1 select-text">
      {/* Realistic Paperclip SVG clipped over top-right edge */}
      <svg
        aria-hidden="true"
        viewBox="0 0 42 74"
        className="w-7 h-12 absolute top-0 right-5 z-20 drop-shadow-[0_1px_1px_rgba(0,0,0,0.22)] pointer-events-none rotate-[14deg]"
      >
        <path
          d="M 14 58 L 14 20 C 14 9 30 9 30 20 L 30 56 C 30 65 18 65 18 56 L 18 24 C 18 18 26 18 26 24 L 26 49"
          fill="none"
          stroke="#64748B"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M 14 58 L 14 20 C 14 9 30 9 30 20 L 30 56 C 30 65 18 65 18 56 L 18 24 C 18 18 26 18 26 24 L 26 49"
          fill="none"
          stroke="#CBD5E1"
          strokeWidth="0.9"
          strokeLinecap="round"
          transform="translate(-0.6 -0.4)"
        />
      </svg>

      {/* Main Sticky Note Body with 4 left punched holes + jagged torn bottom */}
      <div
        className={`relative rounded-t-md shadow-[0_6px_14px_rgba(15,23,42,0.10)] ${style.bg} ${style.ink}`}
      >
        {/* 4 Punched Binder Holes down Left Margin */}
        <div
          aria-hidden="true"
          className="absolute left-3 top-4 bottom-5 flex flex-col justify-between pointer-events-none"
        >
          {[0, 1, 2, 3].map((h) => (
            <span
              key={h}
              className={`w-3 h-3 rounded-full shadow-inner border border-black/10 ${holeFillClass}`}
            />
          ))}
        </div>

        <div className="pl-9 pr-5 pt-4 pb-6 space-y-2">
          {/* Header Row */}
          <div className={`flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b ${style.divider}`}>
            <div className="flex flex-wrap items-center gap-2 pr-6">
              {kind && (
                <span className={`px-2 py-0.5 text-[10px] font-mono font-bold uppercase tracking-wide rounded ${style.tagBg}`}>
                  {KIND_LABELS[kind]}
                </span>
              )}
              <span className="text-xs font-bold leading-snug">{title}</span>
            </div>
            {year && (
              <span className={`text-[11px] font-mono font-semibold ${style.subInk}`}>
                {year}
              </span>
            )}
          </div>

          {sourceLabel && (
            <div className={`text-[10px] font-mono ${style.subInk}`}>
              Source: {sourceLabel}
            </div>
          )}

          {hiddenForSelfTest ? (
            <div className="py-3 text-center space-y-2">
              <p className={`text-xs ${style.subInk}`}>Sticky note hidden for self-testing.</p>
              {onReveal && (
                <button
                  type="button"
                  onClick={onReveal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {revealLabel}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2 text-xs leading-relaxed">
              {answerHighlight && (
                <div className={`px-2.5 py-1.5 rounded border font-semibold ${style.divider} bg-white/45 dark:bg-black/20`}>
                  Answer: {answerHighlight}
                </div>
              )}

              {content && <p className="whitespace-pre-line">{content}</p>}

              {points.length > 0 && (
                <ul className="space-y-1 pl-4 list-disc">
                  {points.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              )}

              {examinerTip && (
                <div className={`pt-1.5 border-t ${style.divider} text-[11px] ${style.subInk}`}>
                  <span className="font-semibold">Examiner Report Note: </span>
                  {examinerTip}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Torn Ragged Bottom Edge SVG */}
        <svg
          aria-hidden="true"
          viewBox="0 0 400 14"
          preserveAspectRatio="none"
          className="block w-full h-3 -mt-2"
        >
          <path
            d="M0,14 L0,6 L10,11 L21,4 L32,10 L44,5 L56,12 L68,6 L81,10 L93,3 L106,11 L119,5 L131,11 L143,6 L156,10 L169,4 L182,11 L195,5 L208,11 L220,4 L234,10 L247,5 L260,12 L273,5 L286,10 L299,4 L312,11 L325,6 L338,10 L351,4 L364,11 L377,5 L389,10 L400,5 L400,14 Z"
            className={tearFillClass}
          />
        </svg>
      </div>
    </div>
  );
};

interface NotebookSplitShellProps {
  paperStyle?: NotebookPaperStyle;
  splitFlipped?: boolean;
  marginScratchpad?: string;
  onPaperStyleChange?: (style: NotebookPaperStyle) => void;
  onSplitFlippedChange?: (flipped: boolean) => void;
  onMarginScratchpadChange?: (text: string) => void;
  headerBanner?: React.ReactNode;
  primarySheetClassName?: string;
  marginSheetClassName?: string;
  children: React.ReactNode;
}

export const NotebookSplitShell: React.FC<NotebookSplitShellProps> = ({
  paperStyle: controlledPaperStyle,
  splitFlipped: controlledFlipped,
  marginScratchpad: controlledScratchpad,
  onPaperStyleChange,
  onSplitFlippedChange,
  onMarginScratchpadChange,
  headerBanner,
  primarySheetClassName = 'bg-white dark:bg-[#0F1723] text-slate-800 dark:text-slate-100',
  marginSheetClassName = 'bg-white dark:bg-[#0C131E] text-slate-800 dark:text-slate-100',
  children,
}) => {
  const [localPaperStyle, setLocalPaperStyle] = useState<NotebookPaperStyle>(controlledPaperStyle || 'lined');
  const [localFlipped, setLocalFlipped] = useState<boolean>(Boolean(controlledFlipped));
  const [localScratchpad, setLocalScratchpad] = useState<string>(controlledScratchpad || '');

  useEffect(() => {
    if (controlledPaperStyle) setLocalPaperStyle(controlledPaperStyle);
  }, [controlledPaperStyle]);

  useEffect(() => {
    if (typeof controlledFlipped === 'boolean') setLocalFlipped(controlledFlipped);
  }, [controlledFlipped]);

  useEffect(() => {
    if (typeof controlledScratchpad === 'string') setLocalScratchpad(controlledScratchpad);
  }, [controlledScratchpad]);

  const activePaperStyle = controlledPaperStyle || localPaperStyle;
  const activeFlipped = typeof controlledFlipped === 'boolean' ? controlledFlipped : localFlipped;
  const activeScratchpad = typeof controlledScratchpad === 'string' ? controlledScratchpad : localScratchpad;

  const handleStyleSelect = (next: NotebookPaperStyle) => {
    setLocalPaperStyle(next);
    onPaperStyleChange?.(next);
  };

  const handleFlipToggle = () => {
    const next = !activeFlipped;
    setLocalFlipped(next);
    onSplitFlippedChange?.(next);
  };

  const handleScratchpadEdit = (val: string) => {
    setLocalScratchpad(val);
    onMarginScratchpadChange?.(val);
  };

  const marginPatternClass =
    activePaperStyle === 'lined'
      ? 'notebook-paper-lined'
      : activePaperStyle === 'graph'
      ? 'notebook-paper-graph'
      : activePaperStyle === 'dotted'
      ? 'notebook-paper-dotted'
      : '';

  return (
    <div className="rounded-2xl border border-slate-300/85 dark:border-slate-700/85 overflow-hidden shadow-md bg-white dark:bg-[#0F1723]">
      {/* Optional Colorful / Editorial Sheet Header Banner */}
      {headerBanner}

      {/* 60/40 Split + Paper Style Control Strip */}
      <div className="px-4 sm:px-5 py-2.5 bg-slate-100/90 dark:bg-[#111927] border-b border-slate-300/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleFlipToggle}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            <span>Flip Sides</span>
          </button>
          <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
            {activeFlipped ? '40% Margin · 60% Notes' : '60% Notes · 40% Margin'}
          </span>
        </div>

        {/* 40% Notebook Margin Style Selector (Lined default, Graph, Dotted, Blank) */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
            40% Sheet:
          </span>
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-900 border border-slate-300/70 dark:border-slate-800">
            {PAPER_STYLE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const isSelected = activePaperStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleStyleSelect(opt.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 60% / 40% Split Sheet Body */}
      <div
        className={`flex flex-col ${
          activeFlipped ? 'lg:flex-row-reverse' : 'lg:flex-row'
        } items-stretch min-h-[680px]`}
      >
        {/* 60% PRIMARY CONTENT SHEET */}
        <div className={`w-full lg:w-[60%] p-5 sm:p-7 ${primarySheetClassName}`}>
          {children}
        </div>

        {/* Double-Rule Vertical Notebook Divider (matches reference image) */}
        <div
          aria-hidden="true"
          className="h-1 lg:h-auto lg:w-[5px] shrink-0 bg-slate-300/60 dark:bg-slate-700/70 border-y lg:border-y-0 lg:border-x border-slate-400/70 dark:border-slate-600"
        />

        {/* 40% SWITCHABLE MARGIN NOTEBOOK SHEET (Lined / Graph / Dotted / Blank) */}
        <aside
          className={`w-full lg:w-[40%] relative flex flex-col ${marginSheetClassName} ${marginPatternClass}`}
        >
          <div className="h-[28px] px-4 flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {activePaperStyle} Sheet (40%)
            </span>
            {activeScratchpad.trim() && (
              <span className="text-[10px] font-mono text-teal-700 dark:text-teal-300">
                {activeScratchpad.trim().split(/\s+/).length} words
              </span>
            )}
          </div>

          <textarea
            value={activeScratchpad}
            onChange={(e) => handleScratchpadEdit(e.target.value)}
            aria-label="40% Notebook Margin Sheet"
            placeholder="Write margin notes, diagrams, or essay outlines here — or leave clean for printing & stylus notes…"
            className="w-full flex-1 min-h-[620px] px-5 pt-0 pb-4 bg-transparent resize-none focus:outline-none text-[13px] leading-[28px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400/75 dark:placeholder:text-slate-500/65"
          />
        </aside>
      </div>
    </div>
  );
};
