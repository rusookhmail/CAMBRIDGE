export type SubjectId = string;

export interface Subject {
  id: string;
  code: string;
  name: string;
  description: string;
  accent_color: string;
  image_path: string;
  created_at: string;
  stats?: {
    documents: number;
    syllabus_topics: number;
    past_papers: number;
    essays_completed: number;
    notes: number;
  };
}

export type DocumentSection = 'library' | 'syllabus' | 'past_paper' | 'extra';

export interface StudyDocument {
  id: string;
  subject_id: string;
  section: DocumentSection;
  category: string;
  title: string;
  filename: string | null;
  file_path: string | null;
  mime_type: string | null;
  file_size: number;
  page_count: number;
  url: string | null;
  year: string | null;
  session: string | null;
  paper_number: string | null;
  variant: string | null;
  linked_paper_key: string | null;
  summary: string | null;
  illustrated_note_json?: string | null;
  created_at: string;
}

export type SyllabusPriority = 'Very high' | 'High' | 'Moderate';
export type DepthTarget = '2x' | '2.5x' | '3x' | '3.5x';

export interface SyllabusSubtopic {
  code: string;
  title: string;
  objectives: string[];
  priority?: SyllabusPriority;
  depth_target?: DepthTarget;
  priority_reason?: string;
}

export interface SyllabusTopic {
  id: string;
  subject_id: string;
  document_id: string | null;
  topic_code: string;
  title: string;
  description: string;
  priority?: SyllabusPriority;
  depth_target?: DepthTarget;
  priority_reason?: string;
  subtopics: SyllabusSubtopic[];
  sort_order: number;
  created_at: string;
}

export interface MarkingUnderstanding {
  questionRequirements: string[];
  knowledgeExpected: string[];
  analysisRequired: string[];
  evaluationRequired: string[];
  topBandDifferentiators: string[];
  commonExaminerMistakes: string[];
  sourceNote: string;
}

export interface ResearchSection {
  area: string;
  arguments: string[];
  concepts: string[];
  evidenceGuidance: string;
  essayContribution: string;
}

export interface VerifiedSource {
  title: string;
  url: string;
  domain?: string;
}

export interface ResearchPlan {
  overview: string;
  sections: ResearchSection[];
  verifiedSources: VerifiedSource[];
}

export interface EssayOutlineSection {
  sectionTitle: string;
  purpose: string;
  brainstormingPoints: string[];
}

export interface EssayOutline {
  thesisDirection: string;
  sections: EssayOutlineSection[];
}

export type EssayElementTag = 'neutral' | 'knowledge' | 'analysis' | 'evaluation' | 'evidence';

export interface EssayParagraphBlock {
  id: string;
  tag: EssayElementTag;
  heading?: string;
  content: string;
}

export interface EssayDraftSnapshot {
  id: string;
  savedAt: string;
  wordCount: number;
  label: string;
  blocks: EssayParagraphBlock[];
}

export interface EssayReview {
  overallAssessment: string;
  strengths: string[];
  missingArguments: string[];
  weakExplanations: string[];
  insufficientAnalysis: string[];
  missingEvaluation: string[];
  unsupportedClaims: string[];
  irrelevantMaterial: string[];
  introConclusionFeedback: string;
  additionalResearchNeeded: string[];
  improvementSuggestions: string[];
  gapFillSuggestions?: {
    gapTitle: string;
    argumentExplanation: string;
    howToIntegrate: string;
  }[];
}

export interface SimilarQuestion {
  originalQuestion: string;
  year: string;
  session: string;
  paperVariant: string;
  syllabusTopic: string;
  relationshipExplanation: string;
}

export interface AdditionalKnowledgeConcept {
  conceptTitle: string;
  definition: string;
  background: string;
  importantFacts: string[];
  mainArguments: string[];
  relevantExamples: string[];
  similaritiesAndDifferences: string;
  examRelevantInsights: string;
}

export interface RelatedQuestionsResult {
  similarQuestions: SimilarQuestion[];
  additionalKnowledge: AdditionalKnowledgeConcept[];
}

