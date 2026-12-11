import { useSyncExternalStore } from "react";
import { createEnglishWord, type EnglishCreate } from "../api/english-vocabulary";

type Pending = { id: string; entry: EnglishCreate; status: "queued" | "saving" };
export type FailedEnglishCreate = { id: string; entry: EnglishCreate; status: "failed"; error: unknown };
type Saved = { id: string; word: string; status: "saved"; wordId: string };
type Job = Pending | FailedEnglishCreate | Saved;

const concurrency = 4;
const listeners = new Set<() => void>();
// Keep accepted submissions and their results across route changes.
let snapshot = { jobs: [] as Job[], revision: 0 };

function warnBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

function publish(jobs: Job[], revision = snapshot.revision) {
  snapshot = { jobs, revision };
  if (jobs.some(job => job.status !== "saved")) {
    window.addEventListener("beforeunload", warnBeforeUnload);
  } else {
    window.removeEventListener("beforeunload", warnBeforeUnload);
  }
  for (const listener of listeners) listener();
}

function replace(job: Job, revision = snapshot.revision) {
  publish(snapshot.jobs.map(current => current.id === job.id ? job : current), revision);
}

function drain() {
  const slots = concurrency - snapshot.jobs.filter(job => job.status === "saving").length;
  const queued = snapshot.jobs.filter((job): job is Pending => job.status === "queued");
  for (const job of queued.slice(0, slots)) {
    replace({ ...job, status: "saving" });
    void run(job);
  }
}

async function run(job: Pending) {
  try {
    const result = await createEnglishWord(job.entry, job.id);
    const saved: Saved = { id: job.id, word: result.entry.word, status: "saved", wordId: result.id };
    const jobs = snapshot.jobs.filter(current => current.id !== job.id);
    const recent = jobs.filter(current => current.status === "saved").slice(-4);
    publish([...jobs.filter(current => current.status !== "saved"), ...recent, saved], snapshot.revision + 1);
  } catch (error) {
    replace({ ...job, status: "failed", error });
  } finally {
    drain();
  }
}

export function enqueueEnglishCreate(entry: EnglishCreate, correction?: FailedEnglishCreate) {
  const unchanged = correction && JSON.stringify(entry) === JSON.stringify(correction.entry);
  if (unchanged && snapshot.jobs.some(job => job.id === correction.id && job.status !== "failed")) return;
  const jobs = snapshot.jobs.filter(job => job.id !== correction?.id || job.status !== "failed");
  publish([...jobs, { id: unchanged ? correction.id : crypto.randomUUID(), entry, status: "queued" }]);
  drain();
}

export function retryEnglishCreate(id: string) {
  const job = snapshot.jobs.find(current => current.id === id && current.status === "failed");
  if (job?.status === "failed") enqueueEnglishCreate(job.entry, job);
}

export function dismissEnglishCreate(id: string) {
  publish(snapshot.jobs.filter(job => job.id !== id || job.status === "queued" || job.status === "saving"));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useEnglishCreateQueue() {
  return useSyncExternalStore(subscribe, () => snapshot);
}
