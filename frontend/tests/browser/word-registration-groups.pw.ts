import { test, expect } from '@playwright/test';

test('word API transport sends explicit A and B targets without stripping them', async ({ page }) => {
  let submitted: unknown;
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/vocab/chinese/smart-add') {
      submitted = route.request().postDataJSON();
      await route.fulfill({ status: 201, json: { id: 'created', term: '后悔', definitions: [], examples: [], topics: [] } });
    } else if (path === '/api/auth/me') await route.fulfill({ json: { authEnabled: false, authenticated: true, user: null } });
    else if (path === '/api/languages/') await route.fulfill({ json: [] });
    else await route.fulfill({ status: 404, json: { error: 'Not found' } });
  });
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { smartAddWord } = await import('/src/api/vocab.ts');
    return smartAddWord('chinese', { term: '后悔', groupIds: ['chosen-a'], groupBIds: ['chosen-b'] });
  });
  expect(result.id).toBe('created');
  expect(submitted).toEqual({ term: '后悔', groupIds: ['chosen-a'], groupBIds: ['chosen-b'] });
});

test('word add submits a flat example list and shows the saved meaning for each sentence', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const examples = [
    { id: 'rice', sentence: '他在打米。', translation: '' },
    { id: 'ball', sentence: '他喜欢打球。', translation: '' },
  ];
  const word = { id: 'created', term: '打', topics: [], examples, definitions: [
    { text: { en: 'to thresh' }, exampleIds: ['rice'] },
    { text: { en: 'to play a ball game' }, exampleIds: ['ball'] },
  ] };
  let submitted: unknown;
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/vocab/chinese/smart-add') {
      submitted = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: word });
    }
    const replies: Record<string, unknown> = {
      '/api/auth/me': { authEnabled: false, authenticated: true, user: null },
      '/api/languages/': [{ filename: 'chinese.json', language: 'Chinese', wordCount: 1, topics: [] }],
      '/api/vocab/chinese': { items: submitted ? [word] : [], total: submitted ? 1 : 0, page: 1, totalPages: 1 },
      '/api/vocab/chinese/created': word,
      '/api/vocab/chinese/filters': { topics: [], levels: [] },
      '/api/vocab/chinese/groups': [{ id: 'a', name: 'Library', wordIds: submitted ? [word.id] : [] }],
      '/api/vocab/chinese/drafts': [],
      '/api/progress/chinese': { words: {} },
    };
    return path in replies ? route.fulfill({ json: replies[path] }) : route.fulfill({ status: 404, json: { error: 'Not found' } });
  });
  await page.goto('/chinese/browse');
  await page.getByRole('button', { name: '+ Add Word', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Add Word' });
  await expect(form.getByPlaceholder('Definition', { exact: true })).toBeHidden();
  await form.getByRole('checkbox', { name: 'In Group B', exact: true }).check();
  await form.getByRole('combobox', { name: 'Term' }).fill('打');
  await form.getByRole('textbox', { name: 'Sentence 1', exact: true }).fill(examples[0].sentence);
  await form.getByRole('button', { name: 'Add Example' }).click();
  await form.getByRole('textbox', { name: 'Sentence 2', exact: true }).fill(examples[1].sentence);
  await form.getByRole('button', { name: 'Add Word', exact: true }).click();
  await expect.poll(() => submitted).toEqual({ term: '打', groupIds: ['a'], inGroupB: true,
    examples: examples.map(({ sentence, translation }) => ({ sentence, translation })) });
  await page.reload();
  await page.getByText('打', { exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: examples[0].sentence })).toContainText('to thresh');
  await expect(page.getByRole('listitem').filter({ hasText: examples[1].sentence })).toContainText('to play a ball game');
});