export interface EssaySession {
  id: string;
  subject_id: string;
  syllabus_topic: string;
  question_text: string;
  year: string;
  session: string;
  paper_number: string;
  variant: string;
  marks: number;
  source_qp_doc_id: string | null;
  source_ms_doc_id: string | null;
  source_er_doc_id: string | null;
  mark_scheme_extract: string;
  examiner_report_extract: string;
  understanding: MarkingUnderstanding | null;
  research_plan: ResearchPlan | null;
  outline: EssayOutline | null;
  draft_blocks: EssayParagraphBlock[];
  draft_history: EssayDraftSnapshot[];
  review: EssayReview | null;
  related_questions: RelatedQuestionsResult | null;
  status: 'in_progress' | 'completed';
  created_at: string;
  updated_at: string;
}

export type NoteCategory =
  | 'AI Summary'
  | 'Research Note'
  | 'Additional Knowledge'
  | 'Lecture Note'
  | 'Essay Feedback'
  | 'Personal Note';

export interface StudyNote {
  id: string;
  subject_id: string | null;
  topic: string;
  category: NoteCategory;
  title: string;
  content: string;
  source_ref: string | null;
  illustrated_note_json?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Playlist {
  id: string;
  subject_id: string;
  name: string;
  description: string;
  created_at: string;
}

export interface Lecture {
  id: string;
  subject_id: string;
  topic: string;
  playlist_id: string | null;
  title: string;
  youtube_url: string;
  youtube_id: string;
  notes: string;
  ai_summary: string | null;
  created_at: string;
}

export type IqGameId = 'matrix' | 'nback' | 'sequence' | 'spatial';

export interface IqGameScore {
  id: string;
  game_id: IqGameId;
  score: number;
  max_score: number;
  level_reached: number;
  accuracy: number;
  details: string;
  played_at: string;
}

export interface StudiedTopicQuizQuestion {
  id: string;
  subjectId: string;
  subjectName: string;
  topicCode: string;
  topicTitle: string;
  question: string;
  hint: string;
  options: string[];
  correctIndex: number;
  funExplanation: string;
}

export interface AssistantCitation {
  documentId?: string;
  documentTitle: string;
  pageNumber?: number;
  section?: string;
  excerpt?: string;
}

export interface ChatMessage {
  id: string;
  subject_id: string | null;
  context_label: string;
  role: 'user' | 'assistant';
  content: string;
  citations: AssistantCitation[];
  created_at: string;
}

export interface FocusSession {
  id: string;
  subject_id: string | null;
  duration_minutes: number;
  label: string;
  completed_at: string;
}

export interface DashboardSummary {
  subjects: Subject[];
  totals: {
    documents: number;
    notes: number;
    essaysCompleted: number;
    essaysInProgress: number;
    lectures: number;
    focusMinutes: number;
    iqGamesPlayed: number;
  };
  recentEssays: EssaySession[];
  recentNotes: StudyNote[];
}

export interface VocabBook {
  id: string;
  title: string;
  filename: string;
  file_path: string;
  mime_type: string | null;
  file_size: number;
  page_count: number;
  extracted_up_to_page: number;
  word_count?: number;
  created_at: string;
}

export interface VocabWord {
  id: string;
  book_id: string;
  book_title?: string;
  word: string;
  part_of_speech: string;
  pronunciation: string;
  meaning: string;
  memory_hook: string;
  example_sentence: string;
  as_level_context: string;
  synonyms: string[];
  source_page: number | null;
  mastery_status: 'new' | 'learning' | 'mastered';
  times_practised: number;
  created_at: string;
}

export interface VocabLesson {
  lessonTitle: string;
  narrativeIntroduction: string;
  featuredWords: {
    word: string;
    whyItIsInteresting: string;
    nuanceAndContrast: string;
    challengePrompt: string;
  }[];
  miniStoryUsingAllWords: string;
}

export interface VocabEssayRecommendation {
  word: string;
  bookTitle: string;
  meaning: string;
  targetParagraph: string;
  whyItFits: string;
  suggestedUsage: string;
}

export interface ExamSchedule {
  subject_id: string;
  exam_date: string;
  paper_label: string;
  target_grade: string;
  notes: string;
  updated_at?: string;
}

export interface StudyPlan {
  id: string;
  title: string;
  start_date: string;
  hours_per_week: number;
  summary: string;
  strategy_notes: string;
  created_at: string;
}

export interface StudyPlanItem {
  id: string;
  plan_id: string;
  month_key: string;
  month_label: string;
  milestone_focus: string;
  subject_id: string;
  syllabus_topic_code: string;
  topic_title: string;
  subtopics: string[];
  study_focus: string;
  past_paper_practice: string;
  priority: 'core' | 'high' | 'revision';
  completed: boolean;
  sort_order: number;
}

export interface SyllabusStatusItem {
  subject_id: string;
  subject_name: string;
  subject_code: string;
  has_syllabus_doc: boolean;
  topic_count: number;
}

export interface IllustratedMonthGoal {
  monthKey: string;
  monthLabel: string;
  phase: 'foundation' | 'consolidation' | 'revision';
  headlineGoal: string;
  targetHours: number;
  subjectBreakdown: {
    subjectId: string;
    subjectName: string;
    sharePercent: number;
    monthlyGoal: string;
    keyTopics: string[];
  }[];
  checkpointTarget: string;
}

export interface PlannerChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  illustratedMonths: IllustratedMonthGoal[];
  planId: string | null;
  created_at: string;
}

