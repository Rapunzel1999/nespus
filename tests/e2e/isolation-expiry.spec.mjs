import {test,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {draftInput,listingId} from './seed.mjs';

const origin='http://127.0.0.1:4180';
const headers={origin};
const post=(client,path,data={})=>client.post(path,{headers,data});

async function actor(playwright,role){
  const client=await playwright.request.newContext({baseURL:origin});
  if(role)expect((await post(client,'/__test/login',{role})).status()).toBe(200);
  return client;
}
async function status(response,expected){
  expect(response.status(),await response.text()).toBe(expected);
  return response;
}
async function conversation(owner,buyer){
  const response=await status(await post(buyer,'/api/contact-requests',{
    listingId:listingId(1),purpose:'DEMO interes personal pentru verificarea izolarii.',
    contactDeclaration:true,declarationVersion:draftInput.declarationVersion,
  }),201);
  const {id}=await response.json();
  await status(await post(owner,'/api/conversations/'+id+'/decision',{decision:'accepted'}),200);
  return id;
}

test('D1 keeps separate cookie sessions isolated across drafts, searches, messages and calendars',async({playwright,request})=>{
  await status(await post(request,'/__test/reset'),200);
  const [owner,buyer,outsider,anonymous]=await Promise.all([
    actor(playwright,'owner'),actor(playwright,'buyer'),actor(playwright,'moderator'),actor(playwright),
  ]);
  try{
    // Each client retains a different cookie jar throughout the entire flow.
    const saveDraft=(client,title)=>client.put('/api/editor-draft',{headers,data:{revision:0,step:0,draft:{title,photos:[]}}});
    await status(await saveDraft(owner,'DEMO private owner buffer'),200);
    await status(await saveDraft(buyer,'DEMO private buyer buffer'),200);
    expect((await (await owner.get('/api/editor-draft')).json()).draft.title).toBe('DEMO private owner buffer');
    expect((await (await buyer.get('/api/editor-draft')).json()).draft.title).toBe('DEMO private buyer buffer');
    expect((await (await outsider.get('/api/editor-draft')).json()).draft).toBeNull();
    await status(await anonymous.get('/api/editor-draft'),401);

    const draft=await status(await post(owner,'/api/listings',{...draftInput,title:'DEMO owner private draft'}),201);
    const draftId=(await draft.json()).listing.id;
    for(const client of [buyer,outsider]){
      await status(await client.get('/api/mine/'+draftId),404);
      await status(await client.get('/api/mine/'+draftId+'/photos/0'),404);
      await status(await client.patch('/api/listings/'+draftId,{headers,data:{...draftInput,ownerId:'DEMO-owner'}}),404);
    }
    await status(await anonymous.get('/api/mine/'+draftId),401);
    await status(await anonymous.get('/api/listings/'+draftId),404);
    await status(await anonymous.get('/api/listings/'+draftId+'/photos/0'),404);
    await status(await owner.get('/api/mine/'+draftId+'/photos/0'),200);
    expect((await (await owner.get('/api/mine/'+draftId)).json()).listing.title).toBe('DEMO owner private draft');

    const saved=await status(await post(owner,'/api/saved-searches',{filters:{transaction:'sale',currency:'EUR',district:'Centru'}}),201);
    const searchId=(await saved.json()).id;
    const ownerSearch=(await (await owner.get('/api/saved-searches')).json()).searches[0];
    expect((await (await buyer.get('/api/saved-searches')).json()).searches).toEqual([]);
    await status(await buyer.delete('/api/saved-searches/'+searchId,{headers}),404);
    await status(await post(buyer,'/api/saved-searches/'+searchId+'/seen',{through:ownerSearch.viewedThrough}),404);
    expect((await (await owner.get('/api/saved-searches')).json()).searches.map(s=>s.id)).toEqual([searchId]);

    const id=await conversation(owner,buyer);
    await status(await post(owner,'/api/conversations/'+id+'/share-phone'),200);
    expect((await (await buyer.get('/api/conversations/'+id)).json()).phone).toBe('+40700000000');
    await status(await outsider.get('/api/conversations/'+id),404);
    await status(await anonymous.get('/api/conversations/'+id),401);
    // Client identity-looking headers do not turn an unrelated cookie into a participant.
    await status(await outsider.get('/api/conversations/'+id,{headers:{'x-user-id':'DEMO-owner','oai-authenticated-user-id':'DEMO-owner'}}),404);
    const message=await status(await post(buyer,'/api/conversations/'+id+'/messages',{body:'DEMO private message',requestId:'a'.repeat(32)}),201);
    const messageId=(await message.json()).id;
    await status(await post(outsider,'/api/conversations/'+id+'/messages',{body:'DEMO outsider attempt'}),404);
    await status(await post(outsider,'/api/conversations/'+id+'/read',{messageIds:[messageId]}),404);
    expect((await (await outsider.get('/api/notifications')).json()).unreadMessages).toBe(0);
    expect((await (await outsider.get('/api/conversations')).json()).conversations).toEqual([]);
    expect((await (await owner.get('/api/notifications')).json()).unreadMessages).toBe(1);

    const visit=await status(await post(buyer,'/api/conversations/'+id+'/viewings',{startsAt:Date.now()+86400000}),201);
    const visitId=(await visit.json()).id;
    await status(await buyer.get('/api/viewings/'+visitId+'/calendar'),404);
    // The unrelated moderator has a verified phone, so this reaches participant authorization.
    await status(await post(outsider,'/api/viewings/'+visitId,{decision:'accepted'}),404);
    await status(await post(owner,'/api/viewings/'+visitId,{decision:'accepted'}),200);
    for(const client of [owner,buyer]){
      const calendar=await status(await client.get('/api/viewings/'+visitId+'/calendar'),200);
      expect(calendar.headers()['cache-control']).toBe('no-store');
      expect(await calendar.text()).toContain('BEGIN:VEVENT');
      expect(await calendar.text()).not.toMatch(/40700000000|DEMO ADRES/);
    }
    await status(await outsider.get('/api/viewings/'+visitId+'/calendar'),404);
    await status(await anonymous.get('/api/viewings/'+visitId+'/calendar'),401);
    await status(await post(buyer,'/api/conversations/'+id+'/block'),200);
    expect((await (await buyer.get('/api/conversations/'+id)).json()).phone).toBeNull();
    await status(await post(owner,'/api/conversations/'+id+'/messages',{body:'DEMO blocked message'}),403);
    expect((await (await owner.get('/api/conversations/'+id)).json()).messages).toHaveLength(1);
  }finally{
    await Promise.all([owner,buyer,outsider,anonymous].map(client=>client.dispose()));
  }
});

// Change only this checkout's fake local D1 fixture. No HTTP test-control route,
// clock override, hosted database or production authentication hook is added.
function expireLocalDemoListing(){
  const root=fileURLToPath(new URL('../../',import.meta.url));
  const config=JSON.parse(readFileSync(new URL('./wrangler.json',import.meta.url),'utf8'));
  expect(config.name).toBe('intre-noi-local-e2e-only');
  expect(config.vars).toMatchObject({INTRE_NOI_TEST_MODE:'local-d1-only',INTRE_NOI_BUILD:'test'});
  expect(config.d1_databases[0].database_id).toBe('00000000-0000-4000-8000-000000000000');
  execFileSync(process.execPath,[
    fileURLToPath(new URL('../../node_modules/wrangler/bin/wrangler.js',import.meta.url)),
    'd1','execute','intre-noi-local-e2e-only','--config','tests/e2e/wrangler.json',
    '--local','--persist-to','.wrangler/e2e',
    '--command',"UPDATE listings SET available_until=1 WHERE id='00000000000000000000000000000001' AND owner_id='DEMO-owner'",
  ],{cwd:root,timeout:30000,stdio:'pipe',env:{...process.env,CI:'true',WRANGLER_SEND_METRICS:'false'}});
}

test('D1 expiry removes public access and shared phone while preserving authorized history',async({playwright,request})=>{
  test.setTimeout(60000);
  await status(await post(request,'/__test/reset'),200);
  const [owner,buyer,anonymous]=await Promise.all([actor(playwright,'owner'),actor(playwright,'buyer'),actor(playwright)]);
  try{
    const id=await conversation(owner,buyer);
    await status(await post(owner,'/api/conversations/'+id+'/share-phone'),200);
    await status(await post(buyer,'/api/conversations/'+id+'/messages',{body:'DEMO history before expiry'}),201);
    await status(await buyer.put('/api/favorites/'+listingId(1),{headers}),200);
    const photo=await status(await anonymous.get('/api/listings/'+listingId(1)+'/photos/0'),200);
    const etag=photo.headers().etag;
    expect(etag).toBeTruthy();
    await status(await anonymous.get('/api/listings/'+listingId(1)+'/photos/0',{headers:{'if-none-match':etag}}),304);
    expireLocalDemoListing();
    expect((await (await anonymous.get('/api/listings')).json()).listings.map(l=>l.id)).not.toContain(listingId(1));
    expect((await (await anonymous.get('/api/listings?countOnly=1')).json()).total).toBe(7);
    await status(await anonymous.get('/api/listings/'+listingId(1)),404);
    await status(await anonymous.get('/api/listings/'+listingId(1)+'/photos/0',{headers:{'if-none-match':etag}}),404);
    expect((await (await buyer.get('/api/favorites')).json()).listings).toEqual([]);
    await status(await buyer.put('/api/favorites/'+listingId(1),{headers}),404);
    for(const client of [owner,buyer]){
      const detail=await status(await client.get('/api/conversations/'+id),200);
      const data=await detail.json();
      expect(data.phone).toBeNull();
      expect(data.conversation.available).toBe(false);
      expect(data.conversation.phoneShared).toBe(false);
      expect(data.messages.map(m=>m.body)).toEqual(['DEMO history before expiry']);
    }
    await status(await post(owner,'/api/conversations/'+id+'/share-phone'),403);
    await status(await post(buyer,'/api/conversations/'+id+'/messages',{body:'DEMO denied after expiry'}),403);
    await status(await post(buyer,'/api/conversations/'+id+'/viewings',{startsAt:Date.now()+86400000}),403);
    await status(await post(buyer,'/api/contact-requests',{listingId:listingId(1),purpose:'DEMO interes personal dupa expirare.',contactDeclaration:true,declarationVersion:draftInput.declarationVersion}),404);
    await status(await owner.get('/api/mine/'+listingId(1)),200);
    await status(await owner.get('/api/mine/'+listingId(1)+'/photos/0'),200);
    await status(await buyer.get('/api/mine/'+listingId(1)),404);
  }finally{
    await Promise.all([owner,buyer,anonymous].map(client=>client.dispose()));
  }
});
