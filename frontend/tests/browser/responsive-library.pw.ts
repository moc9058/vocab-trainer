import { expect, test, type Locator, type Page } from "@playwright/test";

const longGroup = "Reading group with a deliberately long name ".repeat(4).trim();
const entry = {
  id: "w", term: "了解", transliteration: "liǎojiě",
  definitions: [{ text: { en: "to understand" } }], topics: [],
  examples: [{
    sentence: "了解情况。",
    translation: { en: "Understand the situation." },
    segments: [{ text: "了解", transliteration: "liǎojiě" }, { text: "情况", transliteration: "qíngkuàng" }],
  }],
};

async function openLibrary(page: Page, groupNames = [longGroup, longGroup]) {
  let word = structuredClone(entry);
  const writes: Partial<typeof entry & { notes: string }>[] = [];
  await page.route(url => url.pathname.startsWith("/api/"), async route => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown;
    switch (path) {
      case "/api/auth/me": json = { authEnabled: false, authenticated: true, user: null }; break;
      case "/api/languages/": json = [{ filename: "chinese.json", language: "Chinese", wordCount: 1, topics: [] }]; break;
      case "/api/vocab/chinese": json = { items: [word], total: 251, page: 1, limit: 50, totalPages: 6 }; break;
      case "/api/vocab/chinese/w":
        if (route.request().method() === "PUT") {
          const body = route.request().postDataJSON();
          writes.push(body);
          word = { ...word, ...body };
        }
        json = word;
        break;
      case "/api/vocab/chinese/filters": json = { topics: ["Daily life"], levels: ["HSK 2"] }; break;
      case "/api/vocab/chinese/groups":
        json = [{ id: "a", name: groupNames[0], wordIds: ["w"] }, { id: "b", name: groupNames[1], category: "B", wordIds: ["w"] }];
        break;
      case "/api/vocab/chinese/check-terms": json = { existing: {} }; break;
      case "/api/vocab/chinese/drafts": json = []; break;
      case "/api/progress/chinese": json = { words: {} }; break;
      case "/api/grammar/chinese/groups": json = []; break;
      case "/api/translation/history": json = { entries: [], total: 0 }; break;
      default: await route.fulfill({ status: 404, json: { error: "Not found" } }); return;
    }
    await route.fulfill({ json });
  });
  await page.goto("/chinese/browse");
  await expect(page.getByRole("button", { name: /^了解/ })).toBeVisible();
  return writes;
}

async function bounds(control: Locator, minimum = 44) {
  await expect(control).toBeVisible();
  const box = (await control.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(minimum);
  return box;
}

async function noPageOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
}

