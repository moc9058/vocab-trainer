import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseToolInput, requestHash, inputJsonSchema, resolveVocabularyCall, toolSchemas } from './integrations/contracts.js';
const operationId = 'f6c2e6bc-3189-42e1-93e9-93aefda6c915';
const base = { operationId, word: { term: '后悔' } };
test('strict registration rejects retired/server fields rather than stripping them', () => {
  assert.equal(parseToolInput('create_word', base).word.term, '后悔');
  for (const field of ['id', 'language', 'partOfSpeech', 'flag', 'exampleIds']) {
    assert.throws(() => parseToolInput('create_word', { ...base, word: { ...base.word, [field]: 'bad' } }));
  }
  assert.throws(() => parseToolInput('create_word', { ...base, word: { term: '   ' } }));
  assert.throws(() => parseToolInput('create_word', { ...base, word: { term: '后悔', notes: '字'.repeat(23000) } }));
});
test('group cardinality, language anchors and deliberate grammar duplication', () => {
  assert.throws(() => parseToolInput('create_word', { ...base, targets: { groupAIds: ['a', 'b'] } }));
  assert.throws(() => parseToolInput('create_word', { ...base, targets: { groupAIds: ['a'], groupBIds: ['a'] } }));
  const grammar = { statement: '把+O+V', descriptions: [{ partOfSpeech: '', text: { ko: '  사용자 설명  ' } }] };
  assert.equal(parseToolInput('create_grammar', { operationId, grammar }).grammar.descriptions[0].text.ko, '  사용자 설명  ');
  assert.throws(() => parseToolInput('create_grammar', { operationId, grammar, allowDuplicateStatement: true }));
  assert.throws(() => parseToolInput('create_grammar', { operationId, grammar: { ...grammar, descriptions: [{ partOfSpeech: '', text: { en: 'only English' } }] } }));
});
test('patches require versions and reject contradictory ownership/translation edits', () => {
  const update = { operationId, itemId: 'zh-001', expectedVersion: 'v1' };
  assert.throws(() => parseToolInput('update_word', { ...update, patch: {} }));
  assert.throws(() => parseToolInput('update_word', { ...update, patch: { exampleChanges: { add: [], replaceOwned: [] } } }));
  assert.throws(() => parseToolInput('delete_word', { operationId, itemId: '../secret', expectedVersion: 'v1' }));
  assert.throws(() => parseToolInput('change_item_groups', { ...update, kind: 'word', groupAIds: [] }));
  const parsed = parseToolInput('update_word', { ...update, patch: { definitionTextUpdates: [{ index: 0, language: 'ko', text: '후회하다' }] } });
  assert.equal(parsed.patch.definitionTextUpdates![0].text, '후회하다');
});
test('request hashes normalize object order but distinguish action, meanings and group targets', () => {
  assert.equal(requestHash('create_word', base), requestHash('create_word', { word: { term: ' 后悔 ' }, operationId }));
  assert.notEqual(requestHash('create_word', base), requestHash('create_word', { ...base, targets: { groupAIds: ['a'] } }));
});
test('all published tool inputs export JSON schemas', () => {
  for (const name of Object.keys(toolSchemas) as (keyof typeof toolSchemas)[]) assert.equal(inputJsonSchema(name).type, 'object');
});

test('shared vocabulary resolves to canonical inputs and rejects mismatched language fields', () => {
  const chinese = resolveVocabularyCall('create_vocabulary', { language: 'zh', operationId, entry: { term: ' 后悔 ' } });
  assert.equal(chinese.action, 'create_word');
  assert.equal(requestHash(chinese.action, chinese.input), requestHash('create_word', base));
  const english = { operationId, entry: { word: 'table', groups: ['a'], exampleSentences: [' ', 'An example.'] } };
  const create = resolveVocabularyCall('create_vocabulary', { language: 'en', ...english });
  assert.equal(create.action, 'create_english_word');
  assert.equal(requestHash(create.action, create.input), requestHash('create_english_word', english));
  assert.notEqual(requestHash(chinese.action, chinese.input), requestHash(create.action, create.input));
  assert.deepEqual(resolveVocabularyCall('search_vocabulary', { language: 'zh' }).input, parseToolInput('search_words', {}));
  assert.deepEqual(resolveVocabularyCall('search_vocabulary', { language: 'en' }).input, parseToolInput('search_english_words', {}));
  for (const args of [{}, { language: 'ja' }, { language: 'en', match: 'contains' }, { language: 'zh', query: '' }]) {
    assert.throws(() => resolveVocabularyCall('search_vocabulary', args), { code: 'VALIDATION_ERROR' });
  }
  assert.throws(() => resolveVocabularyCall('get_vocabulary', { language: 'en', itemId: 'word', cursor: 'cursor' }));
  assert.throws(() => resolveVocabularyCall('create_vocabulary', { language: 'en', ...english, targets: {} }));
  assert.throws(() => resolveVocabularyCall('create_vocabulary', { language: 'zh', ...english }));
  assert.throws(() => resolveVocabularyCall('update_vocabulary', {
    language: 'zh', operationId, itemId: 'word', expectedVersion: 'v1', patch: { groups: ['a'] },
  }));
  assert.throws(() => resolveVocabularyCall('delete_vocabulary', { language: 'en', operationId, itemId: 'word', expectedVersion: 'v1' }));
});
