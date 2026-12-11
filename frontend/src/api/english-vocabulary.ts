import { ApiError, fetchJson, notifyIfUnauthorized, postJson } from "./client";
import { apiFetch } from "./transport";

export const maxEnglishSenses = 10;
export const maxEnglishExamples = 10;
export type EnglishDefinition = string | Partial<Record<"en" | "ko" | "ja" | "zh", string>>;
export interface EnglishSense {
  definition: EnglishDefinition;
  exampleSentences: string[];
}
export interface EnglishContent {
  senses: EnglishSense[];
  unassignedExampleSentences: string[];
}
export interface EnglishEntry extends EnglishContent {
  word: string;
  groups: string[];
}
export type EnglishCreate = Pick<EnglishEntry, "word" | "groups"> &
  ({ senses: EnglishSense[] } | { exampleSentences: string[] });
export interface EnglishRecord { id: string; version: string; entry: EnglishEntry }
export interface EnglishGroup { id: string; name: string; category?: "A" | "B" }
export interface EnglishPage { items: EnglishRecord[]; total: number; after: string | null }

const base = "/api/english/vocabulary";
export const englishAvailability = (signal?: AbortSignal) => fetchJson<{ ready: boolean }>(`${base}/availability`, signal);
export const englishWord = (id: string, signal?: AbortSignal) => fetchJson<EnglishRecord>(`${base}/${encodeURIComponent(id)}`, signal);
export function englishWords(query: string, after?: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ query });
  if (after) params.set("after", after);
  return fetchJson<EnglishPage>(`${base}?${params}`, signal);
}
export const englishGroups = (signal?: AbortSignal) => fetchJson<EnglishGroup[]>("/api/vocab/english/groups", signal);
export const createEnglishGroup = (name: string) => postJson<EnglishGroup>("/api/vocab/english/groups", { name, category: "A" });
export const createEnglishWord = (entry: EnglishCreate, operationId: string) =>
  postJson<EnglishRecord>(base, { entry, operationId });

async function mutate(id: string, method: "PATCH" | "DELETE", body: unknown) {
  const response = await apiFetch(`${base}/${encodeURIComponent(id)}`, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) {
    notifyIfUnauthorized(response);
    const details = await response.json().catch(() => undefined);
    throw new ApiError(response.status, "English vocabulary request failed", details);
  }
  return response;
}

export async function updateEnglishWord(id: string, expectedVersion: string, patch: Partial<EnglishEntry>, operationId: string) {
  return (await mutate(id, "PATCH", { expectedVersion, patch, operationId })).json() as Promise<EnglishRecord>;
}

export async function deleteEnglishWord(id: string, expectedVersion: string, operationId: string) {
  await mutate(id, "DELETE", { expectedVersion, operationId });
}
