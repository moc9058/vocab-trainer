/**
 * Inventory, snapshot and reset the legacy English word/grammar library.
 * Separate from deploy. The snapshot is private and contains user content.
 */
import { createHash, randomUUID } from "node:crypto";
import { open, readFile, realpath } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { parseArgs, isDeepStrictEqual } from "node:util";
import {
  DocumentReference, FieldPath, Firestore, GeoPoint, Timestamp, type DocumentData, type Query,
  type QueryDocumentSnapshot,
} from "@google-cloud/firestore";

const production = { project: "vocab-trainer-490014", database: "vocab-database" };
const repository = resolve(import.meta.dirname, "../..");
const markerPath = "maintenance/english_vocabulary_reset";
const gatePath = "config/english_vocabulary";
const metaPath = "languages/english";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const time = (value: Timestamp) => `${value.seconds}:${value.nanoseconds}`;
const asIds = (value: unknown): string[] => Array.isArray(value) ? value.filter(id => typeof id === "string") : [];

type Encoded = null | boolean | string | number | Encoded[];
function encode(value: unknown): Encoded {
  if (value instanceof Timestamp) return ["timestamp", value.seconds, value.nanoseconds];
  if (value instanceof GeoPoint) return ["point", value.latitude, value.longitude];
  if (value instanceof DocumentReference) return ["reference", value.path];
  if (Buffer.isBuffer(value)) return ["bytes", value.toString("base64")];
  if (Array.isArray(value)) return ["array", ...value.map(encode)];
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return ["map", ...Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, encode(item)])];
  }
  if (typeof value === "number" && !Number.isFinite(value)) return ["number", String(value)];
  if (typeof value === "number" || typeof value === "string" || typeof value === "boolean" || value === null) return value;
  throw new Error("Unsupported Firestore value in snapshot");
}
function decode(value: Encoded, db: Firestore): any {
  if (!Array.isArray(value)) return value;
  const [type, ...items] = value;
  switch (type) {
    case "timestamp": return new Timestamp(Number(items[0]), Number(items[1]));
    case "point": return new GeoPoint(Number(items[0]), Number(items[1]));
    case "reference": return db.doc(String(items[0]));
    case "bytes": return Buffer.from(String(items[0]), "base64");
    case "number": return Number(items[0]);
    case "array": return items.map(item => decode(item, db));
    case "map": return Object.fromEntries(items.map(item => {
      const [key, child] = item as Encoded[];
      return [key, decode(child, db)];
    }));
    default: throw new Error("Invalid Firestore snapshot encoding");
  }
}
type Change = { path: string; updateTime: string; before: Encoded; after: Encoded };
type Manifest = {
  format: 1; id: string; project: string; database: string; target: string;
  words: number; grammar: number; wordCount: number | null;
  changes: Change[]; controls: { path: string; hash: string }[]; ambiguities: string[];
};

async function scan(query: Query): Promise<QueryDocumentSnapshot[]> {
  const rows: QueryDocumentSnapshot[] = [];
  let cursor: string | undefined;
  for (;;) {
    const ordered = query.orderBy(FieldPath.documentId()).limit(250);
    const page = await (cursor ? ordered.startAfter(cursor) : ordered).get();
    rows.push(...page.docs);
    if (page.size < 250) return rows;
    cursor = page.docs.at(-1)!.id;
  }
}