export interface PlannerPayload {
  examDates: ExamSchedule[];
  activePlan: StudyPlan | null;
  items: StudyPlanItem[];
  syllabusStatus: SyllabusStatusItem[];
  messages: PlannerChatMessage[];
}

export type IllustratedTemplateId =
  | 'textbook_spread'
  | 'concept_atlas'
  | 'exam_blueprint'
  | 'cornell_dossier';

export interface NoteDiagramSpec {
  kind: 'demand_elasticity' | 'tr_curve' | 'comparison_bars' | 'cycle_flow' | 'balance_scale' | 'concept_tree';
  title: string;
  caption: string;
  xLabel?: string;
  yLabel?: string;
  points?: { label: string; value: number; highlight?: string }[];
  leftLabel?: string;
  rightLabel?: string;
}

export type NotebookPaperStyle = 'lined' | 'graph' | 'dotted' | 'blank';

export type PaperOrientation = 'portrait' | 'landscape';

export type PaperAccentColor =
  | 'ink'
  | 'oxford'
  | 'teal'
  | 'indigo'
  | 'emerald'
  | 'burgundy'
  | 'amber';

export type StickyTone =
  | 'slate'
  | 'butter'
  | 'mint'
  | 'marigold'
  | 'aqua'
  | 'apricot'
  | 'rose';

export type NoteStickyKind =
  | 'topical_question'
  | 'specimen_question'
  | 'examiner_report'
  | 'economist_insight'
  | 'internet_resource'
  | 'mark_scheme';

export interface NoteStickyItem {
  id: string;
  kind: NoteStickyKind;
  title: string;
  year?: string;
  sourceLabel?: string;
  isInternetSource?: boolean;
  content: string;
  points: string[];
  anchorSection?: 'definition' | 'primary' | 'mechanism' | 'determinants' | 'case_study' | 'examiner';
}

export interface NoteDetailSection {
  numberLabel: string;
  heading: string;
  paragraphs: string[];
  coursebookDefinition?: string;
  exampleBox?: {
    label?: string;
    text: string;
    isInternetSource?: boolean;
  };
  msTopicalBox?: {
    label?: string;
    year?: string;
    points: string[];
  };
  verbatimQuotes?: { quote: string; source: string; isInternetSource?: boolean }[];
  bulletPoints: string[];
  keyTerms?: { term: string; exactDefinition: string }[];
}

