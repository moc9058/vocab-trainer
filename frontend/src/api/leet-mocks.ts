import { deleteRequest, fetchJson, postJson, putJson } from "./client";
import type { Explanation, GenerationCost, PracticeCopy } from "./leet";

export type MockStatus = "planning" | "generating" | "checking" | "ready" | "failed" | "withheld" | "cancelled";
export type MockJob = { id: string; status: MockStatus; reason: string | null; createdAt: number; count: number;
  completed: number; minutes: number; language: "ko"; cost: GenerationCost; attempt: "open" | "locked" | null };
export type MockAttempt = MockJob & { serverNow: number; slots: string[]; answers: Record<string, number>;
  flags: Record<string, boolean>; revision: number; startedAt: number | null; deadline: number | null;
  lockedAt: number | null; counts: { correct: number; incorrect: number; omitted: number } | null };
export type MockItem = { copy: PracticeCopy; explanation?: Explanation };
export type MockWrite = { slot: string; revision: number; operationId: string } & ({ index: number | null } | { flagged: boolean });
type MockAssignment = { language: "ko"; nonce: string };
const root = "/api/leet/mocks";
const form = (id: string) => `${root}/${encodeURIComponent(id)}`;
export const mockAvailability = () => fetchJson<{ enabled: boolean; saved: boolean }>(root + "/availability");
export const mockList = (cursor?: string) => fetchJson<{ results: MockJob[]; cursor: string | null }>(
  root + "/" + (cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""));
export const mockResolve = (assignment: MockAssignment) => postJson<{ version: string; count: number; minutes: number; maximumUsd: number }>(
  root + "/resolve", assignment);
export const mockCreate = (assignment: MockAssignment, version: string, operationId: string) =>
  postJson<MockJob>(root + "/jobs", { assignment, version, operationId });
export const mockGet = (id: string) => fetchJson<MockAttempt>(form(id));
export const mockReadItem = (id: string, slot: string) => fetchJson<MockItem>(form(id) + "/items/" + encodeURIComponent(slot));
export const mockCancel = (id: string, operationId: string) => postJson<MockJob>(`${root}/jobs/${encodeURIComponent(id)}/cancel`, { operationId });
export const mockStart = (id: string, operationId: string) => postJson<MockAttempt>(form(id) + "/start", { operationId });
export const mockSubmit = (id: string, revision: number, operationId: string) =>
  postJson<MockAttempt>(form(id) + "/submit", { revision, operationId });
export const mockDelete = (id: string, operationId: string) => deleteRequest(form(id) + `?operationId=${encodeURIComponent(operationId)}`);
export const mockWrite = (id: string, write: MockWrite) => {
  const { slot, ...body } = write;
  return putJson<{ revision: number }>(form(id) + ("index" in write ? "/answers/" : "/flags/") + encodeURIComponent(slot), body);
};
