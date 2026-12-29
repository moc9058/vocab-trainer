import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from "pdf-lib";
import { expect, test } from "vitest";
import { renderPdf } from "./layout";
import type { PdfLabels } from "./model";

const labels: PdfLabels = {
  word: "Word", grammar: "Grammar", pinyin: "Pinyin", meaning: "Meaning",
  usage: "Meaning and use", vocabulary: "Vocabulary", answerKey: "Answer key",
  name: "Name", date: "Date", score: "Score", count: "2 questions",
};
const loadFont = async (file: string) => gunzipSync(await readFile(new URL(`../../public/pdf-fonts/${file}`, import.meta.url)));
const noop = () => {};

test("embeds searchable CJK and pinyin on a separately paginated answer key", async () => {
  const bytes = await renderPdf({
    kind: "quiz", title: "Chinese quiz", labels,
    questions: [
      { kind: "word", prompt: "银行", answers: ["yínháng · bank · 銀行 · ぎんこう · 은행"] },
      { kind: "grammar", prompt: "虽然……但是……", answers: ["nǚ · although"] },
    ],
  }, loadFont, noop);
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
  expect(bytes.length).toBeLessThan(160_000);
  if (process.env.VOCAB_PDF_FIXTURES) await writeFile(`${process.env.VOCAB_PDF_FIXTURES}/quiz.pdf`, bytes);
});

test("lays out a long reading, splits a tall glossary row and starts the next article on a new page", async () => {
  const body = [{ base: "我", reading: "wǒ" }, { base: "去", reading: "qù" },
    { base: "银行", reading: "yínháng" }, { base: "。" }];
  const bytes = await renderPdf({ kind: "articles", labels: { ...labels, sentence: "Sentence {number}", fixed: "Fixed", slot: "Variable slot" }, articles: [
    { title: "今天去银行", body: Array.from({ length: 100 }, () => [...body, { base: " ABC 123\n" }]).flat(),
      glossary: [["银行", "yínháng", "bank 銀行 학교 かな ".repeat(700)]],
      grammar: [{ sentence: 1, statement: "虽然 + A + 但是 + B", meaning: "Although A, B", role: "Introduces a concession",
        parts: [{ text: "虽然", reading: "suīrán", label: "虽然", fixed: true, role: "", explanation: "Although" },
          { text: "我去银行", reading: "wǒ qù yínháng", label: "A", fixed: false, role: "A", explanation: "The concession" }] }] },
    { title: "第二篇", body, glossary: [["我", "wǒ", "I"], ["银行", "yínháng", "bank"]], grammar: [] },
  ] }, loadFont, noop);
  expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(6);
  expect(bytes.length).toBeLessThan(300_000);
  if (process.env.VOCAB_PDF_FIXTURES) await writeFile(`${process.env.VOCAB_PDF_FIXTURES}/articles.pdf`, bytes);
});

test("word links use the rendered glossary row within their article", async () => {
  const xing = { base: "行", reading: "xíng", glossaryIndex: 0 };
  const hang = { base: "行", reading: "háng", glossaryIndex: 1 };
  const bytes = await renderPdf({
    kind: "articles", labels: { ...labels, sentence: "Sentence {number}", fixed: "Fixed", slot: "Variable slot" },
    articles: [
      {
        title: "第一个",
        body: Array.from({ length: 15 }, () => [xing, { base: "，" }, hang, { base: "。" }]).flat(),
        glossary: [["行", "xíng", "This works. ".repeat(850)], ["行", "háng", "A line"]],
        grammar: [],
      },
      {
        title: "第二个",
        body: [xing, { base: "。" }],
        glossary: [["行", "xíng", "Okay in the second article"]],
        grammar: [],
      },
    ],
  }, loadFont, noop);
  const doc = await PDFDocument.load(bytes);
  const pages = doc.getPages();
  function links(page: (typeof pages)[number]) {
    return page.node.Annots()?.asArray().map(ref => {
      const annotation = doc.context.lookup(ref, PDFDict);
      expect(annotation.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe("/Link");
      const rect = annotation.lookup(PDFName.of("Rect"), PDFArray).asArray()
        .map(value => doc.context.lookup(value, PDFNumber).asNumber());
      expect(rect[2]).toBeGreaterThan(rect[0]);
      expect(rect[3]).toBeGreaterThan(rect[1]);
      return { rect, dest: annotation.lookup(PDFName.of("Dest"), PDFArray) };
    }) ?? [];
  }
  const first = links(pages[0]);
  expect(first).toHaveLength(30);
  expect(first[0].rect[2]).toBeLessThan(first[1].rect[0]);
  expect(first.at(-1)!.rect[1]).toBeLessThan(first[0].rect[1]); // ruby wraps
  expect(first[0].dest.toString()).toBe(first[2].dest.toString());
  const secondSensePage = pages.findIndex(page => page.ref === first[1].dest.get(0));
  expect(secondSensePage).toBeGreaterThan(0); // first gloss spans several pages
  expect(first[1].dest.toString()).not.toBe(first[0].dest.toString());
  expect(pages.slice(1, -1).flatMap(links)).toHaveLength(0);
  const last = pages.at(-1)!;
  const [samePage] = links(last);
  expect(samePage.dest.get(0)).toBe(last.ref);
  expect(samePage.dest.lookup(3, PDFNumber).asNumber()).toBeLessThan(samePage.rect[1]);
  if (process.env.VOCAB_PDF_FIXTURES) await writeFile(`${process.env.VOCAB_PDF_FIXTURES}/word-links.pdf`, bytes);
});
