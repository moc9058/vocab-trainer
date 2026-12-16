import { deleteRequest, fetchJson, postJson, putJson } from "./client";

export type Category = "RC" | "LR";
export type Format = "LSAT" | "LEET";
export type PracticeLanguage = "en" | "ko";
export interface Assignment {
  category?: Category;
  language?: PracticeLanguage;
  skill?: string;
  topic?: string;
  difficulty?: "easy" | "medium" | "hard";
}
export interface Options {
  enabled: boolean;
  available: boolean;
  skills: Record<Category, Record<string, Record<PracticeLanguage, string>>>;
}
export interface Preview {
  version: string;
  category: Category;
  language: PracticeLanguage;
  format: Format;
  adapted: boolean;
  size: number;
  mode: "one_set" | "one_item";
  topic: string;
  difficulty: NonNullable<Assignment["difficulty"]>;
}
export type JobStatus = "queued" | "writing" | "checking" | "ready" | "withheld" | "failed" | "cancelled";
export type JobReason = "answerDisputed" | "sourceValidation" | "sourceInsufficient" | "itemValidation" |
  "invalidModelOutput" | "workerUnavailable" | "budgetExhausted" | "versionUnavailable";
export interface GenerationCost { usd: number | null; complete: boolean }
export interface QuestionLink { sessionId: string; itemId: string }
export interface SavedUnit {
  id: string;
  createdAt: number;
  language: PracticeLanguage;
  format: Format;
  category: Category;
  cost: GenerationCost;
  questions: { id: string; number: number; stem: string }[];
}
export interface Job {
  id: string;
  status: JobStatus;
  reason: JobReason | null;
  sessionId: string | null;
  completed: number;
  count: number;
  cost: GenerationCost;
  createdAt: number;
  language: PracticeLanguage;
  format: Format;
  category: Category;
}
export type Block =
  | { kind: "text"; id: string; label: string; text: string }
  | { kind: "table"; id: string; label: string; columns: string[]; rows: { id: string; cells: { id: string; text: string }[] }[] }
  | { kind: "diagram"; id: string; label: string; equivalent: string; nodes: { id: string; text: string }[];
      edges: { id: string; from: string; to: string; text: string }[] };
type Item = { id: string; number: number; stem: string; display: Block[]; statements: { label: string; text: string }[];
  choices: { index: number; label: string; text: string }[] };
export interface PracticeCopy {
  language: PracticeLanguage;
  category: Category;
  format: Format;
  adapted: boolean;
  directions: string;
  passages: { label: string; blocks: Block[] }[];
  items: Item[];
}
export interface Session {
  id: string;
  cost: GenerationCost;
  answers: Record<string, number>;
  revision: number;
  submitted: boolean;
  copy: PracticeCopy;
}
export interface Explanation {
  itemId: string;
  index: number;
  reason: string;
  evidence: { ref: string; quote: string }[];
  choices: { index: number; reason: string; refs: string[] }[];
  judgments: { label: string; matches: boolean; reason: string; refs: string[] }[];
}
export interface LeetWrite {
  itemId: string;
  index: number | null;
  revision: number;
  operationId: string;
}

const root = "/api/leet";
const jobPath = (id: string) => `${root}/jobs/${encodeURIComponent(id)}`;
const sessionPath = (id: string) => `${root}/sessions/${encodeURIComponent(id)}`;
export const getLeetOptions = (signal?: AbortSignal) => fetchJson<Options>(`${root}/options`, signal);
export const resolveLeet = (assignment: Assignment, signal?: AbortSignal) => postJson<Preview>(`${root}/resolve`, assignment, signal);
export const generateLeet = (assignment: Assignment, version: string, operationId: string) =>
  postJson<Job>(`${root}/jobs`, { assignment, version, operationId });
export const getLeetJob = (id: string, signal?: AbortSignal) => fetchJson<Job>(jobPath(id), signal);
export const deleteLeetSession = (id: string) => deleteRequest(sessionPath(id));
export const getLeetDraft = (id: string, signal?: AbortSignal) =>
  fetchJson<{ copy: PracticeCopy | null }>(`${jobPath(id)}/draft`, signal);
export const cancelLeetJob = (id: string) => postJson<Job>(`${jobPath(id)}/cancel`, {});
export const getLeetHistory = (cursor?: string) =>
  fetchJson<{ results: Job[]; cursor: string | null; latest: QuestionLink | null }>(`${root}/sessions${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
export const getLeetLibrary = (cursor?: string, signal?: AbortSignal) =>
  fetchJson<{ results: SavedUnit[]; cursor: string | null }>(`${root}/library${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, signal);
export const questionPath = (session: string, item: string) => `/leet/sessions/${encodeURIComponent(session)}/questions/${encodeURIComponent(item)}`;
export const getLeetSession = (id: string, signal?: AbortSignal) => fetchJson<Session>(sessionPath(id), signal);
export const getLeetExplanation = (id: string, itemId: string) =>
  fetchJson<Explanation>(`${sessionPath(id)}/explanations/${encodeURIComponent(itemId)}`);
export function writeLeet(id: string, write: LeetWrite) {
  const { operationId, revision, itemId, index } = write;
  return putJson<{ revision: number }>(`${sessionPath(id)}/answers/${encodeURIComponent(itemId)}`, { operationId, revision, index });
}
