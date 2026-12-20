import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const src=fs.readFileSync(new URL('./waterz-utm-whatsapp.php',import.meta.url),'utf8');
const scripts=[...src.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(x=>x[1]);
for(const script of scripts)new vm.Script(script);
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
async function run({query='',referrer='',consent=true,fail=false,sessionStorage=storage()}={}){
 let calls=[],events={},allowed=consent;
 const window={wzConsent:{get:()=>({ads:allowed})},addEventListener:(k,v)=>events[k]=v,crypto:globalThis.crypto,ht_ctc_chat_var:{pre_filled:'I want to reserve Paradise Dinner Cruise package.'}};
 const url=new URL('https://waterz.in/goa-dinner-cruise/'+query);
 const document={referrer,querySelectorAll:()=>[],addEventListener:()=>{},readyState:'complete',documentElement:{}};
 const context=vm.createContext({window,document,location:url,URL,URLSearchParams,Date,sessionStorage,fetch:async(_,opts)=>{const b=JSON.parse(opts.body);calls.push(b);return {ok:!(fail&&b.version===2),json:async()=>({ref:'WZ-ABCDEFGH2345'})}},setTimeout:()=>0,clearTimeout:()=>{},Uint8Array,Math,Promise});
 vm.runInContext(scripts[1],context);
 await new Promise(r=>setImmediate(r));
 return {calls,window,events,sessionStorage,revoke:()=>{allowed=false;events['wz-consent-change']();}};
}
for(const [referrer,source,medium] of [['https://www.google.com/search?q=private','google','organic'],['https://chatgpt.com/c/secret','chatgpt.com','ai_referral'],['https://l.instagram.com/abc','instagram.com' /* host is l.instagram.com */, 'social'],['','unknown','unknown']]){
 const r=await run({referrer});assert.equal(r.calls.length,1);assert.equal(r.calls[0].utm_source,source==='instagram.com'?'l.instagram.com':source);assert.equal(r.calls[0].utm_medium,medium);assert.equal(r.calls[0].gclid,undefined);assert.equal(r.calls[0].page,'https://waterz.in/goa-dinner-cruise/');assert.match(r.window.ht_ctc_chat_var.pre_filled,/Ref: WZ-ABCDEFGH2345/);assert.ok(!JSON.stringify(r.calls).includes('secret'));
}
const paid=await run({query:'?gclid=TEST-WZ-LOCAL&utm_source=google&utm_medium=cpc&utm_campaign=WZ_DC726&adgroup_id=123',referrer:'https://google.com/'});
assert.equal(paid.calls[0].gclid,'TEST-WZ-LOCAL');assert.equal(paid.calls[0].adgroup_id,'123');assert.match(paid.window.ht_ctc_chat_var.pre_filled,/\[Ref: google_WZ_DC726\]/);
const internal=await run({sessionStorage:paid.sessionStorage,referrer:'https://waterz.in/other'});assert.equal(internal.calls.length,0);assert.match(internal.window.ht_ctc_chat_var.pre_filled,/WZ-ABCDEFGH2345/);
const rejected=await run({consent:false,query:'?gclid=TEST'});assert.equal(rejected.calls.length,0);assert.doesNotMatch(rejected.window.ht_ctc_chat_var.pre_filled,/Ref:/);
paid.revoke();assert.doesNotMatch(paid.window.ht_ctc_chat_var.pre_filled,/Ref:/);
const fallback=await run({query:'?gclid=TEST',fail:true});assert.equal(fallback.calls.length,2);assert.match(fallback.window.ht_ctc_chat_var.pre_filled,/WZ-[A-Z2-9]{6}\)/);
const failedOrganic=await run({referrer:'https://google.com',fail:true});assert.equal(failedOrganic.calls.length,1);assert.doesNotMatch(failedOrganic.window.ht_ctc_chat_var.pre_filled,/WZ-/);
console.log('PASS: paid, organic, AI, social, unknown, internal navigation, declined/revoked consent, paid fallback, no false organic code. Mock only.');
