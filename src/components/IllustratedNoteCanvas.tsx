import React, { useMemo } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  Compass,
  ExternalLink,
  Globe,
  Quote,
  X,
} from 'lucide-react';
import {
  CompiledNoteSpec,
  IllustratedTemplateId,
  NoteDetailSection,
  NoteDiagramSpec,
  NoteStickyItem,
} from '../types';
import {
  CoursebookSpiralCard,
  NotebookSplitShell,
  PaperclipMsTopicalCard,
  TornPaperclipStickyNote,
  getAccentTheme,
  stickyToneForKind,
} from './NotebookSplitShell';

export const ILLUSTRATED_TEMPLATES: {
  id: IllustratedTemplateId;
  name: string;
  subtitle: string;
}[] = [
  {
    id: 'textbook_spread',
    name: '1. Classic Ink Handout',
    subtitle: 'Handwritten-style ink prose matching reference A4 paper, with inline torn sticky notes.',
  },
  {
    id: 'concept_atlas',
    name: '2. Divider-Side Sticky Monograph',
    subtitle: 'Editorial book serif with all sticky notes docked along the divider margin side.',
  },
  {
    id: 'exam_blueprint',
    name: '3. Mark-Scheme Priority Dossier',
    subtitle: 'Crisp sans + monospace Cambridge Mark Scheme upfront, paired with horizontal sticky slips.',
  },
  {
    id: 'cornell_dossier',
    name: '4. Cornell Cue & Synthesis Paper',
    subtitle: 'Academic serif with a left Cue & Sticky column alongside verbatim textbook quotes.',
  },
];

const BAR_PALETTE = ['#0F766E', '#0284C7', '#D97706', '#6366F1', '#E11D48', '#10B981'];

