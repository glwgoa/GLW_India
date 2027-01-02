import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8');
const load = (p, released=false, env='true') => {
  const source = released ? read(p).replace('UNIVERSAL_ATTRIBUTION_RELEASE_APPROVED: boolean = false','UNIVERSAL_ATTRIBUTION_RELEASE_APPROVED: boolean = true') : read(p);
  const js=stripTypeScriptTypes(source).replace(/^import .*;$/gm,'').replace(/\bexport\s+(?=(?:const|function)\b)/g,'');
  const ctx=vm.createContext({UNIVERSAL_ATTRIBUTION:released && env==='true',LOY_GBP_ATTRIBUTION:false,process:{env:{UNIVERSAL_ATTRIBUTION_ENABLED:env}}});
  vm.runInContext(js,ctx); return ctx;
};
const disabled = load('src/lib/ads-attribution.ts');
assert.equal(vm.runInContext('UNIVERSAL_ATTRIBUTION',disabled), false);
assert.equal(disabled.canonicalBrand('Goa Yacht Rentals'),null);
assert.equal(disabled.canonicalBrand('Goa Cruising'),'GoaCruising');
const legacyRefs=load('src/lib/click-refs.ts');
assert.equal(legacyRefs.findRef('GC-ABC234'),'GC-ABC234');
assert.equal(legacyRefs.findRef('CG-ABCDEFGH2345'),null);
assert.equal(legacyRefs.findRef('GYR-ABC234'),null);
assert.equal(legacyRefs.findRef('DCG-ABC234'),null);
const refs=load('src/lib/click-refs.ts',true);
for(const prefix of ['WZ','LOY','GC','GYR','GRC','CG','DCG']) {
  assert.equal(refs.findRef(`Hello (Ref: ${prefix}-ABCDEFGH2345)`),prefix+'-ABCDEFGH2345');
}
assert.equal(refs.findRef('Old ref GC-ABCDEFGH23456'),null);
assert.equal(refs.findRef('Old ref GC-ABC234'),'GC-ABC234');
assert.equal(refs.findRef('Ref GC-000000'),null);
const attr=load('src/lib/ads-attribution.ts',true);
assert.equal(vm.runInContext('UNIVERSAL_ATTRIBUTION',attr),true);
assert.equal(vm.runInContext('UNIVERSAL_ATTRIBUTION',load('src/lib/ads-attribution.ts',true,'false')),false);
assert.deepEqual(JSON.parse(JSON.stringify(attr.readAttribution({campaign_id:'123',adgroup_id:'{adgroupid}',utm_term:'private yacht',matchtype:'e'}))),{campaign_id:'123',utm_term:'private yacht',matchtype:'e'});
// Exercise the exact production enum guard without loading Next/Supabase or making any requests.
const webhook=stripTypeScriptTypes(read('src/app/api/webhooks/kommo/route.ts'));
const guard=webhook.slice(webhook.indexOf('const BRAND_SELECTIONS'),webhook.indexOf('function extendedClick('));
const ctx=vm.createContext({REF_PREFIXES:vm.runInContext('REF_PREFIXES',refs)});
vm.runInContext(guard,ctx);
const click={brand:'Goa Yacht Rentals',ref:'GYR-ABCDEFGH2345'};
const lead=(source,brand)=>({custom_fields_values:[{field_id:1886161,values:[{enum_id:source}]},{field_id:1893223,values:[{enum_id:brand}]}]});
assert.equal(ctx.universalBrandMatches(lead(1309817,1309809),click,true),true);
assert.equal(ctx.universalBrandMatches(lead(1303957,1309643),click,true),false);
assert.equal(ctx.universalBrandMatches(lead(undefined,undefined),click,true),false);
assert.equal(ctx.universalBrandMatches(lead(undefined,undefined),click,false),true);
// Pure, in-memory browser harness; no network calls or CRM writes.
const store=()=>{const values=new Map();return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}};
let allowed=false, requests=[], listeners={};
const window={waterzMeasurementAllowed:()=>allowed,addEventListener:(n,cb)=>listeners[n]=cb};
const page={hostname:'cruisegoa.in',origin:'https://cruisegoa.in',pathname:'/dinner-cruise-goa',search:'?gclid=abc123&campaign_id=123',href:'https://cruisegoa.in/dinner-cruise-goa'};
const doc={currentScript:{getAttribute:()=> 'external'},addEventListener:()=>{}};
const browser=vm.createContext({window,document:doc,location:page,URL,URLSearchParams,sessionStorage:store(),localStorage:store(),Date,fetch:async(url,req)=>{requests.push(JSON.parse(req.body));return {ok:true,json:async()=>({ref:'CG-ABCDEFGH2345'})}},setTimeout});
vm.runInContext(read('public/website-attribution-v2.js'),browser);
const wa='https://wa.me/919999999999?text=Hello';
assert.equal(window.WaterzAttribution.decorate(wa),wa);assert.equal(requests.length,0);
allowed=true;listeners['waterz-measurement-change']();await new Promise(r=>setTimeout(r,0));
assert.equal(requests.length,1);assert.equal(requests[0].campaign_id,'123');assert.equal(requests[0].page,'https://cruisegoa.in/dinner-cruise-goa');
assert.equal(new URL(window.WaterzAttribution.decorate(wa)).searchParams.get('text'),'Hello (Ref: CG-ABCDEFGH2345)');
const oldRef='https://wa.me/919999999999?text=Hello%20(Ref%3A%20CG-ABC234)';assert.equal(window.WaterzAttribution.decorate(oldRef),oldRef);
allowed=false;listeners['waterz-measurement-change']();assert.equal(window.WaterzAttribution.decorate(wa),wa);
console.log('PASS: seven brand refs, legacy refs, metadata validation, enum guard, consent opt-in/revocation and unchanged WhatsApp fallback. No external requests.');
