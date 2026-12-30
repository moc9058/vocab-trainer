import type { EnglishContent } from "./api/english-vocabulary";

export interface QuizReviewState {
  reviewId: string;
  status: "active" | "completed";
  fromAnsweredCount: number;
  toAnsweredCount: number;
  /** Shuffled offsets into the fixed answered range; absent on legacy reviews. */
  questionOrder?: number[];
  /** Next position in questionOrder (or the original range for legacy reviews). */
  cursor: number;
  revision: number;
  lastOperationId: string;
}

export type UILanguage = "en";

/** Safely convert a translation that may be a string or object to a displayable string */
export function displayTranslation(t: string | Record<string, string> | null | undefined): string {
  if (!t) return "";
  if (typeof t === "string") return t;
  return Object.values(t || {}).join("; ");
}

export interface Example {
  /** ExampleSentence doc ID when hydrated from the backend; absent on fresh drafts. */
  id?: string;
  sentence: string;
  translation: string | Record<string, string>;
  segments?: { text: string; transliteration?: string; id?: string }[];
  /** Input-only: user-specified segment splits (spaces in sentence field), never persisted. */
  userSplits?: string[];
}

export interface QuizScore {
  correct: number;
  total: number;
}

export interface WordMeaning {
  text: Record<string, string>;
  pinyins?: string[];
  exampleIds?: string[];
}

export interface Meaning extends WordMeaning {
  partOfSpeech: string;
}

export interface HanjaReading {
  simplifiedChar: string;
  traditionalChar: string;
  hunEum: string[];
}

export interface QuizQuestion {
  wordId: string;
  term: string;
  definitions: WordMeaning[];
  plainDefinition?: string;
  englishContent?: EnglishContent;
  transliteration?: string;
  examples?: Example[];
  userCorrect?: boolean;
  hanjaReadings?: HanjaReading[];
  /** Latest live word-group additions, tracked independently for Group A and B. */
  groupAddedAt?: Partial<Record<GroupCategory, string>>;
}

export interface QuizSession {
  sessionId: string;
  language: string;
  startedAt: string;
  completedAt?: string;
  status: "in-progress" | "completed";
  /** Number of answered attempts already consumed by an End Session review. */
  reviewedQuestionCount?: number;
  reviewState?: QuizReviewState;
  score: QuizScore;
  questions: QuizQuestion[];
  questionType?: string;
  wordIds?: string[];
  groupWeights?: Record<string, number>;
  groupMembership?: Record<string, string[]>;
  /** Weight for the "already-correct" (mastered) bucket. When set, mastered words are pulled
   *  out of the normal pool and drawn as one bucket peer to the groups (0 = exclude them). */
  correctWeight?: number;
  /** Word IDs classified as mastered when the session was built (or on-demand mid-session). */
  correctMembership?: string[];
  pendingWordIds?: string[];
  questionTarget?: number;
}

export interface Word {
  id: string;
  term: string;
  transliteration?: string;
  definitions: WordMeaning[];
  examples: Example[];
  topics: string[];
  level?: string;
  notes?: string;
  hanjaReadings?: HanjaReading[];
}

/** Meta-group bucket. Absent = "A" (the universe of all items).
 *  "B" = the not-yet-memorized subset, drilled by the dedicated Group B quiz. */
export type GroupCategory = "A" | "B";

export function groupCategory(g: { category?: GroupCategory }): GroupCategory {
  return g.category ?? "A";
}

export function categoryGroups<T extends { category?: GroupCategory }>(
  groups: T[],
  cat: GroupCategory
): T[] {
  return groups.filter((g) => groupCategory(g) === cat);
}

export interface WordGroup {
  id: string;
  language: string;
  name: string;
  wordIds: string[];
  createdAt: string;
  /** Priority AND display order; 0 is the highest. See `firestore.ts:compareWordGroups`. */
  order?: number;
  /** Meta-group. Absent = "A" (all words). "B" = not-yet-memorized subset. */
  category?: GroupCategory;
}

