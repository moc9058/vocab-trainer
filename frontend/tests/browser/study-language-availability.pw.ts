import { test, expect, type Page } from '@playwright/test';

const languages = [
  { filename: 'english.json', language: 'English', wordCount: 12, topics: [] },
  { filename: 'chinese.json', language: 'Chinese', wordCount: 25, topics: [] },
];
const pauseTitle = 'The English version is temporarily unavailable';

async function mockApp(page: Page, ready = false) {
  const requests: string[] = [];
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path === '/api/auth/me') await route.fulfill({ json: { authEnabled: false, authenticated: true, user: null } });
    else if (path === '/api/english/vocabulary/availability') await route.fulfill({ json: { ready } });
    else if (path === '/api/languages/') await route.fulfill({ json: languages });
    else if (path === '/api/translation/history') await route.fulfill({ json: { entries: [], total: 0 } });
    else await route.fulfill({ status: 404, json: { error: 'Not found' } });
  });
  return requests;
}

test('selectors disable English and keyboard navigation still opens Chinese', async ({ page }) => {
  await mockApp(page);
  await page.goto('/');
  const english = page.getByRole('button', { name: /English.*Temporarily unavailable/ });
  await expect(english).toBeDisabled();
  const chinese = page.getByRole('button', { name: /Chinese/ });
  await expect(chinese).toBeEnabled();
  await page.getByRole('button', { name: 'Settings' }).focus();
  await page.keyboard.press('Tab');
  await expect(chinese).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/chinese$/);
  await expect(page.getByRole('heading', { name: pauseTitle })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'EN', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'JA', exact: true }).click();
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.getByRole('link', { name: /Languages/ })).toBeVisible();

  await page.goto('/tests/browser/harness.html?mode=language-select');
  await expect(page.getByRole('button', { name: /English.*Temporarily unavailable/ })).toBeDisabled();
  await page.getByRole('button', { name: /Chinese/ }).click();
  await expect(page).toHaveTitle('chinese');
});

test('all English child routes stop before session recovery or learning reads', async ({ page }) => {
  const requests = await mockApp(page);
  for (const path of ['', '/quiz', '/grammar-quiz', '/combined-quiz', '/mixed-quiz', '/import-quiz-a', '/import-quiz-b', '/browse', '/grammar', '/import', '/translation', '/speaking-writing', '/expression-quiz', '/expression-recall', '/expressions', '/flagged', '/print-worksheet']) {
    await page.goto(`/english${path}`);
    await expect(page.getByRole('heading', { name: pauseTitle })).toBeVisible();
  }
  for (const path of ['/en/quiz', '/EN/import', '/English/browse', '/%65nglish/quiz']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: pauseTitle })).toBeVisible();
  }
  await page.reload();
  await expect(page.getByRole('heading', { name: pauseTitle })).toBeVisible();
  expect(requests.every(path => ['/api/auth/me', '/api/english/vocabulary/availability'].includes(path))).toBe(true);
  await page.getByRole('link', { name: /Languages/ }).click();
  await expect(page.getByRole('button', { name: /English/ })).toBeDisabled();
  await page.goBack();
  await expect(page.getByRole('heading', { name: pauseTitle })).toBeVisible();
});

