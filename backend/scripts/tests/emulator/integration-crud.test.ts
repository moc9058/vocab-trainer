import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('An explicit emulator is required');
process.env.FIRESTORE_PROJECT = `integration-crud-${Date.now()}`;
process.env.FIRESTORE_DATABASE_ID = 'vocab-database';
const llm = await import('../../../src/llm.js');
mock.module('../../../src/llm.js',{ namedExports:{ ...llm, callLLM:async (input: {route:string;user:string}) => input.route.startsWith('grammar/')
  ? JSON.stringify({ descriptions:[{ partOfSpeech:'',text:{ ko:'생성 설명',ja:'生成説明' } }] })
  : JSON.stringify({ transliteration:'hòuhuǐ',definitions:[{text:{ko:'후회하다',ja:'後悔する',en:'regret'}}],
    examples:(JSON.parse(input.user).examples ?? []).map((ex: Record<string, unknown>) => ({ ...ex, definitionIndex:0 })),topics:['Education'],level:'HSK4' }),
  fillGrammarTransliteration:async () => new Map([[0,'ba+O+V']]), fillSegmentPinyin:async () => new Map() } });
mock.module('../../../src/hanja.js',{ namedExports:{ generateHanjaReadings:async () => [] } });
const authModule = await import('../../../src/auth-config.js');
const authConfig = { clientId:'test',clientSecret:'test',sessionSecret:'integration-cookie-test-secret',redirectUris:['https://library.test/api/auth/callback'],allowedEmails:['owner@test'] };
mock.module('../../../src/auth-config.js',{ namedExports:{ ...authModule,getAuthConfig:() => authConfig,isEmailAllowed:(email: string) => email === 'owner@test' } });
process.env.INTEGRATIONS_ENABLED = 'true';
const { db } = await import('../../../src/firestore.js');
const { LibraryOAuth, oauthScopes, digest, secret } = await import('../../../src/integrations/oauth.js');
const { LibraryIntegrationService } = await import('../../../src/integrations/service.js');
const { runIntegrationOperation } = await import('../../../src/integrations/tasks.js');
const { wordIndexDocId } = await import('../../../src/word-index-id.js');
const logger = Fastify().log;

