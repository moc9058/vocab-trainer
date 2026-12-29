import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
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
