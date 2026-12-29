import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

test("quiz PDF can be downloaded after reveal without grading or resuming", async ({ page }) => {
  const requests: string[] = [];
  await page.addInitScript(() => {
    (window as any).fixture = {
      sessionId: "chinese", language: "chinese", startedAt: "start", status: "in-progress",
      reviewedQuestionCount: 1, score: { correct: 0, total: 3 },
      questions: [{ wordId: "b", term: "银行", userCorrect: false }, { wordId: "b", term: "银行" }, { wordId: "s", term: "学校" }],
    };
  });
  await page.route(url => url.pathname.startsWith("/api/"), async route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path === "/api/quiz/hydrate/chinese") {
      await route.fulfill({ json: { questions: [
        { wordId: "b", term: "银行", definitions: [{ pinyins: ["yínháng"], text: { en: "bank" } }] },
        { wordId: "s", term: "学校", definitions: [{ pinyins: ["xuéxiào"], text: { en: "school" } }] },
      ] } });
    } else await route.fulfill({ status: 500 });
  });
  await page.goto("/tests/browser/harness.html?mode=word");
  await page.getByRole("button", { name: "Show Answer" }).click();
  await page.getByRole("button", { name: "Download quiz PDF" }).click();
  const dialog = page.getByRole("dialog", { name: "Download quiz PDF" });
  await expect(dialog.getByRole("radio", { name: "Full test (3)" })).toBeChecked();
  await dialog.getByRole("radio", { name: "Remaining only (2)" }).check();
  await dialog.getByRole("checkbox", { name: "Include answer key" }).uncheck();
  await page.keyboard.press("1");
  await page.keyboard.press("2");
  const pending = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download PDF", exact: true }).click();
  const file = await pending;
  expect(file.suggestedFilename()).toMatch(/^chinese-quiz-\d{4}-\d{2}-\d{2}\.pdf$/);
  expect((await PDFDocument.load(await readFile((await file.path())!))).getPageCount()).toBe(1);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Wrong", exact: true })).toBeVisible();
  expect(requests).toEqual(["/api/quiz/hydrate/chinese"]);
});

test("missing quiz answers keep all frozen prompts and offer a questions-only download", async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).fixture = {
      sessionId: "chinese", language: "chinese", startedAt: "start", status: "completed",
      score: { correct: 1, total: 1 }, questions: [{ wordId: "gone", term: "银行", userCorrect: true }],
    };
  });
  await page.route("**/api/quiz/hydrate/chinese", route => route.fulfill({ json: { questions: [] } }));
  await page.goto("/tests/browser/harness.html?mode=word");
  await page.getByRole("button", { name: "Download quiz PDF" }).click();
  const dialog = page.getByRole("dialog", { name: "Download quiz PDF" });
  await dialog.getByRole("button", { name: "Download PDF", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("questions 1");
  const pending = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download questions only" }).click();
  expect((await PDFDocument.load(await readFile((await (await pending).path())!))).getPageCount()).toBe(1);
});

test("article selection preserves reordered ids on a failed read and retries without writes", async ({ page }) => {
  const records = [
    { id: "first", title: "First article", term: "银行", reading: "yínháng", meaning: "bank" },
    { id: "second", title: "Second article", term: "学校", reading: "xuéxiào", meaning: "school" },
  ].map(row => ({
    ...row, language: "chinese", updatedAt: "v1", createdAt: "", totalCount: 1, registeredCount: 0, status: "in-progress",
    text: `${row.term}。`, groupBNames: [], focusedSentenceIndex: 0,
    paragraphs: [{ sentences: [{ index: 0, text: `${row.term}。` }] }],
    items: [{ id: "w", kind: "word", term: row.term, sentenceIndex: 0, status: "pending", origin: "llm", order: 0,
      transliteration: row.reading, explanationLanguage: "en", meaning: row.meaning }],
  }));
  let fail = true;
  const reads: string[] = [];
  const writes: string[] = [];
  await page.route(url => url.pathname.startsWith("/api/"), async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== "GET") writes.push(path);
    if (path.endsWith("/sessions")) {
      const sessions = records.map(({ id, title, totalCount, registeredCount, updatedAt, createdAt, language, status }) =>
        ({ id, title, totalCount, registeredCount, updatedAt, createdAt, language, status }));
      return route.fulfill({ json: { sessions, pool: { wordIds: [], grammarIds: [] } } });
    }
    const record = records.find(record => path.endsWith(`/sessions/${record.id}`));
    if (record) {
      reads.push(record.id);
      if (record.id === "second") await new Promise(resolve => setTimeout(resolve, 80));
      if (fail && record.id === "first") return route.fulfill({ status: 503 });
      return route.fulfill({ json: record });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto("/tests/browser/harness.html?mode=import-view");
  await expect(page.getByRole("button", { name: "Select articles" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download PDF (0)" })).toBeDisabled();
  await page.getByRole("checkbox", { name: "Second article" }).check();
  await page.getByRole("checkbox", { name: "First article" }).check();
  await page.getByRole("button", { name: "Move Second article up" }).click();
  await expect(page.locator("ol li").first()).toContainText("Second article");
  await page.getByRole("button", { name: "Download PDF (2)" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("First article")).toBeVisible();
  await expect(dialog.getByText(/Check the connection/)).toBeVisible();
  fail = false;
  const pending = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Retry", exact: true }).click();
  const pdf = await PDFDocument.load(await readFile((await (await pending).path())!));
  expect(pdf.getPageCount()).toBe(2);
  expect(reads).toEqual(["second", "first", "second", "first"]);
  expect(writes).toEqual([]);
});

test("PDF actions are absent in an English quiz", async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).fixture = {
      sessionId: "english", language: "english", startedAt: "start", status: "completed",
      score: { correct: 1, total: 1 }, questions: [{ wordId: "one", term: "school", userCorrect: true }],
    };
  });
  await page.route(url => url.pathname.startsWith("/api/"), route => route.fulfill({ json: { questions: [] } }));
  await page.goto("/tests/browser/harness.html?mode=word");
  await expect(page.getByText("Quiz Complete!", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download quiz PDF" })).toHaveCount(0);
});
