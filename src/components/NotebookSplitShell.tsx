import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Download,
  Eye,
  Globe,
  Grid3X3,
  GripHorizontal,
  Loader2,
  Palette,
  Printer,
  RectangleHorizontal,
  RectangleVertical,
  Rows3,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import {
  NoteStickyKind,
  NotebookPaperStyle,
  PaperAccentColor,
  PaperOrientation,
  StickyTone,
} from '../types';
import { downloadA4ElementAsPdf } from '../utils/exportA4Pdf';

export type { StickyTone };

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

export const PAPER_ACCENT_OPTIONS: {
  id: PaperAccentColor;
  label: string;
  swatchHex: string;
  headingText: string;
  borderTint: string;
  subtleFill: string;
  badgeBg: string;
  ruleBorder: string;
}[] = [
  {
    id: 'ink',
    label: 'Ink Black',
    swatchHex: '#1E293B',
    headingText: 'text-slate-900',
    borderTint: 'border-slate-300',
    subtleFill: 'bg-slate-50',
    badgeBg: 'bg-slate-900 text-white',
    ruleBorder: 'border-slate-800',
  },
  {
    id: 'oxford',
    label: 'Oxford Blue',
    swatchHex: '#1D4ED8',
    headingText: 'text-[#0F3D75]',
    borderTint: 'border-blue-200',
    subtleFill: 'bg-blue-50/55',
    badgeBg: 'bg-[#0F4C81] text-white',
    ruleBorder: 'border-[#0F4C81]',
  },
  {
    id: 'teal',
    label: 'Cambridge Teal',
    swatchHex: '#0F766E',
    headingText: 'text-teal-900',
    borderTint: 'border-teal-200',
    subtleFill: 'bg-teal-50/55',
    badgeBg: 'bg-teal-800 text-white',
    ruleBorder: 'border-teal-800',
  },
  {
    id: 'indigo',
    label: 'Royal Indigo',
    swatchHex: '#4338CA',
    headingText: 'text-indigo-950',
    borderTint: 'border-indigo-200',
    subtleFill: 'bg-indigo-50/55',
    badgeBg: 'bg-indigo-800 text-white',
    ruleBorder: 'border-indigo-800',
  },
  {
    id: 'emerald',
    label: 'Forest Green',
    swatchHex: '#047857',
    headingText: 'text-emerald-950',
    borderTint: 'border-emerald-200',
    subtleFill: 'bg-emerald-50/55',
    badgeBg: 'bg-emerald-800 text-white',
    ruleBorder: 'border-emerald-800',
  },
  {
    id: 'burgundy',
    label: 'Burgundy',
    swatchHex: '#9F1239',
    headingText: 'text-rose-950',
    borderTint: 'border-rose-200',
    subtleFill: 'bg-rose-50/55',
    badgeBg: 'bg-rose-800 text-white',
    ruleBorder: 'border-rose-800',
  },
  {
    id: 'amber',
    label: 'Ochre Gold',
    swatchHex: '#B45309',
    headingText: 'text-amber-950',
    borderTint: 'border-amber-200',
    subtleFill: 'bg-amber-50/60',
    badgeBg: 'bg-amber-800 text-white',
    ruleBorder: 'border-amber-800',
  },
];

export const STICKY_COLOR_OPTIONS: {
  id: StickyTone;
  label: string;
  swatchHex: string;
}[] = [
  { id: 'slate', label: 'Classic Gray', swatchHex: '#DFE2E5' },
  { id: 'butter', label: 'Butter', swatchHex: '#FEF3B0' },
  { id: 'mint', label: 'Mint', swatchHex: '#DCFCE7' },
  { id: 'marigold', label: 'Marigold', swatchHex: '#FDE68A' },
  { id: 'aqua', label: 'Sky Aqua', swatchHex: '#CFFAFE' },
  { id: 'apricot', label: 'Apricot', swatchHex: '#FFEDD5' },
  { id: 'rose', label: 'Soft Rose', swatchHex: '#FCE7F3' },
];

