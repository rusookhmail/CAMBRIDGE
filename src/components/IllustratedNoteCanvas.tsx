import React from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Award,
  BookOpen,
  Check,
  Compass,
  FileCheck2,
  Globe,
  Scale,
  X,
} from 'lucide-react';
import { CompiledNoteSpec, IllustratedTemplateId, NoteDiagramSpec } from '../types';

export const ILLUSTRATED_TEMPLATES: {
  id: IllustratedTemplateId;
  name: string;
  subtitle: string;
}[] = [
  {
    id: 'textbook_spread',
    name: 'Textbook Spread',
    subtitle: '2-page revision book layout with colour-coded tables, charts, Scholar Lens & Cambridge Mark Scheme.',
  },
  {
    id: 'concept_atlas',
    name: 'Visual Concept Atlas',
    subtitle: 'Deep midnight & jewel-toned visual diagram grid highlighting SVG charts and comparison matrices.',
  },
  {
    id: 'exam_blueprint',
    name: 'Exam Blueprint',
    subtitle: 'Mark-scheme & AO1/AO2/AO3 priority layout spotlighting indicative content and examiner pitfalls first.',
  },
  {
    id: 'cornell_dossier',
    name: "Scholar's Cornell Dossier",
    subtitle: 'Two-column cue + synthesis study sheet pairing formula cues beside deep mechanisms and case evidence.',
  },
];

const BAR_PALETTE = ['#0F766E', '#0284C7', '#D97706', '#6366F1', '#E11D48', '#10B981'];