for (const width of [320, 390, 768, 1280]) {
  test(`library rows and segment editing reflow at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    const writes = await openLibrary(page);
    const opener = page.getByRole("button", { name: /^了解/ });
    await bounds(opener);
    await noPageOverflow(page);
    await testInfo.attach("collapsed library", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
    await opener.click({ position: { x: 2, y: 2 } });
    await expect(opener).toHaveAttribute("aria-expanded", "true");
    for (const category of ["A", "B"]) {
      const group = page.getByText(`Group ${category} · ${longGroup}`, { exact: true }).filter({ visible: true });
      await expect(group).toBeVisible();
      expect(await group.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await bounds(page.getByRole("button", { name: "Edit Word", exact: true }));
    await bounds(page.getByRole("button", { name: "Next", exact: true }));
    await page.getByRole("button", { name: "Edit example segments" }).click();
    const merge = page.getByRole("button", { name: "Merge segments and unlink" });
    await bounds(merge);
    await merge.click({ position: { x: 2, y: 2 } });
    await expect(opener).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("button", { name: "Edit pinyin: 了解情况" }).click();
    const pinyin = page.getByRole("textbox", { name: "Edit pinyin" });
    await pinyin.fill("");
    const tone = page.getByRole("button", { name: "ǎ", exact: true });
    await bounds(tone);
    await tone.click({ position: { x: 2, y: 2 } });
    await expect(pinyin).toHaveValue("ǎ");
    const save = page.getByRole("button", { name: "Save", exact: true });
    const cancel = page.getByRole("button", { name: "Cancel", exact: true });
    const saveBox = await bounds(save);
    const cancelBox = await bounds(cancel);
    expect(saveBox.x - cancelBox.x - cancelBox.width).toBeGreaterThanOrEqual(8);
    await noPageOverflow(page);
    await testInfo.attach("expanded library", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
    await save.click({ position: { x: 2, y: 2 } });
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].examples?.[0].segments).toEqual([{ text: "了解情况", transliteration: "ǎ" }]);
    await expect(opener).toHaveAttribute("aria-expanded", "true");
  });
}

for (const [width, maximum] of [[320, 440], [390, 380], [768, 380], [1280, 340]]) {
  test(`the first matching term starts above ${maximum}px at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await openLibrary(page, ["Daily vocabulary", "Reading group"]);
    const term = page.getByRole("button", { name: /^了解/ });
    await expect(page.getByText("Group B · Reading group", { exact: true }).filter({ visible: true })).toBeVisible();
    expect((await bounds(term)).y).toBeLessThanOrEqual(maximum);
    await noPageOverflow(page);
    if (width === 390) {
      await info.attach("browse 390", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
    }
    if (width < 896) await page.getByRole("button", { name: "Filters", exact: true }).click();
    const topic = page.getByRole("combobox", { name: "Topic", exact: true });
    expect((await bounds(topic)).height).toBeLessThanOrEqual(48);
    await topic.selectOption("Daily life");
    if (width < 896) await expect(page.getByRole("button", { name: "Filters (1)", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(topic).toHaveValue("");
    await term.click();
    const destination = page.getByRole("combobox", { name: "Destination group for 情况" });
    await bounds(destination);
  });
}

test("the short edit dialog keeps its footer reachable and returns focus on save and Escape", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 320, height: 350 });
  const writes = await openLibrary(page);
  const search = page.waitForResponse(response => new URL(response.url()).searchParams.get("search") === "了解");
  await page.getByPlaceholder("Search words...").fill("了解");
  await search;
  await page.keyboard.press("Escape");
  const row = page.getByRole("button", { name: /^了解/ });
  await row.press("Enter");
  const edit = page.getByRole("button", { name: "Edit Word", exact: true });
  await edit.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Edit Word" });
  await expect(dialog).toBeVisible();
  const notes = dialog.getByRole("textbox", { name: "Notes" });
  await notes.fill("Saved from the last field");
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  const box = await bounds(save);
  expect(box.y + box.height).toBeLessThanOrEqual(350);
  // macOS WebKit uses Option-Tab to include buttons in keyboard traversal.
  const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
  await page.keyboard.press(tab);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press(tab);
  await expect(save).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  expect(writes).toEqual([expect.objectContaining({ notes: "Saved from the last field" })]);
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
});

test("browse navigation wraps complete Japanese and Korean action labels", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 650 });
  await openLibrary(page);
  for (const code of ["ja", "ko"]) {
    await page.locator(".interface-language-compact").selectOption(code);
    await noPageOverflow(page);
    const actions = await page.getByRole("button").filter({ visible: true }).evaluateAll(buttons =>
      buttons.map(button => ({ content: button.textContent?.trim(), width: button.getBoundingClientRect().width,
        height: button.getBoundingClientRect().height, clipped: button.scrollWidth > button.clientWidth + 1 })),
    );
    expect(actions.filter(action => action.width < 44 || action.height < 44 || action.clipped)).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem("uiLanguage"))).toBe(code);
  }
});

test("worksheet controls reflow on screen and disappear in print", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 650 });
  await page.addInitScript(() => { window.print = () => {}; });
  await page.route("**/api/quiz/sample", route => route.fulfill({ json: { words: [entry, { ...entry, id: "w2" }] } }));
  await page.goto("/tests/browser/harness.html?mode=worksheet");
  const print = page.locator(".ws-controls button.primary");
  await expect(print).toBeEnabled();
  await bounds(print);
  await noPageOverflow(page);
  await page.emulateMedia({ media: "print" });
  await expect(print).toBeHidden();
  await expect(page.locator(".ws-rows")).toHaveCSS("column-count", "2");
  await expect(page.locator(".ws-rows > li")).toHaveCount(2);
});

test("Google sign-in keeps its target size and readable desktop width", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route("**/api/auth/me", route =>
    route.fulfill({ json: { authEnabled: true, authenticated: false, user: null } }),
  );
  await page.goto("/");
  const signIn = page.getByRole("button", { name: /Sign in with Google/i });
  expect((await bounds(signIn)).width).toBeLessThanOrEqual(384);
  await page.setViewportSize({ width: 320, height: 650 });
  expect((await bounds(signIn)).width).toBeLessThanOrEqual(320);
  await noPageOverflow(page);
});
