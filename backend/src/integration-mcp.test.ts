import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createIntegrationMcp } from './integrations/mcp.js';

const legacyNames = [
  'list_english_word_groups', 'search_english_words', 'get_english_word', 'create_english_word', 'update_english_word',
  'delete_english_word', 'get_connection_profile', 'search_words', 'get_word', 'create_word', 'update_word', 'delete_word',
  'search_grammar', 'get_grammar', 'create_grammar', 'update_grammar', 'delete_grammar', 'list_groups', 'create_group',
  'create_external_article', 'get_article_vocabulary', 'change_item_groups', 'get_operation', 'list_operations', 'retry_operation',
];
const sharedNames = ['search_vocabulary', 'get_vocabulary', 'create_vocabulary', 'update_vocabulary', 'delete_vocabulary'];

test('MCP negotiates schemas, enforces authorization per call and hides internal errors', async () => {
  let allowed = false;
  let calls = 0;
  const server = createIntegrationMcp({ id: 'owner', connectionId: 'conn', scopes: ['vocab.read'] }, {
    authorize: async (_principal, scopes) => allowed && scopes.every(scope => scope === 'vocab.read'),
    execute: async (_name, input) => { calls++; if ((input as { itemId: string }).itemId === 'limited') throw Object.assign(new Error('secret'),{code:'RATE_LIMITED'}); if ((input as { itemId: string }).itemId === 'bad') throw new Error('secret'); return { id: 'zh-001' }; },
  });
  const client = new Client({ name: 'integration-test', version: '1.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  try {
    const list = await client.listTools();
    assert.deepEqual(list.tools.map(tool => tool.name).sort(), [...legacyNames, ...sharedNames].sort());
    assert.equal(client.getServerVersion()?.name, 'vocab-trainer');
    const article = list.tools.find(tool => tool.name === 'create_external_article')!;
    assert.equal(article.inputSchema.type, 'object');
    assert.equal(article.inputSchema.additionalProperties, false);
    assert.deepEqual(article._meta?.securitySchemes, [{ type: 'oauth2', scopes: ['articles.write'] }]);
    const candidates = list.tools.find(tool => tool.name === 'get_article_vocabulary')!;
    assert.equal(candidates.annotations?.readOnlyHint, true);
    assert.deepEqual(candidates._meta?.securitySchemes, [{ type: 'oauth2', scopes: ['vocab.read'] }]);
    for (const name of sharedNames) {
      const tool = list.tools.find(tool => tool.name === name)!;
      assert.equal(tool.inputSchema.type, 'object');
      assert.equal(tool.inputSchema.additionalProperties, false);
      assert.ok(tool.inputSchema.required?.includes('language'));
      assert.deepEqual((tool.inputSchema.properties?.language as { enum: string[] }).enum, ['en', 'zh']);
      assert.equal(tool.annotations?.readOnlyHint, /^(get|search)/.test(name));
      assert.equal(tool.annotations?.destructiveHint, /^(update|delete)/.test(name));
    }
    const sharedSearch = list.tools.find(tool => tool.name === 'search_vocabulary')!;
    assert.deepEqual(sharedSearch._meta?.securitySchemes, [{ type: 'oauth2', scopes: [] }]);
    assert.deepEqual(sharedSearch._meta?.['vocab-trainer/scopesByLanguage'], { en: ['english.read'], zh: ['vocab.read'] });
    assert.equal(list.tools.find(tool => tool.name === 'delete_word')?.annotations?.destructiveHint, true);
    assert.equal((await client.callTool({ name: 'get_word', arguments: { itemId: 'zh-001' } })).isError, true);
    assert.equal(calls, 0);
    allowed = true;
    assert.deepEqual((await client.callTool({ name: 'get_word', arguments: { itemId: 'zh-001' } })).structuredContent, { id: 'zh-001' });
    assert.deepEqual((await client.callTool({ name: 'get_vocabulary', arguments: { language: 'zh', itemId: 'zh-001' } })).structuredContent,
      { id: 'zh-001', itemId: 'zh-001', language: 'zh' });
    const beforeDenied = calls;
    for (const args of [{}, { language: 'ja' }, { language: 'en' }, { language: 'en', cursor: 'cursor' }]) {
      assert.equal((await client.callTool({ name: 'get_vocabulary', arguments: { ...args, itemId: 'zh-001' } })).isError, true);
    }
    assert.equal(calls, beforeDenied);
    assert.equal((await client.callTool({ name: 'delete_word', arguments: { itemId: 'zh-001', operationId: 'f6c2e6bc-3189-42e1-93e9-93aefda6c915', expectedVersion: 'v1' } })).isError, true);
    const error = await client.callTool({ name: 'get_word', arguments: { itemId: 'bad' } });
    assert.equal(error.isError, true);
    assert.ok(!JSON.stringify(error).includes('secret'));
    const limited = await client.callTool({ name: 'get_word', arguments: { itemId: 'limited' } });
    assert.equal(limited.isError,true);
    const text = limited.content as {type:string;text:string}[];
    assert.deepEqual(JSON.parse(text[0].text),limited.structuredContent);
    assert.equal((limited.structuredContent as any).error.code,'RATE_LIMITED');
    assert.equal((limited.structuredContent as any).error.retryAfterMs,60000);
    allowed = false;
    assert.equal((await client.callTool({ name: 'get_word', arguments: { itemId: 'zh-001' } })).isError, true);
    assert.equal((await client.callTool({ name: 'get_vocabulary', arguments: { language: 'zh', itemId: 'zh-001' } })).isError, true);
  } finally { await client.close(); await server.close(); }
});

test('Claude vocabulary discovery includes both libraries and leaves grammar out', async () => {
  const scopes = ['vocab.read','vocab.write','english.read','english.write','groups.read','groups.write'];
  const server = createIntegrationMcp({ id: 'owner', connectionId: 'conn', scopes, vocabularyOnly: true }, {
    authorize: async (_principal, required) => required.every(scope => scopes.includes(scope)),
    execute: async () => ({ ok: true }),
  });
  const client = new Client({ name: 'claude-vocabulary-test', version: '1.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  try {
    const names = (await client.listTools()).tools.map(tool => tool.name);
    assert.deepEqual(names.sort(), [...legacyNames.filter(name => !name.endsWith('_grammar')), ...sharedNames].sort());
    assert.match(client.getInstructions() ?? '', /succeeded/);
    for (const name of ['delete_word', 'delete_english_word']) {
      const result = await client.callTool({ name, arguments: {
        itemId: 'fixture', operationId: 'f6c2e6bc-3189-42e1-93e9-93aefda6c915', expectedVersion: 'a'.repeat(64),
      } });
      assert.deepEqual(result.structuredContent, { error: { code: 'FORBIDDEN' } });
    }
  } finally { await client.close(); await server.close(); }
});

test('an English-only grant can read and edit English, with extra scopes for group edits', async () => {
  const scopes = ['english.read', 'english.write'];
  const server = createIntegrationMcp({ id: 'owner', connectionId: 'conn', scopes }, {
    authorize: async (_principal, required) => required.every(scope => scopes.includes(scope)),
    execute: async (action, input) => ({ id: 'en-001', action, input }),
  });
  const client = new Client({ name: 'english-grant-test', version: '1.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  try {
    const itemId = 'en-001';
    const get = (language: string) => client.callTool({ name: 'get_vocabulary', arguments: { language, itemId } });
    assert.deepEqual((await get('en')).structuredContent,
      { id: itemId, itemId, language: 'en', action: 'get_english_word', input: { itemId } });
    assert.equal((await get('zh')).isError, true);
    const args = { language: 'en', itemId, expectedVersion: 'a'.repeat(64), operationId: 'f6c2e6bc-3189-42e1-93e9-93aefda6c915' };
    const update = (patch: Record<string, unknown>) => client.callTool({ name: 'update_vocabulary', arguments: { ...args, patch } });
    assert.equal((await update({ definition: 'New meaning.' })).isError, undefined);
    assert.deepEqual((await update({ groups: ['group-a'] })).structuredContent, { error: { code: 'FORBIDDEN' } });
    scopes.push('groups.read', 'groups.write');
    assert.equal((await update({ groups: ['group-a'] })).isError, undefined);
  } finally { await client.close(); await server.close(); }
});