export interface CompiledNoteSpec {
  templateId: IllustratedTemplateId;
  chapterBadge: string;
  title: string;
  subjectName: string;
  subjectCode: string;
  depthTarget?: DepthTarget;
  topicPriority?: SyllabusPriority;
  coreDefinitionTitle: string;
  coreDefinition: string;
  formulaOrPrinciple: string;
  primarySectionTitle: string;
  primaryIntro: string;
  detailedSections?: NoteDetailSection[];
  classificationTable: {
    headers: string[];
    rows: string[][];
  };
  slopeOrNuanceCallout: {
    title: string;
    summary: string;
    diagram: NoteDiagramSpec;
    annotations: string[];
  };
  trOrMechanismSection: {
    title: string;
    columns: {
      heading: string;
      trend: 'up' | 'flat' | 'down';
      bullets: string[];
    }[];
    diagram?: NoteDiagramSpec;
  };
  determinantsSection: {
    title: string;
    items: {
      heading: string;
      explanation: string;
      contrastPair?: string;
    }[];
  };
  realWorldCaseStudy: {
    title: string;
    subtitle: string;
    narrative: string;
    keyFigures: { label: string; value: string }[];
    impactBullets: string[];
    isInternetSource?: boolean;
    diagram?: NoteDiagramSpec;
  };
  scholarsLens: {
    title: string;
    quoteOrPrinciple: string;
    whyItMatters: string;
  };
  examinerNotesSection: {
    title: string;
    markSchemeTable: {
      questionFocus: string;
      indicativeContent: string;
      marks: string;
    }[];
    strongCandidatesDoWell: string[];
    commonCandidatePitfalls: string[];
  };
  internetSupplement?: {
    disclaimer: string;
    explanatoryWalkthroughs: {
      title: string;
      intuition: string;
      sourceLabel?: string;
    }[];
    realWorldExamples: {
      title: string;
      summary: string;
      sourceLabel?: string;
    }[];
  };
  stickyNotes?: NoteStickyItem[];
  webSources?: { title: string; url: string; domain?: string }[];
  paperStyle?: NotebookPaperStyle;
  splitFlipped?: boolean;
  splitRatio?: number;
  paperOrientation?: PaperOrientation;
  accentColor?: PaperAccentColor;
  stickyColor?: StickyTone;
  marginScratchpad?: string;
}

export type TopicalTemplateId =
  | 'prism_studio'
  | 'citrus_botanical'
  | 'royal_editorial'
  | 'coral_pop'
  | 'emerald_atelier'
  | 'sunset_canvas';

export interface TopicalQuestionItem {
  id: string;
  year: string;
  session: string;
  paperVariant: string;
  questionNumber: string;
  topicTag: string;
  marks: string;
  questionText: string;
  stickyNoteMarkScheme: {
    yearLabel: string;
    correctAnswer?: string;
    markingPoints: string[];
    examinerTip?: string;
  };
}

export interface CompiledTopicalPack {
  kind: 'topical_pack';
  templateId: TopicalTemplateId;
  title: string;
  topicFocus: string;
  subjectName: string;
  subjectCode: string;
  yearCoverage: string;
  overviewSummary: string;
  questions: TopicalQuestionItem[];
  paperStyle?: NotebookPaperStyle;
  splitFlipped?: boolean;
  splitRatio?: number;
  accentColor?: PaperAccentColor;
  stickyColor?: StickyTone;
  marginScratchpad?: string;
}

export interface PaperMcqQuestion {
  questionNumber: number;
  paperRef?: string;
  topic: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: 'A' | 'B' | 'C' | 'D';
  explanation: string;
}

export interface PaperMcqSession {
  qpDocId: string;
  paperTitle: string;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  year: string | null;
  session: string | null;
  paperNumber: string | null;
  variant: string | null;
  hasMarkScheme: boolean;
  questions: PaperMcqQuestion[];
}

export interface FocusTodo {
  id: string;
  title: string;
  subject_id: string | null;
  completed: boolean;
  created_at: string;
}