export function getAccentTheme(accent?: PaperAccentColor) {
  return PAPER_ACCENT_OPTIONS.find((a) => a.id === accent) || PAPER_ACCENT_OPTIONS[0];
}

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
    bg: 'bg-[#DFE2E5]',
    ink: 'text-[#1E242B]',
    subInk: 'text-[#475569]',
    divider: 'border-slate-400/45',
    tagBg: 'bg-slate-800 text-white',
  },
  butter: {
    bg: 'bg-[#FEF3B0]',
    ink: 'text-[#3B2600]',
    subInk: 'text-[#713F12]',
    divider: 'border-amber-700/20',
    tagBg: 'bg-amber-900 text-amber-50',
  },
  mint: {
    bg: 'bg-[#DCFCE7]',
    ink: 'text-[#052E16]',
    subInk: 'text-[#166534]',
    divider: 'border-emerald-700/20',
    tagBg: 'bg-emerald-800 text-white',
  },
  marigold: {
    bg: 'bg-[#FDE68A]',
    ink: 'text-[#311502]',
    subInk: 'text-[#78350F]',
    divider: 'border-amber-800/20',
    tagBg: 'bg-amber-950 text-amber-50',
  },
  aqua: {
    bg: 'bg-[#CFFAFE]',
    ink: 'text-[#083344]',
    subInk: 'text-[#155E75]',
    divider: 'border-cyan-700/20',
    tagBg: 'bg-cyan-900 text-white',
  },
  apricot: {
    bg: 'bg-[#FFEDD5]',
    ink: 'text-[#431407]',
    subInk: 'text-[#9A3412]',
    divider: 'border-orange-700/20',
    tagBg: 'bg-orange-900 text-white',
  },
  rose: {
    bg: 'bg-[#FCE7F3]',
    ink: 'text-[#3B0764]',
    subInk: 'text-[#831843]',
    divider: 'border-rose-700/20',
    tagBg: 'bg-rose-900 text-white',
  },
};

const KIND_LABELS: Record<NoteStickyKind, string> = {
  topical_question: 'Topical Question',
  specimen_question: 'Specimen Question',
  examiner_report: 'Examiner Report',
  economist_insight: 'The Economist / Essay',
  internet_resource: 'Internet Resource (Not Textbook)',
  mark_scheme: 'Mark Scheme',
};

export function stickyToneForKind(kind?: NoteStickyKind): StickyTone {
  switch (kind) {
    case 'topical_question':
      return 'slate';
    case 'specimen_question':
      return 'aqua';
    case 'examiner_report':
      return 'rose';
    case 'economist_insight':
      return 'mint';
    case 'internet_resource':
      return 'aqua';
    case 'mark_scheme':
      return 'butter';
    default:
      return 'slate';
  }
}

interface TornPaperclipStickyNoteProps {
  title: string;
  kind?: NoteStickyKind;
  year?: string;
  sourceLabel?: string;
  isInternetSource?: boolean;
  content?: string;
  points?: string[];
  answerHighlight?: string;
  examinerTip?: string;
  tone?: StickyTone;
  hiddenForSelfTest?: boolean;
  onReveal?: () => void;
  revealLabel?: string;
  compact?: boolean;
}