export const NoteDiagramSvg: React.FC<{ diagram?: NoteDiagramSpec }> = ({ diagram }) => {
  if (!diagram) return null;
  const pts =
    diagram.points && diagram.points.length > 0
      ? diagram.points
      : [
          { label: 'Elastic', value: 82 },
          { label: 'Unitary', value: 55 },
          { label: 'Inelastic', value: 28 },
        ];

  const axisColor = '#64748B';
  const labelColor = '#1E293B';

  return (
    <div className="border border-slate-300 bg-white p-3 space-y-1.5 a4-avoid-break">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-semibold text-slate-900">{diagram.title}</div>
        <span className="text-[9.5px] font-study-mono text-slate-500">
          {diagram.kind.replace('_', ' ')}
        </span>
      </div>

      {diagram.kind === 'demand_elasticity' && (
        <svg viewBox="0 0 320 155" className="w-full h-32">
          <line x1="40" y1="14" x2="40" y2="128" stroke={axisColor} strokeWidth="1.5" />
          <line x1="40" y1="128" x2="295" y2="128" stroke={axisColor} strokeWidth="1.5" />
          <line x1="56" y1="26" x2="270" y2="116" stroke="#0284C7" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="96" cy="43" r="4.5" fill="#10B981" />
          <circle cx="163" cy="71" r="5" fill="#F59E0B" />
          <circle cx="230" cy="99" r="4.5" fill="#E11D48" />
          <text x="108" y="39" fontSize="9.5" fill="#047857" fontWeight="600">
            {pts[0]?.label || 'Elastic (|PED| > 1)'}
          </text>
          <text x="174" y="68" fontSize="9.5" fill="#B45309" fontWeight="600">
            {pts[1]?.label || 'Unitary (|PED| = 1)'}
          </text>
          <text x="148" y="113" fontSize="9.5" fill="#BE123C" fontWeight="600">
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
        <svg viewBox="0 0 320 155" className="w-full h-32">
          <line x1="40" y1="14" x2="40" y2="128" stroke={axisColor} strokeWidth="1.5" />
          <line x1="40" y1="128" x2="295" y2="128" stroke={axisColor} strokeWidth="1.5" />
          <path d="M 54 122 Q 165 10 278 122" fill="none" stroke="#0F766E" strokeWidth="2.6" strokeLinecap="round" />
          <line x1="166" y1="24" x2="166" y2="128" stroke="#D97706" strokeWidth="1.2" strokeDasharray="4 4" />
          <circle cx="166" cy="66" r="5" fill="#D97706" />
          <text x="166" y="19" fontSize="9.5" fill="#B45309" fontWeight="600" textAnchor="middle">
            Peak TR (Unitary)
          </text>
          <text x="92" y="64" fontSize="9" fill="#047857" fontWeight="600" textAnchor="middle">
            Elastic Rising
          </text>
          <text x="238" y="64" fontSize="9" fill="#BE123C" fontWeight="600" textAnchor="middle">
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
        <svg viewBox="0 0 320 150" className="w-full h-32">
          <line x1="32" y1="120" x2="300" y2="120" stroke={axisColor} strokeWidth="1.2" />
          {pts.slice(0, 5).map((pt, i) => {
            const count = Math.min(5, pts.length);
            const slotW = 248 / Math.max(1, count);
            const barW = Math.min(40, slotW * 0.56);
            const x = 40 + i * slotW + (slotW - barW) / 2;
            const normH = Math.max(14, Math.min(92, Math.abs(pt.value)));
            const y = 120 - normH;
            const fill = BAR_PALETTE[i % BAR_PALETTE.length];
            return (
              <g key={pt.label + i}>
                <rect x={x} y={y} width={barW} height={normH} rx="3" fill={fill} opacity="0.88" />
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
        <svg viewBox="0 0 340 120" className="w-full h-24">
          {pts.slice(0, 4).map((pt, i) => {
            const count = Math.min(4, pts.length);
            const boxW = 68;
            const gap = (320 - count * boxW) / Math.max(1, count - 1);
            const x = 10 + i * (boxW + gap);
            const fill = BAR_PALETTE[i % BAR_PALETTE.length];
            return (
              <g key={pt.label + i}>
                {i < count - 1 && (
                  <line x1={x + boxW} y1="56" x2={x + boxW + gap - 4} y2="56" stroke={axisColor} strokeWidth="1.5" strokeDasharray="3 2" />
                )}
                <rect x={x} y="28" width={boxW} height="56" rx="6" fill={fill} fillOpacity="0.12" stroke={fill} strokeWidth="1.4" />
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
        <svg viewBox="0 0 320 135" className="w-full h-28">
          <line x1="160" y1="24" x2="160" y2="112" stroke={axisColor} strokeWidth="2.2" />
          <polygon points="140,116 180,116 168,108 152,108" fill={axisColor} />
          <line x1="58" y1="42" x2="262" y2="30" stroke="#0284C7" strokeWidth="2.8" strokeLinecap="round" />
          <rect x="26" y="48" width="96" height="42" rx="6" fill="#0F766E" fillOpacity="0.12" stroke="#0F766E" />
          <text x="74" y="73" fontSize="9.5" fill={labelColor} fontWeight="600" textAnchor="middle">
            {(diagram.leftLabel || pts[0]?.label || 'Argument A').slice(0, 16)}
          </text>
          <rect x="198" y="36" width="96" height="42" rx="6" fill="#D97706" fillOpacity="0.12" stroke="#D97706" />
          <text x="246" y="61" fontSize="9.5" fill={labelColor} fontWeight="600" textAnchor="middle">
            {(diagram.rightLabel || pts[1]?.label || 'Counter / Eval').slice(0, 16)}
          </text>
        </svg>
      )}

      {diagram.kind === 'concept_tree' && (
        <svg viewBox="0 0 340 135" className="w-full h-28">
          <rect x="95" y="10" width="150" height="28" rx="5" fill="#0284C7" fillOpacity="0.14" stroke="#0284C7" />
          <text x="170" y="28" fontSize="10" fill={labelColor} fontWeight="700" textAnchor="middle">
            {diagram.title.slice(0, 24)}
          </text>
          {pts.slice(0, 3).map((pt, i) => {
            const bx = 18 + i * 106;
            const fill = BAR_PALETTE[i % BAR_PALETTE.length];
            return (
              <g key={pt.label + i}>
                <line x1="170" y1="38" x2={bx + 46} y2="72" stroke={axisColor} strokeWidth="1.4" />
                <rect x={bx} y="72" width="92" height="46" rx="6" fill={fill} fillOpacity="0.12" stroke={fill} />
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

      <p className="text-[10.5px] leading-snug text-slate-600">{diagram.caption}</p>
    </div>
  );
};

interface IllustratedNoteCanvasProps {
  spec: CompiledNoteSpec;
  onSwitchTemplate?: (templateId: IllustratedTemplateId) => void;
  onUpdateSpec?: (patch: Partial<CompiledNoteSpec>) => void;
}

export const IllustratedNoteCanvas: React.FC<IllustratedNoteCanvasProps> = ({
  spec,
  onSwitchTemplate,
  onUpdateSpec,
}) => {
  const accent = getAccentTheme(spec.accentColor);
  const templateId = spec.templateId || 'textbook_spread';
  const isDividerSticky = templateId === 'concept_atlas';
  const isExamBlueprint = templateId === 'exam_blueprint';
  const isCornell = templateId === 'cornell_dossier';

  const fontClass =
    templateId === 'textbook_spread'
      ? 'font-study-hand'
      : isDividerSticky
      ? 'font-study-editorial'
      : isExamBlueprint
      ? 'font-study-sans'
      : 'font-study-serif';

  const bodyTextClass =
    templateId === 'textbook_spread'
      ? 'text-[14.5px] leading-[1.55] text-slate-900'
      : 'text-[12.5px] leading-[1.6] text-slate-900';

  const resolvedStickies = useMemo<NoteStickyItem[]>(() => {
    if (Array.isArray(spec.stickyNotes) && spec.stickyNotes.length > 0) {
      return spec.stickyNotes;
    }
    const fallback: NoteStickyItem[] = [];
    if (spec.examinerNotesSection?.commonCandidatePitfalls?.length) {
      fallback.push({
        id: 'auto-er',
        kind: 'examiner_report',
        title: 'Examiner Report Warning',
        content: 'Key pitfalls highlighted by Cambridge Principal Examiners:',
        points: spec.examinerNotesSection.commonCandidatePitfalls.slice(0, 3),
        anchorSection: 'primary',
      });
    }
    if (spec.realWorldCaseStudy?.impactBullets?.length) {
      fallback.push({
        id: 'auto-econ',
        kind: 'economist_insight',
        title: spec.realWorldCaseStudy.title,
        sourceLabel: spec.realWorldCaseStudy.subtitle,
        content: 'Essay evidence & statistics for 8/12/20-mark evaluation:',
        points: spec.realWorldCaseStudy.impactBullets.slice(0, 3),
        anchorSection: 'case_study',
      });
    }
    if (spec.examinerNotesSection?.markSchemeTable?.length) {
      fallback.push({
        id: 'auto-ms',
        kind: 'mark_scheme',
        title: 'Cambridge Mark Scheme Triggers',
        content: spec.examinerNotesSection.markSchemeTable[0]?.questionFocus || 'Indicative content',
        points: spec.examinerNotesSection.markSchemeTable.map(
          (r) => `${r.questionFocus} [${r.marks}]: ${r.indicativeContent}`
        ),
        anchorSection: 'examiner',
      });
    }
    return fallback;
  }, [spec]);

  const stickiesFor = (anchor: NoteStickyItem['anchorSection']) =>
    resolvedStickies.filter((s) => (s.anchorSection || 'primary') === anchor);

  const renderStickyCard = (sn: NoteStickyItem, compact = false) => (
    <TornPaperclipStickyNote
      key={sn.id}
      kind={sn.kind}
      title={sn.title}
      year={sn.year}
      sourceLabel={sn.sourceLabel}
      isInternetSource={sn.isInternetSource}
      content={sn.content}
      points={sn.points}
      tone={spec.stickyColor || stickyToneForKind(sn.kind)}
      compact={compact}
    />
  );

  const renderAnchoredStickies = (anchor: NoteStickyItem['anchorSection']) => {
    const items = stickiesFor(anchor);
    if (items.length === 0) return null;
    return <div className="space-y-2.5 my-2.5">{items.map((sn) => renderStickyCard(sn))}</div>;
  };

  const TrendArrow = ({ trend }: { trend: 'up' | 'flat' | 'down' }) =>
    trend === 'up' ? (
      <ArrowUp className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
    ) : trend === 'down' ? (
      <ArrowDown className="w-3.5 h-3.5 text-rose-700 shrink-0" />
    ) : (
      <ArrowRight className="w-3.5 h-3.5 text-sky-700 shrink-0" />
    );

  // Render full deep verbatim textbook cocktail sections
  const renderDetailedSections = (sections?: NoteDetailSection[]) => {
    if (!sections || sections.length === 0) return null;
    return (
      <div className="space-y-6">
        {sections.map((sec, sIdx) => {
          const paras = sec.paragraphs || [];
          const hasSpiralDef = Boolean(sec.coursebookDefinition?.trim());
          const hasMsCard = Boolean(sec.msTopicalBox && sec.msTopicalBox.points?.length > 0);
          const leadPara = paras[0];
          const wrapPara = paras[1];
          const remainingParas = paras.slice(2);
          const msWrapPara =
            hasMsCard && remainingParas.length > 0
              ? remainingParas[remainingParas.length - 1]
              : undefined;
          const middleParas =
            hasMsCard && remainingParas.length > 0
              ? remainingParas.slice(0, remainingParas.length - 1)
              : remainingParas;

          return (
            <section key={sIdx} className="space-y-2.5">
              <h3 className={`text-[15px] font-bold ${accent.headingText} border-b ${accent.borderTint} pb-0.5 a4-heading-keep`}>
                {sec.numberLabel ? `${sec.numberLabel} ` : ''}
                {sec.heading}
              </h3>

              {/* Lead paragraph before spiral definition */}
              {leadPara && (
                <p className={`${bodyTextClass} whitespace-pre-line`}>{leadPara}</p>
              )}

              {/* Spiral-bound Coursebook Definition floated left alongside continuation prose */}
              {hasSpiralDef ? (
                <div className="flow-root">
                  <div className="w-full sm:float-left sm:w-[48%] sm:mr-4 mb-2.5">
                    <CoursebookSpiralCard
                      title="Coursebook Definition"
                      definition={sec.coursebookDefinition!}
                    />
                  </div>
                  {wrapPara && (
                    <p className={`${bodyTextClass} whitespace-pre-line pt-1`}>{wrapPara}</p>
                  )}
                </div>
              ) : (
                wrapPara && (
                  <p className={`${bodyTextClass} whitespace-pre-line`}>{wrapPara}</p>
                )
              )}

              {middleParas.map((para, pIdx) => (
                <p key={pIdx} className={`${bodyTextClass} whitespace-pre-line`}>
                  {para}
                </p>
              ))}

              {/* Full-width Purple-Bordered Example Box */}
              {sec.exampleBox?.text && (
                <div className="clear-both border-[1.8px] border-[#7C3AED] bg-purple-50/15 px-3.5 py-2.5 space-y-1 a4-avoid-break">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10.5px] font-study-mono font-bold uppercase tracking-wide text-[#6D28D9]">
                      {sec.exampleBox.label || 'Example'}
                    </span>
                    {sec.exampleBox.isInternetSource && (
                      <span className="inline-flex items-center gap-1 text-[9.5px] font-study-mono font-semibold text-sky-800">
                        <Globe className="w-2.5 h-2.5" />
                        Internet Source · Not Textbook
                      </span>
                    )}
                  </div>
                  <p className={`${bodyTextClass} whitespace-pre-line`}>{sec.exampleBox.text}</p>
                </div>
              )}

              {/* Key Terms & Exact Verbatim Quotes */}
              {sec.keyTerms && sec.keyTerms.length > 0 && (
                <div className={`block p-2.5 border ${accent.borderTint} ${accent.subtleFill} space-y-1 a4-avoid-break`}>
                  {sec.keyTerms.map((kt, ki) => (
                    <div key={ki} className="text-[12px] leading-snug">
                      <span className={`font-bold ${accent.headingText}`}>{kt.term}: </span>
                      <span className="text-slate-900">{kt.exactDefinition}</span>
                    </div>
                  ))}
                </div>
              )}

              {sec.verbatimQuotes?.map((vq, qi) => (
                <blockquote
                  key={qi}
                  className={`block pl-3 pr-2 py-1.5 border-l-2 ${
                    vq.isInternetSource ? 'border-sky-600 bg-sky-50/50' : `${accent.ruleBorder} bg-slate-50/80`
                  } text-[12px] leading-relaxed text-slate-800 a4-avoid-break`}
                >
                  <div className="flex items-start gap-1.5">
                    <Quote className="w-3 h-3 mt-1 shrink-0 text-slate-400" />
                    <div>
                      <span className="italic">“{vq.quote}”</span>
                      <span className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-study-mono text-slate-500 mt-0.5">
                        <span>— {vq.source}</span>
                        {vq.isInternetSource && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-bold uppercase bg-sky-100 text-sky-900 border border-sky-300 rounded-xs">
                            <Globe className="w-2.5 h-2.5" />
                            Internet Resource · Not Textbook
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                </blockquote>
              ))}

              {/* Paperclip Ruled MS / Topical Qs Card floated right alongside continuation text/bullets */}
              {hasMsCard ? (
                <div className="flow-root clear-both">
                  <div className="w-full sm:float-right sm:w-[56%] sm:ml-4 mb-2">
                    <PaperclipMsTopicalCard
                      label={sec.msTopicalBox!.label || 'MS / Topical Qs'}
                      year={sec.msTopicalBox!.year}
                      points={sec.msTopicalBox!.points}
                    />
                  </div>
                  {msWrapPara && (
                    <p className={`${bodyTextClass} whitespace-pre-line mb-1.5`}>{msWrapPara}</p>
                  )}
                  {sec.bulletPoints && sec.bulletPoints.length > 0 && (
                    <ul className={`pl-5 list-disc space-y-1 ${bodyTextClass}`}>
                      {sec.bulletPoints.map((bp, bi) => (
                        <li key={bi} className="whitespace-pre-line a4-avoid-break">
                          {bp}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                sec.bulletPoints &&
                sec.bulletPoints.length > 0 && (
                  <ul className={`pl-5 list-disc space-y-1 ${bodyTextClass}`}>
                    {sec.bulletPoints.map((bp, bi) => (
                      <li key={bi} className="whitespace-pre-line a4-avoid-break">
                        {bp}
                      </li>
                    ))}
                  </ul>
                )
              )}
            </section>
          );
        })}
      </div>
    );
  };

  // Shared core analytical blocks (clean white paper document styling — zero web cards)
  const renderTextbookCoreBlocks = (withInlineStickies: boolean) => (
    <div className="space-y-5">
      {/* 1. Core Syllabus Definition inside Spiral Coursebook Notepad + Formula */}
      <section className="space-y-2.5">
        <h3 className={`text-[15px] font-bold ${accent.headingText} a4-heading-keep`}>
          {spec.coreDefinitionTitle}
        </h3>
        <div className="flow-root">
          <div className="w-full sm:float-left sm:w-[50%] sm:mr-4 mb-2">
            <CoursebookSpiralCard
              title="Coursebook Definition"
              definition={spec.coreDefinition}
              formula={spec.formulaOrPrinciple || undefined}
            />
          </div>
          {spec.primaryIntro && (
            <p className={`${bodyTextClass} pt-2 whitespace-pre-line`}>{spec.primaryIntro}</p>
          )}
        </div>
        {withInlineStickies && renderAnchoredStickies('definition')}
      </section>

      {/* Deep Verbatim Textbook + Additional Resource Cocktail Sections */}
      {spec.detailedSections && spec.detailedSections.length > 0 ? (
        <>
          {renderDetailedSections(spec.detailedSections)}
          {withInlineStickies && renderAnchoredStickies('primary')}
        </>
      ) : (
        <section className="space-y-2">
          <h3 className={`text-[15px] font-bold ${accent.headingText} a4-heading-keep`}>
            {spec.primarySectionTitle}
          </h3>
          <p className={bodyTextClass}>{spec.primaryIntro}</p>
          {withInlineStickies && renderAnchoredStickies('primary')}
        </section>
      )}

      {/* Classification Table */}
      {spec.classificationTable?.headers?.length > 0 && (
        <section className="block space-y-2">
          <h4 className={`text-xs font-bold uppercase tracking-wide ${accent.headingText} a4-heading-keep`}>
            Reference Matrix &amp; Classifications
          </h4>
          <table className="w-full text-[11.5px] text-left border-collapse border border-slate-400">
            <thead>
              <tr className={`${accent.badgeBg} a4-avoid-break`}>
                {spec.classificationTable.headers.map((h, i) => (
                  <th key={i} className="px-2.5 py-1.5 font-semibold border border-slate-400">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {spec.classificationTable.rows.map((row, rIdx) => (
                <tr key={rIdx} className={`${rIdx % 2 === 1 ? 'bg-slate-50' : 'bg-white'} a4-avoid-break`}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className={`px-2.5 py-1.5 border border-slate-300 align-top ${
                        cIdx === 0 ? 'font-study-mono font-semibold text-slate-900' : 'text-slate-800'
                      }`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* Visual Diagram & Analytical Mechanism */}
      <section className="space-y-2.5">
        <h3 className={`text-[15px] font-bold ${accent.headingText} a4-heading-keep`}>
          {spec.slopeOrNuanceCallout.title}
        </h3>
        <p className={bodyTextClass}>{spec.slopeOrNuanceCallout.summary}</p>
        <NoteDiagramSvg diagram={spec.slopeOrNuanceCallout.diagram} />
        <ul className="pl-5 list-disc space-y-0.5 text-[12px] text-slate-800">
          {spec.slopeOrNuanceCallout.annotations.map((ann, idx) => (
            <li key={idx} className="a4-avoid-break">{ann}</li>
          ))}
        </ul>
      </section>

      <section className="space-y-2.5">
        <div className="block a4-avoid-break space-y-2.5">
          <h3 className={`text-[15px] font-bold ${accent.headingText} a4-heading-keep`}>
            {spec.trOrMechanismSection.title}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {spec.trOrMechanismSection.columns.map((col, idx) => (
              <div key={idx} className={`p-2.5 border ${accent.borderTint} ${accent.subtleFill} space-y-1 a4-avoid-break`}>
                <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-slate-900">
                  <TrendArrow trend={col.trend} />
                  <span>{col.heading}</span>
                </div>
                <ul className="space-y-0.5 text-[11.5px] text-slate-800 leading-snug">
                  {col.bullets.map((b, bi) => (
                    <li key={bi}>• {b}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        {withInlineStickies && renderAnchoredStickies('mechanism')}
      </section>

      {/* Determinants */}
      <section className="space-y-2">
        <h3 className={`text-[15px] font-bold ${accent.headingText} a4-heading-keep`}>
          {spec.determinantsSection.title}
        </h3>
        <div className="space-y-1.5">
          {spec.determinantsSection.items.map((item, idx) => (
            <div key={idx} className={`${bodyTextClass} border-b border-slate-200 pb-1.5 a4-avoid-break`}>
              <span className={`font-bold ${accent.headingText}`}>{item.heading}</span>
              {item.contrastPair && (
                <span className="ml-2 text-[10.5px] font-study-mono text-slate-500">
                  [{item.contrastPair}]
                </span>
              )}
              <span>: {item.explanation}</span>
            </div>
          ))}
        </div>
        {withInlineStickies && renderAnchoredStickies('determinants')}
      </section>

      {/* Real-World Case Study / Economist Essay Context */}
      <section className="space-y-2.5">
        <div
          className={`block p-3.5 border ${
            spec.realWorldCaseStudy.isInternetSource
              ? 'border-dashed border-sky-500 bg-sky-50/45'
              : `${accent.borderTint} ${accent.subtleFill}`
          } space-y-2 a4-avoid-break`}
        >
          {spec.realWorldCaseStudy.isInternetSource && (
            <div className="inline-flex items-center gap-1 px-2 py-0.5 text-[9.5px] font-study-mono font-bold uppercase tracking-wide bg-sky-900 text-white rounded-xs">
              <Globe className="w-2.5 h-2.5" />
              Internet / Economist Case Detail · Not Textbook-Based
            </div>
          )}
          <div className={`text-sm font-bold ${accent.headingText} a4-heading-keep`}>
            {spec.realWorldCaseStudy.title}
            <span className="block text-[11px] font-normal text-slate-600">{spec.realWorldCaseStudy.subtitle}</span>
          </div>
          <p className={bodyTextClass}>{spec.realWorldCaseStudy.narrative}</p>
          <div className="flex flex-wrap gap-3 pt-1">
            {spec.realWorldCaseStudy.keyFigures.map((fig, idx) => (
              <div key={idx} className="px-2.5 py-1 bg-white border border-slate-300 text-[11px]">
                <span className="text-slate-500">{fig.label}: </span>
                <span className="font-study-mono font-bold text-slate-900">{fig.value}</span>
              </div>
            ))}
          </div>
          <ul className="pl-4 list-disc space-y-0.5 text-[12px] text-slate-800">
            {spec.realWorldCaseStudy.impactBullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </div>
        {withInlineStickies && renderAnchoredStickies('case_study')}
      </section>

      {/* Scholar's Lens */}
      <section className={`block pl-3 py-1 border-l-2 ${accent.ruleBorder} space-y-1 a4-avoid-break`}>
        <div className={`text-xs font-bold ${accent.headingText}`}>{spec.scholarsLens.title}</div>
        <p className="text-[12px] italic text-slate-900">“{spec.scholarsLens.quoteOrPrinciple}”</p>
        <p className="text-[11.5px] text-slate-700">{spec.scholarsLens.whyItMatters}</p>
      </section>
    </div>
  );

  const renderMarkSchemeBlock = (withInlineStickies: boolean, isFirstBlock = false) => (
    <section className="space-y-3">
      <div
        className={`text-sm font-bold ${accent.headingText} a4-heading-keep ${
          isFirstBlock ? '' : 'pt-3 border-t-2 border-slate-800'
        }`}
      >
        {spec.examinerNotesSection.title}
      </div>

      {spec.examinerNotesSection.markSchemeTable?.length > 0 && (
        <table className="w-full text-[11.5px] text-left border-collapse border border-slate-400">
          <thead>
            <tr className="bg-slate-100 text-slate-900 a4-avoid-break">
              <th className="px-2.5 py-1.5 font-bold border border-slate-400">Focus</th>
              <th className="px-2.5 py-1.5 font-bold border border-slate-400">Official Indicative Content</th>
              <th className="px-2.5 py-1.5 font-bold border border-slate-400 text-right">Marks</th>
            </tr>
          </thead>
          <tbody>
            {spec.examinerNotesSection.markSchemeTable.map((row, idx) => (
              <tr key={idx} className="a4-avoid-break">
                <td className="px-2.5 py-1.5 font-semibold border border-slate-300 align-top">{row.questionFocus}</td>
                <td className="px-2.5 py-1.5 text-slate-800 border border-slate-300">{row.indicativeContent}</td>
                <td className="px-2.5 py-1.5 font-study-mono text-right border border-slate-300 align-top tabular-nums">
                  {row.marks}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {(spec.examinerNotesSection.strongCandidatesDoWell?.length > 0 ||
        spec.examinerNotesSection.commonCandidatePitfalls?.length > 0) && (
        <div className="block a4-avoid-break">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11.5px]">
            <div className="space-y-1 a4-avoid-break">
              <div className="font-bold text-emerald-900">Strong Candidate Benchmarks</div>
              {spec.examinerNotesSection.strongCandidatesDoWell.map((item, i) => (
                <div key={i} className="flex items-start gap-1.5">
                  <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1 a4-avoid-break">
              <div className="font-bold text-rose-900">Principal Examiner Pitfalls</div>
              {spec.examinerNotesSection.commonCandidatePitfalls.map((item, i) => (
                <div key={i} className="flex items-start gap-1.5">
                  <X className="w-3.5 h-3.5 text-rose-700 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {withInlineStickies && renderAnchoredStickies('examiner')}
    </section>
  );

  const renderInternetSupplementBlock = () => {
    const sup = spec.internetSupplement;
    if (!sup) return null;
    const hasWalkthroughs = (sup.explanatoryWalkthroughs?.length || 0) > 0;
    const hasExamples = (sup.realWorldExamples?.length || 0) > 0;
    if (!hasWalkthroughs && !hasExamples) return null;

    return (
      <section className="space-y-3 p-3.5 border-2 border-dashed border-sky-400 bg-sky-50/45">
        <div className="space-y-1 a4-heading-keep">
          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-study-mono font-bold uppercase tracking-wider bg-sky-900 text-white rounded-xs">
            <Globe className="w-3 h-3" />
            Internet Explanatory Material · Not Textbook-Based
          </div>
          <p className="text-[11px] text-sky-950/85 leading-snug">
            {sup.disclaimer ||
              'Supplementary intuitive walkthroughs & relatable real-world / The Economist context gathered from the internet. Main definitions and syllabus concepts above remain strictly from your Cambridge Textbook & Syllabus.'}
          </p>
        </div>

        {hasWalkthroughs && (
          <div className="space-y-2">
            {sup.explanatoryWalkthroughs.map((item, idx) => (
              <div
                key={idx}
                className="block p-2.5 bg-white border border-sky-200 space-y-1 a4-avoid-break"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-sky-950">{item.title}</span>
                  <span className="text-[9.5px] font-study-mono text-sky-700 bg-sky-100 px-1.5 py-0.5 rounded-xs">
                    {item.sourceLabel || 'Web Explanation · Not Textbook'}
                  </span>
                </div>
                <p className="text-[12px] leading-relaxed text-slate-800 whitespace-pre-line">{item.intuition}</p>
              </div>
            ))}
          </div>
        )}

        {hasExamples && (
          <div className="space-y-2">
            <div className="text-[10.5px] font-study-mono font-bold uppercase tracking-wider text-sky-900 a4-heading-keep">
              Relatable Real-World &amp; The Economist Context
            </div>
            {sup.realWorldExamples.map((ex, idx) => (
              <div
                key={idx}
                className="block p-2.5 bg-white border border-sky-200 space-y-1 a4-avoid-break"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">{ex.title}</span>
                  <span className="text-[9.5px] font-study-mono text-amber-900 bg-amber-100 px-1.5 py-0.5 rounded-xs">
                    {ex.sourceLabel || 'The Economist / Web · Not Textbook'}
                  </span>
                </div>
                <p className="text-[12px] leading-relaxed text-slate-800 whitespace-pre-line">{ex.summary}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  };

  const renderWebSourcesBlock = () => {
    if (!spec.webSources || spec.webSources.length === 0) return null;
    return (
      <section className="block p-3 border border-dashed border-sky-400 bg-sky-50/40 space-y-1.5 a4-avoid-break">
        <div className="flex items-center gap-1.5 text-[10.5px] font-study-mono font-bold uppercase tracking-wide text-sky-950">
          <Globe className="w-3.5 h-3.5 text-sky-700" />
          <span>Internet Reference Links (Not Textbook-Based · Supplementary Only)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10.5px]">
          {spec.webSources.map((src, i) => (
            <a
              key={src.url + i}
              href={src.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2 px-2 py-1 bg-white border border-sky-200 text-slate-700 hover:text-sky-800 hover:border-sky-400 transition-colors"
            >
              <span className="truncate font-medium">{src.title}</span>
              <span className="inline-flex items-center gap-1 font-study-mono text-[9.5px] text-sky-700 shrink-0">
                {src.domain || 'web'}
                <ExternalLink className="w-2.5 h-2.5 print:hidden" />
              </span>
            </a>
          ))}
        </div>
      </section>
    );
  };

  // Clean A4 Document Header (varies cleanly with template + accentColor)
  const documentHeader = (
    <div className="flex flex-wrap items-baseline justify-between gap-3">
      <div>
        <div className={`text-[10.5px] font-study-mono uppercase tracking-wider ${accent.headingText}`}>
          Cambridge AS Level · {spec.subjectName} ({spec.subjectCode}) · {spec.chapterBadge}
          {spec.topicPriority ? ` · Priority: ${spec.topicPriority}` : ''}
          {spec.depthTarget ? ` · Depth ${spec.depthTarget.replace('x', '×')}` : ''}
        </div>
        <h2 className={`text-xl sm:text-2xl font-bold leading-tight mt-0.5 ${accent.headingText}`}>
          {spec.title}
        </h2>
      </div>
      <div className="text-[10.5px] font-study-mono text-slate-500">
        {ILLUSTRATED_TEMPLATES.find((t) => t.id === templateId)?.name.replace(/^\d+\.\s*/, '')}
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {onSwitchTemplate && (
        <div className="print:hidden flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-medium text-slate-500 dark:text-slate-400 mr-1">Layout Template:</span>
          {ILLUSTRATED_TEMPLATES.map((tpl) => {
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

      <NotebookSplitShell
        paperStyle={spec.paperStyle || 'lined'}
        splitFlipped={Boolean(spec.splitFlipped)}
        splitRatio={spec.splitRatio ?? 65}
        orientation={spec.paperOrientation || 'portrait'}
        allowOrientationToggle={true}
        accentColor={spec.accentColor || 'ink'}
        stickyColor={spec.stickyColor}
        marginScratchpad={spec.marginScratchpad || ''}
        onPaperStyleChange={(paperStyle) => onUpdateSpec?.({ paperStyle })}
        onSplitFlippedChange={(splitFlipped) => onUpdateSpec?.({ splitFlipped })}
        onSplitRatioChange={(splitRatio) => onUpdateSpec?.({ splitRatio })}
        onOrientationChange={(paperOrientation) => onUpdateSpec?.({ paperOrientation })}
        onAccentColorChange={(accentColor) => onUpdateSpec?.({ accentColor })}
        onStickyColorChange={(stickyColor) => onUpdateSpec?.({ stickyColor })}
        onMarginScratchpadChange={(marginScratchpad) => onUpdateSpec?.({ marginScratchpad })}
        documentHeader={documentHeader}
        pdfTitle={`${spec.subjectCode || 'AS'}-${spec.title}`}
        fontClassName={fontClass}
      >
      {/* TEMPLATE 2: Divider-Side Sticky Dock (Sticky Notes move to the right margin column beside the divider!) */}
      {isDividerSticky ? (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-start">
          <div className="sm:col-span-7 space-y-5">
            {renderTextbookCoreBlocks(false)}
            {renderMarkSchemeBlock(false)}
            {renderInternetSupplementBlock()}
            {renderWebSourcesBlock()}
          </div>
          <aside className="sm:col-span-5 sm:pl-3 sm:border-l border-dashed border-slate-300 space-y-3">
            <div className={`text-[10.5px] font-study-mono font-bold uppercase tracking-wider ${accent.headingText} flex items-center gap-1.5 a4-heading-keep`}>
              <Compass className="w-3.5 h-3.5" />
              Pinned Sticky Notes Dock
            </div>
            {resolvedStickies.map((sn) => renderStickyCard(sn, true))}
          </aside>
        </div>
      ) : isExamBlueprint ? (
        /* TEMPLATE 3: Mark-Scheme Priority Dossier (Mark Scheme upfront + Horizontal 2-col Sticky Strip) */
        <div className="space-y-5">
          {renderMarkSchemeBlock(false, true)}
          {resolvedStickies.length > 0 && (
            <div className="space-y-3 py-2 border-y border-slate-200">
              {Array.from({ length: Math.ceil(resolvedStickies.length / 2) }, (_, pairIdx) => {
                const pair = resolvedStickies.slice(pairIdx * 2, pairIdx * 2 + 2);
                return (
                  <div key={pairIdx} className="block a4-avoid-break">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {pair.map((sn) => renderStickyCard(sn, true))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {renderTextbookCoreBlocks(false)}
          {renderInternetSupplementBlock()}
          {renderWebSourcesBlock()}
        </div>
      ) : isCornell ? (
        /* TEMPLATE 4: Cornell Cue & Synthesis Paper (Left Cue+Sticky Column / Right Textbook Synthesis) */
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
          <aside className="sm:col-span-4 sm:pr-3 sm:border-r-2 border-slate-300 space-y-4">
            <div className="block a4-avoid-break">
              <div className={`text-[11px] font-study-mono font-bold uppercase tracking-wider ${accent.headingText}`}>
                Key Terms &amp; Formula Cue
              </div>
              <div className="text-xs font-bold mt-1">{spec.coreDefinitionTitle}</div>
              <div className={`mt-1 px-2 py-1 border ${accent.borderTint} ${accent.subtleFill} font-study-mono text-[11px]`}>
                {spec.formulaOrPrinciple}
              </div>
            </div>

            <div className="space-y-2">
              <div className={`text-[11px] font-study-mono font-bold uppercase tracking-wider ${accent.headingText} a4-heading-keep`}>
                Pinned Cue Stickies
              </div>
              {resolvedStickies.map((sn) => renderStickyCard(sn, true))}
            </div>
          </aside>

          <div className="sm:col-span-8 space-y-5">
            {renderTextbookCoreBlocks(false)}
            {renderMarkSchemeBlock(false)}
            {renderInternetSupplementBlock()}
            {renderWebSourcesBlock()}
          </div>
        </div>
      ) : (
        /* TEMPLATE 1 (DEFAULT): Classic Ink Handout matching uploaded reference image (inline torn sticky notes) */
        <article className="space-y-5">
          {renderTextbookCoreBlocks(true)}
          {renderMarkSchemeBlock(true)}
          {renderInternetSupplementBlock()}
          {renderWebSourcesBlock()}
        </article>
      )}
      </NotebookSplitShell>
    </div>
  );
};
