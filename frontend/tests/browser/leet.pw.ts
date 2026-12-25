import { expect, test, type Page } from "@playwright/test";
import type { Assignment, Job, Preview, Session } from "../../src/api/leet";

async function mockPractice(page: Page, initial: Assignment, saveFailure = false, legacyPaired = false) {
  const paired = legacyPaired;
  const cat = initial.category ?? "LR";
  const lang = initial.language ?? "en";
  const format = legacyPaired ? "LSAT" : "LEET";
  const adapted = format === "LSAT" ? lang === "ko" : lang === "en";
  const size = paired ? 8 : cat === "RC" ? 3 : 1;
  const triple = format === "LEET" && cat === "LR";
  const subsets = ["ㄱ", "ㄴ", "ㄱ, ㄷ", "ㄴ, ㄷ", "ㄱ, ㄴ, ㄷ"];
  const choices = (format === "LSAT" ? [..."ABCDE"] : [..."①②③④⑤"]).map((label, i) => ({
    label, index: i + 1, text: triple ? subsets[i] : lang === "ko" ? `선택지 ${i + 1}` : `Choice ${i + 1}`,
  }));
  const job: Job = { id: "job", sessionId: null, status: "queued", reason: null, completed: 0,
    count: size, cost: { usd: 0.184762, complete: true }, createdAt: Date.now(), category: cat, language: lang, format };
  const state: Session = { id: "session", cost: job.cost, answers: {}, revision: 0, submitted: false, copy: { language: lang, category: cat, adapted, format, directions: lang === "ko" ? "가장 적절한 답을 고르시오." : "Choose the best answer.",
      passages: [{ label: paired ? "A" : "", blocks: [
        { kind: "text", id: "a1", label: "", text: lang === "ko" ? "박물관 안내문에 담긴 정보는 방문객이 전시물에 주목하는 방식을 바꾼다. ".repeat(58) : "The archive policy applies to registered visitors." },
        { kind: "table", id: "t1", label: "Visits", columns: ["Year", "Visitors"], rows: [
          { id: "r1", cells: [{ id: "year", text: "2025" }, { id: "visitors", text: "126" }] },
        ] },
      ] }, ...(paired ? [{ label: "B", blocks: [{ kind: "text" as const, id: "b1", label: "", text: "다른 해석을 제시한다." }] }] : [])],
      items: Array.from({ length: size }, (_, i) => ({ id: `q${i + 1}`, number: (paired ? 7 : 1) + i, stem: lang === "ko" ? "지문의 내용으로 알 수 있는 것은?" : "Which choice is supported?",
        display: [], statements: triple ? [
          { label: "ㄱ", text: lang === "ko" ? "등록한 방문객에게 적용된다." : "The policy applies to registered visitors." },
          { label: "ㄴ", text: lang === "ko" ? "미등록 방문객에게만 적용된다." : "The policy applies only to unregistered visitors." },
          { label: "ㄷ", text: lang === "ko" ? "등록한 방문객은 적용 대상에서 제외되지 않는다." : "Registered visitors are within the policy's scope." },
        ] : [], choices })),
    } };
  let generated = false, ready = false, saves = 0;
  const used: { operationId: string; revision: number; index: number }[] = [];
  const requests: Assignment[] = [];
  const explanations: string[] = [];
  await page.route("**/api/auth/me", route => route.fulfill({ json: { authEnabled: false, authenticated: true, user: null } }));
  await page.route("**/api/english/vocabulary/availability", route => route.fulfill({ json: { available: false } }));
  await page.route("**/api/languages/", route => route.fulfill({ json: [] }));
  await page.route("**/api/leet/**", async route => {
    const path = new URL(route.request().url()).pathname.replace("/api/leet", "");
    switch (path) {
      case "/options": return route.fulfill({ json: { enabled: true, available: true, formats: ["LEET"], profiles: [],
        skills: { LR: { rules: { en: "Rules", ko: "규칙" } }, RC: {} } } });
      case "/resolve": {
        const input = route.request().postDataJSON() as Assignment;
        requests.push(input);
        expect(input).not.toHaveProperty("profile");
        expect(input).not.toHaveProperty("format");
        expect(input).not.toHaveProperty("set");
        expect(input).not.toHaveProperty("output");
        const category = input.category ?? "LR";
        const language = input.language ?? "en";
        const preview: Preview = { version: `fixture-${requests.length}`, category, language, format: "LEET",
          adapted: language === "en", size: category === "LR" ? 1 : 3, mode: category === "LR" ? "one_item" : "one_set",
          topic: input.topic ?? "archive access", difficulty: input.difficulty ?? "medium" };
        return route.fulfill({ json: preview });
      }
      case "/jobs":
        generated = true;
        return route.fulfill({ status: 202, json: job });
      case "/jobs/job":
        return route.fulfill({ json: ready ? { ...job, status: "ready", sessionId: state.id, completed: size } : job });
      case "/sessions":
        return route.fulfill({ json: { results: generated ? [job] : [], cursor: null,
          latest: ready ? { sessionId: state.id, itemId: state.copy.items[0].id } : null } });
      case "/library":
        return route.fulfill({ json: { results: [{ id: state.id, createdAt: job.createdAt,
          language: lang, category: cat, format, cost: job.cost,
          questions: state.copy.items.map(({ id, number, stem }) => ({ id, number, stem })) }], cursor: null } });
      case "/sessions/session":
        return route.fulfill({ json: state });
      default:
        if (path.includes("/explanations/")) {
          const itemId = path.split("/").at(-1)!;
          explanations.push(itemId);
          return route.fulfill({ json: { itemId, index: triple ? 3 : 2, reason: `Supported by the reading for ${itemId}.`,
            evidence: [{ ref: "a1", quote: "Evidence in the reading" }],
            choices: triple ? [
              { index: 1, reason: lang === "ko" ? "옳은 진술 ㄷ이 빠졌다." : "Omits qualifying statement ㄷ.", refs: ["a1"] },
              { index: 3, reason: `Supported by the reading for ${itemId}.`, refs: ["a1"] },
            ] : [],
            judgments: triple ? choices.slice(0, 3).map((_, i) => ({ label: ["ㄱ", "ㄴ", "ㄷ"][i],
              matches: i !== 1, reason: i === 1 ? (lang === "ko" ? "미등록 여부가 판단 기준이다." : "Check the visitor’s registration.") :
                (lang === "ko" ? "방문객이 등록되었다." : "The visitor is registered."), refs: ["a1"] })) : [] } });
        }
        expect(path).not.toMatch(/\/(submit|review)$/);
        if (path.includes("/answers/")) {
          const edit = route.request().postDataJSON();
          used.push(edit);
          if (++saves === 1 && saveFailure) return route.fulfill({ status: 503, json: { code: "tryAgain" } });
          expect(edit.revision).toBe(state.revision);
          state.revision++;
          const id = path.split("/").at(-1)!;
          if (edit.index === null) delete state.answers[id];
          else state.answers[id] = edit.index;
          return route.fulfill({ json: { revision: state.revision } });
        }
        await route.fulfill({ status: 404, json: { code: "missingSession" } });
    }
  });
  return { used, requests, explanations, release: () => { ready = true; } };
}

