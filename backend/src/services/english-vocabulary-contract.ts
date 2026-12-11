import { z } from "zod";

export const englishId = z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/);
export const maxEnglishSenses = 10;
export const maxEnglishExamples = 10;
const nonblank = (max: number) => z.string().max(max).refine(value => Boolean(value.trim()));
export const englishMeanings = z.strictObject({
  en: nonblank(8000),
  ko: nonblank(8000),
  ja: nonblank(8000),
});
const storedEnglishMeanings = englishMeanings.extend({ zh: nonblank(8000).optional() });
const translatedDefinition = storedEnglishMeanings.partial()
  .refine(value => Object.keys(value).length > 0);
const senseDefinition = z.union([nonblank(8000), translatedDefinition]);
const meaningInput = z.string().max(8000);
const createDefinition = z.union([
  meaningInput,
  z.strictObject({ en: meaningInput, ko: meaningInput, ja: meaningInput, zh: meaningInput }).partial()
    .transform(values => Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim()))),
]).transform(value => typeof value === "object" && !Object.keys(value).length ? "" : value);
const examples = (limit: number) => z.array(z.string().max(8000)).max(limit)
  .transform(rows => rows.filter(row => Boolean(row.trim())));
const senseExamples = examples(maxEnglishExamples);
const groups = z.array(englishId).min(1).max(100)
  .refine(ids => new Set(ids).size === ids.length);
const createSense = z.strictObject({
  definition: createDefinition.optional(),
  exampleSentences: senseExamples.optional(),
});
const editSense = z.strictObject({ definition: senseDefinition, exampleSentences: senseExamples });
const common = { word: nonblank(200), exampleSentences: senseExamples.optional(), groups };
const paired = { unassignedExampleSentences: examples(maxEnglishSenses * maxEnglishExamples).optional() };

function compatibleFields(input: { senses?: unknown; unassignedExampleSentences?: unknown; definition?: unknown; exampleSentences?: unknown }) {
  return (input.senses === undefined && input.unassignedExampleSentences === undefined)
    || (input.definition === undefined && input.exampleSentences === undefined);
}

export const englishCreate = z.strictObject({
  ...common, definition: createDefinition.optional(),
  senses: z.array(createSense).min(1).max(maxEnglishSenses).optional(),
}).refine(compatibleFields);
export const englishPatch = z.strictObject({
  ...common, ...paired, definition: z.union([z.string().max(8000), storedEnglishMeanings]),
  senses: z.array(editSense).max(maxEnglishSenses),
}).partial().refine(compatibleFields).refine(patch => Object.keys(patch).length > 0);

export const englishVersion = z.string().regex(/^[a-f0-9]{64}$/);
export type EnglishCreate = z.output<typeof englishCreate>;
export type EnglishPatch = z.output<typeof englishPatch>;
export type EnglishTranslations = z.output<typeof translatedDefinition>;
export type EnglishDefinition = string | EnglishTranslations;
export type EnglishSense = z.output<typeof editSense>;
export interface EnglishContent {
  senses: EnglishSense[];
  unassignedExampleSentences: string[];
}
export interface EnglishEntry extends EnglishContent {
  word: string;
  definition: EnglishDefinition;
  exampleSentences: string[];
  groups: string[];
}
export interface EnglishRecord {
  id: string;
  version: string;
  entry: EnglishEntry;
}