async function inventory(db: Firestore, target: string, project: string, database: string, id: string): Promise<Manifest> {
  const english = (collection: string) => scan(db.collection(collection).where("language", "==", "english"));
  const [words, grammar, meta, wordGroups, grammarGroups, wordIndex, wordProgress, grammarProgress, examples, exampleIndex,
    otherWords, otherGrammar, expressions] = await Promise.all([
    english("words"), english("grammar_items"), db.doc(metaPath).get(),
    scan(db.collection("word_groups")), scan(db.collection("grammar_groups")),
    scan(db.collection("word_index")), scan(db.collection("progress")), scan(db.collection("grammar_progress")),
    scan(db.collection("example_sentences")), scan(db.collection("example_sentence_index")),
    scan(db.collection("words")).then(rows => rows.filter(row => row.data().language !== "english")),
    scan(db.collection("grammar_items")).then(rows => rows.filter(row => row.data().language !== "english")),
    db.collection("expression_items").where("language", "==", "en").limit(10).get().then(result => result.docs),
  ]);
  const changes: Change[] = [];
  const controls: Manifest["controls"] = [];
  const ambiguities: string[] = [];
  const wordIds = new Set(words.map(doc => doc.id));
  const grammarIds = new Set(grammar.map(doc => doc.id));
  const add = (doc: FirebaseFirestore.DocumentSnapshot, after: DocumentData | null) => {
    const before = doc.data();
    if (!before || !doc.updateTime || isDeepStrictEqual(before, after)) return;
    changes.push({ path: doc.ref.path, updateTime: time(doc.updateTime), before: encode(before), after: encode(after) });
  };
  const protect = (doc: QueryDocumentSnapshot) => {
    controls.push({ path: doc.ref.path, hash: digest(JSON.stringify(encode(doc.data()))) });
  };

  [...words, ...grammar].forEach(doc => add(doc, null));
  for (const [docs, field, removed] of [
    [wordGroups, "wordIds", wordIds], [grammarGroups, "grammarIds", grammarIds],
  ] as const) {
    for (const doc of docs) {
      const data = doc.data();
      const current = asIds(data[field]);
      const filtered = current.filter(id => !removed.has(id));
      if (filtered.length !== current.length) add(doc, { ...data, [field]: filtered });
      else if (data.language === "english") protect(doc);
    }
  }
  for (const doc of wordIndex) {
    if (wordIds.has(doc.data().id)) add(doc, null);
    else if (doc.data().language === "english") ambiguities.push(doc.ref.path);
  }
  for (const [docs, field, ids] of [
    [wordProgress, "wordId", wordIds], [grammarProgress, "componentId", grammarIds],
  ] as const) {
    for (const doc of docs) {
      if (ids.has(doc.data()[field]) || (doc.id.startsWith("english_") && ids.has(doc.id.slice(8)))) add(doc, null);
    }
  }

  const owned = new Set([...words, ...grammar].flatMap(doc => asIds(doc.data().exampleIds)));
  const associated = new Set([...owned, ...words.flatMap(doc => asIds(doc.data().appearsInIds))]);
  const surviving = new Set([...otherWords, ...otherGrammar].flatMap(doc =>
    [...asIds(doc.data().exampleIds), ...asIds(doc.data().appearsInIds)]));
  const removedExamples = new Set<string>();
  for (const doc of examples) {
    const data = doc.data();
    const segments = Array.isArray(data.segments) ? data.segments : [];
    const grammarLinks = asIds(data.appearsInGrammarIds);
    const nextSegments = segments.map(segment => {
      if (!wordIds.has(segment?.id)) return segment;
      const { id: _removed, ...rest } = segment;
      return rest;
    });
    const nextGrammar = grammarLinks.filter(id => !grammarIds.has(id));
    const linked = !isDeepStrictEqual(segments, nextSegments) || nextGrammar.length !== grammarLinks.length;
    if (!associated.has(doc.id) && !linked) {
      if (data.language === "english") ambiguities.push(doc.ref.path);
      continue;
    }
    if (data.language === "english" && !surviving.has(doc.id) && !nextSegments.some(segment => segment?.id) && !nextGrammar.length) {
      removedExamples.add(doc.id);
      add(doc, null);
    } else {
      if (linked) add(doc, { ...data, ...(data.segments ? { segments: nextSegments } : {}),
        ...(data.appearsInGrammarIds ? { appearsInGrammarIds: nextGrammar } : {}) });
      else protect(doc);
    }
  }
  for (const doc of exampleIndex) {
    if (removedExamples.has(doc.data().exampleId)) add(doc, null);
  }
  if (meta.exists) add(meta, { ...meta.data(), wordCount: 0, topics: [], levels: [] });
  else ambiguities.push(metaPath);
  [...otherWords.slice(0, 10), ...otherGrammar.slice(0, 10), ...expressions].forEach(protect);
  return { format: 1, id, target, project, database, words: words.length, grammar: grammar.length,
    wordCount: meta.data()?.wordCount ?? null, changes, controls, ambiguities };
}