test('OAuth PKCE and full word/grammar CRUD preserve membership, translations and shared examples',async () => {
  try {
    await db.doc('config/vocabulary').set({smartAddSchema:{},smartAddPrompts:{default:'Generate word definitions'},segmentPrompt:'',segmentSchema:{}});
    await db.doc('config/grammar').set({smartAddSchema:{},smartAddPrompts:{default:'Complete grammar descriptions'}});
    await db.doc('languages/chinese').set({ language:'Chinese',topics:[],levels:[] });
    const oauth = new LibraryOAuth(db,'https://library.test',email => email === 'owner@test');
    await assert.rejects(oauth.register({redirect_uris:['https://evil.test/callback']}));
    const client = await oauth.register({redirect_uris:['https://chatgpt.com/connector/oauth/test']});
    const verifier = secret();
    const auth = await oauth.authorization({client_id:client.client_id,redirect_uri:client.redirect_uris[0],resource:oauth.resource,response_type:'code',state:'original-state',scope:oauthScopes.join(' '),code_challenge:digest(verifier),code_challenge_method:'S256'},'owner@test');
    await assert.rejects(oauth.approve(auth.id,auth.csrf,'attacker@test'));
    const redirect = new URL(await oauth.approve(auth.id,auth.csrf,'owner@test'));
    assert.equal(redirect.searchParams.get('state'),'original-state');
    const request = {grant_type:'authorization_code',client_id:client.client_id,redirect_uri:client.redirect_uris[0] as string,resource:oauth.resource,code:redirect.searchParams.get('code')!,code_verifier:verifier};
    await assert.rejects(oauth.exchange({...request,code_verifier:secret()}));
    const token = await oauth.exchange(request);
    await assert.rejects(oauth.exchange(request));
    const principal = await oauth.authenticate(`Bearer ${token.access_token}`);
    const service = new LibraryIntegrationService(db,oauth,'test-cursor-secret',async () => {});
    const mutation = async (action: any, input: any, expect = 'succeeded') => {
      const operationId = input.operationId ?? randomUUID();
      await service.execute(action,{...input,operationId},principal);
      const docs = await db.collection('integration_operations').where('operationId','==',operationId).get();
      await runIntegrationOperation(db,oauth,docs.docs[0].id,logger);
      const op = await service.operations.get(principal,operationId);
      assert.equal(op?.status,expect,JSON.stringify(op?.error));
      return op!;
    };
    const a = (await mutation('create_group',{kind:'word',category:'A',name:'Lesson'})).result!.itemId;
    const b = (await mutation('create_group',{kind:'word',category:'B',name:'Article'})).result!.itemId;
    const ga = (await mutation('create_group',{kind:'grammar',category:'A',name:'Grammar'})).result!.itemId;
    const sentence = '现在后悔也来不及了。';
    const op = await mutation('create_word',{word:{term:'后悔',definitions:[{text:{ko:'사용자 뜻'}}],examples:[{sentence,translation:{ko:'사용자 번역'}}]},targets:{groupAIds:[a],groupBIds:[b]}});
    const id = op.result!.itemId as string;
    const replay = await service.execute('create_word',{operationId:op.operationId,...op.input as any,word:{...((op.input as any).word)}},principal);
    assert.equal(replay.status,'succeeded');
    let word = await service.execute('get_word',{itemId:id},principal) as any;
    assert.equal(word.data.definitions[0].text.ko,'사용자 뜻'); assert.equal(word.groups.length,2);
    assert.equal(word.inGroupB,true);
    assert.deepEqual(word.data.definitions[0].exampleIds, [word.examples[0].id]);
    await mutation('update_word',{itemId:id,expectedVersion:'stale',patch:{notes:'must fail'}},'failed');
    await mutation('update_word',{itemId:id,expectedVersion:word.version,patch:{definitionTextUpdates:[{index:0,language:'ko',text:'변경된 뜻'}]}});
    word = await service.execute('get_word',{itemId:id},principal) as any;
    assert.equal(word.data.definitions[0].text.ja,'後悔する');
    const grammarOp = await mutation('create_grammar',{grammar:{statement:'把+O+V',descriptions:[{partOfSpeech:'',text:{ko:'직접 쓴 설명'}}],examples:[{sentence,translation:{ko:'사용자 번역'}}]},targets:{groupAIds:[ga]}});
    const grammarId = grammarOp.result!.itemId as string;
    let grammar = await service.execute('get_grammar',{itemId:grammarId},principal) as any;
    assert.equal(grammar.data.descriptions[0].text.ko,'직접 쓴 설명'); assert.equal(grammar.data.descriptions[0].text.ja,'生成説明');
    assert.equal(grammar.examples[0].id,word.examples[0].id);
    const sharedId = word.examples[0].id;
    await mutation('update_grammar',{itemId:grammarId,expectedVersion:grammar.version,patch:{exampleChanges:{replaceOwned:[{sentence,translation:{ko:'문법 전용 번역'}}]}}});
    grammar = await service.execute('get_grammar',{itemId:grammarId},principal) as any;
    assert.notEqual(grammar.examples[0].id,sharedId);
    assert.equal(grammar.examples[0].translation.ko,'문법 전용 번역');
    assert.equal((await db.doc(`example_sentences/${sharedId}`).get()).data()!.translation.ko,'사용자 번역');
    assert.ok(!(await db.doc(`example_sentences/${sharedId}`).get()).data()!.appearsInGrammarIds.includes(grammarId));
    await db.doc(`integration_connections/${principal.connectionId}`).update({scopes:['vocab.read']});
    await assert.rejects(service.execute('create_group',{operationId:randomUUID(),kind:'word',category:'A',name:'Forbidden'},principal),{code:'FORBIDDEN'});
    await db.doc(`integration_connections/${principal.connectionId}`).update({scopes:oauthScopes});

    await mutation('change_item_groups',{kind:'word',itemId:id,expectedVersion:word.version,inGroupB:false});
    word = await service.execute('get_word',{itemId:id},principal) as any;
    assert.equal(word.groups.length,1);
    assert.equal(word.inGroupB,false);
    await mutation('delete_word',{itemId:id,expectedVersion:word.version});
    assert.equal((await db.doc(`word_index/${wordIndexDocId('chinese','后悔')}`).get()).exists,false);
    assert.equal((await db.doc(`word_groups/${a}`).get()).data()!.wordIds.length,0);
    assert.equal((await db.doc(`example_sentences/${grammar.examples[0].id}`).get()).exists,true);
    grammar = await service.execute('get_grammar',{itemId:grammarId},principal) as any;
    await mutation('update_grammar',{itemId:grammarId,expectedVersion:grammar.version,patch:{descriptionTextUpdates:[{index:0,language:'ko',text:'수정 설명'}]}});
    grammar = await service.execute('get_grammar',{itemId:grammarId},principal) as any;
    assert.equal(grammar.data.descriptions[0].text.ja,'生成説明');
    await mutation('delete_grammar',{itemId:grammarId,expectedVersion:grammar.version});
    assert.equal((await db.doc(`grammar_groups/${ga}`).get()).data()!.grammarIds.length,0);
    // A common word's reference fan-out must not prevent a membership-only write.
    const { versionOf } = await import('../../../src/integrations/domain.js');
    const common = db.doc('words/common');
    const content = {language:'chinese',term:'在',exampleIds:Array.from({length:151},(_,i) => `owned-${i}`),
      appearsInIds:Array.from({length:284},(_,i) => `reference-${i}`),examples:[{sentence:'legacy content'}],notes:'preserve'};
    await common.set(content);
    await db.doc(`word_groups/${a}`).update({wordIds:['common']});
    const index = db.doc(`word_index/${wordIndexDocId('chinese','在')}`);
    await index.set({id:'common',term:'在',language:'chinese',extra:'preserve'});
    const dispatchFailure = new LibraryIntegrationService(db,oauth,'cursor-secret',async () => { throw new Error('dispatch unavailable'); });
    const acceptedId = randomUUID();
    const accepted = await dispatchFailure.execute('change_item_groups',{operationId:acceptedId,kind:'word',itemId:'common',
      expectedVersion:versionOf(await common.get()),addBIds:[b]},principal);
    assert.equal(accepted.status,'queued');
    const receipt = (await db.collection('integration_operations').where('operationId','==',acceptedId).get()).docs[0];
    await runIntegrationOperation(db,oauth,receipt.id,logger);
    assert.equal((await receipt.ref.get()).data()!.status,'succeeded');
    const {addedToGroupBAt,inGroupB,...preserved} = (await common.get()).data()!;
    assert.equal(inGroupB,true);
    assert.ok(addedToGroupBAt);
    assert.deepEqual(preserved,content);
    assert.deepEqual((await index.get()).data(),{id:'common',term:'在',language:'chinese',extra:'preserve'});
    assert.ok((await db.doc(`word_groups/${a}`).get()).data()!.wordIds.includes('common'));
    assert.equal((await db.doc(`word_groups/${b}`).get()).exists,false);
    await mutation('change_item_groups',{kind:'word',itemId:'common',expectedVersion:versionOf(await common.get()),removeBIds:[b]});
    assert.deepEqual((await common.get()).data(),{...content,addedToGroupBAt,inGroupB:false});
    const destination = (await mutation('create_group',{kind:'word',category:'A',name:'Destination'})).result!.itemId;
    const secondB = (await mutation('create_group',{kind:'word',category:'B',name:'Second article'})).result!.itemId;
    assert.equal(secondB,b);
    await db.doc('word_groups/legacy-b').set({ id:'legacy-b',language:'chinese',category:'B',createdAt:'2026-12-01',name:'Article',wordIds:['common'] });
    const beforeMove = (await common.get()).data()!;
    const moved = await mutation('create_word',{word:{term:' 在 ',notes:'must not overwrite',definitions:[{text:{ko:'must not overwrite'}}]},
      targets:{groupAIds:[destination],inGroupB:true}});
    assert.equal(moved.result!.itemId,'common'); assert.equal(moved.result!.reusedExisting,true);
    assert.deepEqual(moved.result!.groupAIds,[destination]);
    assert.ok(!(await db.doc(`word_groups/${a}`).get()).data()!.wordIds.includes('common'));
    assert.ok((await db.doc(`word_groups/${destination}`).get()).data()!.wordIds.includes('common'));
    assert.equal((await common.get()).data()?.inGroupB,true);
    const {addedToGroupAAt:_a,addedToGroupBAt:_b,inGroupB:_inB,...afterMove} = (await common.get()).data()!;
    const {addedToGroupAAt:_oldA,addedToGroupBAt:_oldB,inGroupB:_oldInB,...beforeContent} = beforeMove;
    assert.deepEqual(afterMove,beforeContent);
    assert.equal((await db.collection('words').where('term','==','在').get()).size,1);
    assert.equal((await db.doc(`words/${moved.allocatedItemId}`).get()).exists,false);
    await mutation('create_word',{word:{term:'在'},targets:{groupAIds:[a]}});
    const replayMove = await service.execute('create_word',moved.input,principal);
    assert.equal(replayMove.status,'succeeded');
    assert.ok((await db.doc(`word_groups/${a}`).get()).data()!.wordIds.includes('common'));
    assert.ok(!(await db.doc(`word_groups/${destination}`).get()).data()!.wordIds.includes('common'));
    const beforeInvalid = (await common.get()).data();
    await mutation('create_word',{word:{term:'在'},targets:{groupAIds:['missing']}},'failed');
    assert.deepEqual((await common.get()).data(),beforeInvalid);
    // Missing indexes still find the existing term; a legacy B-only add keeps the A home.
    await index.delete();
    const defaultMove = await mutation('create_word',{word:{term:'在'},targets:{groupBIds:[b]}});
    assert.equal(defaultMove.result!.itemId,'common'); assert.deepEqual(defaultMove.result!.groupAIds,[a]);
    assert.equal((await index.get()).data()!.id,'common');
    // Duplicate registrations prepared before either commit serialize to one word.
    const { commitMutation } = await import('../../../src/integrations/domain.js');
    const concurrent = await Promise.all([1,2].map(async () => {
      const job = await service.operations.accept(principal,'create_word',{operationId:randomUUID(),word:{term:'并发词'},targets:{groupAIds:[destination],groupBIds:[b]}});
      const running = await service.operations.claim(principal,job.operationId); assert.ok(running);
      await service.operations.commitCore(principal,job.operationId,running.generation,tx => commitMutation(db,tx,running,
        {data:{term:'并发词',definitions:[{text:{ko:'동시 등록'}}]},examples:[]}));
      await service.operations.complete(principal,job.operationId,running.generation);
      return (await service.operations.get(principal,job.operationId))!;
    }));
    assert.equal(concurrent[0].result!.itemId,concurrent[1].result!.itemId);
    assert.equal(concurrent.filter(job => job.result!.reusedExisting).length,1);
    assert.equal((await db.collection('words').where('term','==','并发词').get()).size,1);
    // If a reused term disappears after preparation, retry must discard the
    // empty checkpoint and enrich a new word rather than save an empty record.
    const disappearing = await service.operations.accept(principal,'create_word',{operationId:randomUUID(),word:{term:'消失词'}});
    await db.doc('words/disappearing').set({language:'chinese',term:'消失词'});
    const disappearingRun = await service.operations.claim(principal,disappearing.operationId); assert.ok(disappearingRun);
    await service.operations.saveCheckpoint(principal,disappearing.operationId,disappearingRun.generation,{});
    await db.doc('words/disappearing').delete();
    await assert.rejects(service.operations.commitCore(principal,disappearing.operationId,disappearingRun.generation,
      tx => commitMutation(db,tx,disappearingRun,{})),{code:'TEMPORARILY_UNAVAILABLE',retryable:true});
    await service.operations.fail(principal,disappearing.operationId,disappearingRun.generation,'TEMPORARILY_UNAVAILABLE',true);
    await service.operations.retry(principal,disappearing.operationId);
    const disappearingDoc = (await db.collection('integration_operations').where('operationId','==',disappearing.operationId).get()).docs[0];
    await runIntegrationOperation(db,oauth,disappearingDoc.id,logger);
    const recovered = (await service.operations.get(principal,disappearing.operationId))!;
    assert.equal(recovered.status,'succeeded',JSON.stringify(recovered.error));
    assert.equal((await db.doc(`words/${recovered.result!.itemId}`).get()).data()!.definitions[0].text.ko,'후회하다');
    // Legacy exhausted budgets must not block authenticated library/status calls.
    for (const bucket of ['read','write','status']) await db.doc(`integration_limits/${digest(`principal:${principal.id}:${bucket}:${Math.floor(Date.now()/60000)}`)}`).set({count:1000});
    assert.equal((await service.execute('get_word',{itemId:'common'},principal)).id,'common');
    const unlimited = await service.execute('create_word',{operationId:randomUUID(),word:{term:'无限制'}},principal);
    assert.equal(unlimited.status,'queued');
    assert.equal((await service.execute('get_operation',{operationId:acceptedId},principal)).status,'succeeded');
    assert.ok(Array.isArray((await service.execute('list_operations',{},principal)).items));
    const { integrationRoutes } = await import('../../../src/routes/integrations.js');
    const { default: cookie } = await import('@fastify/cookie');
    const http = Fastify(); await http.register(cookie); await http.register(integrationRoutes);
    const address = await http.listen({ port:0,host:'127.0.0.1' });
    try {
      const metadata = await fetch(`${address}/.well-known/oauth-protected-resource/api/integrations/mcp`);
      assert.equal((await metadata.json() as any).resource,oauth.resource);
      const cookieValue = `vt_session=${authModule.signSession({email:'owner@test'},authConfig.sessionSecret)}`;
      const consentQuery = new URLSearchParams({client_id:client.client_id,redirect_uri:client.redirect_uris[0] as string,response_type:'code',resource:oauth.resource,scope:'vocab.read',state:'http-state',code_challenge:digest(verifier),code_challenge_method:'S256'});
      const consentPage = await fetch(`${address}/api/integrations/oauth/authorize?${consentQuery}`,{headers:{Cookie:cookieValue}});
      assert.equal(consentPage.headers.get('referrer-policy'),'same-origin');
      assert.ok(consentPage.headers.get('content-security-policy')?.includes("form-action 'self' https://chatgpt.com;"));
      const html = await consentPage.text();
      assert.equal(consentPage.status,200,html);
      assert.ok(html.includes('name="id"'),html);
      const id = html.match(/name="id" value="([^"]+)"/)![1];
      const csrf = html.match(/name="csrf" value="([^"]+)"/)![1];
      const rejected = await fetch(`${address}/api/integrations/oauth/approve`,{method:'POST',headers:{Cookie:cookieValue,Origin:'https://evil.test','Content-Type':'application/json'},body:JSON.stringify({id,csrf}),redirect:'manual'});
      assert.equal(rejected.status,403);
      const opaque = await fetch(`${address}/api/integrations/oauth/approve`,{method:'POST',headers:{Cookie:cookieValue,Origin:'null','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({id,csrf}),redirect:'manual'});
      assert.equal(opaque.status,403);
      const approved = await fetch(`${address}/api/integrations/oauth/approve`,{method:'POST',headers:{Cookie:cookieValue,Origin:'https://library.test','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({id,csrf}),redirect:'manual'});
      assert.equal(approved.status,302); assert.equal(new URL(approved.headers.get('location')!).origin,'https://chatgpt.com');
      const unauthorized = await fetch(`${address}/api/integrations/mcp`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      assert.equal(unauthorized.status,401); assert.ok(unauthorized.headers.get('www-authenticate'));
      const initialize = await fetch(`${address}/api/integrations/mcp`,{ method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',Authorization:`Bearer ${token.access_token}`},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'test',version:'1'}}}) });
      assert.equal(initialize.status,200,await initialize.clone().text());
      const list = await fetch(`${address}/api/integrations/mcp`,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',Authorization:`Bearer ${token.access_token}`,'MCP-Protocol-Version':'2025-03-26'},body:JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/list'})});
      assert.equal(list.status,200);
      const published = (await list.json() as any).result.tools;
      assert.equal(published.length,30);
      assert.ok(published.some((tool: { name: string }) => tool.name === 'create_english_word'));
      assert.ok(published.some((tool: { name: string }) => tool.name === 'create_external_article'));
      assert.ok(published.some((tool: { name: string }) => tool.name === 'get_article_vocabulary'));
      const invoke = async (name: string, args: Record<string,unknown>, accessToken = token.access_token) => {
        const response = await fetch(`${address}/api/integrations/mcp`,{ method:'POST',
          headers:{ 'Content-Type':'application/json', Accept:'application/json, text/event-stream',
            Authorization:`Bearer ${accessToken}`, 'MCP-Protocol-Version':'2025-03-26' },
          body:JSON.stringify({ jsonrpc:'2.0',id:100,method:'tools/call',params:{ name,arguments:args } }) });
        assert.equal(response.status,200);
        return (await response.json() as any).result;
      };
      await db.doc('config/english_vocabulary').set({ ready:true });
      await db.doc('languages/english').set({ wordCount:0 });
      await db.doc('word_groups/english-home').set({ language:'english',name:'English home',wordIds:[],createdAt:'2026-01-01' });
      const englishOperation = randomUUID();
      const englishEntry = { word:'table',definition:'Defer consideration.',exampleSentences:['They tabled it.'],groups:['english-home'] };
      const queuedEnglish = await invoke('create_english_word',{ operationId:englishOperation,entry:englishEntry });
      assert.equal(queuedEnglish.structuredContent.status,'queued',JSON.stringify(queuedEnglish));
      const historical = await service.operations.claim(principal, englishOperation);
      assert.ok(historical);
      await service.operations.fail(principal, englishOperation, historical.generation, 'TEMPORARILY_UNAVAILABLE', true);
      const poll = async (operationId: string) => (await invoke('get_operation', { operationId })).structuredContent;
      assert.equal((await poll(englishOperation)).status,'failed');
      const replayEnglish = await invoke('create_vocabulary', { language:'en', operationId:englishOperation, entry:englishEntry });
      assert.deepEqual(replayEnglish.structuredContent, await poll(englishOperation));
      const connection = db.doc(`integration_connections/${principal.connectionId}`);
      await connection.update({ scopes:['vocab.read'] });
      const deniedId = randomUUID();
      for (const [name, args] of [
        ['create_vocabulary', { language:'en', operationId:deniedId, entry:englishEntry }],
        ['get_operation', { operationId:englishOperation }],
        ['retry_operation', { operationId:englishOperation }],
      ] as const) assert.equal((await invoke(name, args)).structuredContent.error.code,'FORBIDDEN');
      assert.equal(await service.operations.get(principal, deniedId), null);
      await connection.update({ scopes:oauthScopes });
      assert.equal((await invoke('retry_operation', { operationId:englishOperation })).structuredContent.status,'queued');
      const englishReceipt = (await db.collection('integration_operations').where('operationId','==',englishOperation).get()).docs[0];
      await runIntegrationOperation(db,oauth,englishReceipt.id,logger);
      const doneEnglish = (await invoke('get_operation',{ operationId:englishOperation })).structuredContent;
      assert.equal(doneEnglish.status,'succeeded',JSON.stringify(doneEnglish.error));
      assert.deepEqual((await invoke('get_english_word',{ itemId:doneEnglish.result.id })).structuredContent.entry,{ ...englishEntry, senses: [{ definition: englishEntry.definition, exampleSentences: englishEntry.exampleSentences }], unassignedExampleSentences: [] });

      const run = async (operationId: string) => {
        const receipts = await db.collection('integration_operations').where('operationId','==',operationId).get();
        assert.equal(receipts.size,1);
        await runIntegrationOperation(db,oauth,receipts.docs[0].id,logger);
        return poll(operationId);
      };
      const mutate = async (name: string, args: Record<string, unknown>) => {
        const operationId = randomUUID();
        const queued = (await invoke(name, { ...args, operationId })).structuredContent;
        assert.equal(queued.status,'queued',JSON.stringify(queued));
        assert.equal(queued.pollAfterMs,3000);
        return run(operationId);
      };
      const chineseOperation = randomUUID();
      const chineseEntry = { term:'测试词条', definitions:[{ text:{ ko:'테스트 단어' } }],
        examples:[{ sentence:'这是测试词条。', translation:{ ko:'이것은 테스트 단어입니다.' } }] };
      const targets = { groupAIds:[a], groupBIds:[b] };
      const chinese = { language:'zh', operationId:chineseOperation, entry:chineseEntry, targets };
      const sharedQueued = (await invoke('create_vocabulary', chinese)).structuredContent;
      const replays = await Promise.all([
        invoke('create_word', { operationId:chineseOperation, word:chineseEntry, targets }),
        invoke('create_vocabulary', chinese),
      ]);
      for (const replay of replays) assert.deepEqual(replay.structuredContent, sharedQueued);
      const conflict = async (args: Record<string, unknown>) =>
        assert.equal((await invoke('create_vocabulary', args)).structuredContent.error.code,'IDEMPOTENCY_CONFLICT');
      await conflict({ ...chinese, entry:{ ...chineseEntry, term:'其他词条' } });
      await conflict({ language:'en', operationId:chineseOperation, entry:englishEntry });
      assert.equal(sharedQueued.kind,'create_word');
      const doneChinese = await run(chineseOperation);
      assert.equal(doneChinese.status,'succeeded',JSON.stringify(doneChinese.error));
      assert.equal((await db.collection('words').where('term','==',chineseEntry.term).get()).size,1);

      const englishReadEntry = { ...englishEntry,
        senses: [{ definition: englishEntry.definition, exampleSentences: englishEntry.exampleSentences }],
        unassignedExampleSentences: [],
      };
      const englishFixture = { ...englishEntry, word:'table a motion' };
      const createdEnglish = await mutate('create_vocabulary', { language:'en', entry:englishFixture });
      assert.equal(createdEnglish.status,'succeeded');
      const fixtures = [
        { language:'en', itemId:createdEnglish.result.id, query:'table', legacyGet:'get_english_word', legacySearch:'search_english_words',
          patch:{ senses:[
            { definition:'Defer a motion.', exampleSentences:['They tabled the motion.'] },
            { definition:{ en:'Present the motion.' }, exampleSentences:['She tabled an amendment.'] },
          ] }, entry:englishFixture, home:'english-home' },
        { language:'zh', itemId:doneChinese.result.itemId, query:chineseEntry.term, legacyGet:'get_word', legacySearch:'search_words',
          patch:{ definitionTextUpdates:[{ index:0, language:'ko', text:'수정한 뜻' }] }, entry:chineseEntry, home:destination },
      ];
      for (const { language, itemId, query, legacyGet, legacySearch, patch, entry, home } of fixtures) {
        const read = async () => (await invoke('get_vocabulary', { language, itemId })).structuredContent;
        const search = async (filters: Record<string,unknown>) => (await invoke('search_vocabulary', { language, ...filters })).structuredContent;
        const legacyRead = (await invoke(legacyGet, { itemId })).structuredContent;
        const filters = language === 'zh' ? { query, match:'exact' } : { query };
        const results = await search(filters);
        const legacyResults = (await invoke(legacySearch, filters)).structuredContent;
        assert.deepEqual(results, { ...legacyResults, language, items:legacyResults.items.map((item: { id: string }) => ({ ...item, itemId:item.id, language })) });
        assert.ok(results.items.some((item: { itemId: string }) => item.itemId === itemId));
        assert.deepEqual(await read(), { ...legacyRead, itemId, language });
        if (language === 'zh') {
          assert.equal(legacyRead.examples[0].ownership,'owned');
          assert.deepEqual(new Set(legacyRead.groups.map((group: { id: string }) => group.id)), new Set([a,b]));
          const duplicate = await mutate('create_vocabulary', { language, entry, targets:{ groupAIds:[home], groupBIds:[secondB] } });
          assert.equal(duplicate.result.itemId,itemId);
          assert.equal(duplicate.result.reusedExisting,true);
          assert.deepEqual(new Set((await read()).groups.map((group: { id: string }) => group.id)), new Set([home,b,secondB]));
        } else {
          const duplicate = await mutate('create_vocabulary', { language, entry:{ ...entry, definition:'Ignored duplicate.' } });
          assert.equal(duplicate.error.code,'DUPLICATE_ITEM');
          assert.equal((await read()).entry.definition,englishFixture.definition);
        }
        const page = await search({ limit:1 });
        assert.equal(page.hasMore,true);
        const continuation = (await invoke(legacySearch, { limit:1, cursor:page.nextCursor })).structuredContent;
        assert.ok(continuation.items.length > 0);
        assert.notEqual(continuation.items[0].id,page.items[0].id);
        assert.equal((await search({ query, limit:1, cursor:page.nextCursor })).error.code,'INVALID_CURSOR');
        const before = await read();
        const updated = await mutate('update_vocabulary', { language, itemId, expectedVersion:before.version, patch });
        assert.equal(updated.status,'succeeded',JSON.stringify(updated.error));
        const after = await read();
        assert.notEqual(after.version,before.version);
        if (language === 'zh') {
          assert.equal(after.data.definitions[0].text.ko,'수정한 뜻');
          assert.equal(after.data.definitions[0].text.ja,'後悔する');
        } else assert.deepEqual(after.entry.senses, patch.senses);
        const stale = await mutate('delete_vocabulary', { language, itemId, expectedVersion:before.version });
        assert.deepEqual(stale.error,{ code:'VERSION_CONFLICT', retryable:false });
        assert.equal((await mutate('delete_vocabulary', { language, itemId, expectedVersion:after.version })).status,'succeeded');
        assert.ok(!(await search(filters)).items.some((item: { itemId: string }) => item.itemId === itemId));
        assert.ok(!(await db.doc(`word_groups/${home}`).get()).data()!.wordIds.includes(itemId));
      }

      const claudeCallbacks = ['https://claude.ai/api/mcp/auth_callback', 'http://localhost:57324/callback'];
      for (const unapproved of [
        'https://claude.ai/api/mcp/auth_callback?extra=1', 'https://claude.ai/elsewhere',
        'http://127.0.0.1:57324/callback', 'http://localhost:57324/elsewhere',
        'http://localhost:65536/callback', 'http://localhost.attacker.test:57324/callback', 'invalid',
      ]) await assert.rejects(oauth.register({ redirect_uris:[unapproved] }), { code:'INVALID_CLIENT' });
      await assert.rejects(oauth.register({ redirect_uris:claudeCallbacks }), { code:'INVALID_CLIENT' });
      const advertisedScopes = oauth.metadata().scopes_supported;
      assert.ok(advertisedScopes.includes('offline_access'));
      for (const [index, callback] of claudeCallbacks.entries()) {
        const headers = { Cookie:cookieValue };
        const registered = await oauth.register({ redirect_uris:[callback], token_endpoint_auth_method:'none' });
        const query = new URLSearchParams(consentQuery);
        query.set('client_id',registered.client_id);
        query.set('redirect_uri',callback);
        query.set('scope',advertisedScopes.filter(scope => !scope.endsWith('.delete') || scope === 'grammar.delete').join(' '));
        if (index === 0) query.delete('resource');
        const authorize = () => fetch(`${address}/api/integrations/oauth/authorize?${query}`,{headers});
        const consentResponse = await authorize();
        const consentHtml = await consentResponse.text();
        assert.equal(consentResponse.status,200,consentHtml);
        assert.match(consentHtml,index === 0 ? /Allow Claude to access/ : /Allow Claude Code to access/);
        assert.ok(consentResponse.headers.get('content-security-policy')?.includes(`form-action 'self' ${new URL(callback).origin};`));
        assert.match(consentHtml,/<li>offline_access<\/li>/);
        assert.doesNotMatch(consentHtml,/grammar\.|<li>vocab.delete/);
        const beforeDecline = (await db.collection('integration_connections').get()).size;
        const unapprovedQuery = new URLSearchParams(query);
        unapprovedQuery.set('redirect_uri',index === 0 ? callback + '?extra=1' : callback.replace('57324','57325'));
        const invalid = await fetch(`${address}/api/integrations/oauth/authorize?${unapprovedQuery}`,{headers});
        assert.equal(invalid.status,400);
        assert.ok(invalid.headers.get('content-security-policy')?.includes("form-action 'self';"));
        // Closing the consent tab leaves it unapproved.
        assert.equal((await db.collection('integration_connections').get()).size,beforeDecline);
        const approveResponse = await fetch(`${address}/api/integrations/oauth/approve`,{method:'POST',
          headers:{ ...headers,Origin:oauth.origin,'Content-Type':'application/x-www-form-urlencoded' },
          body:new URLSearchParams({id:consentHtml.match(/name="id" value="([^"]+)"/)![1],csrf:consentHtml.match(/name="csrf" value="([^"]+)"/)![1]}),
          redirect:'manual'});
        assert.equal(approveResponse.status,302);
        const location = new URL(approveResponse.headers.get('location')!);
        assert.equal(location.origin + location.pathname,callback);
        assert.equal(location.searchParams.get('state'),'http-state');
        const tokenForm = { grant_type:'authorization_code',client_id:registered.client_id,code:location.searchParams.get('code')!,
          redirect_uri:callback,code_verifier:verifier,...(index === 0 ? {} : { resource:oauth.resource }) };
        const post = (route: string, parameters: Record<string,string>) => fetch(`${address}/api/integrations/oauth/${route}`,{method:'POST',
          headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(parameters)});
        assert.equal((await post('token',{...tokenForm,redirect_uri:unapprovedQuery.get('redirect_uri')!})).status,400);
        assert.equal((await post('token',{...tokenForm,resource:'https://elsewhere.test/mcp'})).status,400);
        const tokenResponse = await post('token',tokenForm);
        assert.equal(tokenResponse.status,200);
        const claudeToken = await tokenResponse.json() as typeof token;
        const claudePrincipal = await oauth.authenticate(`Bearer ${claudeToken.access_token}`);
        assert.deepEqual(claudePrincipal.scopes,[ 'articles.write','vocab.read','vocab.write','groups.read','groups.write','english.read','english.write','offline_access' ]);
        await assert.rejects(service.execute('list_groups',{kind:'grammar'},claudePrincipal),{code:'FORBIDDEN'});
        const currentEnglish = await service.execute('get_english_word',{itemId:doneEnglish.result.id},claudePrincipal);
        await assert.rejects(service.execute('delete_english_word',{itemId:doneEnglish.result.id,expectedVersion:currentEnglish.version,operationId:randomUUID()},claudePrincipal),{code:'FORBIDDEN'});
        assert.deepEqual((await service.execute('get_english_word',{itemId:doneEnglish.result.id},claudePrincipal)).entry,englishReadEntry);
        await db.doc(`integration_oauth_access/${digest(claudeToken.access_token)}`).update({expiresAt:Date.now()-1000});
        await assert.rejects(oauth.authenticate(`Bearer ${claudeToken.access_token}`),{code:'UNAUTHENTICATED'});
        const refreshForm = { grant_type:'refresh_token',client_id:registered.client_id,refresh_token:claudeToken.refresh_token,
          ...(index === 0 ? {} : { resource:oauth.resource }) };
        assert.equal((await post('token',{...refreshForm,resource:'https://elsewhere.test/mcp'})).status,400);
        assert.equal((await post('token',{...refreshForm,scope:'vocab.read vocab.delete'})).status,400);
        const refreshedResponse = await post('token',index === 0 ? {...refreshForm,scope:'vocab.read'} : refreshForm);
        assert.equal(refreshedResponse.status,200);
        const freshToken = await refreshedResponse.json() as typeof token;
        assert.deepEqual((await oauth.authenticate(`Bearer ${freshToken.access_token}`)).scopes,
          index === 0 ? ['vocab.read'] : claudePrincipal.scopes);
        assert.equal((await invoke('search_vocabulary',{language:'zh'},freshToken.access_token)).structuredContent.language,'zh');
        const englishRead = await invoke('get_vocabulary',{language:'en',itemId:doneEnglish.result.id},freshToken.access_token);
        assert.equal(index === 0 ? englishRead.structuredContent.error.code : englishRead.structuredContent.language,
          index === 0 ? 'FORBIDDEN' : 'en');
        assert.equal((await invoke('list_groups',{kind:'grammar'},freshToken.access_token)).structuredContent.error.code,'FORBIDDEN');
        assert.equal((await post('revoke',{token:freshToken.refresh_token})).status,200);
        await assert.rejects(oauth.authenticate(`Bearer ${freshToken.access_token}`),{code:'FORBIDDEN'});
        assert.equal((await post('token',{...refreshForm,refresh_token:freshToken.refresh_token})).status,400);
      }
      // Exhausted legacy MCP transport counters must not block requests.
      const minute = Math.floor(Date.now() / 60000);
      for (const bucket of [minute, minute + 1]) {
        for (const prefix of ['mcp-ip', 'ip']) {
          await db.doc(`integration_limits/${digest(`${prefix}:127.0.0.1:${bucket}`)}`).set({count:10000});
        }
      }
      for (let i=0;i<65;i++) {
        const response = await fetch(`${address}/api/integrations/mcp`,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',Authorization:`Bearer ${token.access_token}`},body:JSON.stringify({jsonrpc:'2.0',id:i+3,method:'tools/list'})});
        assert.equal(response.status,200); await response.text();
      }
      const protectedConnection = await fetch(`${address}/api/integrations/connections`,{headers:{Cookie:cookieValue}});
      assert.equal(protectedConnection.status,429);
      const internal = await fetch(`${address}/internal/integration-operations/reconcile`,{method:'POST'}); assert.equal(internal.status,401);
    } finally { await http.close(); }
    const rotated = await oauth.exchange({grant_type:'refresh_token',client_id:client.client_id,resource:oauth.resource,refresh_token:token.refresh_token});
    await assert.rejects(oauth.exchange({grant_type:'refresh_token',client_id:client.client_id,resource:oauth.resource,refresh_token:token.refresh_token}));
    await assert.rejects(oauth.authenticate(`Bearer ${rotated.access_token}`));
  } finally { await db.terminate(); }
});
