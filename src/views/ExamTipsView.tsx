import React, { useState } from 'react';
import { Calculator, GraduationCap } from 'lucide-react';

const COMMAND_WORDS = [
  {
    word: 'Explain',
    meaning: 'Set out purposes or reasons; make the relationships between things evident; provide why and/or how and support with relevant evidence.',
    strategy: 'Build clear step-by-step causal chains (AO1 + AO2). No evaluative conclusion is needed unless asked.',
  },
  {
    word: 'Analyse',
    meaning: 'Examine in detail to show meaning, identify elements, and clarify the relationship between them.',
    strategy: 'Use diagrams (in Economics) or textual reasoning (in Islamic Studies / Thinking Skills) to trace cause and consequence.',
  },
  {
    word: 'Assess',
    meaning: 'Make an informed judgement about the value, importance, or effectiveness of an argument, policy, or claim.',
    strategy: 'Present balanced arguments for and against, weigh their relative significance, and arrive at a reasoned verdict.',
  },
  {
    word: 'Evaluate',
    meaning: 'Judge or calculate the quality, importance, amount, or value of something.',
    strategy: 'Sustained AO3 is essential: challenge assumptions, consider short-run vs long-run or contextual factors, and state a justified conclusion.',
  },
  {
    word: 'Discuss',
    meaning: 'Write about issue(s) or topic(s) in depth in a structured way.',
    strategy: 'Explore multiple perspectives thoroughly and synthesise them into a reasoned overall stance.',
  },
  {
    word: 'To what extent…',
    meaning: 'Judge the degree to which a statement, policy, or interpretation holds true.',
    strategy: 'Avoid binary "yes/no" answers. Establish the conditions under which the claim holds and where it breaks down.',
  },
];

const SUBJECT_STRATEGIES = [
  {
    title: 'Economics (9708) — AS Level',
    points: [
      'Always define key economic terms precisely in your opening paragraph.',
      'Integrate accurately labelled diagrams (e.g., AD/AS, Supply & Demand, Tariff welfare triangles) and explicitly explain the shift/movement in your prose.',
      'For 12-mark and 8-mark data/essay questions, protect at least 35% of your time for AO3 evaluation ("depends upon elasticity", "time lags", "ceteris paribus").',
    ],
  },
  {
    title: 'Islamic Studies (9488) — AS Level',
    points: [
      'Ground doctrinal and historical arguments in authentic primary sources (Qur’anic verses, Hadith traditions, and historical consensus).',
      'Distinguish clearly between descriptive narrative (AO1) and analytical/evaluative comparison of scholarly viewpoints or historical significance (AO2).',
      'Maintain objective, respectful academic register when comparing early schools of thought or theological interpretations.',
    ],
  },
  {
    title: 'Thinking Skills (9694) — AS Level',
    points: [
      'Paper 1 (Problem Solving): Read constraints systematically, annotate units, and verify edge cases before locking in numerical steps.',
      'Paper 2 (Critical Thinking): Identify the Main Conclusion precisely first; distinguish intermediate conclusions, assumptions, flaws, and counter-arguments using exact Cambridge terminology.',
      'Never bring outside factual opinion into Critical Thinking evaluation unless evaluating plausibility or relevance to the argument’s structure.',
    ],
  },
];

export const ExamTipsView: React.FC = () => {
  const [paperMarks, setPaperMarks] = useState(60);
  const [paperMinutes, setPaperMinutes] = useState(120);
  const [questionMarks, setQuestionMarks] = useState(12);

  const minsPerMark = paperMarks > 0 ? paperMinutes / paperMarks : 0;
  const allocatedQuestionMins = Math.round(minsPerMark * questionMarks);

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div className="pb-4 border-b border-slate-200/80 dark:border-slate-800">
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Cambridge International AS Level · Examination Craft
        </div>
        <h1 className="text-3xl font-semibold font-display text-slate-800 dark:text-slate-100 mt-1">
          Examination Tips & Strategies
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Master Cambridge command words, Assessment Objectives (AO1/AO2/AO3), subject-specific execution, and exam time allocation.
        </p>
      </div>

      {/* Time-Per-Mark Pacing Calculator */}
      <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Calculator className="w-4 h-4 text-teal-700 dark:text-teal-400" />
          <h2 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100">
            Exam Time-Per-Mark Pacing Calculator
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Total Paper Marks
            </label>
            <input
              type="number"
              min={1}
              value={paperMarks}
              onChange={(e) => setPaperMarks(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Paper Duration (Minutes)
            </label>
            <input
              type="number"
              min={1}
              value={paperMinutes}
              onChange={(e) => setPaperMinutes(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Target Question Marks
            </label>
            <input
              type="number"
              min={1}
              value={questionMarks}
              onChange={(e) => setQuestionMarks(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
            />
          </div>
          <div className="p-3 rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Recommended Time Budget</div>
            <div className="font-mono text-lg font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
              {allocatedQuestionMins} mins{' '}
              <span className="text-xs font-normal text-slate-500">({minsPerMark.toFixed(2)}m/mark)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Command Words */}
      <div className="space-y-4">
        <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
          Cambridge Command Words Decoder
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {COMMAND_WORDS.map((cw) => (
            <div
              key={cw.word}
              className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-2"
            >
              <h3 className="text-base font-semibold font-display text-slate-800 dark:text-slate-100">
                {cw.word}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{cw.meaning}</p>
              <p className="text-xs text-teal-800 dark:text-teal-300 pt-2 border-t border-slate-200/65 dark:border-slate-800 leading-relaxed">
                <span className="font-semibold">Execution: </span>
                {cw.strategy}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Subject-Specific Strategies */}
      <div className="space-y-4">
        <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
          Subject-Specific AS Level Strategies
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {SUBJECT_STRATEGIES.map((st) => (
            <div
              key={st.title}
              className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-3"
            >
              <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                {st.title}
              </h3>
              <ul className="list-disc pl-4 space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {st.points.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
