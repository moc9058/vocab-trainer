import { leetRoutes, leetWorkerRoutes } from "./routes/leet.js";
import englishVocabularyRoutes from "./routes/english-vocabulary.js";
import { integrationRoutes, integrationPublicPath } from "./routes/integrations.js";
import extensionAuthRoutes from './routes/extension-auth.js';
import { extensionToken } from './extension-auth.js';
import { extensionAllows } from './extension-scope.js';
import Fastify from "fastify";
import mathRoutes from "./routes/math.js";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import sensible from "@fastify/sensible";
import { installLLMBudgets } from "./llm-budget.js";
import {
  loadAuthConfig,
  getAuthConfig,
  isEmailAllowed,
} from "./auth-config.js";
import authRoutes from "./routes/auth.js";
import { authenticatedUser, mobileAuthRoutes } from "./mobile-auth.js";
import languagesRoutes from "./routes/languages.js";
import vocabRoutes from "./routes/vocab.js";
import quizRoutes from "./routes/quiz.js";
import progressRoutes from "./routes/progress.js";
import grammarRoutes from "./routes/grammar.js";
import grammarQuizRoutes from "./routes/grammar-quiz.js";
import combinedQuizRoutes, {
  mixedQuizRoutes,
  importQuizARoutes,
  importQuizBRoutes,
} from "./routes/combined-quiz.js";
import grammarProgressRoutes from "./routes/grammar-progress.js";
import translationRoutes from "./routes/translation.js";
import speakingWritingRoutes from "./routes/speaking-writing.js";
import expressionRoutes from "./routes/expressions.js";
import expressionQuizRoutes from "./routes/expression-quiz.js";
import expressionRecallQuizRoutes from "./routes/expression-recall-quiz.js";
import metricsRoutes from "./routes/metrics.js";
import importRevisionRoutes from "./routes/import-revisions.js";
import importJobRoutes from "./routes/import-jobs.js";
import { importWorkerRoutes } from "./routes/import-worker.js";
import importRoutes from "./routes/import.js";
import llmConfigRoutes from "./routes/llm-config.js";

const fastify = Fastify({
  logger: { level: "info", redact: ["req.headers.authorization", "req.headers.cookie", "res.headers.set-cookie"],
    serializers: { req: (req) => ({ method: req.method, url: req.url?.split("?")[0], remoteAddress: req.ip }) } },
  // Cloud Run already records requests. Keep application/error logs on stdout.
  disableRequestLogging: true,
});

installLLMBudgets(fastify);

// Eager, before anything is served: the auth hook below has to know the posture
// up front, and a misconfiguration must stop the boot rather than quietly serving
// the API unauthenticated. See auth-config.ts for the three outcomes.
await loadAuthConfig();

// The browser only ever talks to the frontend origin (nginx reverse-proxies /api/),
// so this allowlist costs nothing and closes the "any website can call the API
// cross-origin" hole left by the previous bare `register(cors)`.
const DEFAULT_ALLOWED_ORIGINS = [
  "capacitor://localhost",
  "http://localhost:5173",
  "http://localhost:3000",
  "https://vocab-trainer-frontend-olncevthqa-an.a.run.app",
  "https://vocab-trainer-frontend-839843597381.asia-northeast1.run.app",
];
const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS?.split(",").map((o) => o.trim()).filter(Boolean) ??
    DEFAULT_ALLOWED_ORIGINS),
);

await fastify.register(cors, {
  // No Origin header means it is not a CORS request at all (same-origin, curl,
  // server-to-server) — those are gated by the auth hook, not by CORS.
  origin: (origin, cb) => cb(null, !origin || allowedOrigins.has(origin)),
  credentials: true,
  methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
});
// Registered before the auth hook so request.cookies is populated by the time it runs.
await fastify.register(cookie);
await fastify.register(sensible);

const PUBLIC_PATH_PREFIXES = ["/api/auth/"];

