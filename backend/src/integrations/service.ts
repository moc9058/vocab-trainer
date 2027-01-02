import { articleVocabularyCandidates, assertArticleConnection } from './articles.js';
import { chineseArticleWritesEnabled } from '../chinese-article.js';
import { getEnglishWord, listEnglishGroups, listEnglishWords } from '../services/english-vocabulary.js';
import type { Firestore } from '@google-cloud/firestore';
import { createHmac } from 'node:crypto';
import { getWords, getGrammarItems } from '../firestore.js';
import { connectionBound, IntegrationOperationStore, type IntegrationOperation } from './operations.js';
import { operationScopes, type IntegrationDispatcher, type IntegrationPrincipal } from './mcp.js';
import { parseToolInput, type ActionName } from './contracts.js';
import { DomainError, versionOf } from './domain.js';
import { chineseGroupB, chineseGroupBMemberIds, hasChineseGroupB, isChineseGroupBAlias, readChineseGroupBIds } from '../chinese-group-b.js';
import type { LibraryOAuth } from './oauth.js';
type Data = Record<string, any>;
export function operationResult(op: IntegrationOperation) {
  return { operationId: op.operationId, kind: op.action, status: op.status, stage: op.stage, result: op.result ?? null,
    error: op.error ?? null, expiresAt: op.expiresAt, ...(op.status === 'queued' || op.status === 'running' ? { pollAfterMs: 3000 } : {}) };
}
export class LibraryIntegrationService implements IntegrationDispatcher {
  readonly operations: IntegrationOperationStore;
  constructor(readonly db: Firestore, readonly oauth: LibraryOAuth, readonly cursorSecret: string,
    private readonly dispatch: () => Promise<unknown>) { this.operations = new IntegrationOperationStore(db); }
  async authorize(principal: IntegrationPrincipal, scopes: readonly string[]) {
    const live = await this.oauth.principal(principal.connectionId);
    return !!live && live.id === principal.id && scopes.every(s => principal.scopes.includes(s) && live.scopes.includes(s)
      && (!(principal.vocabularyOnly || live.vocabularyOnly) || !s.startsWith('grammar.')));
  }
  private async dispatchAccepted() {
    // Acceptance already committed an outbox entry. Dispatch failure must not
    // turn a durable accepted operation into an ambiguous tool-call error.
    try { await this.dispatch(); } catch { /* The scheduled reconciler retries the outbox. */ }
  }
  private cursor(value: string | undefined, context: unknown): number {
    if (!value) return 0;
    const [offset, signature] = value.split('.');
    if (!/^[0-9]{1,6}$/.test(offset) || signature !== this.sign(Number(offset),context)) throw new DomainError('INVALID_CURSOR');
    return Number(offset);
  }
  private sign(offset: number | string, context: unknown) { return createHmac('sha256',this.cursorSecret).update(JSON.stringify([offset,context])).digest('base64url'); }
  private page<T>(items: T[], offset: number, limit: number, context: unknown, more = offset+limit<items.length) {
    return { items: items.slice(offset,offset+limit), hasMore: more, nextCursor: more ? `${offset+limit}.${this.sign(offset+limit,context)}` : null };
  }
  async execute(name: ActionName, raw: unknown, principal: IntegrationPrincipal): Promise<Record<string,unknown>> {
    const input = parseToolInput(name,raw) as Data;
    if (principal.vocabularyOnly && name === 'list_groups' && input.kind === 'grammar') throw new DomainError('FORBIDDEN');
    if (!await this.authorize(principal,operationScopes(name,input))) throw new DomainError('FORBIDDEN');
    let result: Record<string,unknown>;
    if (name === 'get_connection_profile') result = { library: 'Vocab Trainer shared library', language: 'chinese', connectionId: principal.connectionId, libraries: [
      { language: 'chinese', kinds: principal.vocabularyOnly ? ['word'] : ['word', 'grammar'] }, { language: 'english', kinds: ['word'] },
    ] };
    else if (name === 'get_article_vocabulary') result = await articleVocabularyCandidates(input.lemmas, principal.connectionId, this.oauth.articleReferenceSecret);
    else if (name === 'get_english_word') result = { ...await getEnglishWord(this.db, input.itemId) };
    else if (name === 'list_english_word_groups') {
      const context = [principal.id, principal.connectionId, name, input.category ?? null, input.limit];
      const items = (await listEnglishGroups(this.db)).filter(g => !input.category || g.category === input.category);
      result = this.page(items, this.cursor(input.cursor, context), input.limit, context);
    } else if (name === 'search_english_words') {
      const context = [principal.id, principal.connectionId, name, input.query, input.limit];
      let after: string | undefined;
      if (input.cursor) {
        const [id, signature, extra] = input.cursor.split('.');
        if (extra !== undefined || !/^[A-Za-z0-9_-]{1,200}$/.test(id) || signature !== this.sign(id, context)) {
          throw new DomainError('INVALID_CURSOR');
        }
        after = id;
      }
      const page = await listEnglishWords(this.db, { query: input.query, limit: input.limit, after });
      result = { items: page.items, total: page.total, hasMore: !!page.after,
        nextCursor: page.after ? `${page.after}.${this.sign(page.after, context)}` : null };
    } else if (name === 'get_operation' || name === 'retry_operation') {
      const op = await this.operations.get(principal,input.operationId);
      if (!op || (connectionBound(op.action) && op.connectionId !== principal.connectionId)) throw new DomainError('NOT_FOUND');
      if (!await this.authorize(principal,operationScopes(op.action,op.input as Data))) throw new DomainError('FORBIDDEN');
      if (name === 'retry_operation') {
        if (op.action === 'create_external_article' && !chineseArticleWritesEnabled() && op.status === 'failed') {
          throw new DomainError('ARTICLES_UNAVAILABLE', true);
        }
        await this.operations.retry(principal,input.operationId, op.action === 'create_external_article' ?
          tx => assertArticleConnection(this.db, tx, principal, this.oauth.allowed) : undefined);
        await this.dispatchAccepted();
      }
      result = operationResult((await this.operations.get(principal,input.operationId))!);
    } else if (name === 'list_operations') {
      const context = [principal.id,principal.connectionId,name,input.status ?? null]; const offset = this.cursor(input.cursor,context);
      const docs = await this.db.collection('integration_operations').where('principalId','==',principal.id).get();
      const ops = docs.docs.map(d => d.data() as IntegrationOperation).filter(op => op.expiresAt > Date.now() && (!connectionBound(op.action) || op.connectionId === principal.connectionId) && (!input.status || op.status === input.status))
        .sort((a,b) => b.createdAt-a.createdAt || a.operationId.localeCompare(b.operationId));
      const visible: ReturnType<typeof operationResult>[] = [];
      for (const op of ops) if (await this.authorize(principal,operationScopes(op.action,op.input as Data))) visible.push(operationResult(op));
      result = this.page(visible,offset,input.limit,context);
    } else if (name === 'get_word' || name === 'get_grammar') {
      const word = name === 'get_word'; const collection = this.db.collection(word ? 'words' : 'grammar_items');
      const doc = await collection.doc(input.itemId).get();
      if (!doc.exists || doc.data()!.language !== 'chinese') throw new DomainError('NOT_FOUND');
      const { exampleIds = [], appearsInIds = [], examples: legacyExamples = [], inGroupB: storedMembership, ...data } = doc.data()!;
      const groups = await this.db.collection(word ? 'word_groups' : 'grammar_groups').where('language','==','chinese').get();
      const members = word ? 'wordIds' : 'grammarIds';
      const inGroupB = hasChineseGroupB(storedMembership, chineseGroupBMemberIds(groups.docs, members, 'B').has(doc.id));
      const context = [name,input.itemId,versionOf(doc)]; const offset = this.cursor(input.cursor,context);
      const ids = [...new Set([...exampleIds,...appearsInIds])] as string[];
      const selected = ids.slice(offset,offset+10);
      const examples = selected.length ? await this.db.getAll(...selected.map(id => this.db.collection('example_sentences').doc(id))) : [];
      const entries = examples.filter(d => d.exists && d.data()!.language === 'chinese').map(d => ({ id: d.id, ...d.data()!, ownership: exampleIds.includes(d.id) ? 'owned' : 'referenced' }));
      const more = offset+10 < ids.length;
      const membership = groups.docs.filter(d => d.data().category !== 'B' && (d.data()[members] ?? []).includes(doc.id))
        .map(d => ({ id: d.id, name: d.data().name, category: 'A' }));
      result = { id: doc.id, kind: word ? 'word' : 'grammar', language: 'chinese', version: versionOf(doc), data, inGroupB,
        groups: inGroupB ? [...membership, chineseGroupB] : membership,
        examples: entries.length ? entries : ids.length ? [] : legacyExamples.slice(offset,offset+10), hasMore: more,
        nextCursor: more ? `${offset+10}.${this.sign(offset+10,context)}` : null };
    } else if (name === 'list_groups') {
      const context = [name,input.kind,input.category ?? null]; const offset = this.cursor(input.cursor,context);
      const docs = await this.db.collection(input.kind === 'word' ? 'word_groups' : 'grammar_groups').where('language','==','chinese').get();
      const aGroups = docs.docs.filter(d => d.data().category !== 'B')
        .map(d => ({ id: d.id, name: d.data().name as string, category: 'A', createdAt: d.data().createdAt as string }))
        .sort((a,b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
      const items = input.category === 'A' ? aGroups : input.category === 'B' ? [chineseGroupB] : [...aGroups, chineseGroupB];
      result = this.page(items,offset,input.limit,context);
    } else if (name === 'search_words' || name === 'search_grammar') {
      const word = name === 'search_words'; const { cursor: _cursor, ...filters } = input;
      const context = [name,filters]; const offset = this.cursor(input.cursor,context);
      let items: Data[]; let more: boolean;
      let memberIds: string[] | undefined;
      if (input.groupId && input.match === 'exact' && input.query) {
        const groups = await this.db.collection(word ? 'word_groups' : 'grammar_groups').where('language', '==', 'chinese').get();
        const members = word ? 'wordIds' : 'grammarIds';
        if (isChineseGroupBAlias(input.groupId, groups.docs)) {
          memberIds = await readChineseGroupBIds(this.db, word ? 'word' : 'grammar', chineseGroupBMemberIds(groups.docs, members, 'B'));
        } else {
          const group = groups.docs.find(doc => doc.id === input.groupId);
          if (!group) throw new DomainError('INVALID_GROUP');
          memberIds = group.data()[members] ?? [];
        }
      }
      if (input.match === 'exact' && input.query) {
        const docs = await this.db.collection(word ? 'words' : 'grammar_items').where('language','==','chinese').where(word ? 'term' : 'statement','==',input.query).get();
        items = docs.docs.filter(d => !memberIds || memberIds.includes(d.id)).map(d => ({ id: d.id,...d.data() }));
        items = items.slice(offset,offset+input.limit+1); more = items.length > input.limit; items = items.slice(0,input.limit);
      } else {
        if (input.groupId && input.groupId !== chineseGroupB.id) {
          const doc = await this.db.collection(word ? 'word_groups' : 'grammar_groups').doc(input.groupId).get();
          if (doc.data()?.language !== 'chinese') throw new DomainError('INVALID_GROUP');
        }
        const getter = word ? getWords : getGrammarItems;
        const response = await getter('chinese',{ search: input.query, searchIn: input.searchIn, groupId: input.groupId },{ page: Math.floor(offset/input.limit)+1, limit: input.limit });
        items = response.items; more = offset+items.length < response.total;
      }
      const verified = items.length ? await this.db.getAll(...items.map(item => this.db.collection(word ? 'words' : 'grammar_items').doc(item.id))) : [];
      items = verified.filter(d => d.exists && d.data()!.language === 'chinese').map(d => ({ id: d.id, ...d.data() }));
      result = { items: items.map(item => ({ id: item.id, term: item.term, statement: item.statement,
        meanings: (word ? item.definitions : item.descriptions)?.map((d: Data) => d.text), transliteration: item.transliteration })), hasMore: more,
        nextCursor: more ? `${offset+input.limit}.${this.sign(offset+input.limit,context)}` : null };
    } else {
      if (name === 'create_external_article' && !chineseArticleWritesEnabled()) {
        // Reading existing receipts remains available through get_operation.
        throw new DomainError('ARTICLES_UNAVAILABLE', true);
      }
      const op = await this.operations.accept(principal,name,input, name === 'create_external_article' ?
        tx => assertArticleConnection(this.db, tx, principal, this.oauth.allowed) : undefined);
      await this.dispatchAccepted(); result = operationResult(op);
    }
    if (Buffer.byteLength(JSON.stringify(result)) > 90000) throw new DomainError('RESPONSE_TOO_LARGE');
    return result;
  }
}
