import { fetchJson, postJson, putJson } from "./client";

export type Category = "RC" | "LR";
export type Format = "LSAT" | "LEET";
export type PracticeLanguage = "en" | "ko";
export interface Assignment {
  category?: Category;
  language?: PracticeLanguage;
  format?: Format;
  profile?: string;
  set?: number;
  skill?: string;
  topic?: string;
  difficulty?: "easy" | "medium" | "hard" | "mixed";
  output?: "student_only" | "student_and_key";
}
export interface Options {
  enabled: boolean;
  available: boolean;
  formats: Format[];
  profiles: { id: string; category: Category; format: Format; sets: number[] }[];
  skills: Record<Category, Record<string, Record<PracticeLanguage, string>>>;
}
export interface Preview {
  version: string;
  category: Category;
  language: PracticeLanguage;
  format: Format;
  adapted: boolean;
  profile: string | null;
  substituted: boolean;
  set: number | null;
  size: number;
  mode: "one_set" | "one_item";
  topic: string;
  paired: boolean;
}
export type JobStatus = "queued" | "writing" | "checking" | "ready" | "withheld" | "failed" | "cancelled";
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
  reason: string | null;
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
export interface Attempt {
  answers: Record<string, number>;
  revision: number;
  submitted: boolean;
  counts: { correct: number; incorrect: number; omitted: number } | null;
  reviewAvailable: boolean;
}
export interface Session extends Attempt {
  id: string;
  cost: GenerationCost;
  copy: { language: PracticeLanguage; category: Category; format: Format; adapted: boolean;
    directions: string; passages: { label: string; blocks: Block[] }[]; items: Item[] };
}
export interface Review {
  items: { itemId: string; index: number; reason: string; evidence: { ref: string; quote: string }[];
    choices: { index: number; reason: string; refs: string[] }[];
    judgments: { label: string; matches: boolean; reason: string; refs: string[] }[] }[];
}
export type LeetWrite =
  | { kind: "answer"; itemId: string; index: number | null; revision: number; operationId: string }
  | { kind: "submit"; revision: number; operationId: string };

const root = "/api/leet";
const jobPath = (id: string) => `${root}/jobs/${encodeURIComponent(id)}`;
const sessionPath = (id: string) => `${root}/sessions/${encodeURIComponent(id)}`;
export const getLeetOptions = (signal?: AbortSignal) => fetchJson<Options>(`${root}/options`, signal);
export const resolveLeet = (assignment: Assignment, signal?: AbortSignal) => postJson<Preview>(`${root}/resolve`, assignment, signal);
export const generateLeet = (assignment: Assignment, version: string, operationId: string) =>
  postJson<Job>(`${root}/jobs`, { assignment, version, operationId });
export const getLeetJob = (id: string, signal?: AbortSignal) => fetchJson<Job>(jobPath(id), signal);
export const cancelLeetJob = (id: string) => postJson<Job>(`${jobPath(id)}/cancel`, {});
export const getLeetHistory = (cursor?: string) =>
  fetchJson<{ results: Job[]; cursor: string | null; latest: QuestionLink | null }>(`${root}/sessions${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
export const getLeetLibrary = (cursor?: string, signal?: AbortSignal) =>
  fetchJson<{ results: SavedUnit[]; cursor: string | null }>(`${root}/library${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, signal);
export const questionPath = (session: string, item: string) => `/leet/sessions/${encodeURIComponent(session)}/questions/${encodeURIComponent(item)}`;
export const getLeetSession = (id: string, signal?: AbortSignal) => fetchJson<Session>(sessionPath(id), signal);
export const getLeetReview = (id: string, signal?: AbortSignal) => fetchJson<Review>(`${sessionPath(id)}/review`, signal);
export function writeLeet(id: string, write: LeetWrite) {
  const { operationId, revision } = write;
  return write.kind === "answer" ?
    putJson<{ revision: number; submitted?: never }>(`${sessionPath(id)}/answers/${encodeURIComponent(write.itemId)}`, { operationId, revision, index: write.index }) :
    postJson<Attempt>(`${sessionPath(id)}/submit`, { operationId, revision });
}