function totals(manifest: Manifest) {
  const changes: Record<string, number> = {};
  for (const change of manifest.changes) {
    const collection = change.path.split("/")[0];
    changes[collection] = (changes[collection] ?? 0) + 1;
  }
  return { words: manifest.words, grammar: manifest.grammar, wordCount: manifest.wordCount, changes,
    controls: manifest.controls.length, ambiguities: manifest.ambiguities };
}

async function privatePath(path: string) {
  const absolute = resolve(path);
  const parent = await realpath(dirname(absolute));
  const verified = resolve(parent, absolute.split(sep).at(-1)!);
  if (verified === repository || verified.startsWith(repository + sep)) throw new Error("Store the snapshot outside the repository");
  return verified;
}

async function writePrivate(path: string, text: string) {
  const file = await open(path, "wx", 0o600);
  try { await file.writeFile(text); await file.sync(); }
  finally { await file.close(); }
}

async function readPrivate(path: string) {
  const file = await open(path, "r");
  try {
    if ((await file.stat()).mode & 0o077) throw new Error("Snapshot and rehearsal files must be private (mode 0600)");
    return file.readFile({ encoding: "utf8" });
  } finally { await file.close(); }
}

async function apply(db: Firestore, manifest: Manifest, hash: string, batchLimit: number) {
  const marker = db.doc(markerPath);
  const gate = db.doc(gatePath);
  const info = (await marker.get()).data();
  if (info?.hash !== hash || info?.id !== manifest.id) throw new Error("This manifest is not the active frozen inventory");
  if (["verified", "reopened"].includes(info.phase)) return { phase: info.phase, checkpoint: info.checkpoint };
  for (let pass = 0; pass < batchLimit; pass++) {
    const outcome = await db.runTransaction(async tx => {
      const [markerDoc, gateDoc] = await tx.getAll(marker, gate);
      const state = markerDoc.data();
      if (state?.hash !== hash || gateDoc.data()?.ready !== false || state.phase !== "frozen") throw new Error("The English write fence is not active");
      const start: number = state.checkpoint;
      const batch = manifest.changes.slice(start, start + 100);
      if (!batch.length) return { checkpoint: start, conflicts: [], missing: [], done: true };
      const docs = await tx.getAll(...batch.map(change => db.doc(change.path)));
      const missing: string[] = [], conflicts: string[] = [];
      for (const [i, doc] of docs.entries()) {
        const change = batch[i];
        if (!doc.exists) missing.push(change.path);
        else if (!doc.updateTime || time(doc.updateTime) !== change.updateTime ||
          !isDeepStrictEqual(encode(doc.data()), change.before)) conflicts.push(change.path);
      }
      if (missing.length || conflicts.length) return { checkpoint: start, missing, conflicts, done: false };
      batch.forEach((change, i) => {
        if (change.after === null) tx.delete(docs[i].ref);
        else tx.set(docs[i].ref, decode(change.after, db));
      });
      tx.update(marker, { checkpoint: start + batch.length });
      return { checkpoint: start + batch.length, missing, conflicts, done: false };
    });
    console.log(JSON.stringify(outcome));
    if (outcome.missing.length || outcome.conflicts.length) throw new Error("Snapshot preconditions failed. English remains fenced.");
    if (outcome.done) return outcome;
  }
  return { phase: "frozen", message: "Resume with the same manifest and --apply." };
}

async function verify(db: Firestore, manifest: Manifest, hash: string) {
  const marker = db.doc(markerPath);
  const info = (await marker.get()).data();
  if (info?.hash !== hash || info.checkpoint !== manifest.changes.length || info.phase !== "frozen" ||
    (await db.doc(gatePath).get()).data()?.ready !== false) throw new Error("A fully applied, fenced manifest is required");
  const current = await inventory(db, manifest.target, manifest.project, manifest.database, manifest.id);
  if (current.words || current.grammar || current.wordCount !== 0) throw new Error("Primary counts or cached word count are not zero");
  const expected = [...manifest.changes.map(change => ({ path: change.path, after: change.after, hash: undefined })), ...manifest.controls];
  for (let offset = 0; offset < expected.length; offset += 150) {
    const selected = expected.slice(offset, offset + 150);
    const docs = await db.getAll(...selected.map(change => db.doc(change.path)));
    for (const [i, doc] of docs.entries()) {
      const baseline = selected[i];
      if ("after" in baseline && baseline.after === null ? doc.exists :
        !doc.exists || ("after" in baseline
          ? !isDeepStrictEqual(encode(doc.data()), baseline.after)
          : digest(JSON.stringify(encode(doc.data()))) !== baseline.hash)) throw new Error(`Verification conflict: ${doc.ref.path}`);
    }
  }
  await db.runTransaction(async tx => {
    const fresh = await tx.get(marker);
    if (fresh.data()?.hash !== hash || fresh.data()?.phase !== "frozen" ||
      fresh.data()?.checkpoint !== manifest.changes.length) throw new Error("Checkpoint changed during verification");
    tx.update(marker, { phase: "verified" });
  });
  return totals(current);
}