export const NoteDiagramSvg: React.FC<{ diagram?: NoteDiagramSpec; darkSurface?: boolean }> = ({
  diagram,
  darkSurface = false,
}) => {
  if (!diagram) return null;
  const pts =
    diagram.points && diagram.points.length > 0
      ? diagram.points
      : [
          { label: 'Elastic', value: 82 },
          { label: 'Unitary', value: 55 },
          { label: 'Inelastic', value: 28 },
        ];

  const axisColor = darkSurface ? '#64748B' : '#94A3B8';
  const labelColor = darkSurface ? '#CBD5E1' : '#334155';

  return (
    <div
      className={`rounded-xl border p-3.5 space-y-2 ${
        darkSurface
          ? 'bg-[#0B121D] border-slate-700/80 text-slate-200'
          : 'bg-white border-slate-200 text-slate-800'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold">{diagram.title}</div>
        <span className="text-[10px] font-mono opacity-70">{diagram.kind.replace('_', ' ')}</span>
      </div>

      {diagram.kind === 'demand_elasticity' && (
        <svg viewBox="0 0 320 155" className="w-full h-36">
          <line x1="40" y1="14" x2="40" y2="128" stroke={axisColor} strokeWidth="1.5" />
          <line x1="40" y1="128" x2="295" y2="128" stroke={axisColor} strokeWidth="1.5" />
          <line x1="56" y1="26" x2="270" y2="116" stroke="#0EA5E9" strokeWidth="3" strokeLinecap="round" />
          <circle cx="96" cy="43" r="5" fill="#10B981" />
          <circle cx="163" cy="71" r="6" fill="#F59E0B" />
          <circle cx="230" cy="99" r="5" fill="#E11D48" />
          <text x="108" y="39" fontSize="9.5" fill="#10B981" fontWeight="600">
            {pts[0]?.label || 'Elastic (|PED| > 1)'}
          </text>
          <text x="174" y="68" fontSize="9.5" fill="#D97706" fontWeight="600">
            {pts[1]?.label || 'Unitary (|PED| = 1)'}
          </text>
          <text x="148" y="113" fontSize="9.5" fill="#E11D48" fontWeight="600">
            {pts[2]?.label || 'Inelastic (|PED| < 1)'}
          </text>
          <text x="14" y="72" fontSize="9.5" fill={labelColor} transform="rotate(-90 14 72)" textAnchor="middle">
            {diagram.yLabel || 'Price (P)'}
          </text>
          <text x="168" y="146" fontSize="9.5" fill={labelColor} textAnchor="middle">
            {diagram.xLabel || 'Quantity (Q)'}
          </text>
        </svg>
      )}

      {diagram.kind === 'tr_curve' && (
        <svg viewBox="0 0 320 155" className="w-full h-36">
          <line x1="40" y1="14" x2="40" y2="128" stroke={axisColor} strokeWidth="1.5" />
          <line x1="40" y1="128" x2="295" y2="128" stroke={axisColor} strokeWidth="1.5" />
          <path d="M 54 122 Q 165 10 278 122" fill="none" stroke="#14B8A6" strokeWidth="3" strokeLinecap="round" />
          <line x1="166" y1="24" x2="166" y2="128" stroke="#F59E0B" strokeWidth="1.2" strokeDasharray="4 4" />
          <circle cx="166" cy="66" r="5.5" fill="#F59E0B" />
          <text x="166" y="19" fontSize="9.5" fill="#D97706" fontWeight="600" textAnchor="middle">
            Peak TR (Unitary)
          </text>
          <text x="92" y="64" fontSize="9" fill="#10B981" fontWeight="600" textAnchor="middle">
            Elastic Rising
          </text>
          <text x="238" y="64" fontSize="9" fill="#E11D48" fontWeight="600" textAnchor="middle">
            Inelastic Falling
          </text>
          <text x="14" y="72" fontSize="9.5" fill={labelColor} transform="rotate(-90 14 72)" textAnchor="middle">
            {diagram.yLabel || 'Total Revenue'}
          </text>
          <text x="168" y="146" fontSize="9.5" fill={labelColor} textAnchor="middle">
            {diagram.xLabel || 'Quantity / Output'}
          </text>
        </svg>
      )}

      {diagram.kind === 'comparison_bars' && (
        <svg viewBox="0 0 320 150" className="w-full h-36">
          <line x1="32" y1="120" x2="300" y2="120" stroke={axisColor} strokeWidth="1.2" />
          {pts.slice(0, 5).map((pt, i) => {
            const count = Math.min(5, pts.length);
            const slotW = 248 / Math.max(1, count);
            const barW = Math.min(42, slotW * 0.56);
            const x = 40 + i * slotW + (slotW - barW) / 2;
            const normH = Math.max(14, Math.min(92, Math.abs(pt.value)));
            const y = 120 - normH;
            const fill = BAR_PALETTE[i % BAR_PALETTE.length];
            return (
              <g key={pt.label + i}>
                <rect x={x} y={y} width={barW} height={normH} rx="4" fill={fill} opacity="0.88" />
                <text x={x + barW / 2} y={y - 5} fontSize="9.5" fill={labelColor} fontWeight="600" textAnchor="middle">
                  {pt.highlight || pt.value}
                </text>
                <text x={x + barW / 2} y="136" fontSize="9" fill={labelColor} textAnchor="middle">
                  {pt.label.slice(0, 14)}
                </text>
              </g>
            );
          })}
        </svg>
      )}

      {diagram.kind === 'cycle_flow' && (
        <svg viewBox="0 0 340 120" className="w-full h-28">
          {pts.slice(0, 4).map((pt, i) => {
            const count = Math.min(4, pts.length);
            const boxW = 68;
            const gap = (320 - count * boxW) / Math.max(1, count - 1);
            const x = 10 + i * (boxW + gap);
            const fill = BAR_PALETTE[i % BAR_PALETTE.length];
            return (
              <g key={pt.label + i}>
                {i < count - 1 && (
                  <line
                    x1={x + boxW}
                    y1="56"
                    x2={x + boxW + gap - 4}
                    y2="56"
                    stroke={axisColor}
                    strokeWidth="1.6"
                    strokeDasharray="3 2"
                  />
                )}
                <rect
                  x={x}
                  y="28"
                  width={boxW}
                  height="56"
                  rx="8"
                  fill={fill}
                  fillOpacity="0.16"
                  stroke={fill}
                  strokeWidth="1.4"
                />
                <text x={x + boxW / 2} y="52" fontSize="9.5" fill={labelColor} fontWeight="700" textAnchor="middle">
                  {pt.label.slice(0, 11)}
                </text>
                <text x={x + boxW / 2} y="68" fontSize="8.5" fill={axisColor} textAnchor="middle">
                  {pt.highlight || `Step ${i + 1}`}
                </text>
              </g>
            );
          })}
        </svg>
      )}

      {diagram.kind === 'balance_scale' && (
        <svg viewBox="0 0 320 135" className="w-full h-32">
          <line x1="160" y1="24" x2="160" y2="112" stroke={axisColor} strokeWidth="2.5" />
          <polygon points="140,116 180,116 168,108 152,108" fill={axisColor} />
          <line x1="58" y1="42" x2="262" y2="30" stroke="#0EA5E9" strokeWidth="3" strokeLinecap="round" />
          <rect x="26" y="48" width="96" height="42" rx="8" fill="#0F766E" fillOpacity="0.18" stroke="#0F766E" />
          <text x="74" y="73" fontSize="9.5" fill={labelColor} fontWeight="600" textAnchor="middle">
            {(diagram.leftLabel || pts[0]?.label || 'Argument A').slice(0, 16)}
          </text>
          <rect x="198" y="36" width="96" height="42" rx="8" fill="#D97706" fillOpacity="0.18" stroke="#D97706" />
          <text x="246" y="61" fontSize="9.5" fill={labelColor} fontWeight="600" textAnchor="middle">
            {(diagram.rightLabel || pts[1]?.label || 'Counter / Eval').slice(0, 16)}
          </text>
        </svg>
      )}

      {diagram.kind === 'concept_tree' && (
        <svg viewBox="0 0 340 135" className="w-full h-32">
          <rect x="95" y="10" width="150" height="28" rx="6" fill="#0284C7" fillOpacity="0.2" stroke="#0284C7" />
          <text x="170" y="28" fontSize="10" fill={labelColor} fontWeight="700" textAnchor="middle">
            {diagram.title.slice(0, 24)}
          </text>
          {pts.slice(0, 3).map((pt, i) => {
            const bx = 18 + i * 106;
            const fill = BAR_PALETTE[i % BAR_PALETTE.length];
            return (
              <g key={pt.label + i}>
                <line x1="170" y1="38" x2={bx + 46} y2="72" stroke={axisColor} strokeWidth="1.4" />
                <rect x={bx} y="72" width="92" height="46" rx="7" fill={fill} fillOpacity="0.15" stroke={fill} />
                <text x={bx + 46} y="93" fontSize="9.5" fill={labelColor} fontWeight="600" textAnchor="middle">
                  {pt.label.slice(0, 14)}
                </text>
                {pt.highlight && (
                  <text x={bx + 46} y="108" fontSize="8.5" fill={axisColor} textAnchor="middle">
                    {pt.highlight.slice(0, 14)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}

      <p className={`text-[11px] leading-relaxed ${darkSurface ? 'text-slate-400' : 'text-slate-500'}`}>
        {diagram.caption}
      </p>
    </div>
  );
};

export const IllustratedNoteCanvas: React.FC<{ spec: CompiledNoteSpec }> = ({ spec }) => {
  const isAtlas = spec.templateId === 'concept_atlas';
  const isBlueprint = spec.templateId === 'exam_blueprint';
  const isCornell = spec.templateId === 'cornell_dossier';

  const TrendArrow = ({ trend }: { trend: 'up' | 'flat' | 'down' }) =>
    trend === 'up' ? (
      <ArrowUp className="w-4 h-4 text-emerald-500 shrink-0" />
    ) : trend === 'down' ? (
      <ArrowDown className="w-4 h-4 text-rose-500 shrink-0" />
    ) : (
      <ArrowRight className="w-4 h-4 text-sky-500 shrink-0" />
    );

  // Template 2: Deep Midnight Concept Atlas
  if (isAtlas) {
    return (
      <article className="rounded-2xl bg-[#0B121D] text-slate-100 border border-slate-700/80 p-6 sm:p-7 space-y-6 shadow-xl">
        <header className="pb-5 border-b border-slate-800 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-mono text-cyan-300">
              {spec.subjectName} ({spec.subjectCode}) · {spec.chapterBadge}
            </div>
            <h2 className="text-2xl sm:text-3xl font-semibold font-display text-white tracking-tight">
              {spec.title}
            </h2>
          </div>
          <div className="px-4 py-2 rounded-xl bg-cyan-500/15 border border-cyan-400/30 font-mono text-xs text-cyan-200">
            {spec.formulaOrPrinciple}
          </div>
        </header>

        <div className="p-4 rounded-xl bg-gradient-to-r from-teal-500/15 via-sky-500/10 to-indigo-500/15 border border-teal-400/25">
          <div className="text-[11px] font-semibold text-teal-300 uppercase tracking-wider mb-1">
            {spec.coreDefinitionTitle}
          </div>
          <p className="text-sm text-slate-100 leading-relaxed">{spec.coreDefinition}</p>
        </div>

        {/* Visual Diagrams & Nuance Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-3">
            <h3 className="text-base font-semibold text-cyan-300">{spec.slopeOrNuanceCallout.title}</h3>
            <p className="text-xs text-slate-300 leading-relaxed">{spec.slopeOrNuanceCallout.summary}</p>
            <NoteDiagramSvg diagram={spec.slopeOrNuanceCallout.diagram} darkSurface />
            <ul className="space-y-1 text-xs text-slate-300">
              {spec.slopeOrNuanceCallout.annotations.map((ann, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Compass className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                  <span>{ann}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-4">
            <h3 className="text-base font-semibold text-sky-300">{spec.primarySectionTitle}</h3>
            <p className="text-xs text-slate-300 leading-relaxed">{spec.primaryIntro}</p>
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-900 text-cyan-300">
                  <tr>
                    {spec.classificationTable.headers.map((h, i) => (
                      <th key={i} className="px-3 py-2 font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 bg-[#0F1725]">
                  {spec.classificationTable.rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-3 py-2 text-slate-200">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Analytical Columns + Determinants */}
        <div className="space-y-3 pt-2 border-t border-slate-800">
          <h3 className="text-base font-semibold text-emerald-300">{spec.trOrMechanismSection.title}</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {spec.trOrMechanismSection.columns.map((col, idx) => (
              <div key={idx} className="p-4 rounded-xl bg-[#111B2B] border border-slate-800 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-xs text-white">
                  <TrendArrow trend={col.trend} />
                  <span>{col.heading}</span>
                </div>
                <ul className="space-y-1.5 text-xs text-slate-300">
                  {col.bullets.map((b, bi) => (
                    <li key={bi}>• {b}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 border-t border-slate-800">
          <div className="space-y-3">
            <h3 className="text-base font-semibold text-amber-300">{spec.realWorldCaseStudy.title}</h3>
            <p className="text-xs text-slate-300 leading-relaxed">{spec.realWorldCaseStudy.narrative}</p>
            <div className="grid grid-cols-2 gap-2">
              {spec.realWorldCaseStudy.keyFigures.map((f, i) => (
                <div key={i} className="p-2.5 rounded-lg bg-[#111B2B] border border-slate-800">
                  <div className="text-[11px] text-slate-400">{f.label}</div>
                  <div className="font-mono text-sm font-semibold text-amber-300 tabular-nums">{f.value}</div>
                </div>
              ))}
            </div>
            {spec.realWorldCaseStudy.diagram && (
              <NoteDiagramSvg diagram={spec.realWorldCaseStudy.diagram} darkSurface />
            )}
          </div>

          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/25 space-y-1.5">
              <div className="text-xs font-semibold text-amber-300">{spec.scholarsLens.title}</div>
              <p className="text-xs italic text-slate-100">“{spec.scholarsLens.quoteOrPrinciple}”</p>
              <p className="text-xs text-slate-300">{spec.scholarsLens.whyItMatters}</p>
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-emerald-300">{spec.examinerNotesSection.title}</h3>
              <div className="space-y-1.5 text-xs text-slate-300">
                {spec.examinerNotesSection.commonCandidatePitfalls.map((p, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <X className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                    <span>{p}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </article>
    );
  }

  // Template 3: Cambridge Exam & Mark-Scheme Blueprint
  if (isBlueprint) {
    return (
      <article className="rounded-2xl bg-[#F8FAFC] dark:bg-[#0F1723] text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-800 p-6 sm:p-7 space-y-6 shadow-md">
        <header className="pb-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-mono text-teal-700 dark:text-teal-400">
              Cambridge Mark-Scheme Blueprint · {spec.subjectName} ({spec.subjectCode}) · {spec.chapterBadge}
            </div>
            <h2 className="text-2xl sm:text-3xl font-semibold font-display mt-0.5">{spec.title}</h2>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950 font-mono text-xs font-medium">
            {spec.formulaOrPrinciple}
          </div>
        </header>

        {/* Official Mark Scheme & Pitfalls TOP Priority */}
        <section className="rounded-xl bg-slate-100/80 dark:bg-[#141F2E] border border-slate-200 dark:border-slate-700/80 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-teal-800 dark:text-teal-300">
            <Award className="w-4 h-4" />
            <span>{spec.examinerNotesSection.title}</span>
          </div>
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-200/80 dark:bg-slate-900">
                <tr>
                  <th className="px-3 py-2 font-semibold">Question Focus</th>
                  <th className="px-3 py-2 font-semibold">Indicative Content & AO Levels</th>
                  <th className="px-3 py-2 font-semibold text-right">Marks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-[#0D141F]">
                {spec.examinerNotesSection.markSchemeTable.map((row, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-2 font-medium align-top">{row.questionFocus}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{row.indicativeContent}</td>
                    <td className="px-3 py-2 font-mono text-right align-top tabular-nums">{row.marks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1.5">
              <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                What Strong Candidates Do Well
              </div>
              {spec.examinerNotesSection.strongCandidatesDoWell.map((item, i) => (
                <div key={i} className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1.5">
              <div className="font-semibold text-rose-700 dark:text-rose-400">
                Common Candidate Pitfalls
              </div>
              {spec.examinerNotesSection.commonCandidatePitfalls.map((item, i) => (
                <div key={i} className="flex items-start gap-2">
                  <X className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Core Knowledge + Diagram + Evaluation Evidence */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-sky-500/10 border border-sky-500/25 space-y-1.5">
              <div className="text-xs font-semibold text-sky-700 dark:text-sky-300">
                {spec.coreDefinitionTitle}
              </div>
              <p className="text-xs leading-relaxed">{spec.coreDefinition}</p>
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">{spec.determinantsSection.title}</h3>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {spec.determinantsSection.items.map((it, idx) => (
                  <div key={idx} className="py-2 text-xs">
                    <span className="font-semibold">{it.heading}: </span>
                    <span className="text-slate-600 dark:text-slate-300">{it.explanation}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <NoteDiagramSvg diagram={spec.slopeOrNuanceCallout.diagram} />
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-2 text-xs">
              <div className="font-semibold text-amber-800 dark:text-amber-300">
                Evaluation Case Evidence: {spec.realWorldCaseStudy.title}
              </div>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                {spec.realWorldCaseStudy.narrative}
              </p>
              <div className="flex flex-wrap gap-4 pt-1">
                {spec.realWorldCaseStudy.keyFigures.map((fig, i) => (
                  <span key={i} className="font-mono">
                    <strong>{fig.label}:</strong> {fig.value}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </article>
    );
  }

  // Template 4: Scholar's Cornell Dossier
  if (isCornell) {
    return (
      <article className="rounded-2xl bg-[#FCFBF7] dark:bg-[#12161E] text-slate-800 dark:text-slate-100 border border-amber-200/80 dark:border-slate-800 p-6 sm:p-7 space-y-6 shadow-md">
        <header className="pb-4 border-b border-amber-200/80 dark:border-slate-800 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-mono text-amber-800 dark:text-amber-300">
              Scholar&apos;s Cornell Dossier · {spec.subjectName} ({spec.subjectCode})
            </div>
            <h2 className="text-2xl sm:text-3xl font-semibold font-display mt-0.5">
              {spec.chapterBadge}: {spec.title}
            </h2>
          </div>
          <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
            {spec.formulaOrPrinciple}
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Cue Column (4 cols) */}
          <aside className="lg:col-span-4 space-y-5 lg:pr-5 lg:border-r border-amber-200/80 dark:border-slate-800">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-amber-900 dark:text-amber-300">
                {spec.coreDefinitionTitle}
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {spec.coreDefinition}
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-amber-900 dark:text-amber-300">
                Key Classifications
              </div>
              {spec.classificationTable.rows.map((r, i) => (
                <div key={i} className="text-xs py-1.5 border-b border-amber-100 dark:border-slate-800">
                  <div className="font-mono font-semibold">{r[0]} — {r[1]}</div>
                  <div className="text-slate-600 dark:text-slate-400">{r[2]}</div>
                </div>
              ))}
            </div>

            <div className="p-3.5 rounded-xl bg-amber-100/70 dark:bg-amber-950/30 border border-amber-300/60 dark:border-amber-700/40 space-y-1.5 text-xs">
              <div className="font-semibold text-amber-900 dark:text-amber-300">{spec.scholarsLens.title}</div>
              <p className="italic">“{spec.scholarsLens.quoteOrPrinciple}”</p>
              <p className="text-slate-600 dark:text-slate-300">{spec.scholarsLens.whyItMatters}</p>
            </div>
          </aside>

          {/* Main Notes Column (8 cols) */}
          <div className="lg:col-span-8 space-y-5">
            <NoteDiagramSvg diagram={spec.slopeOrNuanceCallout.diagram} />

            <div className="space-y-2">
              <h3 className="text-base font-semibold font-display">{spec.trOrMechanismSection.title}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {spec.trOrMechanismSection.columns.map((c, i) => (
                  <div key={i} className="p-3 rounded-xl bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                    <div className="font-semibold flex items-center gap-1.5">
                      <TrendArrow trend={c.trend} />
                      {c.heading}
                    </div>
                    {c.bullets.map((b, bi) => (
                      <div key={bi} className="text-slate-600 dark:text-slate-300">• {b}</div>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-semibold font-display">{spec.determinantsSection.title}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {spec.determinantsSection.items.map((it, i) => (
                  <div key={i} className="p-3 rounded-xl bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-1">
                    <div className="font-semibold">{it.heading}</div>
                    <p className="text-slate-600 dark:text-slate-300">{it.explanation}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-teal-600/10 border border-teal-500/25 text-xs space-y-1.5">
              <div className="font-semibold text-teal-800 dark:text-teal-300">
                Real-World Synthesis: {spec.realWorldCaseStudy.title}
              </div>
              <p className="text-slate-700 dark:text-slate-300">{spec.realWorldCaseStudy.narrative}</p>
            </div>
          </div>
        </div>
      </article>
    );
  }

  // Template 1 (Default): Cambridge Double-Page Textbook Spread (Inspired directly by reference attachment)
  return (
    <article className="rounded-2xl bg-[#FBFDFE] text-slate-800 border border-slate-300/80 shadow-xl overflow-hidden">
      {/* Book Spread Top Header */}
      <div className="bg-gradient-to-r from-[#0F4C81] via-[#1565A8] to-[#0D7490] px-6 py-4 text-white flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-mono text-sky-100/90">
            Cambridge International AS Level · {spec.subjectName} ({spec.subjectCode})
          </div>
          <h2 className="text-xl sm:text-2xl font-bold font-display tracking-tight">
            {spec.chapterBadge}: {spec.title}
          </h2>
        </div>
        <span className="text-xs font-mono text-sky-100 bg-white/15 px-3 py-1 rounded-lg">
          Double-Page Revision Spread
        </span>
      </div>

      {/* Open Two-Page Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-300/80">
        {/* LEFT PAGE */}
        <div className="p-5 sm:p-6 space-y-5 bg-[#FAFBFD]">
          {/* Core Syllabus Definition & Formula Box */}
          <div className="rounded-xl overflow-hidden border border-sky-200 bg-sky-50/70">
            <div className="bg-[#1D70B8] text-white px-4 py-2 text-xs font-bold tracking-wide flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>{spec.coreDefinitionTitle}</span>
            </div>
            <div className="p-4 space-y-2.5 text-center">
              <p className="text-xs text-slate-700 leading-relaxed">{spec.coreDefinition}</p>
              <div className="inline-block px-4 py-2 rounded-lg bg-white border border-sky-200 font-mono text-xs sm:text-sm font-bold text-[#0F4C81]">
                {spec.formulaOrPrinciple}
              </div>
            </div>
          </div>

          {/* Section 1 + Classification Table */}
          <section className="space-y-2.5">
            <h3 className="text-sm sm:text-base font-bold font-display text-slate-900">
              {spec.primarySectionTitle}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">{spec.primaryIntro}</p>

            <div className="overflow-x-auto rounded-lg border border-slate-300">
              <table className="w-full text-[11px] text-left">
                <thead>
                  <tr className="bg-[#1D70B8] text-white">
                    {spec.classificationTable.headers.map((h, i) => (
                      <th key={i} className="px-2.5 py-2 font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {spec.classificationTable.rows.map((row, rIdx) => (
                    <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/80' : ''}>
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className={`px-2.5 py-1.5 ${
                            cIdx === 0 ? 'font-mono font-semibold text-slate-800' : 'text-slate-700'
                          }`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Slope vs Elasticity / Nuance Diagram Callout */}
          <section className="space-y-2">
            <h4 className="text-sm font-bold font-display text-slate-900">
              {spec.slopeOrNuanceCallout.title}
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">{spec.slopeOrNuanceCallout.summary}</p>
            <NoteDiagramSvg diagram={spec.slopeOrNuanceCallout.diagram} />
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-700">
              {spec.slopeOrNuanceCallout.annotations.map((ann, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <span className="font-bold text-teal-700">•</span>
                  <span>{ann}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Section 2: Analytical Comparison Columns + Optional Diagram */}
          <section className="space-y-3 pt-2 border-t border-slate-200">
            <h3 className="text-sm sm:text-base font-bold font-display text-slate-900">
              {spec.trOrMechanismSection.title}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {spec.trOrMechanismSection.columns.map((col, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5"
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-900">
                    <TrendArrow trend={col.trend} />
                    <span>{col.heading}</span>
                  </div>
                  <ul className="space-y-1 text-[11px] text-slate-600 leading-snug">
                    {col.bullets.map((b, bi) => (
                      <li key={bi}>• {b}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            {spec.trOrMechanismSection.diagram && (
              <NoteDiagramSvg diagram={spec.trOrMechanismSection.diagram} />
            )}
          </section>
        </div>

        {/* RIGHT PAGE */}
        <div className="p-5 sm:p-6 space-y-5 bg-[#FAFBFD]">
          {/* Section 3: Determinants & Contrast Pairs */}
          <section className="space-y-2.5">
            <h3 className="text-sm sm:text-base font-bold font-display text-slate-900">
              {spec.determinantsSection.title}
            </h3>
            <div className="space-y-2.5">
              {spec.determinantsSection.items.map((item, idx) => (
                <div key={idx} className="p-3 rounded-lg bg-white border border-slate-200 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">• {item.heading}</span>
                    {item.contrastPair && (
                      <span className="text-[10px] font-mono text-teal-700 bg-teal-50 px-2 py-0.5 rounded">
                        {item.contrastPair}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{item.explanation}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Section 4: Real-World Example Box */}
          <section className="rounded-xl border border-emerald-200 bg-emerald-50/45 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold font-display text-emerald-950 flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>{spec.realWorldCaseStudy.title}</span>
                </h3>
                <div className="text-[11px] font-medium text-emerald-800">{spec.realWorldCaseStudy.subtitle}</div>
              </div>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">{spec.realWorldCaseStudy.narrative}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {spec.realWorldCaseStudy.keyFigures.map((fig, idx) => (
                <div key={idx} className="p-2 rounded-lg bg-white border border-emerald-200">
                  <div className="text-[10px] text-slate-500">{fig.label}</div>
                  <div className="font-mono text-xs font-bold text-emerald-800 tabular-nums">{fig.value}</div>
                </div>
              ))}
            </div>
            <ul className="space-y-1 text-[11px] text-slate-700">
              {spec.realWorldCaseStudy.impactBullets.map((b, i) => (
                <li key={i}>• {b}</li>
              ))}
            </ul>
            {spec.realWorldCaseStudy.diagram && (
              <NoteDiagramSvg diagram={spec.realWorldCaseStudy.diagram} />
            )}
          </section>

          {/* Heritage Parchment Scholar's Lens Callout */}
          <section className="rounded-xl border border-amber-300/90 bg-[#FDF6E7] p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
              <Scale className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{spec.scholarsLens.title}</span>
            </div>
            <blockquote className="text-xs italic text-amber-950/90 leading-relaxed">
              “{spec.scholarsLens.quoteOrPrinciple}”
            </blockquote>
            <p className="text-[11px] text-amber-900/90 leading-relaxed">
              <span className="font-bold">Why It Matters: </span>
              {spec.scholarsLens.whyItMatters}
            </p>
          </section>

          {/* Section 6: Official Cambridge Mark Scheme & Principal Examiner Notes */}
          <section className="rounded-xl border border-slate-300 bg-slate-100/80 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <FileCheck2 className="w-4 h-4 text-[#1D70B8] shrink-0" />
              <span>{spec.examinerNotesSection.title}</span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white">
              <table className="w-full text-[11px] text-left">
                <thead className="bg-slate-200/80 text-slate-800">
                  <tr>
                    <th className="px-2.5 py-1.5 font-semibold">Focus</th>
                    <th className="px-2.5 py-1.5 font-semibold">Indicative Content</th>
                    <th className="px-2.5 py-1.5 font-semibold text-right">Marks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {spec.examinerNotesSection.markSchemeTable.map((row, idx) => (
                    <tr key={idx}>
                      <td className="px-2.5 py-1.5 font-semibold align-top">{row.questionFocus}</td>
                      <td className="px-2.5 py-1.5 text-slate-700">{row.indicativeContent}</td>
                      <td className="px-2.5 py-1.5 font-mono text-right align-top tabular-nums">
                        {row.marks}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
              <div className="space-y-1">
                <div className="font-bold text-emerald-800">What Strong Candidates Did Well</div>
                {spec.examinerNotesSection.strongCandidatesDoWell.map((item, i) => (
                  <div key={i} className="flex items-start gap-1.5 text-slate-700">
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-1">
                <div className="font-bold text-rose-800">Common Candidate Pitfalls</div>
                {spec.examinerNotesSection.commonCandidatePitfalls.map((item, i) => (
                  <div key={i} className="flex items-start gap-1.5 text-slate-700">
                    <X className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      </div>
    </article>
  );
};