/** Per-group effect of one normalize run. Mirrors `backend/src/types.ts`. */
export interface GroupNormalizeChange {
  groupId: string;
  name: string;
  /** 0-based rank among category-A groups. */
  priority: number;
  /** Duplicate memberships dropped — the word is kept in a higher-priority group. */
  removedCount: number;
  /** Ungrouped words absorbed. Only ever > 0 for the top-priority group. */
  addedCount: number;
  before: number;
  after: number;
}

export interface GroupNormalizeResult {
  language: string;
  /** false for a dry run and for a language with no category-A groups. */
  applied: boolean;
  groupCount: number;
  /** null iff the language has no category-A group to absorb into. */
  topGroup: { id: string; name: string } | null;
  totalWords: number;
  /** DISTINCT words that lost at least one lower-priority membership. */
  movedWords: number;
  addedWords: number;
  unchangedGroups: number;
  changes: GroupNormalizeChange[];
  /** Post-state list (BOTH categories, priority order). Present only when `applied`. */
  groups?: WordGroup[];
}

/**
 * The highest-priority **category A** word group: the default registration target for
 * every "add a word" flow (drafts, segment chips, smart add, the article importer),
 * AND the group `POST /api/vocab/:language/groups/normalize` files ungrouped words
 * into. One definition, so the button's absorb target and the default add target can
 * never disagree.
 *
 * This is the FIRST group in the server's arranged order — `getWordGroups` sorts by
 * `order` (written by the group manager's drag) and falls back to newest-created
 * first — NOT "the most recently created group". Dragging a group to the top of the
 * manager therefore changes the default add target too. Until a language is ever
 * dragged no `order` exists anywhere and the newest-first fallback reproduces the
 * old `createdAt`-max behaviour exactly.
 *
 * PRECONDITION: `groups` must still be in server order. Do not sort it locally.
 * Group B groups are never an implicit default; they are only ever picked explicitly.
 */
export function defaultWordGroup(groups: WordGroup[]): WordGroup | undefined {
  return categoryGroups(groups, "A")[0];
}

