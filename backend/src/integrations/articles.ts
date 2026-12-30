import { FieldValue, type Firestore, type Transaction } from "@google-cloud/firestore";
import { appendChineseSentences, assertChineseArticleSize, ChineseArticleError, chineseGaps, chineseSession } from "../chinese-article.js";
import type { ImportSentence } from "../types.js";
import type { ToolInput } from "./contracts.js";
import type { IntegrationPrincipal } from "./mcp.js";
import type { IntegrationOperation } from "./operations.js";

interface ArticleUpload {
  principalId: string;
  connectionId: string;
  text: string;
  title: string;
  sentences: ImportSentence[];
  open: boolean;
  nextPartIndex: number;
  expiresAt: number;
  closed?: boolean;
}

export async function assertArticleConnection(db: Firestore, tx: Transaction, principal: IntegrationPrincipal,
  allowed: (email: string) => boolean) {
  const conn = (await tx.get(db.collection("integration_connections").doc(principal.connectionId))).data();
  if (!principal.scopes.includes("articles.write") || !conn?.enabled || conn.expiresAt <= Date.now() ||
      conn.principalId !== principal.id || !allowed(conn.email) || !conn.scopes.includes("articles.write")) {
    throw new ChineseArticleError("Reconnect with article permissions.", "FORBIDDEN");
  }
}

export async function commitExternalArticle(db: Firestore, tx: Transaction, operation: IntegrationOperation) {
  const input = operation.input as ToolInput<"create_external_article">;
  const uploadId = input.uploadId ?? operation.allocatedItemId;
  const ref = db.collection("integration_article_uploads").doc(uploadId);
  const existing = (await tx.get(ref)).data() as ArticleUpload | undefined;
  const now = Date.now();
  let upload: ArticleUpload;
  if (input.uploadId) {
    if (!existing || existing.principalId !== operation.principalId || existing.connectionId !== operation.connectionId) {
      throw new ChineseArticleError("Upload is unavailable for this connection. Start again at part zero.", "UPLOAD_NOT_FOUND");
    }
    if (existing.closed || existing.expiresAt <= now || input.partIndex !== existing.nextPartIndex) {
      throw new ChineseArticleError(`Part ${input.partIndex}: upload is closed, expired or expects part ${existing.nextPartIndex}.`, "UPLOAD_CONFLICT");
    }
    upload = existing;
  } else {
    if (existing) throw new ChineseArticleError("The upload already exists.", "UPLOAD_CONFLICT");
    upload = { principalId: operation.principalId, connectionId: operation.connectionId,
      text: input.text!, title: input.title ?? Array.from(input.text!.trim()).slice(0, 40).join(""),
      sentences: [], open: false, nextPartIndex: 0, expiresAt: now + 86400000 };
  }
  const { sentences, open } = appendChineseSentences(upload.text, upload.sentences, input.sentences, upload.open, input.final, input.partIndex);
  const nextPartIndex = input.partIndex + 1;
  if (!input.final) {
    const staged = { ...upload, sentences, open, nextPartIndex };
    assertChineseArticleSize(staged, 850_000);
    tx.set(ref, staged);
    return { uploadId, nextPartIndex, libraryWrites: 0 };
  }
  const session = chineseSession(uploadId, upload.title, upload.text, sentences);
  tx.create(db.collection("import_sessions").doc(session.id), session);
  tx.set(ref, { principalId: operation.principalId, connectionId: operation.connectionId,
    closed: true, nextPartIndex, expiresAt: Number.MAX_SAFE_INTEGER });
  return { sessionId: session.id, title: session.title, sentenceCount: sentences.length,
    wordOccurrenceCount: session.items.length, gapCount: sentences.reduce((count, sentence) =>
      count + chineseGaps(sentence.text, sentence.chinese!.words.map(word => word.range)).length, 0), libraryWrites: 0 };
}

export async function redactExpiredArticleUploads(db: Firestore) {
  const uploads = await db.collection("integration_article_uploads").where("expiresAt", "<=", Date.now()).limit(25).get();
  for (const doc of uploads.docs) await db.runTransaction(async tx => {
    const upload = (await tx.get(doc.ref)).data() as ArticleUpload | undefined;
    if (!upload || upload.closed || upload.expiresAt > Date.now()) return;
    tx.update(doc.ref, { text: FieldValue.delete(), title: FieldValue.delete(), sentences: FieldValue.delete(),
      closed: true, expiresAt: Number.MAX_SAFE_INTEGER });
  });
}
