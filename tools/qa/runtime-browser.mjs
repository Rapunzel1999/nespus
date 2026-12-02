import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const origin=process.env.NESPUS_QA_ORIGIN || 'http://127.0.0.1:8793';
if (new URL(origin).hostname !== '127.0.0.1') throw Error('This probe changes only a local test row; loopback origin required.');
const pwPath=process.env.PLAYWRIGHT_MODULE;
const {chromium}=pwPath ? await import(pathToFileURL(pwPath).href) : await import('playwright');
const out=path.resolve(process.env.NESPUS_QA_OUTPUT || 'docs/verificari/runtime-20261202');
mkdirSync(out,{recursive:true});
const result={startedAt:new Date().toISOString(),origin,sourceCommit:spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).stdout.trim(),browser:null,checks:[],errors:[],limitations:['Local Chromium and local D1; not a hosted deployment check.','No physical device or camera QR scan.','The expiration timestamp of this one synthetic row is advanced directly in the isolated local database. No system clock change.'],syntheticRowsRemoved:false};
function check(name,condition,detail){assert.ok(condition,name);result.checks.push({name,passed:true,...(detail?{detail}:{})});}
function sql(command){
 const r=spawnSync(process.execPath,['--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js','d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to','.wrangler/state','--command',command,'--json'],{encoding:'utf8',timeout:30000});
 if(r.status!==0) throw Error('Local D1 command failed: '+r.stderr.slice(0,1000));
 return JSON.parse(r.stdout);
}
let browser,owner,recipient,created;
const expectedTitle='ATLAS — verificare fictivă';
const expectedBody='Acesta este un mesaj fictiv creat exclusiv pentru verificarea izolată a aplicației Nespus.';
try{
 const before=sql('SELECT COUNT(*) AS count FROM gifts')[0].results[0].count;
 check('Isolated database starts empty',before===0);
 browser=await chromium.launch({headless:true});result.browser=browser.version();
 owner=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 recipient=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 const page=await owner.newPage();
 page.on('pageerror',e=>result.errors.push(e.message));
 const initial=await page.goto(origin+'/atelier');await page.waitForFunction(()=>customElements.get('nespus-atelier'));
 check('Editor served by built Worker',initial.status()===200);
 await page.locator('[data-field="to"]').fill('Destinatar fictiv');
 await page.locator('[data-field="from"]').fill('Creator fictiv');
 await page.locator('[data-field="title"]').fill(expectedTitle);
 await page.locator('[data-field="body"]').fill(expectedBody);
 await page.locator('#availability').selectOption('1');
 const creation=page.waitForResponse(r=>r.url()===origin+'/api/gifts'&&r.request().method()==='POST');
 await page.locator('#publish').click();
 const saved=await creation;created=await saved.json();
 check('UI creates gift through real HTTP API',saved.status()===201 && /^[a-f0-9]{32}$/.test(created.id));
 await page.locator('#share-result:not([hidden])').waitFor();
 check('Share URL matches saved gift',await page.locator('#share-result input').inputValue()===origin+created.url);
 const cookies=await owner.cookies(origin);const cookie=cookies.find(c=>c.name==='nespus_owner');
 check('Ownership cookie is HttpOnly and SameSite Strict',cookie?.httpOnly&&cookie.sameSite==='Strict');
 const persisted=sql("SELECT id,expires_at,created_at FROM gifts WHERE id='"+created.id+"'")[0].results;
 check('Gift exists in local D1',persisted.length===1 && persisted[0].expires_at===created.expiresAt);
 check('One-day expiry comes from server',persisted[0].expires_at-persisted[0].created_at===86400000);
 const ownList=await owner.request.get(origin+'/api/gifts');check('Creator lists its gift',(await ownList.json()).gifts.some(g=>g.id===created.id));
 const otherList=await recipient.request.get(origin+'/api/gifts');check('Other browser cannot list creator gifts',(await otherList.json()).gifts.length===0);
 const forbidden=await recipient.request.delete(origin+'/api/gifts/'+created.id,{headers:{Origin:origin}});
 check('Other browser cannot delete creator gift',forbidden.status()===404);
 const publicGift=await recipient.request.get(origin+'/api/gifts/'+created.id);
 check('Recipient can read active public link',publicGift.status()===200 && (await publicGift.json()).gift.body===expectedBody);
 check('Gift response disables caching',publicGift.headers()['cache-control']==='no-store');
 const qr=await recipient.request.get(origin+'/api/gifts/'+created.id+'/qr');
 check('Active QR is SVG from real route',qr.status()===200 && qr.headers()['content-type']==='image/svg+xml' && (await qr.text()).includes('<svg'));
 await page.locator('#share-result img').waitFor({state:'visible'});
 await page.waitForFunction(()=>document.querySelector('#share-result img').naturalWidth>0);
 check('QR image renders in creator browser',true);
 await page.screenshot({path:path.join(out,'creator-mobile.png'),fullPage:true});
 const giftPage=await recipient.newPage();giftPage.on('pageerror',e=>result.errors.push(e.message));
 await giftPage.goto(origin+created.url);await giftPage.locator('dialog[open]').waitFor();
 await giftPage.locator('.ns-gift-envelope > summary').click();
 check('Recipient opens actual rendered letter',await giftPage.locator('[data-letter]').innerText()===expectedBody);
 check('Recipient sees saved title',await giftPage.locator('[data-gift-title]').innerText()===expectedTitle);
 await giftPage.screenshot({path:path.join(out,'recipient-mobile.png'),fullPage:true});
 const faq=await page.locator('.ns-faq').textContent();const footer=await page.locator('.ns-footer').textContent();
 result.copy={faq,footer,claimsNoServerSave:faq.includes('nu salvează și nu trimite'),claimsShopify:faq.includes('Shopify')||footer.includes('Luma Lift')};
 await page.locator('.ns-faq details').evaluateAll(nodes=>nodes.forEach(n=>n.open=true));
 await page.locator('.ns-faq').scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(out,'faq-mobile.png')});
 await page.setViewportSize({width:1440,height:1000});await page.locator('.ns-faq').scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(out,'faq-desktop.png')});
 const expiredAt=Date.now()-1000;
 sql("UPDATE gifts SET expires_at="+expiredAt+" WHERE id='"+created.id+"'");
 const expired=await recipient.request.get(origin+'/api/gifts/'+created.id);
 const expiredQr=await recipient.request.get(origin+'/api/gifts/'+created.id+'/qr');
 check('Expired gift returns 404 over HTTP',expired.status()===404);
 check('Expired QR returns 404 over HTTP',expiredQr.status()===404);
 await giftPage.reload();await giftPage.locator('#recipient-error:not([hidden])').waitFor();
 check('Expired recipient sees unavailable screen',await giftPage.locator('#recipient-error h1').innerText()==='Acest gând nu mai este disponibil.');
 check('Expired recipient has no open letter',await giftPage.locator('dialog[open]').count()===0);
 await giftPage.screenshot({path:path.join(out,'expired-mobile.png')});
 await page.reload();await page.locator('#my-gifts summary').click();
 await page.getByText('Expirat la ',{exact:false}).first().waitFor();
 check('Creator sees expiration after reload',true);
 const deleted=await owner.request.delete(origin+'/api/gifts/'+created.id,{headers:{Origin:origin}});
 check('Creator can delete expired gift',deleted.status()===200);
 check('Deleted row removed from D1',sql("SELECT COUNT(*) AS count FROM gifts WHERE id='"+created.id+"'")[0].results[0].count===0);
 result.syntheticRowsRemoved=true;
 check('No unhandled browser exceptions',result.errors.length===0);
 result.status='passed';
} catch(error){result.status='failed';result.failure={message:error.message,stack:error.stack};process.exitCode=1;}
finally{
 if(created&&!result.syntheticRowsRemoved&&owner){
  try{const response=await owner.request.delete(origin+'/api/gifts/'+created.id,{headers:{Origin:origin}});result.syntheticRowsRemoved=response.ok();}catch{}
 }
 if(browser) await browser.close();
 result.finishedAt=new Date().toISOString();writeFileSync(path.join(out,'runtime-result.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({status:result.status,checks:result.checks.length,errors:result.errors,copy:result.copy?{claimsNoServerSave:result.copy.claimsNoServerSave,claimsShopify:result.copy.claimsShopify}:null,syntheticRowsRemoved:result.syntheticRowsRemoved,failure:result.failure,output:out}));
}
