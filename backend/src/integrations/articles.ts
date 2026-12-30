import { createHmac, timingSafeEqual } from "node:crypto";
import { chineseLibraryEntry, chineseSenseVersion, lookupChineseArticleVocabulary, type ChineseLibraryEntry, type ChineseLibrarySense } from "../chinese-article-vocabulary.js";
import { wordIndexDocId } from "../word-index-id.js";
import { FieldValue, type Firestore, type Transaction } from "@google-cloud/firestore";
import { appendChineseSentences, assertChineseArticleSize, ChineseArticleError, chineseGaps, chineseSession, chineseWordInput, type ChineseSentencePart } from "../chinese-article.js";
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

const referenceMessage = (connectionId: string, lemma: string, entry: ChineseLibraryEntry, sense: ChineseLibrarySense, expiry: number) =>
  JSON.stringify(["article-sense-v1", connectionId, lemma, chineseSenseVersion(entry), sense.index, sense.reading, expiry]);
const referenceMac = (key: string, message: string) => createHmac("sha256", key).update(message).digest("base64url");
const sameMac = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function articleVocabularyCandidates(lemmas: string[], connectionId: string, key: string) {
  if (!key) throw new ChineseArticleError("Vocabulary lookup is temporarily unavailable.", "TEMPORARILY_UNAVAILABLE");
  const distinct = [...new Set(lemmas)];
  const entries = await lookupChineseArticleVocabulary(distinct);
  const expiry = Date.now() + 30 * 60_000;
  return { items: distinct.map(lemma => {
    const entry = entries.get(lemma);
    return { lemma, candidates: entry?.senses.map(sense => ({
      ...(sense.reading ? { reading: sense.reading } : {}), definitions: sense.definitions,
      senseRef: `${expiry}.${referenceMac(key, referenceMessage(connectionId, lemma, entry, sense, expiry))}`,
    })) ?? [] };
  }) };
}

export function articleUsesReferences(parts: unknown) {
  return Array.isArray(parts) && (parts as ChineseSentencePart[]).some(part => part.words.some(word => "senseRef" in word));
}

async function resolveArticleParts(db: Firestore, tx: Transaction, input: ToolInput<"create_external_article">, connectionId: string, key: string) {
  const lemmas = [...new Set(input.sentences.flatMap(part => part.words.flatMap(word => "senseRef" in word ? [word.lemma] : [])))];
  const entries = new Map<string, ChineseLibraryEntry>();
  for (let start = 0; start < lemmas.length; start += 100) {
    const indexes = await tx.getAll(...lemmas.slice(start, start + 100).map(lemma => db.collection("word_index").doc(wordIndexDocId("chinese", lemma))));
    const ids = [...new Set(indexes.flatMap(doc => typeof doc.data()?.id === "string" ? [doc.data()!.id as string] : []))];
    if (!ids.length) continue;
    const docs = new Map((await tx.getAll(...ids.map(id => db.collection("words").doc(id)))).map(doc => [doc.id, doc]));
    for (const index of indexes) {
      const match = index.data();
      const doc = docs.get(match?.id);
      const entry = doc && chineseLibraryEntry(doc);
      if (entry && doc.data()?.term === match?.term) entries.set(match!.term, entry);
    }
  }
  return input.sentences.map(part => ({ ...part, words: part.words.map(word => {
    if (!("senseRef" in word)) return word;
    const { senseRef, definitions, ...fields } = word;
    const [expiryText, mac] = senseRef.split(".");
    const expiry = Number(expiryText);
    const entry = entries.get(word.lemma);
    const candidate = key && entry && /^\d{13}\.[\w-]{43}$/u.test(senseRef) && expiry > Date.now() && expiry <= Date.now() + 30 * 60_000
      ? entry.senses.find(sense => sameMac(mac, referenceMac(key, referenceMessage(connectionId, word.lemma, entry, sense, expiry))))
      : undefined;
    const reading = fields.lemmaPinyin ?? (fields.lemma === fields.surface ? fields.pinyin : undefined);
    if (!candidate || (candidate.reading && reading && candidate.reading.normalize("NFC") !== reading.normalize("NFC"))) {
      throw new ChineseArticleError(`Part ${input.partIndex}, ${word.lemma}: look up this sense again or supply complete inline definitions. Resubmit this part with a fresh operation ID.`, "ARTICLE_SENSE_STALE");
    }
    const parsed = chineseWordInput.safeParse({ ...fields,
      ...(candidate.reading && fields.lemma !== fields.surface ? { lemmaPinyin: candidate.reading } : {}),
      definitions: { ...definitions, ...candidate.definitions },
    });
    if (!parsed.success) throw new ChineseArticleError(`Part ${input.partIndex}, ${word.lemma}: provide the missing glosses and a valid reading.`);
    return parsed.data;
  }) }));
}

export async function commitExternalArticle(db: Firestore, tx: Transaction, operation: IntegrationOperation, referenceKey: string) {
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
  const parts = await resolveArticleParts(db, tx, input, operation.connectionId, referenceKey);
  const { sentences, open } = appendChineseSentences(upload.text, upload.sentences, parts, upload.open, input.final, input.partIndex);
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
