import { test, expect, type Page } from "@playwright/test";
import type { ChineseArticleWord, ImportSession } from "../../src/types";

const first = "我还没还书。", second = "我回家了。";
const text = `${first}\n\n${second}`;
function word(sentence: number, start: number, surface: string, pinyin: string, en: string, ko: string, ja: string): ChineseArticleWord {
  return { id: `s${sentence}-w${start}-${start + surface.length}`, surface, lemma: surface,
    range: { start, end: start + surface.length }, pinyin, definitions: { en, ko, ja } };
}
const words = [
  word(0, 0, "我", "wǒ", "I", "나", "私"), word(0, 1, "还", "hái", "yet", "아직", "まだ"),
  word(0, 2, "没", "méi", "not", "안", "ない"), word(0, 3, "还", "huán", "to return", "반납하다", "返す"),
  word(0, 4, "书", "shū", "book", "책", "本"),
];
const more = [word(1, 0, "我", "wǒ", "I", "나", "私"), word(1, 1, "回家", "huí jiā", "come home", "집에 돌아오다", "帰宅する")];
const particle = word(1, 3, "了", "le", "completed action", "완료", "完了");
const base = "/api/import/chinese/sessions/article";
const items = (input: ChineseArticleWord[], index: number): ImportSession["items"] =>
  input.map(word => ({ id: word.id, occurrenceId: word.id, kind: "word", origin: "llm", status: "pending",
    sentenceIndex: index, order: word.range.start, term: word.lemma }));
function fixture(): ImportSession {
  return { id: "article", language: "chinese", title: "回家", text, chineseArticle: { version: 1, source: "chat" },
    status: "in-progress", contentRevision: 0, groupBNames: [], focusedSentenceIndex: 0, createdAt: "", updatedAt: "",
    paragraphs: [{ sentences: [{ index: 0, text: first, chinese: { sourceStart: 0, words,
      pinyin: "Wǒ hái méi huán shū.", translations: { ko: "나는 아직 책을 반납하지 않았다.", ja: "私はまだ本を返していない。", en: "I haven’t returned the book yet." } } }] },
    { sentences: [{ index: 1, text: second, chinese: { sourceStart: first.length + 2, words: [...more],
      pinyin: "Wǒ huí jiā le.", translations: { ko: "나는 집에 돌아왔다.", ja: "私は家に帰った。", en: "I came home." } } }] }],
    items: [...items(words, 0), ...items(more, 1)],
  };
}
async function setup(page: Page, initialSession = fixture()) {
  let session = initialSession;
  const requests: { path: string; method: string; body: any }[] = [];
  let repair = false;
  await page.route(url => url.pathname.startsWith("/api/"), async route => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const body = method === "GET" ? undefined : route.request().postDataJSON();
    requests.push({ path, method, body });
    if (path === base) {
      if (method === "PUT") session = { ...session, ...body, contentRevision: (session.contentRevision ?? 0) + 1 };
      return route.fulfill({ json: session });
    }
    if (path === `${base}/fill-missing-vocabulary`) {
      if (repair) return route.fulfill({ json: { added: 0, remaining: 0 } });
      expect(body.expectedRevision).toBe(0);
      expect(body.idempotencyKey).toBeTruthy();
      return route.fulfill({ status: 202, json: { revisionId: "repair" } });
    }
    if (path === `${base}/revisions/repair`) {
      repair = true;
      session.paragraphs[1].sentences[0].chinese!.words.push(particle);
      session.items.push(...items([particle], 1));
      session.contentRevision = 1;
      return route.fulfill({ json: { kind: "fill-missing-vocabulary", state: "applied", repairCounts: { added: 1, completed: 1, remaining: 0 } } });
    }
    if (path.endsWith("/check-terms")) return route.fulfill({ json: { existing: {} } });
    if (path.endsWith("/article-word")) return route.fulfill({ status: 201, json: { id: "added-word", status: "created", groupIds: [] } });
    return route.fulfill({ json: [] });
  });
  await page.goto("/tests/browser/harness.html?mode=import-review");
  await expect(page.getByTestId("chinese-article-source")).toBeVisible();
  return requests;
}

