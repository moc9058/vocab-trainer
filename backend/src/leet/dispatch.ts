import { CloudTasksClient } from "@google-cloud/tasks";
import { OAuth2Client } from "google-auth-library";
import type { FastifyRequest } from "fastify";

export const emulator = () => !!process.env.FIRESTORE_EMULATOR_HOST;
export const visible = () => process.env.LEET_VISIBLE === "true";
export const paying = () => process.env.LEET_GENERATION_ENABLED === "true";
const workerConfig = () => ({
  project: process.env.LEET_TASK_PROJECT, region: process.env.LEET_TASK_REGION,
  queue: process.env.LEET_TASK_QUEUE, url: process.env.LEET_WORKER_URL, account: process.env.LEET_TASK_ACCOUNT,
});
export function priceLimits() {
  const input = Number(process.env.LEET_INPUT_USD_PER_MILLION);
  const output = Number(process.env.LEET_OUTPUT_USD_PER_MILLION);
  const job = Number(process.env.LEET_JOB_USD_LIMIT);
  return [input, output, job].every(n => Number.isFinite(n) && n > 0) && job <= 25 ? { input, output, job } : null;
}
export function workerConfigured() {
  return !emulator() && Object.values(workerConfig()).every(Boolean);
}
export function configured() {
  return workerConfigured() && paying() && !!priceLimits();
}
export type Task = { jobId: string; sequence: number; kind?: "mock" };
let tasks: CloudTasksClient | undefined;
const oidc = new OAuth2Client();
export async function verifyWorker(request: FastifyRequest) {
  const { url, account } = workerConfig();
  const token = request.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  if (emulator() || !url || !account || !token) return false;
  try {
    const payload = (await oidc.verifyIdToken({ audience: url, idToken: token })).getPayload();
    return !!payload && ["accounts.google.com", "https://accounts.google.com"].includes(payload.iss) &&
      payload.email === account && payload.email_verified === true;
  } catch { return false; }
}
export async function dispatch(job: { id: string; sequence: number; nextWakeAt: number; kind?: "mock" }) {
  if (!workerConfigured()) return;
  const { project, region, queue, url, account } = workerConfig();
  tasks ??= new CloudTasksClient();
  const parent = tasks.queuePath(project!, region!, queue!);
  const task: Task = { jobId: job.id, sequence: job.sequence, ...(job.kind ? { kind: job.kind } : {}) };
  try {
    await tasks.createTask({ parent, task: {
      name: `${parent}/tasks/leet-${job.id}-${job.sequence}`,
      scheduleTime: { seconds: Math.ceil(Math.max(Date.now(), job.nextWakeAt) / 1000) },
      dispatchDeadline: { seconds: 150 },
      httpRequest: { httpMethod: "POST", url: `${url}/internal/leet/run`,
        headers: { "Content-Type": "application/json" }, body: Buffer.from(JSON.stringify(task)).toString("base64"),
        oidcToken: { serviceAccountEmail: account!, audience: url! } },
    } }, { timeout: 3000, retry: null });
  } catch (err) {
    if ((err as { code?: number }).code !== 6) {
      // The durable intent remains due; Scheduler recovers lost dispatches.
      console.warn("LEET dispatch unavailable");
    }
  }
}