export interface WordDraft {
  id: string;
  language: string;
  term: string;
  transliteration?: string;
  /** Usually one language only — smart-add fills the rest when the draft is promoted. */
  definitions?: WordMeaning[];
  /** Inline raw examples — drafts are NOT normalized into example_sentences.
   *  `segments` carries the chip segmentation (Chinese): segment TEXTS in
   *  sentence order (plain strings, unlike Example.segments objects). Re-rendered
   *  as spaced chips in the review modal → smart-add's `userSplits` on save. */
  examples?: { sentence: string; translation: string; segments?: string[] }[];
  level?: string;
  topics?: string[];
  /** Original upload filename, for traceability. */
  sourceImage?: string;
  /** Set at bulk-upload time when a live word with the same `term` already exists in the DB. */
  duplicate?: boolean;
  createdAt: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// Slim per-item row for the client-side search preview (autocomplete).
// One shape for both words (label = term) and grammar (label = statement).
// Mirrored in backend/src/types.ts.
export interface SearchIndexEntry {
  id: string;
  label: string;
  transliteration?: string;
  pos: string[];
  // Flattened Meaning.text values across all ISO codes. Empty when the item
  // has no definitions/descriptions (or its own-language gloss was stripped).
  meanings: string[];
}

export type SearchIn = "term" | "meaning" | "both";

// ========== Grammar ==========

export interface GrammarExample {
  sentence: string;
  translation: string | Record<string, string>;
  transliteration?: string;
  segments?: { text: string; transliteration?: string; id?: string }[];
  /** Input-only: user-specified segment splits (spaces in sentence field), never persisted. */
  userSplits?: string[];
}

export interface Grammar {
  id: string;
  language: string;
  statement: string;
  /** Pinyin of `statement`, Chinese characters only (Chinese language). */
  transliteration?: string;
  descriptions: Meaning[];
  /** @deprecated Use `exampleIds` + the `example_sentences` collection. Kept as a transitional fallback. */
  examples?: GrammarExample[];
  exampleIds?: string[];
  words?: string[];
  level?: string;
  tags?: string[];
}

export interface GrammarDraft {
  id: string;
  language: string;
  statement: string;
  /** Pinyin of `statement`, Chinese characters only (Chinese language). */
  transliteration?: string;
  descriptions: Meaning[];
  /** Inline raw examples — drafts are NOT normalized into example_sentences. */
  examples?: GrammarExample[];
  level?: string;
  tags?: string[];
  /** Original upload filename, for traceability. */
  sourceImage?: string;
  /** Set at bulk-upload time when a live grammar item with the same `statement` already exists in the DB. */
  duplicate?: boolean;
  createdAt: string;
}

export interface GrammarSettings {
  defaultDefinitionLanguage: string;
}

export interface GrammarGroup {
  id: string;
  language: string;
  name: string;
  grammarIds: string[];
  createdAt: string;
  /** Meta-group. Absent = "A" (all grammar). "B" = not-yet-memorized subset. */
  category?: GroupCategory;
}

/**
 * Most recently created **category A** group (by `createdAt`), or undefined if there
 * is none.
 *
 * Deliberately NOT the priority-based `defaultWordGroup`: `GrammarGroup` has no
 * `order` field, grammar groups are not drag-reorderable (`GroupPickerModal` gates
 * reordering on `kind === "word"`), and grammar is exempt from the one-item-one-A-group
 * rule — so there is no grammar priority to read. Keep the two asymmetric rather than
 * inventing an ordering the user cannot see or set.
 */
export function latestGrammarGroup(groups: GrammarGroup[]): GrammarGroup | undefined {
  return categoryGroups(groups, "A").reduce<GrammarGroup | undefined>(
    (latest, g) => (!latest || g.createdAt > latest.createdAt ? g : latest),
    undefined
  );
}

export interface GrammarQuizQuestion {
  grammarId: string;
  /** The grammar element shown as-is as the question; descriptions are revealed on answer. */
  statement: string;
  userCorrect?: boolean;
}

export interface GrammarQuizSession {
  sessionId: string;
  language: string;
  startedAt: string;
  completedAt?: string;
  status: "in-progress" | "completed";
  /** Number of answered attempts already consumed by an End Session review. */
  reviewedQuestionCount?: number;
  reviewState?: QuizReviewState;
  score: QuizScore;
  questions: GrammarQuizQuestion[];
  groupFilter?: string[];
  groupWeights?: Record<string, number>;
  groupMembership?: Record<string, string[]>;
  /** Weight for the "already-correct" (mastered) bucket (0 = exclude mastered grammar items). */
  correctWeight?: number;
  /** Grammar IDs classified as mastered when the session was built (or on-demand mid-session). */
  correctMembership?: string[];
}

// ========== Combined Quiz (words + grammar) ==========

export interface CombinedQuizWordQuestion extends QuizQuestion {
  kind: "word";
}

export interface CombinedQuizGrammarQuestion extends GrammarQuizQuestion {
  kind: "grammar";
}

export type CombinedQuizQuestion = CombinedQuizWordQuestion | CombinedQuizGrammarQuestion;

// How often word questions are drawn vs grammar questions (proportional, like group weights).
export interface CombinedDomainWeights {
  word: number;
  grammar: number;
}

/**
 * The mixed A+B quiz's UNFOLDED weight inputs: the A↔B category ratio and, within each
 * category, its own word↔grammar ratio, and the raw per-group weights.
 *
 * Mixed sessions use these ratios server-side when their live Group B pool changes.
 * The original inputs also seed the mid-session weight editor.
 */
export interface MixWeightConfig {
  category: { A: number; B: number };
  domain: { A: CombinedDomainWeights; B: CombinedDomainWeights };
  /** Original per-group inputs, before the A/B and domain ratios are folded into them.
   *  Optional for sessions created before these values were persisted. */
  groups?: {
    word: Record<string, number>;
    grammar: Record<string, number>;
  };
}

export interface CombinedQuizSession {
  /** Fixed A pool, session-only continuations, and live B display membership. */
  mixedScope?: {
    version: 1;
    wordA: Record<string, string[]>;
    grammarA: Record<string, string[]>;
    /** Live B membership, distinct from exclusive sampling buckets. */
    wordB?: Record<string, string[]>;
    grammarB?: Record<string, string[]>;
    /** Authoritative A homes for offline/local B removal before group metadata loads. */
    wordAHomes?: Record<string, string>;
    grammarAHomes?: Record<string, string>;
    /** Explicit B removals keep these items in this session's A scope. */
    retainedWordA?: Record<string, string[]>;
    retainedGrammarA?: Record<string, string[]>;
  };
  sessionId: string;
  language: string;
  startedAt: string;
  completedAt?: string;
  status: "in-progress" | "completed";
  /** Number of answered attempts already consumed by an End Session review. */
  reviewedQuestionCount?: number;
  reviewState?: QuizReviewState;
  score: QuizScore;
  questions: CombinedQuizQuestion[];
  domainWeights: CombinedDomainWeights;
  // Question count at start — retry re-queues grow `questions`, so the UI shows X / initialTotal.
  initialTotal: number;
  wordGroupWeights?: Record<string, number>;
  /** Exclusive sampling membership. Mixed sessions rebuild it from fixed A, retained A and live B. */
  wordGroupMembership?: Record<string, string[]>;
  grammarGroupWeights?: Record<string, number>;
  grammarGroupMembership?: Record<string, string[]>;
  /** Mixed quiz only: the three-level inputs behind the folded weights above. Absent on every
   *  other variant, and on mixed sessions started before the setting existed. */
  mixWeights?: MixWeightConfig;
  /** Top-level weight for the "already-correct" (mastered) bucket, peer to word/grammar domains
   *  (0 = exclude mastered items). */
  correctWeight?: number;
  /** Word/grammar IDs classified as mastered when the session was built (or on-demand). */
  correctMembership?: { wordIds: string[]; grammarIds: string[] };
  /**
   * Order the whole session by one uniform shuffle of the word+grammar union instead of
   * merging the two domains by weight. `weightedMerge` picks a BUCKET per draw, so at 1:1
   * a small grammar pool drains first and clusters at the front — not what "random" means.
   * Sticky on the session because resume re-orders the unanswered tail too.
   */
  randomOrder?: boolean;
}

// ========== Translation ==========

export interface AnalysisComponent {
  componentId: string;
  surface: string;
  baseForm: string | null;
  reading: string | null;
  partOfSpeech: string;
  meaning: string;
  explanation: string;
}

export interface AnalysisChunk {
  chunkId: string;
  surface: string;
  meaning: string;
  components: AnalysisComponent[];
}

export interface SentenceAnalysis {
  sentenceId: string;
  text: string;
  meaning?: string;
  chunks: AnalysisChunk[];
  components?: AnalysisComponent[];
}

export interface SentenceAnalysisResult {
  sentences: SentenceAnalysis[];
}

export interface TranslationPassage {
  sentenceIds: string[];
  translation: string;
}

export interface TranslationResult {
  language: string;
  error?: string;
  passages?: TranslationPassage[];
  analysis?: SentenceAnalysisResult;
}

export interface TranslationEntry {
  id: string;
  sourceLanguage: string;
  sourceText: string;
  /** Optional user-provided situation/register hint reflected in translations. */
  context?: string;
  targetLanguages: string[];
  results: TranslationResult[];
  createdAt: string;
}

// ========== Speaking & Writing ==========

export interface CorrectionItem {
  original: string;
  corrected: string;
  explanation: string;
  severity: "error" | "improvement" | "style";
}

export interface CorrectionResult {
  originalText: string;
  correctedText: string;
  corrections: CorrectionItem[];
  overallFeedback: string;
}

export interface SpeakingWritingEntry {
  inputText: string;
  result: CorrectionResult;
  createdAt: string;
}

export interface SpeakingWritingSession {
  sessionId: string;
  language: string;
  mode: "speaking" | "writing";
  useCase: string;
  startedAt: string;
  status: "in-progress" | "completed";
  corrections: SpeakingWritingEntry[];
  currentIndex: number;
  expressionQuiz?: ExpressionQuizSubsession;
}

// ========== Expressions ==========

export interface Expression {
  id: string;
  language: string;
  phrase: string;
  context: string;
  description?: string;
  purpose?: ("speaking" | "writing")[];
  groupIds?: string[];
}

export interface ExpressionGroup {
  id: string;
  language: string;
  name: string;
  expressionIds: string[];
  createdAt: string;
}

export interface ExpressionQuizQuestion {
  expressionId: string;
  phrase: string;
  context: string;
  description?: string;
  userInput?: string;
  correctionResult?: CorrectionResult;
  userCorrect?: boolean;
}

export interface ExpressionQuizSubsession {
  purposeFilter?: ("speaking" | "writing")[];
  startedAt: string;
  completedAt?: string;
  status: "in-progress" | "completed";
  score: QuizScore;
  questions: ExpressionQuizQuestion[];
  groupFilter?: string[];
}

// ========== Expression recall quiz (flashcard) ==========
//
// Distinct from ExpressionQuizSubsession above, which is the LLM-graded WRITING
// quiz: there you compose a sentence and get it corrected. This one is plain
// recall — see one side, self-grade the other — and so lives in its own
// collection rather than riding on the speaking&writing session document.

/** Which face of the card is the prompt. `phrase-to-context` is recognition
 *  ("what does this mean / when is it used?"); the reverse is production recall
 *  ("in this situation, what do you say?"). */
export type ExpressionQuizDirection = "phrase-to-context" | "context-to-phrase";

export interface ExpressionRecallQuestion {
  expressionId: string;
  /** The prompt face, denormalized so the question renders before hydration. */
  prompt: string;
  userCorrect?: boolean;
}

export interface ExpressionRecallSession {
  sessionId: string;
  /** ISO code — expressions are stored under ISO codes, unlike words/grammar. */
  language: string;
  startedAt: string;
  completedAt?: string;
  status: "in-progress" | "completed";
  /** Number of answered attempts already consumed by an End Session review. */
  reviewedQuestionCount?: number;
  reviewState?: QuizReviewState;
  score: QuizScore;
  questions: ExpressionRecallQuestion[];
  direction: ExpressionQuizDirection;
  purposeFilter?: ("speaking" | "writing")[];
  groupFilter?: string[];
  groupWeights?: Record<string, number>;
  /** groupId -> expressionIds, so resume can re-weight the unanswered tail. */
  groupMembership?: Record<string, string[]>;
}

// ========== Import (analyze an external article into words + grammar) ==========

export interface ImportTextRange {
  start: number;
  end: number;
}

/** A verified occurrence in the original sentence; independent of registration rows. */
export interface ImportOccurrence {
  id: string;
  range: ImportTextRange;
  surface: string;
  lemma: string;
  transliteration?: string;
  contextualMeaning: string;
  explanationLanguage: string;
  partOfSpeech: string;
  role: string;
  reasoning: string;
  contrast: string;
  senseKey: string;
  constructionIds: string[];
}

export interface ImportConstruction {
  id: string;
  statement: string;
  ranges: ImportTextRange[];
  meaning: string;
  roleInSentence: string;
  elements: { occurrenceIds: string[]; role: string; explanation: string; fixed: boolean }[];
}

export interface ImportMeaningUnits {
  version: 1;
  units: { text: string; range: ImportTextRange; meaning: string; role: string }[];
  flow: string;
}

export interface ImportSourceOrigin {
  version: 1;
  method: 'screenshot-shortcut' | 'shared-image' | 'image-picker' | 'shared-text' | 'paste' | 'safari-selection';
  sourceLabel?: string;
  sourceUrl?: string;
  capturedAt?: string;
  sourceKind: 'post' | 'comment' | 'article' | 'unknown';
  textConfirmed: boolean;
  analysisMode?: 'automatic-ocr';
}

export interface ImportReadingAnalysis {
  version: 1;
  sourceText: string;
  explanationLanguage: string;
  overview: string;
  candidatesManaged?: boolean;
  comprehension?: { meaningUnits?: ImportMeaningUnits; meaning: string; skeleton: string; connection: string; nuances: { text: string; evidence: string; certainty: "explicit" | "inferred" | "uncertain" }[] };
  ambiguityNotes: string[];
  occurrences: ImportOccurrence[];
  constructions: ImportConstruction[];
}

export interface ImportSourceContext {
  sentence: string;
  surface: string;
  contextualMeaning: string;
  explanationLanguage: string;
}

export type ChineseGlossLanguage = "ko" | "ja" | "en";
export type ChineseGlosses = Partial<Record<ChineseGlossLanguage, string>>;

export interface ChineseArticleWord {
  id: string;
  surface: string;
  lemma: string;
  range: ImportTextRange;
  pinyin?: string;
  lemmaPinyin?: string;
  definitions: ChineseGlosses;
}

export interface ChineseArticleSentence {
  sourceStart: number;
  pinyin?: string;
  translations: ChineseGlosses;
  words: ChineseArticleWord[];
}

export interface ImportSentence {
  chinese?: ChineseArticleSentence;
  readingAnalysis?: ImportReadingAnalysis;
  /** Position across the whole article (0-based); assigned server-side. */
  index: number;
  text: string;
  translation?: string;
}

export interface ImportParagraph {
  sentences: ImportSentence[];
}

export interface ImportExtractedWord {
  occurrenceId?: string;
  surface?: string;
  sourceTerm?: string;
  range?: ImportTextRange;
  explanationLanguage?: string;
  term: string;
  transliteration?: string;
  /** Short gloss, for the review list only — the real definitions come from smart-add. */
  meaning?: string;
  /**
   * The sentence the word occurs in; it becomes the word's example sentence.
   *
   * Assigned SERVER-side from the word's position in the nested response, then
   * verified against the sentence text (`import-analysis.ts:repairWordAttribution`).
   */
  sentenceIndex: number;
}

export interface ImportExtractedGrammar {
  constructionId?: string;
  explanationLanguage?: string;
  fixedElements?: { range: ImportTextRange; surface: string; transliteration?: string; meaning: string }[];
  /** Pattern notation, e.g. "～的话：〜なら". */
  statement: string;
  description: string;
  /**
   * The verbatim span of the sentence that instantiates the pattern. A `statement`
   * is notation (「随着～，越来越～」) and can never be matched positionally, so this is
   * the only field that can prove the row belongs to the sentence it is filed under.
   */
  excerpt?: string;
  sentenceIndex: number;
}

export interface ImportAnalysisResult {
  chineseArticleVersion?: 1;
  paragraphs: ImportParagraph[];
  words: ImportExtractedWord[];
  grammar: ImportExtractedGrammar[];
}

// ---------- Import sessions (a paused, resumable review of one article) ----------

/**
 * `queued` means "handed to the client-side add queue" — it is NOT proof of a
 * successful write, which is why it renders as unverified rather than a ✓.
 * `duplicate` is a 409: the item IS in the DB, but the queue's group work never
 * ran, so no group membership may be claimed. `skipped` covers both a user
 * deletion and a row consumed by a merge/split (see `supersededByIds`).
 */
export type ImportItemStatus =
  | "pending"
  | "queued"
  | "registered"
  | "duplicate"
  | "failed"
  | "skipped";

/** One destination's registration state. Terminal values mirror `ImportItemStatus`;
 *  `pending`/`skipped` are row-level facts and never appear here. */
export interface ImportRegistrationState {
  /** Exact destinations for retrying a partially completed registration. */
  groupIds?: string[];
  status: "queued" | "registered" | "duplicate" | "failed";
  error?: string;
  rescuedAsDraft?: boolean;
}

interface ImportItemBase {
  hiddenByRevision?: string;
  revisionId?: string;
  convertedFromGrammarId?: string;

