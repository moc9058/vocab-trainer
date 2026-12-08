import { z } from "zod";

export const englishId = z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/);
const nonblank = (max: number) => z.string().max(max).refine(value => Boolean(value.trim()));
export const englishMeanings = z.strictObject({
  en: nonblank(8000),
  ko: nonblank(8000),
  ja: nonblank(8000),
});
const examples = z.array(z.string().max(8000)).max(10)
  .transform(rows => rows.filter(row => Boolean(row.trim())));
const groups = z.array(englishId).min(1).max(100)
  .refine(ids => new Set(ids).size === ids.length);
const common = { word: nonblank(200), exampleSentences: examples.optional(), groups };
export const englishCreate = z.strictObject({ ...common, definition: z.string().max(8000).optional() });
export const englishPatch = z.strictObject({
  ...common, definition: z.union([z.string().max(8000), englishMeanings]),
}).partial().refine(patch => Object.keys(patch).length > 0);

export const englishVersion = z.string().regex(/^[a-f0-9]{64}$/);
export type EnglishCreate = z.output<typeof englishCreate>;
export type EnglishPatch = z.output<typeof englishPatch>;
export type EnglishDefinition = string | z.output<typeof englishMeanings>;
export interface EnglishEntry {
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