export const TornPaperclipStickyNote: React.FC<TornPaperclipStickyNoteProps> = ({
  title,
  kind,
  year,
  sourceLabel,
  isInternetSource = false,
  content,
  points = [],
  answerHighlight,
  examinerTip,
  tone = 'slate',
  hiddenForSelfTest = false,
  onReveal,
  revealLabel = 'Reveal Sticky Note',
  compact = false,
}) => {
  const style = STICKY_TONE_CLASSES[tone] || STICKY_TONE_CLASSES.slate;
  const markedAsInternet = isInternetSource || kind === 'internet_resource';

  return (
    <div className="block relative pt-3.5 pb-1 select-text a4-avoid-break">
      {/* Realistic Paperclip SVG clipped over top-right edge */}
      <svg
        aria-hidden="true"
        viewBox="0 0 42 74"
        className="w-6 h-11 absolute top-0 right-4 z-20 drop-shadow-[0_1px_1px_rgba(0,0,0,0.22)] pointer-events-none rotate-[14deg]"
      >
        <path
          d="M 14 58 L 14 20 C 14 9 30 9 30 20 L 30 56 C 30 65 18 65 18 56 L 18 24 C 18 18 26 18 26 24 L 26 49"
          fill="none"
          stroke="#52525B"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M 14 58 L 14 20 C 14 9 30 9 30 20 L 30 56 C 30 65 18 65 18 56 L 18 24 C 18 18 26 18 26 24 L 26 49"
          fill="none"
          stroke="#CBD5E1"
          strokeWidth="0.9"
          strokeLinecap="round"
          transform="translate(-0.5 -0.4)"
        />
      </svg>

      {/* Main Sticky Note Body with 4 left punched binder holes + jagged torn bottom */}
      <div className={`relative rounded-t-sm shadow-[0_3px_10px_rgba(15,23,42,0.10)] ${style.bg} ${style.ink}`}>
        <div
          aria-hidden="true"
          className="absolute left-2.5 top-3.5 bottom-4 flex flex-col justify-between pointer-events-none"
        >
          {[0, 1, 2, 3].map((h) => (
            <span key={h} className="w-2.5 h-2.5 rounded-full bg-white shadow-inner border border-black/15" />
          ))}
        </div>

        <div className={`${compact ? 'pl-7 pr-4 pt-3 pb-4' : 'pl-8 pr-4 pt-3.5 pb-5'} space-y-1.5`}>
          <div className={`flex flex-wrap items-center justify-between gap-1.5 pb-1 border-b ${style.divider}`}>
            <div className="flex flex-wrap items-center gap-1.5 pr-6">
              {kind && (
                <span className={`px-1.5 py-0.5 text-[9px] font-study-mono font-bold uppercase tracking-wide rounded-xs ${style.tagBg}`}>
                  {KIND_LABELS[kind]}
                </span>
              )}
              {markedAsInternet && kind !== 'internet_resource' && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[8.5px] font-study-mono font-bold uppercase tracking-wide rounded-xs bg-sky-900 text-white">
                  <Globe className="w-2.5 h-2.5" />
                  Web · Not Textbook
                </span>
              )}
              <span className={`${compact ? 'text-[11px]' : 'text-xs'} font-bold leading-snug`}>{title}</span>
            </div>
            {year && <span className={`text-[10px] font-study-mono font-bold ${style.subInk}`}>{year}</span>}
          </div>

          {(sourceLabel || markedAsInternet) && (
            <div className={`text-[10px] font-study-mono ${style.subInk} flex flex-wrap items-center gap-1.5`}>
              {sourceLabel && <span>Source: {sourceLabel}</span>}
              {markedAsInternet && (
                <span className="font-semibold underline decoration-dotted">
                  (Internet Resource — Not Textbook-Based)
                </span>
              )}
            </div>
          )}

          {hiddenForSelfTest ? (
            <div className="py-2.5 text-center space-y-1.5">
              <p className={`text-[11px] ${style.subInk}`}>Mark scheme sticky note hidden for self-testing.</p>
              {onReveal && (
                <button
                  type="button"
                  onClick={onReveal}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-slate-900 text-white hover:bg-slate-800"
                >
                  <Eye className="w-3 h-3" />
                  {revealLabel}
                </button>
              )}
            </div>
          ) : (
            <div className={`${compact ? 'text-[11px]' : 'text-[11.5px]'} leading-snug space-y-1.5`}>
              {answerHighlight && (
                <div className={`px-2 py-1 rounded-xs border font-semibold ${style.divider} bg-white/55`}>
                  Answer: {answerHighlight}
                </div>
              )}

              {content && <p className="whitespace-pre-line">{content}</p>}

              {points.length > 0 && (
                <ul className="space-y-0.5 pl-4 list-disc">
                  {points.map((pt, idx) => (
                    <li key={idx} className="whitespace-pre-line">
                      {pt}
                    </li>
                  ))}
                </ul>
              )}

              {examinerTip && (
                <div className={`pt-1 border-t ${style.divider} text-[10.5px] ${style.subInk}`}>
                  <span className="font-semibold">Examiner Report: </span>
                  {examinerTip}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Torn Ragged Bottom Edge SVG (pure white paper underneath) */}
        <svg aria-hidden="true" viewBox="0 0 400 13" preserveAspectRatio="none" className="block w-full h-3 -mt-2">
          <path
            d="M0,13 L0,6 L11,10 L22,3 L34,9 L45,4 L58,11 L70,5 L83,9 L96,3 L109,10 L122,4 L134,10 L147,5 L160,9 L173,3 L186,10 L199,4 L212,10 L224,3 L238,9 L251,4 L264,11 L277,4 L290,9 L303,3 L316,10 L329,5 L342,9 L355,3 L368,10 L381,4 L392,9 L400,4 L400,13 Z"
            fill="#FFFFFF"
          />
        </svg>
      </div>
    </div>
  );
};

interface CoursebookSpiralCardProps {
  title?: string;
  definition: string;
  formula?: string;
}

export const CoursebookSpiralCard: React.FC<CoursebookSpiralCardProps> = ({
  title = 'Coursebook Definition',
  definition,
  formula,
}) => {
  return (
    <div className="relative pt-3 a4-avoid-break select-text">
      {/* Top Spiral Binding Coil Loops SVG */}
      <svg
        aria-hidden="true"
        viewBox="0 0 260 22"
        className="w-[82%] mx-auto h-5 block -mb-2.5 relative z-10 pointer-events-none"
      >
        {Array.from({ length: 10 }, (_, idx) => {
          const cx = 18 + idx * 24;
          return (
            <g key={idx}>
              <circle cx={cx} cy="16" r="2.6" fill="#0F172A" />
              <path
                d={`M ${cx - 5} 15 C ${cx - 6} 3, ${cx + 6} 3, ${cx + 5} 15`}
                fill="none"
                stroke="#0F172A"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </g>
          );
        })}
      </svg>

      {/* Rounded Black-Framed Ruled Coursebook Definition Card */}
      <div className="relative border-[2.6px] border-slate-950 rounded-xl bg-white px-3.5 pt-3.5 pb-2.5 shadow-[0_2px_6px_rgba(15,23,42,0.06)] notebook-paper-lined-tight">
        <div className="text-[9.5px] font-study-mono font-bold uppercase tracking-wider text-sky-700 mb-1">
          {title}
        </div>
        <p className="text-[12px] leading-[1.52] text-slate-900 font-medium whitespace-pre-line">
          {definition}
        </p>
        {formula && (
          <div className="mt-1.5 px-2 py-1 border border-slate-300 bg-slate-50/90 font-study-mono text-[10.5px] font-semibold text-slate-900">
            {formula}
          </div>
        )}
      </div>
    </div>
  );
};

interface PaperclipMsTopicalCardProps {
  label?: string;
  year?: string;
  points: string[];
}

export const PaperclipMsTopicalCard: React.FC<PaperclipMsTopicalCardProps> = ({
  label = 'MS / Topical Qs',
  year,
  points,
}) => {
  if (!points || points.length === 0) return null;
  return (
    <div className="relative pt-3 a4-avoid-break select-text">
      {/* Realistic Paperclip SVG clipped onto top-right corner */}
      <svg
        aria-hidden="true"
        viewBox="0 0 42 74"
        className="w-6 h-10 absolute top-0 right-3.5 z-20 drop-shadow-[0_1px_1px_rgba(0,0,0,0.22)] pointer-events-none rotate-[18deg]"
      >
        <path
          d="M 14 58 L 14 20 C 14 9 30 9 30 20 L 30 56 C 30 65 18 65 18 56 L 18 24 C 18 18 26 18 26 24 L 26 49"
          fill="none"
          stroke="#475569"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M 14 58 L 14 20 C 14 9 30 9 30 20 L 30 56 C 30 65 18 65 18 56 L 18 24 C 18 18 26 18 26 24 L 26 49"
          fill="none"
          stroke="#E2E8F0"
          strokeWidth="0.9"
          strokeLinecap="round"
          transform="translate(-0.5 -0.4)"
        />
      </svg>

      {/* Thick Black Rounded Frame + Ruled Interior */}
      <div className="border-[4.5px] border-slate-950 rounded-2xl bg-white px-3.5 py-2.5 shadow-[0_2px_8px_rgba(15,23,42,0.08)] notebook-paper-lined-tight">
        <div className="flex items-center justify-between gap-2 pr-6 pb-1 border-b border-slate-300/80 mb-1.5">
          <span className="text-[10.5px] font-study-mono font-bold uppercase tracking-wide text-sky-700">
            {label}
          </span>
          {year && (
            <span className="text-[10px] font-study-mono font-semibold text-slate-500">
              {year}
            </span>
          )}
        </div>
        <ul className="space-y-1 pl-4 list-disc text-[11.5px] leading-[1.45] text-slate-900">
          {points.map((pt, idx) => (
            <li key={idx} className="whitespace-pre-line">
              {pt}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

interface NotebookSplitShellProps {
  paperStyle?: NotebookPaperStyle;
  splitFlipped?: boolean;
  splitRatio?: number;
  orientation?: PaperOrientation;
  allowOrientationToggle?: boolean;
  accentColor?: PaperAccentColor;
  stickyColor?: StickyTone;
  marginScratchpad?: string;
  onPaperStyleChange?: (style: NotebookPaperStyle) => void;
  onSplitFlippedChange?: (flipped: boolean) => void;
  onSplitRatioChange?: (ratio: number) => void;
  onOrientationChange?: (orientation: PaperOrientation) => void;
  onAccentColorChange?: (accent: PaperAccentColor) => void;
  onStickyColorChange?: (sticky: StickyTone) => void;
  onMarginScratchpadChange?: (text: string) => void;
  toolbarExtra?: React.ReactNode;
  documentHeader?: React.ReactNode;
  pdfTitle?: string;
  fontClassName?: string;
  children: React.ReactNode;
}

export const NotebookSplitShell: React.FC<NotebookSplitShellProps> = ({
  paperStyle: controlledPaperStyle,
  splitFlipped: controlledFlipped,
  splitRatio: controlledSplitRatio,
  orientation: controlledOrientation,
  allowOrientationToggle = false,
  accentColor: controlledAccent,
  stickyColor: controlledSticky,
  marginScratchpad: controlledScratchpad,
  onPaperStyleChange,
  onSplitFlippedChange,
  onSplitRatioChange,
  onOrientationChange,
  onAccentColorChange,
  onStickyColorChange,
  onMarginScratchpadChange,
  toolbarExtra,
  documentHeader,
  pdfTitle,
  fontClassName = 'font-study-sans',
  children,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [localPaperStyle, setLocalPaperStyle] = useState<NotebookPaperStyle>(controlledPaperStyle || 'lined');
  const [localFlipped, setLocalFlipped] = useState<boolean>(Boolean(controlledFlipped));
  const [localRatio, setLocalRatio] = useState<number>(controlledSplitRatio ?? 60);
  const [localOrientation, setLocalOrientation] = useState<PaperOrientation>(controlledOrientation || 'portrait');
  const [localAccent, setLocalAccent] = useState<PaperAccentColor>(controlledAccent || 'ink');
  const [localSticky, setLocalSticky] = useState<StickyTone | undefined>(controlledSticky);
  const [localScratchpad, setLocalScratchpad] = useState<string>(controlledScratchpad || '');

  useEffect(() => {
    if (controlledPaperStyle) setLocalPaperStyle(controlledPaperStyle);
  }, [controlledPaperStyle]);
  useEffect(() => {
    if (typeof controlledFlipped === 'boolean') setLocalFlipped(controlledFlipped);
  }, [controlledFlipped]);
  useEffect(() => {
    if (typeof controlledSplitRatio === 'number') setLocalRatio(controlledSplitRatio);
  }, [controlledSplitRatio]);
  useEffect(() => {
    if (controlledOrientation) setLocalOrientation(controlledOrientation);
  }, [controlledOrientation]);
  useEffect(() => {
    if (controlledAccent) setLocalAccent(controlledAccent);
  }, [controlledAccent]);
  useEffect(() => {
    if (controlledSticky) setLocalSticky(controlledSticky);
  }, [controlledSticky]);
  useEffect(() => {
    if (typeof controlledScratchpad === 'string') setLocalScratchpad(controlledScratchpad);
  }, [controlledScratchpad]);

  const activePaperStyle = controlledPaperStyle || localPaperStyle;
  const activeFlipped = typeof controlledFlipped === 'boolean' ? controlledFlipped : localFlipped;
  const activeRatio = Math.min(100, Math.max(45, controlledSplitRatio ?? localRatio));
  const activeOrientation: PaperOrientation = allowOrientationToggle
    ? controlledOrientation || localOrientation
    : 'portrait';
  const activeAccent = controlledAccent || localAccent;
  const activeSticky = controlledSticky || localSticky;
  const activeScratchpad = typeof controlledScratchpad === 'string' ? controlledScratchpad : localScratchpad;

  const sheetRatio = Math.max(0, 100 - activeRatio);
  const hasSheet = sheetRatio > 0;

  const handlePrintA4 = () => {
    const existing = document.getElementById('a4-dynamic-page-rule');
    if (existing) existing.remove();
    const styleEl = document.createElement('style');
    styleEl.id = 'a4-dynamic-page-rule';
    styleEl.textContent = `@page { size: A4 ${activeOrientation}; margin: 8mm; }`;
    document.head.appendChild(styleEl);
    window.print();
    window.setTimeout(() => {
      document.getElementById('a4-dynamic-page-rule')?.remove();
    }, 1000);
  };

  const handleDownloadPdf = async () => {
    if (!sheetRef.current || downloadingPdf) return;
    setDownloadingPdf(true);
    setPdfError('');
    try {
      await downloadA4ElementAsPdf({
        element: sheetRef.current,
        filename: pdfTitle || 'cambridge-a4-notes',
        orientation: activeOrientation,
        paperStyle: activePaperStyle,
        sheetRatio,
        splitFlipped: activeFlipped,
      });
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Unable to generate PDF download.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const marginPatternClass =
    activePaperStyle === 'lined'
      ? 'notebook-paper-lined'
      : activePaperStyle === 'graph'
      ? 'notebook-paper-graph'
      : activePaperStyle === 'dotted'
      ? 'notebook-paper-dotted'
      : '';

  const splitCssVars = {
    '--notes-pct': `${activeRatio}%`,
    '--sheet-pct': `${sheetRatio}%`,
    '--notes-ml': activeFlipped && hasSheet ? `${sheetRatio}%` : '0%',
    '--notes-screen-w': hasSheet ? `calc(${activeRatio}% - 3px)` : '100%',
    '--sheet-screen-w': hasSheet ? `calc(${sheetRatio}% - 2px)` : '0%',
  } as React.CSSProperties;

  return (
    <div className="space-y-4">
      {/* Desk Controls (Hidden when printing to A4 PDF) */}
      <div className="print:hidden rounded-xl border border-slate-300/80 dark:border-slate-700/80 bg-[#F8FAFC] dark:bg-[#111927] p-3 space-y-2.5">
        {/* Row 1: Flip Sides, Sheet Width % (0% - 55%), Paper Style, A4 Orientation, Print Button */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Flip Sides */}
            <button
              type="button"
              disabled={!hasSheet}
              onClick={() => {
                const next = !activeFlipped;
                setLocalFlipped(next);
                onSplitFlippedChange?.(next);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span>Flip Sides</span>
            </button>

            {/* Editable Sheet Percentage (0% = Full Notes, 30%, 40% default, 50%) */}
            <div className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="font-study-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                Sheet {sheetRatio}%
              </span>
              <input
                type="range"
                min={0}
                max={55}
                step={5}
                value={sheetRatio}
                aria-label="Margin Sheet Width Percentage"
                onChange={(e) => {
                  const nextSheetPct = Number(e.target.value);
                  const nextNotesPct = 100 - nextSheetPct;
                  setLocalRatio(nextNotesPct);
                  onSplitRatioChange?.(nextNotesPct);
                }}
                className="w-20 accent-teal-700 cursor-pointer"
              />
              {[0, 20, 30, 35, 40, 50].map((presetSheet) => {
                const targetNotesPct = 100 - presetSheet;
                const isSelected = sheetRatio === presetSheet;
                return (
                  <button
                    key={presetSheet}
                    type="button"
                    onClick={() => {
                      setLocalRatio(targetNotesPct);
                      onSplitRatioChange?.(targetNotesPct);
                    }}
                    className={`px-1.5 py-0.5 text-[10px] font-study-mono rounded transition-colors ${
                      isSelected
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-semibold'
                        : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {presetSheet}%
                  </button>
                );
              })}
            </div>

            {/* A4 Orientation Toggle (Concept Notes ONLY; Topical Q&A locked Portrait) */}
            {allowOrientationToggle ? (
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-900 border border-slate-300/70 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setLocalOrientation('portrait');
                    onOrientationChange?.('portrait');
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md whitespace-nowrap ${
                    activeOrientation === 'portrait'
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <RectangleVertical className="w-3 h-3" />
                  A4 Portrait
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLocalOrientation('landscape');
                    onOrientationChange?.('landscape');
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md whitespace-nowrap ${
                    activeOrientation === 'landscape'
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <RectangleHorizontal className="w-3 h-3" />
                  A4 Landscape
                </button>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-study-mono rounded-lg bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                <RectangleVertical className="w-3 h-3" />
                A4 Portrait
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Sheet Style Selector (Lined default, Graph, Dotted, Blank) */}
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-900 border border-slate-300/70 dark:border-slate-800">
              {PAPER_STYLE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const isSelected = activePaperStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setLocalPaperStyle(opt.id);
                      onPaperStyleChange?.(opt.id);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {toolbarExtra}

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {downloadingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {downloadingPdf ? 'Generating PDF…' : 'Download A4 PDF'}
            </button>

            <button
              type="button"
              onClick={handlePrintA4}
              title="Open system print dialog"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
          </div>
        </div>

        {pdfError && (
          <div className="text-[11px] text-red-700 dark:text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-1.5">
            {pdfError}
          </div>
        )}

        {/* Row 2: Independent Color Editing (Ink/Accent Color + Sticky Note Color inside EVERY template) */}
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-medium text-slate-600 dark:text-slate-300 mr-1">
              <Palette className="w-3 h-3" />
              Ink &amp; Heading Color:
            </span>
            {PAPER_ACCENT_OPTIONS.map((acc) => {
              const selected = activeAccent === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  title={acc.label}
                  onClick={() => {
                    setLocalAccent(acc.id);
                    onAccentColorChange?.(acc.id);
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] transition-all ${
                    selected
                      ? 'border-slate-900 dark:border-white bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white/70'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-black/15"
                    style={{ backgroundColor: acc.swatchHex }}
                  />
                  {acc.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-slate-600 dark:text-slate-300 mr-1">Sticky Note Color:</span>
            {STICKY_COLOR_OPTIONS.map((st) => {
              const selected = activeSticky === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  title={st.label}
                  onClick={() => {
                    setLocalSticky(st.id);
                    onStickyColorChange?.(st.id);
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] transition-all ${
                    selected
                      ? 'border-slate-900 dark:border-white bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white/70'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-xs border border-black/20"
                    style={{ backgroundColor: st.swatchHex }}
                  />
                  {st.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* REAL PRINTABLE A4 PAPER SHEET */}
      <div className="overflow-x-auto pb-2">
        <div
          ref={sheetRef}
          data-orientation={activeOrientation}
          style={splitCssVars}
          className={`a4-printable-sheet mx-auto bg-white text-slate-900 border border-slate-300 shadow-[0_6px_24px_rgba(15,23,42,0.12)] ${fontClassName} ${
            activeOrientation === 'landscape'
              ? 'w-full max-w-[1122px] min-h-[794px]'
              : 'w-full max-w-[820px] min-h-[1158px]'
          }`}
        >
          {/* Fixed Multi-Page Print Margin Sheet + Double-Line Divider (repeats cleanly on EVERY printed page!) */}
          {hasSheet && (
            <div
              aria-hidden="true"
              style={{
                width: `${sheetRatio}%`,
                ...(activeFlipped
                  ? { left: 0, borderRight: '4px double #94A3B8' }
                  : { right: 0, borderLeft: '4px double #94A3B8' }),
              }}
              className={`hidden a4-print-fixed-sheet ${marginPatternClass}`}
            />
          )}

          {/* Optional Clean Document Top Header Rule (covers fixed margin background cleanly on Page 1) */}
          {documentHeader && (
            <div className="a4-doc-header px-6 py-3.5 border-b border-slate-300 bg-white">
              {documentHeader}
            </div>
          )}

          {/* Custom Ratio Split Body (Default 60% Notes / 40% Sheet; supports 50/50, 70/30, 80/20, and 100/0) */}
          <div
            className={`a4-split-container flex flex-col sm:flex-row ${
              activeFlipped && hasSheet ? 'sm:flex-row-reverse' : ''
            } items-stretch ${activeOrientation === 'landscape' ? 'min-h-[730px]' : 'min-h-[1080px]'}`}
          >
            {/* NOTES COLUMN */}
            <div className="a4-pane-notes w-full px-6 py-5 text-slate-900 bg-white print:bg-transparent">
              {children}
            </div>

            {/* SCREEN-ONLY Double-Line Divider (Print uses .a4-print-fixed-sheet double border across all pages) */}
            {hasSheet && (
              <div
                aria-hidden="true"
                className="a4-split-divider h-[4px] sm:h-auto sm:w-[5px] shrink-0 bg-slate-200 border-y sm:border-y-0 sm:border-x border-slate-400"
              />
            )}

            {/* SCREEN & DIRECT-PDF Margin Sheet Column */}
            {hasSheet && (
              <aside
                className={`a4-pane-sheet w-full relative flex flex-col bg-white text-slate-900 ${marginPatternClass}`}
              >
                <div className="h-[28px] px-4 flex items-center justify-between print:hidden pdf-export-hide">
                  <span className="text-[10px] font-study-mono uppercase tracking-wider text-slate-400">
                    {activePaperStyle} · {sheetRatio}% Sheet
                  </span>
                  {activeScratchpad.trim() && (
                    <span className="text-[10px] font-study-mono text-slate-500">
                      {activeScratchpad.trim().split(/\s+/).length}w
                    </span>
                  )}
                </div>

                <textarea
                  value={activeScratchpad}
                  onChange={(e) => {
                    const v = e.target.value;
                    setLocalScratchpad(v);
                    onMarginScratchpadChange?.(v);
                  }}
                  aria-label="Margin Study Sheet"
                  placeholder="Write your own line-sheet notes here…"
                  className="pdf-export-hide w-full flex-1 min-h-[960px] px-4 pt-0 pb-6 bg-transparent resize-none focus:outline-none text-[13.5px] leading-[28px] text-slate-900 placeholder:text-slate-300"
                />

                {activeScratchpad.trim() && (
                  <div className="hidden a4-pdf-scratchpad-mirror px-4 pt-[1px] pb-6 text-[13.5px] leading-[28px] text-slate-900 whitespace-pre-wrap">
                    {activeScratchpad}
                  </div>
                )}
              </aside>
            )}

            {/* PRINT-ONLY Typed Margin Scratchpad Overlay (only rendered if user typed text into the sheet) */}
            {hasSheet && activeScratchpad.trim() && (
              <div
                style={{
                  width: `${sheetRatio}%`,
                  ...(activeFlipped ? { left: 0 } : { right: 0 }),
                }}
                className="hidden a4-print-scratchpad px-4 py-3 text-[13px] leading-[28px] text-slate-900 whitespace-pre-wrap"
              >
                {activeScratchpad}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