  /** Stable across edits, merges and reloads; assigned client-side. */
  id: string;
  sentenceIndex: number;
  /** Fractional, so a split can insert its parts between neighbours without renumbering. */
  order: number;
  status: ImportItemStatus;
  /** Which destination the in-flight (or last) registration was aimed at. A row can
   *  be added to its Group A destination and its Group B destination independently,
   *  so `status` alone cannot say which of the two buttons is spinning or failed. */
  target?: "A" | "B";
  /**
   * Per-destination registration state — the real record; `status`/`target`/`error`
   * above are a DERIVED summary of it (`summarizeRegistrations`), kept because the
   * progress counter, `isLocked`, the load-time reconciliation and the backend's
   * `registeredCount` all read them.
   *
   * It exists because Group A and Group B are independent writes that must be able to
   * be in flight AT THE SAME TIME. A single status could only describe one of them, so
   * pressing A locked B out until A settled, and "A failed while B succeeded" had no
   * representation at all.
   */
  registrations?: Partial<Record<"A" | "B", ImportRegistrationState>>;
  /** `gap` rows are not proposals — they are the characters the analysis left
   *  uncovered, materialized so every character of every sentence has a row. They
   *  carry no reading or meaning, which is why they are flagged for review. */
  origin: "llm" | "merge" | "split" | "manual" | "gap";
  /** Preserve explicit edits when cleaning old automatic extraction rows. */
  edited?: boolean;
  /** Rows this one was derived from — drives the hint line and the undo. */
  sourceIds?: string[];
  /** Set on the rows a merge/split consumed. They stay in `items` as `skipped`
   *  tombstones so the operation can be undone and the session remains a complete
   *  record of what was proposed and what the user did with it. */
  supersededByIds?: string[];
  error?: string;
  /** The queue rescues a failed create into a draft — surfaced so a failed row can
   *  say the input was not lost. */
  rescuedAsDraft?: boolean;
}

export interface ImportWordItem extends ImportItemBase {
  /** Retained history; this occurrence is represented by a fixed grammar element. */
  suppressedByGrammar?: boolean;
  occurrenceId?: string;
  surface?: string;
  sourceTerm?: string;
  range?: ImportTextRange;
  explanationLanguage?: string;
  kind: "word";
  term: string;
  transliteration?: string;
  meaning?: string;
  /** Already in the DB — such a word is never re-created, only given group membership.
   *  Set from the analysis-time lookup, from a registration, or propagated from a
   *  sibling row that registered the same term. */
  existingWordId?: string;
}

export interface ImportGrammarItem extends ImportItemBase {
  constructionId?: string;
  explanationLanguage?: string;
  fixedElements?: { range: ImportTextRange; surface: string; transliteration?: string; meaning: string }[];
  kind: "grammar";
  statement: string;
  description: string;
  /** The span of the sentence that instantiates the pattern, carried over from the
   *  analysis. Absent on rows the user wrote and on sessions predating the field. */
  excerpt?: string;
  /** The grammar item this row registered (or that a sibling row with the identical
   *  statement registered). Grammar has no analysis-time existence check, so unlike
   *  `existingWordId` this is only ever learned from a registration in this session. */
  existingGrammarId?: string;
}

export type ImportItem = ImportWordItem | ImportGrammarItem;

/**
 * One article being worked through. `items` is the single working copy — the raw
 * `ImportAnalysisResult` words/grammar arrays are flattened into it at creation and
 * are NOT stored separately, so there is no drift between what the LLM extracted and
 * what the user edited. `paragraphs` keeps the article structure for the review UI.
 */
export type ImportAnalysisState = "queued" | "running" | "paused" | "completed" | "failed" | "cancelled";
export interface ImportAnalysisProgress {
  stage: "waiting" | "generating" | "validating" | "saving";
  attempt: number;
  startedAt: string;
  updatedAt: string;
  receivedCharacters: number;
  firstReceivedAt?: string;
  lastReceivedAt?: string;
}
export interface ImportAnalysisJobSummary {
  id: string; generation: number; state: ImportAnalysisState; revision: number;
  nextBatch: number; totalBatches: number; completedSentences: number;
  pauseRequested: boolean; updatedAt: string;
  progress?: ImportAnalysisProgress;
  completedCharacters?: number;
  totalCharacters?: number;
  attempt?: number;
  retryAt?: string;
  error?: { code: string; retryable: boolean };
}

export interface ImportSession {
  chineseArticle?: { version: 1; source: "app" | "chat" };
  sourceOrigin?: ImportSourceOrigin;
  contentRevision?: number;
  activeRevisionId?: string;
  latestRevisionId?: string;