async function rollback(db: Firestore, manifest: Manifest, hash: string) {
  const marker = db.doc(markerPath);
  const gate = db.doc(gatePath);
  for (;;) {
    const outcome = await db.runTransaction(async tx => {
      const [markerDoc, gateDoc] = await tx.getAll(marker, gate);
      const state = markerDoc.data();
      if (state?.hash !== hash || gateDoc.data()?.ready !== false ||
        !["frozen", "verified", "rolling-back"].includes(state.phase)) throw new Error("Rollback requires a fenced reset");
      const end: number = state.checkpoint;
      const start = Math.max(0, end - 100);
      const batch = manifest.changes.slice(start, end);
      if (!batch.length) return { remaining: 0, conflicts: [] };
      const docs = await tx.getAll(...batch.map(change => db.doc(change.path)));
      const conflicts = docs.flatMap((doc, index) => {
        const expected = batch[index].after;
        return (expected === null ? doc.exists : !doc.exists || !isDeepStrictEqual(encode(doc.data()), expected))
          ? [doc.ref.path] : [];
      });
      if (conflicts.length) return { remaining: end, conflicts };
      batch.forEach((change, index) => tx.set(docs[index].ref, decode(change.before, db)));
      tx.update(marker, { phase: "rolling-back", checkpoint: start });
      return { remaining: start, conflicts: [] };
    });
    console.log(JSON.stringify(outcome));
    if (outcome.conflicts.length) throw new Error("Rollback preconditions failed. English remains fenced.");
    if (!outcome.remaining) break;
  }
  const restored = await inventory(db, manifest.target, manifest.project, manifest.database, manifest.id);
  if (restored.words !== manifest.words || restored.grammar !== manifest.grammar || restored.wordCount !== manifest.wordCount ||
    !isDeepStrictEqual(restored.changes.map(change => [change.path, change.before]),
      manifest.changes.map(change => [change.path, change.before]))) {
    throw new Error("Rollback validation failed. English remains fenced.");
  }
  await db.runTransaction(async tx => {
    const current = await tx.get(marker);
    if (current.data()?.hash !== hash || current.data()?.checkpoint !== 0) throw new Error("Rollback checkpoint changed");
    tx.update(marker, { phase: "rolled-back" });
  });
}

