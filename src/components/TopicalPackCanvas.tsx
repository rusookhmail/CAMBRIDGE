import React, { useMemo, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { CompiledTopicalPack, TopicalQuestionItem, TopicalTemplateId } from '../types';
import {
  NotebookSplitShell,
  StickyTone,
  TornPaperclipStickyNote,
  getAccentTheme,
} from './NotebookSplitShell';

export interface TopicalTemplateOption {
  id: TopicalTemplateId;
  name: string;
  subtitle: string;
}

export const TOPICAL_TEMPLATES: TopicalTemplateOption[] = [
  {
    id: 'prism_studio',
    name: '1. Classic Paper + Inline Sticky',
    subtitle: 'Academic serif exam paper with torn sticky-note mark schemes tucked beneath each question.',
  },
  {
    id: 'citrus_botanical',
    name: '2. Divider-Side Sticky Column',
    subtitle: 'Modern sans layout moving all sticky mark schemes to the divider margin column.',
  },
  {
    id: 'royal_editorial',
    name: '3. Handwritten Binder Ink',
    subtitle: 'Handwritten study-ink typography with tilted torn sticky slips beside each question.',
  },
  {
    id: 'coral_pop',
    name: '4. Two-Column Exam Broadsheet',
    subtitle: 'Compact dual-column exam booklet layout inside the Notes side for A4 density.',
  },
  {
    id: 'emerald_atelier',
    name: '5. Formal Mark-Scheme Ledger',
    subtitle: 'Monospace examiner ledger pairing Question Stem | Marks | Pinned Sticky Mark Scheme.',
  },
  {
    id: 'sunset_canvas',
    name: '6. Compact Year-Grouped Sheet',
    subtitle: 'Tight editorial typography grouping verbatim questions & end-of-year sticky mark schemes.',
  },
];

const DEFAULT_STICKY_FOR_TEMPLATE: Record<TopicalTemplateId, StickyTone> = {
  prism_studio: 'slate',
  citrus_botanical: 'mint',
  royal_editorial: 'butter',
  coral_pop: 'aqua',
  emerald_atelier: 'apricot',
  sunset_canvas: 'rose',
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

  const templateId = pack.templateId || 'prism_studio';
  const accent = getAccentTheme(pack.accentColor);
  const resolvedStickyTone = pack.stickyColor || DEFAULT_STICKY_FOR_TEMPLATE[templateId] || 'slate';

  const fontClass =
    templateId === 'prism_studio'
      ? 'font-study-serif'
      : templateId === 'royal_editorial'
      ? 'font-study-hand'
      : templateId === 'coral_pop'
      ? 'font-study-editorial'
      : 'font-study-sans';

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

  const renderStickyForQuestion = (q: TopicalQuestionItem, compact = false) => {
    const isHidden = hideAllStickyNotes && !revealedIds[q.id];
    return (
      <TornPaperclipStickyNote
        kind="mark_scheme"
        title={q.stickyNoteMarkScheme.yearLabel || `${q.year} Mark Scheme`}
        year={`${q.year} · ${q.questionNumber}`}
        answerHighlight={q.stickyNoteMarkScheme.correctAnswer}
        points={q.stickyNoteMarkScheme.markingPoints || []}
        examinerTip={q.stickyNoteMarkScheme.examinerTip}
        tone={resolvedStickyTone}
        hiddenForSelfTest={isHidden}
        onReveal={() => setRevealedIds((prev) => ({ ...prev, [q.id]: true }))}
        revealLabel={`Reveal ${q.year} Mark Scheme`}
        compact={compact}
      />
    );
  };

  const documentHeader = (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className={`text-[10.5px] font-study-mono uppercase tracking-wider ${accent.headingText}`}>
            Cambridge AS Level · {pack.subjectName} ({pack.subjectCode}) · {pack.yearCoverage || '2026 → 2020 Verbatim Topical Pack'}
          </div>
          <h2 className={`text-xl sm:text-2xl font-bold leading-tight mt-0.5 ${accent.headingText}`}>
            {pack.title}
          </h2>
        </div>
        <span className="text-[10.5px] font-study-mono text-slate-500">
          {TOPICAL_TEMPLATES.find((t) => t.id === templateId)?.name.replace(/^\d+\.\s*/, '')}
        </span>
      </div>
      {pack.overviewSummary && (
        <p className="text-xs text-slate-600 leading-relaxed">{pack.overviewSummary}</p>
      )}
    </div>
  );

  const selfTestButton = (
    <button
      type="button"
      onClick={() => {
        setHideAllStickyNotes((v) => !v);
        setRevealedIds({});
      }}
      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
    >
      {hideAllStickyNotes ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
      {hideAllStickyNotes ? 'Show Stickies' : 'Self-Test'}
    </button>
  );

  return (
    <div className="space-y-3">
      {/* Template Selector Strip (hidden on print) */}
      {onSwitchTemplate && (
        <div className="print:hidden flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-medium text-slate-500 dark:text-slate-400 mr-1">Layout Template:</span>
          {TOPICAL_TEMPLATES.map((tpl) => {
            const active = templateId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onSwitchTemplate(tpl.id)}
                className={`px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white font-semibold'
                    : 'bg-white/80 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                }`}
              >
                {tpl.name}
              </button>
            );
          })}
        </div>
      )}

      {/* STRICT PORTRAIT A4 ONLY FOR TOPICAL Q&A */}
      <NotebookSplitShell
        documentHeader={documentHeader}
        pdfTitle={`${pack.subjectCode || 'AS'}-${pack.title}`}
        toolbarExtra={selfTestButton}
        paperStyle={pack.paperStyle || 'lined'}
        splitFlipped={Boolean(pack.splitFlipped)}
        splitRatio={pack.splitRatio ?? 60}
        orientation="portrait"
        allowOrientationToggle={false}
        accentColor={pack.accentColor || 'ink'}
        stickyColor={resolvedStickyTone}
        marginScratchpad={pack.marginScratchpad || ''}
        onPaperStyleChange={(paperStyle) => onUpdatePack?.({ paperStyle })}
        onSplitFlippedChange={(splitFlipped) => onUpdatePack?.({ splitFlipped })}
        onSplitRatioChange={(splitRatio) => onUpdatePack?.({ splitRatio })}
        onAccentColorChange={(accentColor) => onUpdatePack?.({ accentColor })}
        onStickyColorChange={(stickyColor) => onUpdatePack?.({ stickyColor })}
        onMarginScratchpadChange={(marginScratchpad) => onUpdatePack?.({ marginScratchpad })}
        fontClassName={fontClass}
      >
        <div className="space-y-4">
          {/* Year Sequence Navigation Bar (hidden on print, keeps pure printout) */}
          <div className="print:hidden pb-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setSelectedYearFilter('ALL')}
                className={`px-2 py-1 text-[11px] font-medium rounded ${
                  selectedYearFilter === 'ALL'
                    ? accent.badgeBg
                    : 'text-slate-600 hover:bg-slate-100'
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
                    className={`px-2 py-1 text-[11px] font-study-mono font-semibold rounded ${
                      active ? accent.badgeBg : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {yr} ({yrCount})
                  </button>
                );
              })}
            </div>
            <span className="text-[10.5px] font-study-mono text-slate-500">2026 → 2020 Verbatim</span>
          </div>

          {visibleQuestions.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No topical questions extracted yet.
            </div>
          ) : templateId === 'citrus_botanical' ? (
            /* TEMPLATE 2: Divider-Side Sticky Column (Question Left, Sticky Mark Scheme pinned on Divider Side) */
            <div className="space-y-5">
              {visibleQuestions.map((q, idx) => (
                <div
                  key={q.id || idx}
                  className={`block pb-4 border-b ${accent.borderTint} a4-avoid-break`}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                    <div className="sm:col-span-7 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`px-1.5 py-0.5 text-[10.5px] font-study-mono font-bold rounded-xs ${accent.badgeBg}`}>
                            {q.year}
                          </span>
                          <span className={`text-xs font-bold ${accent.headingText}`}>
                            {idx + 1}. {q.questionNumber}
                          </span>
                          <span className="text-[11px] text-slate-500">{q.paperVariant}</span>
                        </div>
                        <span className="text-[11px] font-study-mono font-semibold text-slate-700">[{q.marks}]</span>
                      </div>
                      <div className="text-[12.5px] text-slate-900 leading-relaxed whitespace-pre-line">
                        {q.questionText}
                      </div>
                    </div>
                    <div className="sm:col-span-5">{renderStickyForQuestion(q, true)}</div>
                  </div>
                </div>
              ))}
            </div>
          ) : templateId === 'royal_editorial' ? (
            /* TEMPLATE 3: Handwritten Binder Ink (Larger handwritten font + tilted sticky beside/below) */
            <div className="space-y-6">
              {visibleQuestions.map((q, idx) => (
                <article key={q.id || idx} className={`pb-4 border-b border-dashed ${accent.borderTint} space-y-2`}>
                  <div className="space-y-1.5 a4-avoid-break">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className={`text-base font-bold ${accent.headingText}`}>
                        {idx + 1}. [{q.year}] {q.questionNumber} — {q.paperVariant} ({q.session})
                      </div>
                      <span className="text-xs font-study-mono text-slate-600">[{q.marks}]</span>
                    </div>
                    <div className="text-[15px] leading-[1.55] text-slate-900 whitespace-pre-line">
                      {q.questionText}
                    </div>
                  </div>
                  <div className="max-w-md -rotate-[0.7deg]">{renderStickyForQuestion(q)}</div>
                </article>
              ))}
            </div>
          ) : templateId === 'coral_pop' ? (
            /* TEMPLATE 4: Two-Column Exam Broadsheet */
            <div className="space-y-4">
              {Array.from({ length: Math.ceil(visibleQuestions.length / 2) }, (_, pairIdx) => {
                const pair = visibleQuestions.slice(pairIdx * 2, pairIdx * 2 + 2);
                return (
                  <div key={pairIdx} className="block a4-avoid-break">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                      {pair.map((q, idx) => (
                        <article key={q.id || `${pairIdx}-${idx}`} className={`block p-3 border ${accent.borderTint} space-y-2 a4-avoid-break`}>
                          <div className="flex items-center justify-between gap-1.5 border-b border-slate-200 pb-1">
                            <span className={`px-1.5 py-0.5 text-[10px] font-study-mono font-bold ${accent.badgeBg}`}>
                              {q.year} · {q.questionNumber}
                            </span>
                            <span className="text-[10.5px] font-study-mono text-slate-600">[{q.marks}]</span>
                          </div>
                          <div className="text-[11px] font-study-mono text-slate-500">{q.paperVariant}</div>
                          <div className="text-[12px] leading-snug text-slate-900 whitespace-pre-line">
                            {q.questionText}
                          </div>
                          {renderStickyForQuestion(q, true)}
                        </article>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : templateId === 'emerald_atelier' ? (
            /* TEMPLATE 5: Formal Mark-Scheme Ledger Table */
            <table className="w-full border-collapse border border-slate-400 text-left">
              <thead>
                <tr className={`${accent.badgeBg} text-[11px] font-study-mono a4-avoid-break`}>
                  <th className="px-2.5 py-1.5 border border-slate-400 w-24">Year / Ref</th>
                  <th className="px-2.5 py-1.5 border border-slate-400">Verbatim Question &amp; Sticky Mark Scheme</th>
                  <th className="px-2.5 py-1.5 border border-slate-400 w-16 text-right">Marks</th>
                </tr>
              </thead>
              <tbody>
                {visibleQuestions.map((q, idx) => (
                  <tr key={q.id || idx} className="align-top a4-avoid-break">
                    <td className="px-2.5 py-2 border border-slate-300 font-study-mono text-[11px]">
                      <div className={`font-bold ${accent.headingText}`}>{q.year}</div>
                      <div className="text-slate-700">{q.questionNumber}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">{q.paperVariant}</div>
                    </td>
                    <td className="px-3 py-2 border border-slate-300 space-y-2.5">
                      <div className="text-[12.5px] leading-relaxed text-slate-900 whitespace-pre-line">
                        {q.questionText}
                      </div>
                      {renderStickyForQuestion(q, true)}
                    </td>
                    <td className="px-2.5 py-2 border border-slate-300 font-study-mono text-[11px] font-bold text-right">
                      {q.marks}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : templateId === 'sunset_canvas' ? (
            /* TEMPLATE 6: High-Density Compact Year-Grouped Sheet */
            <div className="space-y-5">
              {availableYears
                .filter((yr) => selectedYearFilter === 'ALL' || selectedYearFilter === yr)
                .map((yr) => {
                  const yearQs = visibleQuestions.filter((q) => q.year === yr);
                  if (yearQs.length === 0) return null;
                  return (
                    <section key={yr} className="space-y-2.5">
                      <div className={`px-2.5 py-1 text-xs font-study-mono font-bold uppercase tracking-wider ${accent.badgeBg} a4-heading-keep`}>
                        Year {yr} Questions &amp; Mark Schemes ({yearQs.length})
                      </div>
                      <div className="space-y-3">
                        {yearQs.map((q, qIdx) => (
                          <div key={q.id || qIdx} className="block pl-2 border-l-2 border-slate-300 space-y-1.5 a4-avoid-break">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className={`font-bold ${accent.headingText}`}>
                                {q.questionNumber} · {q.paperVariant} ({q.session})
                              </span>
                              <span className="font-study-mono text-slate-600">[{q.marks}]</span>
                            </div>
                            <div className="text-[12px] leading-snug text-slate-900 whitespace-pre-line">
                              {q.questionText}
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="space-y-2.5 pt-1">
                        {Array.from({ length: Math.ceil(yearQs.length / 2) }, (_, pairIdx) => {
                          const pair = yearQs.slice(pairIdx * 2, pairIdx * 2 + 2);
                          return (
                            <div key={pairIdx} className="block a4-avoid-break">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                {pair.map((q) => (
                                  <div key={`sticky-${q.id}`}>{renderStickyForQuestion(q, true)}</div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
            </div>
          ) : (
            /* TEMPLATE 1 (DEFAULT): Classic Paper + Inline Sticky Mark Scheme */
            <div className="space-y-5">
              {visibleQuestions.map((q, idx) => (
                <article
                  key={q.id || idx}
                  className={`pb-4 border-b ${accent.borderTint} space-y-2.5`}
                >
                  <div className="space-y-2 a4-avoid-break">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 text-[11px] font-study-mono font-bold rounded-xs ${accent.badgeBg}`}>
                          {q.year}
                        </span>
                        <span className={`text-sm font-bold ${accent.headingText}`}>
                          {idx + 1}. {q.questionNumber}
                        </span>
                        <span className="text-xs text-slate-500">
                          {q.paperVariant} · {q.session}
                        </span>
                      </div>
                      <span className="font-study-mono text-xs font-semibold text-slate-700 tabular-nums">
                        [{q.marks}]
                      </span>
                    </div>

                    <div className="text-[13px] text-slate-900 leading-relaxed whitespace-pre-line">
                      {q.questionText}
                    </div>
                  </div>

                  {renderStickyForQuestion(q)}
                </article>
              ))}
            </div>
          )}
        </div>
      </NotebookSplitShell>
    </div>
  );
};