  analysisJobRef?: { version: 2; jobId: string; generation: number };
  analysisRevision?: number;
  analysisState?: ImportAnalysisState;
  /** Server-owned checkpoints for bounded initial analysis; absent on legacy articles. */
  analysisProgress?: { version: 1; chunks: string[]; nextChunk: number };
  id: string;
  /** Backend full-name language, e.g. "chinese". */
  language: string;
  /** Leading slice of `text`, for the resume list. */
  title: string;
  text: string;
  paragraphs: ImportParagraph[];
  items: ImportItem[];
  /** Group A destinations (per-domain, as Group A groups are domain-specific). */
  wordGroupId?: string;
  grammarGroupId?: string;
  /** Group B is cross-domain and joined by NAME across both group collections. */
  groupBNames: string[];
  focusedSentenceIndex: number;
  status: "in-progress" | "done";
  createdAt: string;
  updatedAt: string;
}

/** Row shape for the resume list — omits `text`/`paragraphs`/`items` so listing
 *  many sessions stays cheap. */
/** The article quizzes' pool: every entity the saved import sessions of one language
 *  point at, deduped across articles. Which of these belong to Group A vs Group B is
 *  resolved against the group documents, not stored on the sessions. */
export interface ImportQuizPool {
  wordIds: string[];
  grammarIds: string[];
}

export interface ImportSessionSummary {
  sourceOrigin?: ImportSourceOrigin;
  analysisState?: ImportAnalysisState;
  id: string;
  language: string;
  title: string;
  totalCount: number;
  registeredCount: number;
  status: "in-progress" | "done";
  createdAt: string;
  updatedAt: string;
}

export interface ImportRevisionTarget { sentenceIndex: number; sourceText: string; sourceTextHash: string }
export interface ImportConversionInput {
  itemId: string; start: number; end: number; term: string; meaning: string;
  transliteration: string; explanationLanguage: string; mode: "replace" | "add";
}
export interface ImportRevisionRequest {
  kind: "regenerate" | "word-assist" | "fill-missing-vocabulary" | "complete-missing-fields" | "chinese-word-edit";
  sentenceIndices: number[];
  update: "explanation" | "grammar" | "both";
  instruction: string;
  explanationLanguage: string;
  expectedRevision: number;
  idempotencyKey: string;
  conversion?: ImportConversionInput;
}
export interface ImportRevisionChange {
  id: string; sentenceIndex: number; action: "add" | "replace" | "remove";
  previousId?: string; before?: ImportGrammarItem; after?: ImportGrammarItem;
}
export interface ImportRevision {
  id: string; sessionId: string; kind: ImportRevisionRequest["kind"] | "conversion" | "restore";
  repairCounts?: { added: number; remaining: number; completed: number };
  state: "queued" | "running" | "proposed" | "applied" | "rejected" | "failed" | "undone";
  request: ImportRevisionRequest;
  targets: ImportRevisionTarget[];
  context: { sentenceIndex: number; text: string }[];
  changes: ImportRevisionChange[];
  sentences: ImportSentence[];
  assistedWord?: { term: string; meaning: string; transliteration: string };
  before?: { items: ImportItem[]; sentences: ImportSentence[] };
  after?: { items: ImportItem[]; sentences: ImportSentence[] };
  appliedRevision?: number;
  appliedIds?: string[];
  createdAt: string; updatedAt: string; error?: string;
}
