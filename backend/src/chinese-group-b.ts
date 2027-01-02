import type { DocumentSnapshot, Firestore } from "@google-cloud/firestore";

export const CHINESE_GROUP_B_ID = "__groupB";
const CHINESE = "chinese";

export const chineseGroupB = {
  id: CHINESE_GROUP_B_ID,
  language: CHINESE,
  name: "Group B",
  category: "B",
  createdAt: new Date(0).toISOString(),
} as const;

export function chineseGroupBCollections(kind: "word" | "grammar") {
  return kind === "word"
    ? { items: "words", groups: "word_groups", members: "wordIds" } as const
    : { items: "grammar_items", groups: "grammar_groups", members: "grammarIds" } as const;
}

export function hasChineseGroupB(stored: boolean | undefined, legacyMember: boolean): boolean {
  return stored ?? legacyMember;
}

export function chineseGroupBPatch(kind: "word" | "grammar", wasInB: boolean, inGroupB: boolean) {
  return {
    inGroupB,
    ...(kind === "word" && inGroupB && !wasInB ? { addedToGroupBAt: new Date().toISOString() } : {}),
  };
}

export function chineseGroupBMemberIds(
  groups: readonly DocumentSnapshot[],
  members: "wordIds" | "grammarIds",
  category: "A" | "B",
): Set<string> {
  return new Set(groups.flatMap(group => {
    const data = group.data();
    return data && (data.category === "B" ? "B" : "A") === category ? data[members] ?? [] : [];
  }));
}

export function isChineseGroupBAlias(id: string, groups: readonly DocumentSnapshot[]): boolean {
  return id === CHINESE_GROUP_B_ID || groups.some(group => group.id === id && group.data()?.category === "B");
}

export async function readChineseGroupBIds(
  db: Firestore, kind: "word" | "grammar", legacyIds: ReadonlySet<string>,
): Promise<string[]> {
  const items = db.collection(chineseGroupBCollections(kind).items);
  const flagged = await items.where("language", "==", CHINESE).where("inGroupB", "==", true).select().get();
  const active = new Set(flagged.docs.map(doc => doc.id));
  const legacyRefs = [...legacyIds].filter(id => !active.has(id)).map(id => items.doc(id));
  for (let start = 0; start < legacyRefs.length; start += 200) {
    const refs = legacyRefs.slice(start, start + 200);
    for (const doc of await db.getAll(...refs, { fieldMask: ["language", "inGroupB"] })) {
      const data = doc.data();
      if (data?.language === CHINESE && hasChineseGroupB(data.inGroupB, true)) active.add(doc.id);
    }
  }
  return [...active];
}