test('Chinese translation still offers English and retains English settings', async ({ page }) => {
  await mockApp(page);
  await page.goto('/chinese/translation');
  await expect(page.getByRole('button', { name: 'English', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await expect(page.getByRole('heading', { name: pauseTitle })).toHaveCount(0);
});

test('English queued answers survive pause/home navigation and retry serially with unload protection', async ({ page }) => {
  await mockApp(page);
  let online = false;
  const saved: string[] = [];
  await page.route('**/api/quiz/answer', async route => {
    if (!online) { await route.abort(); return; }
    saved.push(route.request().postDataJSON().wordId);
    await route.fulfill({ json: { session: {} } });
  });
  await page.goto('/english/quiz');
  await expect(page.getByRole('heading', { name: pauseTitle })).toBeVisible();
  await page.evaluate(async () => {
    const modulePath = '/src/utils/answerOutbox.ts';
    const { enqueueAnswer } = await import(modulePath);
    enqueueAnswer({ domain: 'word', sessionId: 'english', wordId: 'one', correct: true });
    enqueueAnswer({ domain: 'word', sessionId: 'english', wordId: 'two', correct: false });
  });
  await expect(page.getByRole('button', { name: '2 answers not yet saved', exact: true })).toBeVisible();
  const prevented = () => page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(await prevented()).toBe(true);
  await page.getByRole('link', { name: /Languages/ }).click();
  await expect(page.getByRole('button', { name: /English/ })).toBeDisabled();
  expect(await prevented()).toBe(true);
  await page.goBack();
  await expect(page.getByRole('button', { name: '2 answers not yet saved', exact: true })).toBeVisible();
  online = true;
  await page.getByRole('button', { name: '2 answers not yet saved', exact: true }).click();
  await expect.poll(() => saved).toEqual(['one', 'two']);
  await expect(page.getByRole('status')).toHaveCount(0);
  expect(await prevented()).toBe(false);
});

test('pause screen reports permanently rejected answers and allows acknowledgment', async ({ page }) => {
  await mockApp(page);
  await page.route('**/api/quiz/answer', route => route.fulfill({ status: 403, json: { error: 'Rejected' } }));
  await page.goto('/english');
  await expect(page.getByRole('heading', { name: pauseTitle })).toBeVisible();
  await page.evaluate(async () => {
    const modulePath = '/src/utils/answerOutbox.ts';
    const { enqueueAnswer } = await import(modulePath);
    enqueueAnswer({ domain: 'word', sessionId: 'english', wordId: 'one', correct: true });
  });
  await page.getByRole('button', { name: "1 answers couldn't be saved", exact: true }).click();
  await expect(page.getByRole('status')).toHaveCount(0);
});

for (const [lang, title] of [['ja', '英語版は機能改修のため一時停止中です'], ['ko', '영어 버전은 기능 개편을 위해 일시 중지되었습니다']]) {
  test(`pause notice is translated in ${lang}`, async ({ page }) => {
    await mockApp(page);
    await page.addInitScript(lang => localStorage.setItem('uiLanguage', lang), lang);
    await page.goto('/english');
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  });
}

for (const width of [390, 1200]) {
  test(`English vocabulary CRUD through selectors and bookmarks at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const requests = await mockApp(page, true);
    const root = '/api/english/vocabulary';
    let record: any;
    let attempts = 0;
    const operationIds: string[] = [];
    const meanings = { en: 'Defer consideration.', ko: '심의를 연기하다.', ja: '審議を延期する。' };
    await page.route(url => url.pathname === root || url.pathname === `${root}/fixture`, async route => {
      const { method, postDataJSON } = { method: route.request().method(), postDataJSON: () => route.request().postDataJSON() };
      const collection = new URL(route.request().url()).pathname === root;
      if (method === 'GET' && collection) return route.fulfill({ json: { items: record ? [record] : [], total: record ? 1 : 0, after: null } });
      if (method === 'GET') return record ? route.fulfill({ json: record }) : route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
      const body = postDataJSON();
      if (method === 'POST') {
        attempts++;
        operationIds.push(body.operationId);
        if (attempts === 1) return route.fulfill({ status: 503, json: { code: 'ENGLISH_GENERATION_FAILED', retryable: true } });
        expect(body.entry).toEqual({ word: 'table', exampleSentences: ['They tabled it.', 'She tabled an amendment.'], groups: ['english-a'] });
        record = { id: 'fixture', version: 'version-1', entry: { word: 'table', groups: ['english-a'], senses: [{ definition: meanings, exampleSentences: ['They tabled it.'] }],
          unassignedExampleSentences: ['She tabled an amendment.'] } };
        return route.fulfill({ status: 201, json: record });
      }
      expect(body.expectedVersion).toBe(record.version);
      if (method === 'PATCH') {
        expect(body.patch).toEqual({ senses: [
          { definition: 'Present for consideration.', exampleSentences: ['She tabled an amendment.'] },
          { definition: { ...meanings, ko: '안건을 보류하다.' }, exampleSentences: ['They tabled it.'] },
        ], unassignedExampleSentences: [] });
        record = { ...record, version: 'version-2', entry: { ...record.entry, ...body.patch } };
        return route.fulfill({ json: record });
      }
      record = undefined;
      return route.fulfill({ status: 204 });
    });
    await page.route('**/api/vocab/english/groups', route =>
      route.fulfill({ json: [{ id: 'english-a', name: 'Main', category: 'A' }] }));
    await page.goto('/');
    await page.getByRole('button', { name: /English/ }).click();
    await expect(page).toHaveURL(/\/english\/vocabulary$/);
    await page.goto('/en/browse');
    await expect(page).toHaveURL(/\/english\/vocabulary$/);
    await page.getByRole('link', { name: 'Add word' }).click();
    await page.getByRole('textbox', { name: /Word or phrase/ }).fill('table');
    await expect(page.getByRole('textbox', { name: 'Definition 1' })).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Sentence 1', exact: true }).fill('They tabled it.');
    await page.getByRole('button', { name: 'Add sentence' }).click();
    await page.getByRole('textbox', { name: 'Sentence 2', exact: true }).fill('She tabled an amendment.');
    await page.getByRole('checkbox', { name: 'A · Main' }).check();
    await page.getByRole('button', { name: 'Add word', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Generation failed');
    await page.getByRole('link', { name: 'Edit submission' }).click();
    await expect(page.getByRole('textbox', { name: /Word or phrase/ })).toHaveValue('table');
    await expect(page.getByRole('textbox', { name: 'Sentence 2', exact: true })).toHaveValue('She tabled an amendment.');
    await expect(page.getByRole('checkbox', { name: 'A · Main' })).toBeChecked();
    await page.getByRole('button', { name: 'Add word', exact: true }).click();
    await page.getByRole('link', { name: 'Open word', exact: true }).click();
    expect(operationIds[0]).toBe(operationIds[1]);
    await expect(page.getByRole('heading', { name: 'table', exact: true })).toBeVisible();
    for (const value of Object.values(meanings)) await expect(page.getByText(value, { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Edit word' }).click();
    await page.getByRole('textbox', { name: 'Korean', exact: true }).fill('안건을 보류하다.');
    await page.getByRole('button', { name: 'Add definition' }).click();
    await page.getByRole('textbox', { name: 'Definition 2', exact: true }).fill('Present for consideration.');
    await page.getByRole('combobox', { name: 'Assign to a definition' }).selectOption('1');
    await page.getByRole('button', { name: 'Move up · Definition 2', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('안건을 보류하다.', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Definition 1' }).locator('..')).toContainText('She tabled an amendment.');
    await expect(page.getByRole('heading', { name: 'Definition 2' }).locator('..')).toContainText('They tabled it.');
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Delete word' }).click();
    await expect(page.getByText(/library is empty/)).toBeVisible();
    await page.goto('/english/vocabulary/fixture');
    await expect(page.getByRole('alert')).toContainText('has been deleted');
    await page.goto('/english/grammar-quiz');
    await expect(page.getByRole('heading', { name: pauseTitle })).toBeVisible();
    expect(requests.some(path => path.includes('/quiz/'))).toBe(false);
  });
}

test('English additions require both fields and save in parallel across navigation', async ({ page }) => {
  await mockApp(page, true);
  await page.route('**/api/vocab/english/groups', route =>
    route.fulfill({ json: [{ id: 'english-a', name: 'Main', category: 'A' }] }));
  const received: string[] = [];
  const release = new Map<string, () => void>();
  const records: { id: string; version: string; entry: { word: string } }[] = [];
  const root = '/api/english/vocabulary';
  await page.route(url => url.pathname === root, async route => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: { items: records, total: records.length, after: null } });
    }
    const { entry, operationId } = route.request().postDataJSON();
    received.push(entry.word);
    expect(entry.groups).toEqual(['english-a']);
    await new Promise<void>(resolve => release.set(entry.word, resolve));
    const record = { id: operationId, version: 'version-1', entry };
    records.push(record);
    return route.fulfill({ status: 201, json: record });
  });
  await page.goto('/english/vocabulary/new');
  const term = page.getByRole('textbox', { name: /Word or phrase/ });
  const group = page.getByRole('checkbox', { name: 'A · Main' });
  const add = page.getByRole('button', { name: 'Add word', exact: true });
  await expect(add).toBeDisabled();
  await term.fill('term only');
  await expect(add).toBeDisabled();
  await group.check();
  await term.fill('   ');
  await expect(add).toBeDisabled();
  const words = ['first', 'second', 'third', 'fourth', 'fifth'];
  for (const word of words) {
    await term.fill(word);
    await add.click();
    await expect(term).toHaveValue('');
    await expect(term).toBeFocused();
    await expect(group).toBeChecked();
    await expect(add).toBeDisabled();
  }
  await expect.poll(() => [...received].sort()).toEqual(words.slice(0, 4).sort());
  await expect(page.getByText('fifth · Queued', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Cancel', exact: true }).click();
  await expect(page.getByText('Your English vocabulary library is empty.', { exact: false })).toBeVisible();
  release.get('second')!();
  await expect(page.getByRole('link', { name: 'second', exact: true })).toBeVisible();
  await expect.poll(() => received.length).toBe(5);
  await expect(page.getByText('first · Saving…', { exact: true })).toBeVisible();
  for (const word of words.filter(word => word !== 'second')) release.get(word)!();
  await expect(page.getByText('5 words', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open word', exact: true })).toHaveCount(5);
});

test('an existing English entry without a group can pair its legacy examples', async ({ page }) => {
  await mockApp(page, true);
  const record = { id: 'legacy', version: 'legacy-version', entry: {
    word: 'table', groups: [], unassignedExampleSentences: ['She tabled an amendment.'],
    senses: [{ definition: 'Postpone.', exampleSentences: [] }, { definition: 'Present.', exampleSentences: [] }],
  } };
  await page.route('**/api/vocab/english/groups', route => route.fulfill({ json: [] }));
  await page.route('**/api/english/vocabulary/legacy', async route => {
    if (route.request().method() !== 'PATCH') return route.fulfill({ json: record });
    const { expectedVersion, patch } = route.request().postDataJSON();
    expect(expectedVersion).toBe('legacy-version');
    expect(patch).toEqual({
      senses: [{ definition: 'Postpone.', exampleSentences: [] },
        { definition: 'Present.', exampleSentences: ['She tabled an amendment.'] }],
      unassignedExampleSentences: [],
    });
    Object.assign(record.entry, patch);
    return route.fulfill({ json: { ...record, version: 'updated-version' } });
  });
  await page.goto('/english/vocabulary/legacy/edit');
  await page.getByRole('combobox', { name:'Assign to a definition' }).selectOption('1');
  await page.getByRole('button', { name:'Save', exact:true }).click();
  await expect(page.getByRole('heading', { name:'Definition 2' }).locator('..')).toContainText('She tabled an amendment.');
});

test('English vocabulary quiz starts from the library and persists progress across a reload', async ({ page }) => {
  await mockApp(page, true);
  const questions = [{ wordId: 'one', term: 'table' }, { wordId: 'two', term: 'adjourn' }];
  const { applyWordAnswerLocally } = await import('../../src/utils/quizLocal');
  let session: Parameters<typeof applyWordAnswerLocally>[0] | undefined;
  let empty = true;
  const savedSession = () => ({
    ...session!, questions: session!.questions.map(({ wordId, term, userCorrect }) => ({ wordId, term, userCorrect })),
  });
  await page.route('**/api/english/vocabulary?*', route =>
    route.fulfill({ json: { items: [], total: 0, after: null } }));
  await page.route('**/api/quiz/session/language/english', route =>
    session ? route.fulfill({ json: savedSession() }) : route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/quiz/start', route => {
    expect(route.request().postDataJSON()).toEqual({ language: 'english' });
    if (empty) return route.fulfill({ status: 400, json: { code: 'NO_WORDS' } });
    session = {
      sessionId: 'english', language: 'english', startedAt: '2026-12-10T00:00:00Z',
      reviewedQuestionCount: 0, score: { correct: 0, total: 2 }, status: 'in-progress',
      questions: questions.map(question => ({ ...question, definitions: [] })),
    };
    return route.fulfill({ status: 201, json: savedSession() });
  });
  await page.route('**/api/quiz/hydrate/english', route => route.fulfill({ json: { questions: [
    { ...questions[1], definitions: [{ text: { en: 'End a meeting.' } }] },
    { ...questions[0], englishContent: { senses: [
      { definition: '심의를 연기하다.', exampleSentences: ['They tabled it.'] },
      { definition: 'Present for consideration.', exampleSentences: ['She tabled an amendment.'] },
    ], unassignedExampleSentences: [] } },
  ] } }));
  await page.route('**/api/quiz/answer', route => {
    const { wordId, correct } = route.request().postDataJSON();
    session = applyWordAnswerLocally(session!, wordId, correct);
    return route.fulfill({ json: { session } });
  });

  await page.goto('/en');
  await page.getByRole('link', { name: 'Vocabulary quiz' }).click();
  await expect(page).toHaveURL(/\/english\/quiz$/);
  await page.getByRole('button', { name: 'Start Word Quiz' }).click();
  await expect(page.getByRole('alert')).toHaveText('Add an English word to start a quiz.');
  empty = false;
  await page.getByRole('button', { name: 'Start Word Quiz' }).click();
  await page.getByRole('button', { name: 'Show Answer', exact: true }).click();
  await expect(page.getByText('심의를 연기하다.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Definition 1' }).locator('..')).toContainText('They tabled it.');
  await expect(page.getByRole('heading', { name: 'Definition 2' }).locator('..')).toContainText('She tabled an amendment.');
  await page.getByRole('button', { name: 'Correct', exact: true }).click();
  await expect.poll(() => session?.score.correct).toBe(1);
  await page.goto('/en/quiz');
  await expect(page).toHaveURL(/\/english\/quiz$/);
  await page.getByRole('button', { name: 'Show Answer', exact: true }).click();
  await expect(page.getByText(/End a meeting\./)).toBeVisible();
  await page.getByRole('button', { name: 'Wrong', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Quiz Complete!' })).toBeVisible();
  await expect.poll(() => session?.status).toBe('completed');
  await page.getByRole('link', { name: /English vocabulary/ }).click();
  await expect(page).toHaveURL(/\/english\/vocabulary$/);
});

const studySession = {
  sessionId: 'redesign-fixture', language: 'chinese', status: 'in-progress', startedAt: '2026-12-14T00:00:00Z',
  score: { correct: 0, total: 1 }, initialTotal: 1, domainWeights: { word: 1, grammar: 1 },
  questions: [{ kind: 'word', wordId: 'sample', term: '了解', definitions: [{ text: { en: 'To understand.' } }] }],
};

for (const [width, lang, resume, mixed, word, grammar] of [
  [320, 'en', 'Resume', 'Quiz · Groups A+B', 'Word Quiz', 'Grammar Quiz'],
  [390, 'ja', '再開', 'クイズ · グループA＋B', '単語クイズ', '文法クイズ'],
  [768, 'ko', '재개', '퀴즈 · 그룹 A+B', '단어 퀴즈', '문법 퀴즈'],
  [1280, 'en', 'Resume', 'Quiz · Groups A+B', 'Word Quiz', 'Grammar Quiz'],
] as const) {
  test(`study home exposes each resumable scope at ${width}px in ${lang}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(lang => localStorage.setItem('uiLanguage', lang), lang);
    await mockApp(page);
    await page.route('**/api/*quiz/session/language/chinese', route => route.fulfill({ json: studySession }));
    await page.goto('/');
    const chinese = page.getByRole('button', { name: /Chinese/ });
    await chinese.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/chinese$/);
    for (const scope of [mixed, word, grammar]) {
      const action = page.getByRole('button', { name: `${resume} · ${scope}`, exact: true });
      await expect(action).toBeVisible();
      const box = await action.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(48);
      expect(await action.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(169, 201, 255)');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await info.attach('populated study home', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    if (lang === 'en') {
      await page.getByRole('button', { name: 'Browse Words' }).click();
      await expect(page).toHaveURL(/\/chinese\/browse$/);
    }
  });
}

test('one resumable quiz remains available when another session fails to load', async ({ page }) => {
  await mockApp(page);
  let fail = true;
  await page.route('**/api/quiz/session/language/chinese', route => route.fulfill({ json: studySession }));
  await page.route('**/api/grammar-quiz/session/language/chinese', route =>
    route.fulfill({ status: fail ? 503 : 404, json: {} }));
  await page.goto('/chinese');
  const resume = page.getByRole('button', { name: 'Resume · Word Quiz', exact: true });
  await expect(resume).toBeVisible();
  await page.getByRole('button', { name: 'Grammar', exact: true }).click();
  await expect(resume).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Some study sessions could not be loaded.');
  fail = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(resume).toBeVisible();
});

test('practice subjects are available while the language list recovers', async ({ page }) => {
  await mockApp(page);
  let fail = true;
  await page.route('**/api/languages/', route =>
    fail ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: [] }));
  await page.route('**/api/leet/options', route => route.fulfill({ json: { enabled: true, available: false } }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Could not load study languages.');
  const practice = page.getByRole('region', { name: 'Practice' });
  await expect(practice.getByRole('button', { name: /Mathematics/ })).toBeVisible();
  await expect(practice.getByRole('button', { name: /^LEET/ })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(practice.getByRole('button', { name: /^LEET/ })).toBeVisible();
});

test('Imports starts both article quizzes with their matching pools', async ({ page }) => {
  await mockApp(page);
  await page.route('**/api/import/chinese/sessions', route => route.fulfill({
    json: { sessions: [], pool: { wordIds: ['main', 'sample'], grammarIds: [] } },
  }));
  await page.route('**/api/vocab/chinese/groups', route => route.fulfill({
    json: [{ id: 'group-b', category: 'B', name: 'Reading', wordIds: ['sample'] }],
  }));
  await page.route('**/api/grammar/chinese/groups', route => route.fulfill({ json: [] }));
  await page.route('**/api/import-quiz-*/start', route => {
    const isGroupB = new URL(route.request().url()).pathname.includes('import-quiz-b');
    expect(route.request().postDataJSON().word.wordIds).toEqual(isGroupB ? ['sample'] : ['main', 'sample']);
    return route.fulfill({ json: studySession });
  });
  for (const category of ['A', 'B']) {
    await page.goto('/chinese/import');
    await page.getByRole('button', { name: new RegExp(`Group ${category} Quiz`) }).click();
    await expect(page).toHaveURL(new RegExp(`/chinese/import-quiz-${category.toLowerCase()}$`));
  }
});