fastify.addHook("onRequest", async (request, reply) => {
  if (integrationPublicPath(request.method, request.url.split("?")[0])) return; // Dedicated scoped OAuth/OIDC hooks own these exact surfaces.
  if (request.method === "POST" && ["/internal/import-analysis/run", "/internal/import-analysis/reconcile", "/internal/leet/run", "/internal/leet/reconcile"].includes(request.url.split("?")[0])) return; // Dedicated OIDC hook, never an unauthenticated worker.
  const cfg = getAuthConfig();
  if (!cfg && request.headers.authorization?.startsWith("Bearer ext_")) return reply.code(503).send({ error: "Extension authentication unavailable" });
  if (!cfg) return;

  const path = request.url.split("?")[0];
  if (request.method === "GET" && path === "/health") return;
  // Even public auth routes must not let an extension credential escape its capabilities.
  if (extensionToken(request) && !extensionAllows(request.method, path)) return reply.code(403).send({ error: "Extension scope denied" });
  if (PUBLIC_PATH_PREFIXES.some((p) => path.startsWith(p))) return;

  const user = await authenticatedUser(request);
  // The allowlist is re-checked on every request, not just at sign-in, so removing
  // an address from config/auth revokes existing sessions immediately.
  if (!user || !isEmailAllowed(user.email)) {
    return reply.code(401).send({ error: "Unauthorized", message: "Sign in required." });
  }
});

fastify.addHook('preHandler', async (request, reply) => {
  if (extensionToken(request) && /^\/api\/(?:vocab|grammar)\/chinese\/groups\/[^/]+\/(?:words|grammar)$/.test(request.url.split('?')[0])
    && (request.body as { action?: string } | undefined)?.action !== 'add') return reply.code(403).send({ error: 'Extension can only add membership' });
});

await fastify.register(integrationRoutes);
await fastify.register(leetRoutes, { prefix: "/api/leet" });
await fastify.register(leetWorkerRoutes, { prefix: "/internal/leet" });
await fastify.register(mathRoutes, { prefix: "/api/math" });
await fastify.register(authRoutes, { prefix: "/api/auth" });
await fastify.register(extensionAuthRoutes, { prefix: "/api/auth/extension" });
await fastify.register(mobileAuthRoutes, { prefix: "/api/auth/mobile" });
await fastify.register(languagesRoutes, { prefix: "/api/languages" });
await fastify.register(vocabRoutes, { prefix: "/api/vocab" });
await fastify.register(englishVocabularyRoutes, { prefix: "/api/english/vocabulary" });
await fastify.register(quizRoutes, { prefix: "/api/quiz" });
await fastify.register(progressRoutes, { prefix: "/api/progress" });
await fastify.register(grammarRoutes, { prefix: "/api/grammar" });
await fastify.register(grammarQuizRoutes, { prefix: "/api/grammar-quiz" });
await fastify.register(combinedQuizRoutes, { prefix: "/api/combined-quiz" });
await fastify.register(mixedQuizRoutes, { prefix: "/api/mixed-quiz" });
await fastify.register(importQuizARoutes, { prefix: "/api/import-quiz-a" });
await fastify.register(importQuizBRoutes, { prefix: "/api/import-quiz-b" });
await fastify.register(grammarProgressRoutes, { prefix: "/api/grammar-progress" });
await fastify.register(translationRoutes, { prefix: "/api/translation" });
await fastify.register(speakingWritingRoutes, { prefix: "/api/speaking-writing" });
await fastify.register(expressionRoutes, { prefix: "/api/expressions" });
await fastify.register(expressionQuizRoutes, { prefix: "/api/expression-quiz" });
await fastify.register(expressionRecallQuizRoutes, { prefix: "/api/expression-recall-quiz" });
await fastify.register(metricsRoutes, { prefix: "/api/metrics" });
await fastify.register(importRoutes, { prefix: "/api/import" });
await fastify.register(importJobRoutes, { prefix: "/api/import" });
await fastify.register(importRevisionRoutes, { prefix: "/api/import" });
await fastify.register(importWorkerRoutes, { prefix: "/internal/import-analysis" });
await fastify.register(llmConfigRoutes, { prefix: "/api/llm-config" });

// Public liveness probe; no configuration or learning data is exposed.
fastify.get("/health", async () => ({ status: "ok" }));

const port = parseInt(process.env.PORT ?? "3000", 10);
const host = process.env.HOST ?? "0.0.0.0";

try {
  await fastify.listen({ port, host });
} catch (err) {
  fastify.log.error(err);
  process.exit(1);
}