test("verbatim text, distinct readings, persistent gloss switch and focus restoration", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  const requests = await setup(page);
  const source = page.getByTestId("chinese-article-source");
  expect(await source.textContent()).toBe(text);
  const terms = source.getByRole("button", { name: "还", exact: true });
  const popup = page.getByRole("dialog");
  const definition = popup.getByRole("group", { name: "Definition in context" });
  await terms.first().focus();
  await page.keyboard.press("Enter");
  await expect(popup.locator("[lang='zh-Latn']")).toHaveText("hái");
  await expect(definition.locator("[lang='en'] dd")).toHaveText("yet");
  await page.keyboard.press("Escape");
  await expect(terms.first()).toBeFocused();
  await terms.last().focus();
  await page.keyboard.press("Space");
  await expect(popup.locator("[lang='zh-Latn']")).toHaveText("huán");
  await expect(definition.locator("[lang='en'] dd")).toHaveText("to return");
  const before = requests.length;
  await page.getByRole("button", { name: "한국어" }).click();
  await expect(definition.locator("[lang='ko'] dd")).toHaveText("반납하다");
  await expect(page.getByRole("list", { name: "Sentences and translations" })).toContainText("나는 아직 책을 반납하지 않았다.");
  await page.getByRole("button", { name: "日本語" }).click();
  await expect(definition.locator("[lang='ja'] dd")).toHaveText("返す");
  await expect(page.getByRole("list", { name: "Sentences and translations" })).toContainText("私はまだ本を返していない。");
  expect(requests.length).toBe(before);
  const bounds = (await popup.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(360);
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(720);
  await page.getByRole("heading", { name: "回家" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "日本語" })).toHaveAttribute("aria-pressed", "true");
});

test("legacy Japanese definitions are prominent when English has no saved gloss", async ({ page }) => {
  const session = fixture();
  delete session.chineseArticle;
  const sentence = session.paragraphs[0].sentences[0];
  delete sentence.chinese;
  sentence.readingAnalysis = {
    version: 1, sourceText: sentence.text, explanationLanguage: "ja", overview: "", ambiguityNotes: [], constructions: [],
    occurrences: words.map(({ id, range, surface, lemma, pinyin, definitions }) => ({
      id, range, surface, lemma, transliteration: pinyin, contextualMeaning: surface === "书" ? "" : definitions.ja!,
      explanationLanguage: "ja", partOfSpeech: "", role: "", reasoning: "", contrast: "", senseKey: "", constructionIds: [],
    })),
  };
  const requests = await setup(page, session);
  const before = requests.length;
  const source = page.getByTestId("chinese-article-source");
  await source.getByRole("button", { name: "还", exact: true }).last().click();
  const popup = page.getByRole("dialog");
  const definition = popup.getByRole("group", { name: "Definition in context" });
  await expect(definition.locator("[lang='ja'] dd")).toHaveText("返す");
  await expect(definition.getByText("No definition saved in the selected language.")).toBeVisible();
  await expect(definition.getByText("No definition saved for this word.")).toHaveCount(0);
  await page.getByRole("button", { name: "日本語", exact: true }).click();
  await expect(definition.locator("[lang='ja'] dd")).toHaveText("返す");
  await expect(definition.getByText("No definition saved in the selected language.")).toHaveCount(0);
  await popup.getByRole("button", { name: "Close word details" }).click();
  await source.getByRole("button", { name: "书", exact: true }).click();
  await expect(definition.getByText("No definition saved for this word.")).toBeVisible();
  expect(requests.length).toBe(before);
});

test("whole-article gap repair persists and Add is the only path to a word write", async ({ page }) => {
  const requests = await setup(page);
  const source = page.getByTestId("chinese-article-source");
  await expect(source.getByLabel("Vocabulary analysis missing 了")).toBeVisible();
  await page.getByRole("button", { name: "Fill missing vocabulary" }).click();
  await expect(page.getByRole("status")).toContainText("Words added (1). Gaps remaining (0).");
  await page.getByRole("button", { name: "Fill missing vocabulary" }).click();
  await expect(page.getByRole("status")).toContainText("No missing vocabulary.");
  await page.reload();
  await source.getByRole("button", { name: "了", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("group", { name: "Definition in context" })).toContainText("completed action");
  expect(requests.some(request => request.path.endsWith("/smart-add"))).toBe(false);
  await page.getByRole("button", { name: "Add to library" }).click();
  await page.getByRole("button", { name: "Add to the Group A destination" }).click();
  await expect(page.getByRole("dialog").getByRole("status")).toContainText("added");
  const submit = requests.find(request => request.path.endsWith("/article-word"));
  expect(submit?.body).toEqual({ sessionId: "article", sentenceIndex: 1, occurrenceId: particle.id, destination: "A",
    contentRevision: expect.any(Number), groupIds: [] });
  expect(requests.some(request => request.path.endsWith("/smart-add"))).toBe(false);
});

test("legacy saved destinations do not gate direct Group B registration", async ({ page }) => {
  const session = fixture();
  session.groupBNames = ["Old reading subgroup"];
  const requests = await setup(page, session);
  const source = page.getByTestId("chinese-article-source");
  await source.getByRole("button", { name: "书", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Add to library" }).click();
  await expect(dialog.getByText("Old reading subgroup", { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Add to Group B", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("added");
  const submit = requests.find(request => request.path.endsWith("/article-word"));
  expect(submit?.body).toMatchObject({ destination: "B", groupIds: [] });
  expect(submit?.body).not.toHaveProperty("groupBIds");
});