for (const fixture of [
  { language: "en", category: "LR", width: 1280 },
  { language: "en", category: "RC", width: 768 },
  { language: "ko", category: "LR", width: 390 },
  { language: "ko", category: "RC", width: 320 },
] as const) {
  test(`LEET ${fixture.language} ${fixture.category} ${fixture.width}`, async ({ page }) => {
    const { width, ...assignment } = fixture;
    const { used, requests, explanations, release } = await mockPractice(page, assignment, true);
    await page.setViewportSize({ width, height: 830 });
    await page.goto("/");
    await page.getByRole("button", { name: /LEET Reading comprehension and logical reasoning/ }).click();
    await page.getByRole("combobox", { name: "Practice language", exact: true }).selectOption(fixture.language);
    await page.getByRole("combobox", { name: "Section", exact: true }).selectOption(fixture.category);
    await page.getByText("Advanced settings").click();
    for (const name of ["Format", "Profile", "Reading set"]) {
      await expect(page.getByRole("combobox", { name, exact: true })).toHaveCount(0);
    }
    await expect(page.getByRole("checkbox", { name: "Student copy only" })).toHaveCount(0);
    const difficulty = page.getByRole("combobox", { name: "Difficulty" });
    await expect(difficulty).toHaveValue("medium");
    await expect(difficulty.locator("option")).toHaveText(["Easy", "Medium", "Hard"]);
    if (fixture.language === "en") await expect(page.getByText(/LEET · .*Adapted language/)).toBeVisible();
    if (fixture.category === "LR") await page.getByRole("combobox", { name: "Skill" }).selectOption("rules");
    await difficulty.selectOption(fixture.category === "LR" ? "hard" : "easy");
    await page.getByRole("button", { name: "Generate", exact: true }).click();
    await expect(page.getByText("Queued", { exact: true })).toBeVisible();
    await expect(page.getByText(/Estimated generation cost.*0\.184762/)).toBeVisible();
    await page.getByRole("link", { name: "← LEET", exact: true }).click();
    await page.getByRole("link", { name: /Queued/ }).click();
    release();
    await page.reload();
    await page.getByRole("link", { name: "Open practice" }).click();
    await expect(page.locator("main .leet-prose[lang]").first()).toHaveAttribute("lang", fixture.language);
    if (fixture.category === "RC" && fixture.width < 968) {
      await expect(page.getByRole("table", { name: "Visits" })).toBeVisible();
      await page.locator(".leet-pane-switch").getByRole("button", { name: /^Question 1 · / }).click();
    }
    const radios = page.getByRole("radio");
    await expect(radios).toHaveCount(5);
    await expect(radios.first()).toHaveAccessibleName(/^①/);
    if (fixture.category === "LR") await expect(radios.nth(2)).toHaveAccessibleName(/③\s*ㄱ, ㄷ/);
    await radios.first().focus();
    await page.getByRole("button", { name: "Show Answer", exact: true }).click();
    await expect(page.getByText("Supported by the reading for q1.")).toBeVisible();
    if (fixture.category === "LR") {
      await expect(page.getByText(fixture.language === "ko" ? "옳은 진술 ㄷ이 빠졌다." : "Omits qualifying statement ㄷ.")).toBeVisible();
      await expect(page.getByText(fixture.language === "ko" ? "미등록 여부가 판단 기준이다." : "Check the visitor’s registration.")).toBeVisible();
      await expect(page.getByText("Supported by the reading for q1.")).toHaveCount(1);
    }
    expect(explanations).toEqual(["q1"]);
    expect(used).toHaveLength(0);
    await expect(page.getByRole("heading", { name: /Answer and evidence/ })).toBeFocused();
    await radios.first().focus();
    await page.keyboard.press("Space");
    await expect(page.getByText(/waiting to sync/)).toBeVisible();
    await radios.nth(1).check();
    await expect(page.getByText(/waiting to sync/)).toHaveCount(0);
    expect(used[0].operationId).toBe(used[1].operationId);
    expect(used[2].revision).toBe(1);
    await page.reload();
    if (fixture.category === "RC" && fixture.width < 968) await page.locator(".leet-pane-switch").getByRole("button", { name: /^Question 1 · / }).click();
    await expect(radios.nth(1)).toBeChecked();
    await expect(page.getByRole("button", { name: "Submit practice" })).toHaveCount(0);
    await expect(page.getByText("Supported by the reading for q1.")).toHaveCount(0);
    await page.getByRole("button", { name: "Show Answer", exact: true }).click();
    await expect(page.getByText("Supported by the reading for q1.")).toBeVisible();
    expect(explanations).toEqual(["q1", "q1"]);
    if (fixture.category === "RC") {
      await page.getByRole("button", { name: /^Question 2 · / }).click();
      await expect(page.getByText("Supported by the reading for q1.")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Show Answer", exact: true })).toBeVisible();
      expect(explanations).toEqual(["q1", "q1"]);
      await page.getByRole("button", { name: "Show Answer", exact: true }).click();
      await expect(page.getByText("Supported by the reading for q2.")).toBeVisible();
      expect(explanations).toEqual(["q1", "q1", "q2"]);
    }
    await page.getByRole("link", { name: "Evidence in the reading" }).click();
    await expect(page.locator("#leet-evidence-a1")).toBeFocused();
    await expect(page.locator("#leet-evidence-a1")).toHaveAttribute("data-cited", "");
    await page.getByRole("button", { name: "Return to explanation" }).click();
    await expect(page.getByRole("link", { name: "Evidence in the reading" })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(requests.some(r => r.language === fixture.language && r.category === fixture.category && r.difficulty === (fixture.category === "LR" ? "hard" : "easy"))).toBeTruthy();
  });
}

test("saved questions can be opened directly from the library or latest shortcut", async ({ page }) => {
  const { release } = await mockPractice(page, { language: "en", category: "RC" });
  release();
  await page.setViewportSize({ width: 390, height: 830 });
  await page.goto("/leet");
  await page.getByRole("link", { name: "Latest question" }).click();
  await expect(page).toHaveURL(/sessions\/session\/questions\/q1$/);
  await expect(page.getByRole("heading", { name: "Question 1", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "← All questions", exact: true }).click();
  await expect(page.getByRole("heading", { name: "All questions" })).toBeVisible();
  await expect(page.getByText(/Estimated generation cost.*0\.184762/)).toBeVisible();
  await page.getByRole("link", { name: "2. Which choice is supported?" }).click();
  await expect(page).toHaveURL(/sessions\/session\/questions\/q2$/);
  await expect(page.getByRole("heading", { name: "Question 2", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Question 2", exact: true })).toBeVisible();
});

test("older LSAT practice retains its saved pair and A–E labels", async ({ page }) => {
  const { release } = await mockPractice(page, { language: "ko", category: "RC" }, false, true);
  release();
  await page.setViewportSize({ width: 390, height: 830 });
  await page.goto("/leet/library");
  await expect(page.getByRole("heading", { name: /^LSAT/ })).toBeVisible();
  await page.getByRole("link", { name: /^8\./ }).click();
  await expect(page.getByRole("heading", { name: "Question 8", exact: true })).toBeVisible();
  await expect(page.getByRole("radio").first()).toHaveAccessibleName(/^A/);
  await page.getByRole("button", { name: "Reading", exact: true }).click();
  await expect(page.getByRole("region", { name: "Reading B" })).toBeVisible();
});

test("paired reading keeps the passage anchor, question number and cleared choice across layouts", async ({ page }, info) => {
  const { used, release } = await mockPractice(page, { language: "ko", category: "RC" }, false, true);
  release();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/leet/sessions/session/questions/q3");
  await expect(page.getByRole("heading", { name: "Question 9", exact: true })).toBeVisible();
  const choices = page.getByRole("radio");
  await choices.first().check();
  await expect(page.getByText("1 answered · 7 unanswered", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reading", exact: true }).click();
  const pane = page.locator("[data-leet-reading]");
  await pane.evaluate(el => { el.scrollTop = el.scrollHeight; });
  const scrollTop = () => pane.evaluate(el => el.scrollTop);
  const before = await scrollTop();
  expect(before).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Question 10 · Unanswered", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Question 10", exact: true })).toBeVisible();
  await expect(pane).toBeHidden();
  await page.getByRole("button", { name: "Reading", exact: true }).click();
  await expect.poll(scrollTop).toBe(before);
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(page.getByRole("heading", { name: "Question 10", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Reading B" })).toBeVisible();
  await info.attach("paired reading 1280", { body: await page.screenshot(), contentType: "image/png" });
  await page.getByRole("button", { name: "Question 9 · Answered", exact: true }).click();
  await expect(choices.first()).toBeChecked();
  await page.getByRole("button", { name: "Clear answer", exact: true }).click();
  await expect.poll(() => used.at(-1)?.index).toBeNull();
  await page.reload();
  await expect(choices.first()).not.toBeChecked();
  await expect(page.getByText("0 answered · 8 unanswered", { exact: true })).toBeVisible();
});

test("withheld generation shows the readable question as an unverified draft", async ({ page }) => {
  await mockPractice(page, { language: "en", category: "LR" });
  await page.route("**/api/leet/jobs/job", route => route.fulfill({ json: {
    id: "job", status: "withheld", reason: "answerDisputed", sessionId: null, count: 1,
    cost: { usd: 0.215078, complete: true },
  } }));
  await page.route("**/api/leet/jobs/job/draft", route => route.fulfill({ json: { copy: {
    language: "en", category: "LR", format: "LEET", adapted: true, directions: "Choose the best answer.",
    passages: [{ label: "", blocks: [{ kind: "text", id: "s1", label: "", text: "The textile archive opens at noon." }] }],
    items: [{ id: "q1", number: 1, stem: "When does the archive open?", display: [], statements: [],
      choices: ["Dawn", "Noon", "Dusk", "Midnight", "Sunrise"].map((text, i) => ({ label: String(i + 1), index: i + 1, text })) }],
  } } }));
  await page.goto("/leet/jobs/job");
  await expect(page.getByRole("heading", { name: "Unverified question draft" })).toBeVisible();
  await expect(page.getByText("When does the archive open?")).toBeVisible();
  await expect(page.getByText("The textile archive opens at noon.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Show Answer" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open practice" })).toHaveCount(0);
  await expect(page.getByText(/0\.215078/)).toBeVisible();
});

test("a historical withheld job describes a missing draft directly", async ({ page }) => {
  await mockPractice(page, { language: "ko", category: "LR" });
  await page.route("**/api/leet/jobs/job", route => route.fulfill({ json: {
    id: "job", status: "withheld", reason: "sourceValidation", sessionId: null, count: 1,
    cost: { usd: 0.215078, complete: true },
  } }));
  await page.route("**/api/leet/jobs/job/draft", route => route.fulfill({ json: { copy: null } }));
  await page.goto("/leet/jobs/job");
  await expect(page.getByText("No viewable draft was saved for this run.")).toBeVisible();
  await expect(page.getByText(/structure and evidence-reference checks/)).toBeVisible();
});

test("withheld item validation shows an unverified draft without answer controls", async ({ page }) => {
  await mockPractice(page, { language: "en", category: "LR" });
  await page.route("**/api/leet/jobs/job", route => route.fulfill({ json: {
    id: "job", sessionId: null, status: "withheld", reason: "itemValidation", completed: 0, count: 1,
    cost: { usd: 0.01, complete: true }, createdAt: Date.now(), category: "LR", language: "en", format: "LEET",
  } satisfies Job }));
  await page.route("**/api/leet/jobs/job/draft", route => route.fulfill({ json: { copy: {
    language: "en", category: "LR", adapted: true, format: "LEET", directions: "Choose the best answer.",
    passages: [{ label: "", blocks: [{ kind: "text", id: "p1", text: "The museum keeps a catalogue.", label: "" }] }],
    items: [{ id: "q1", number: 1, stem: "What does the museum keep?", statements: [], display: [],
      choices: [..."①②③④⑤"].map((label, i) => ({ index: i + 1, label, text: `Option ${i + 1}` })) }],
  } } }));
  await page.goto("/leet/jobs/job");
  await expect(page.getByText(/questions failed checks/)).toBeVisible();
  await expect(page.getByRole("heading", { name: /unverified.*draft/i })).toBeVisible();
  await expect(page.getByText("The museum keeps a catalogue.")).toBeVisible();
  await expect(page.getByRole("button", { name: /show answer/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open practice" })).toHaveCount(0);
});

test("a saved quiz can be deleted from practice history after confirmation", async ({ page }) => {
  await mockPractice(page, { language: "en", category: "LR" });
  let deleted = false;
  await page.route("**/api/leet/sessions", route => route.fulfill({ json: {
    results: deleted ? [] : [{ id: "job", sessionId: "saved", status: "ready", reason: null,
      completed: 1, count: 1, cost: { usd: 0, complete: true }, createdAt: Date.now(),
      category: "LR", language: "en", format: "LEET" } satisfies Job],
    cursor: null, latest: deleted ? null : { sessionId: "saved", itemId: "q1" },
  } }));
  await page.route("**/api/leet/sessions/saved", route => {
    expect(route.request().method()).toBe("DELETE");
    deleted = true;
    return route.fulfill({ status: 204 });
  });
  await page.goto("/leet");
  const remove = page.getByRole("button", { name: "Delete quiz" });
  page.once("dialog", dialog => dialog.dismiss());
  await remove.click();
  await expect(remove).toBeVisible();
  expect(deleted).toBe(false);
  page.once("dialog", dialog => dialog.accept());
  await remove.click();
  await expect(page.getByText("No practice yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Latest question" })).toHaveCount(0);
  expect(deleted).toBe(true);
});

for (const width of [320, 390, 768, 1280]) {
  test(`timed Korean mock at ${width}px hides review until submission`, async ({ page }) => {
    await page.setViewportSize({ width, height: 830 });
    await page.route("**/api/auth/me", route => route.fulfill({ json: { authEnabled: false, authenticated: true, user: null } }));
    await page.route("**/api/english/vocabulary/availability", route => route.fulfill({ json: { available: false } }));
    await page.route("**/api/languages/", route => route.fulfill({ json: [] }));
    let startedAt: number | null = null, lockedAt: number | null = null, revision = 0;
    const slots = Array.from({ length: 40 }, (_, i) => `s${String(i + 1).padStart(2, "0")}`);
    const answers: Record<string, number> = {};
    const flags: Record<string, boolean> = {};
    const view = () => ({ id: "mock-ui", status: "ready", reason: null, createdAt: Date.now(), count: 40, completed: 40,
      minutes: 125, language: "ko", cost: { usd: 0, complete: true }, slots, startedAt, lockedAt, serverNow: Date.now(),
      deadline: startedAt && startedAt + 125 * 60_000, answers, flags, revision,
      attempt: lockedAt ? "locked" : startedAt ? "open" : null,
      counts: lockedAt ? { correct: 1, incorrect: 0, omitted: 39 } : null });
    await page.route("**/api/leet/mocks/**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/start")) startedAt ??= Date.now();
      if (path.endsWith("/submit")) { lockedAt = Date.now(); revision++; }
      if (/\/(answers|flags)\//.test(path)) {
        const body = route.request().postDataJSON();
        expect(body.revision).toBe(revision++);
        const slot = path.split("/").at(-1)!;
        if ("index" in body) answers[slot] = body.index; else flags[slot] = body.flagged;
        return route.fulfill({ json: { revision } });
      }
      if (path.includes("/items/")) {
        expect(startedAt).toBeTruthy();
        const slot = path.split("/").at(-1)!;
        return route.fulfill({ json: { copy: { language: "ko", category: "LR", format: "LEET", adapted: false, directions: "하나를 고르시오.",
          passages: [{ label: "", blocks: [{ kind: "text", id: "rule", label: "[규정]", text: "다음 기준은 신청의 두 단계에 각각 적용된다. ".repeat(12) },
            { kind: "table", id: "tbl", label: "비교 자료", columns: ["조건", "결과"], rows: [{ id: "r", cells: [
              { id: "a", text: "적용" }, { id: "b", text: "허용" },
            ] }] }] }], items: [{ id: slot, number: slots.indexOf(slot) + 1, stem: "다음 설명 중 가장 적절한 것은?",
            display: [], statements: [], choices: [..."①②③④⑤"].map((label, i) => ({ label, index: i + 1,
              text: i === 0 ? "(㉠ + ㉡) → ㉢" : `다른 관계 ${i}` })) }] },
          ...(lockedAt ? { explanation: { itemId: slot, index: 1, reason: "판단의 근거", evidence: [{ ref: "rule", quote: "다음 기준" }],
            choices: [], judgments: [] } } : {}) } });
      }
      return route.fulfill({ json: view() });
    });
    await page.goto("/leet/mocks/mock-ui");
    await expect(page.getByRole("button", { name: "Start the 125-minute timer" })).toBeVisible();
    await expect(page.getByRole("radio")).toHaveCount(0);
    await page.getByRole("button", { name: "Start the 125-minute timer" }).click();
    await expect(page.getByRole("timer")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Question navigator" }).getByRole("button")).toHaveCount(40);
    await expect(page.getByRole("heading", { name: /다음 설명/ })).toBeFocused();
    await expect(page.getByRole("table", { name: "비교 자료" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Show Answer" })).toHaveCount(0);
    await page.getByRole("radio").first().focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("radio").first()).toBeChecked();
    await page.getByRole("button", { name: "Flag for review", exact: true }).click();
    await expect(page.getByRole("button", { name: "Remove flag", exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("radio").first()).toBeChecked();
    await expect(page.getByRole("button", { name: "Remove flag", exact: true })).toBeVisible();
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Submit mock" }).click();
    await expect(page.getByText("Correct 1 · Incorrect 0 · Omitted 39")).toBeVisible();
    await expect(page.getByText("판단의 근거")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
