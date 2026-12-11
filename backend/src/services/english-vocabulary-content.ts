import { normalizeWordDefinitions } from "../word-format.js";
import type { EnglishContent, EnglishDefinition, EnglishTranslations } from "./english-vocabulary-contract.js";

export interface StoredEnglishSense {
  definition: EnglishDefinition;
  exampleIds: string[];
}

export function contentFromDefinition(definition: EnglishDefinition, exampleSentences: string[]): EnglishContent {
  const hasDefinition = typeof definition === "string" ? Boolean(definition.trim()) : Object.keys(definition).length > 0;
  return hasDefinition
    ? { senses: [{ definition, exampleSentences }], unassignedExampleSentences: [] }
    : { senses: [], unassignedExampleSentences: exampleSentences };
}

export function readEnglishContent(data: FirebaseFirestore.DocumentData, sentences: ReadonlyMap<string, string>): EnglishContent {
  const hydrate = (ids: string[]) => ids.flatMap(id => {
    const sentence = sentences.get(id);
    return sentence === undefined ? [] : [sentence];
  });
  if (Array.isArray(data.englishSenses)) {
    return {
      senses: (data.englishSenses as StoredEnglishSense[]).map(({ definition, exampleIds }) => ({
        definition, exampleSentences: hydrate(exampleIds),
      })),
      unassignedExampleSentences: hydrate(data.englishUnassignedExampleIds ?? []),
    };
  }
  const exampleSentences = Array.isArray(data.exampleIds) ? hydrate(data.exampleIds)
    : (data.examples ?? []).flatMap(({ sentence }: { sentence?: string }) => typeof sentence === "string" ? [sentence] : []);
  if (data.englishDefinition !== undefined) return contentFromDefinition(data.englishDefinition, exampleSentences);

  const definitions = normalizeWordDefinitions(data).flatMap(({ text }): EnglishDefinition[] => {
    const translations: EnglishTranslations = {};
    for (const code of ["en", "ko", "ja", "zh"] as const) {
      const value = text[code];
      if (typeof value === "string" && value.trim()) translations[code] = value;
    }
    const other = Object.entries(text).flatMap(([code, value]) =>
      !Object.hasOwn(translations, code) && typeof value === "string" && value.trim() ? [value] : []);
    if (other.length) return [[...Object.values(translations), ...other].join("\n")];
    return Object.keys(translations).length ? [translations] : [];
  });
  return definitions.length === 1 ? contentFromDefinition(definitions[0], exampleSentences) : {
    senses: definitions.map(definition => ({ definition, exampleSentences: [] })),
    unassignedExampleSentences: exampleSentences,
  };
}

export function flattenEnglishDefinition({ senses }: EnglishContent): EnglishDefinition {
  if (senses.length === 1) return senses[0].definition;
  return senses.flatMap(({ definition }) => typeof definition === "string" ? [definition] : Object.values(definition)).join("\n");
}

export function flattenEnglishExamples({ senses, unassignedExampleSentences }: EnglishContent): string[] {
  return [...senses.flatMap(sense => sense.exampleSentences), ...unassignedExampleSentences];
}