async function restoreRehearsal(db: Firestore, manifest: Manifest) {
  const group = manifest.changes;
  for (let offset = 0; offset < group.length; offset += 100) {
    const batch = db.batch();
    for (const change of group.slice(offset, offset + 100)) batch.create(db.doc(change.path), decode(change.before, db));
    await batch.commit();
  }
  for (let offset = 0; offset < group.length; offset += 100) {
    const slice = group.slice(offset, offset + 100);
    const docs = await db.getAll(...slice.map(change => db.doc(change.path)));
    if (docs.some((doc, i) => !isDeepStrictEqual(encode(doc.data()), slice[i].before))) throw new Error("Restore verification failed");
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    target: { type: "string" }, project: { type: "string" }, database: { type: "string" }, manifest: { type: "string" },
    freeze: { type: "boolean" }, apply: { type: "boolean" }, verify: { type: "boolean" }, reopen: { type: "boolean" },
    rollback: { type: "boolean" }, "restore-rehearsal": { type: "boolean" }, "batch-limit": { type: "string" },
  } });
  const { target, project, database } = values;
  if (!project || !database || !["emulator", "production"].includes(target ?? "")) throw new Error("Specify --target, --project and --database");
  if ((target === "emulator") !== Boolean(process.env.FIRESTORE_EMULATOR_HOST)) throw new Error("Target does not match FIRESTORE_EMULATOR_HOST");
  if (target === "production" && (project !== production.project || database !== production.database)) throw new Error("Unexpected production target");
  if (target === "emulator" && !project.startsWith("demo-")) throw new Error("Use a demo-* isolated emulator project");
  const modes = [values.freeze, values.apply, values.verify, values.reopen, values.rollback, values["restore-rehearsal"]].filter(Boolean);
  if (modes.length > 1) throw new Error("Choose a single operation");
  const file = values.manifest && await privatePath(values.manifest);
  if (modes.length && !file) throw new Error("--manifest is required");
  const db = new Firestore({ projectId: project, databaseId: database });
  const marker = db.doc(markerPath);
  const gate = db.doc(gatePath);
  try {
    if (!modes.length) { console.log(JSON.stringify(totals(await inventory(db, target!, project, database, "")))); return; }
    if (values.freeze) {
      const id = randomUUID();
      await db.runTransaction(async tx => {
        const current = await tx.get(marker);
        if (current.exists && !["capturing", "rolled-back"].includes(current.data()?.phase)) throw new Error("A reset is already recorded");
        tx.set(gate, { ready: false }, { merge: true });
        tx.set(marker, { id, phase: "capturing", checkpoint: 0 });
      });
      const manifest = await inventory(db, target!, project, database, id);
      const snapshot = JSON.stringify(manifest);
      await writePrivate(file!, snapshot);
      await db.runTransaction(async tx => {
        const current = await tx.get(marker);
        if (current.data()?.id !== id) throw new Error("Another snapshot superseded this capture");
        tx.update(marker, { phase: "frozen", hash: digest(snapshot) });
      });
      console.log(JSON.stringify({ snapshot: file, ...totals(manifest) }));
      return;
    }
    const snapshot = await readPrivate(file!);
    const hash = digest(snapshot);
    const manifest = JSON.parse(snapshot) as Manifest;
    if (manifest.format !== 1 || !Array.isArray(manifest.changes)) throw new Error("Invalid snapshot");
    if (values["restore-rehearsal"]) {
      if (target !== "emulator" || project === manifest.project) throw new Error("Restore rehearsal requires a different isolated emulator project");
      await restoreRehearsal(db, manifest);
      await writePrivate(`${file}.restored`, JSON.stringify({ hash, project, restored: manifest.changes.length }));
      console.log(JSON.stringify({ restored: manifest.changes.length, project }));
      return;
    }
    if (manifest.project !== project || manifest.database !== database || manifest.target !== target) throw new Error("Snapshot target differs");
    if (values.apply) {
      if (target === "production") {
        const rehearsal = JSON.parse(await readPrivate(`${file}.restored`));
        if (rehearsal.hash !== hash || rehearsal.restored !== manifest.changes.length || !rehearsal.project.startsWith("demo-")) {
          throw new Error("Restore this exact snapshot into an isolated emulator first");
        }
      }
      const limit = values["batch-limit"] === undefined ? Number.MAX_SAFE_INTEGER : Number(values["batch-limit"]);
      if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error("Invalid batch limit");
      console.log(JSON.stringify(await apply(db, manifest, hash, limit)));
    } else if (values.rollback) {
      await rollback(db, manifest, hash);
      console.log(JSON.stringify({ phase: "rolled-back" }));
    } else if (values.verify) {
      console.log(JSON.stringify({ phase: "verified", ...await verify(db, manifest, hash) }));
    } else if (values.reopen) {
      await db.runTransaction(async tx => {
        const current = await tx.get(marker);
        if (current.data()?.phase !== "verified" || current.data()?.hash !== hash) throw new Error("Verify the frozen reset first");
        tx.set(gate, { ready: true }, { merge: true });
        tx.update(marker, { phase: "reopened" });
      });
      console.log(JSON.stringify({ phase: "reopened" }));
    }
  } finally { await db.terminate(); }
}

main().catch(error => { console.error(error instanceof Error ? error.message : "Reset failed"); process.exitCode = 1; });
