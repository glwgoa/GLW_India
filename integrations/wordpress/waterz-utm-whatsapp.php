<?php
/**
 * Plugin Name: Waterz UTM Capture & WhatsApp Link Injector
 * Description: WZ V5 PILOT - all consented website sources; requires approved universal API release.
 * Requires GTM consent-order and end-to-end verification on the live website.
 */
if (!defined('ABSPATH')) { exit; }
add_action('wp_head', function () {
    if (is_admin() || is_customize_preview()) { return; }
    if (isset($_GET['elementor-preview']) || (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->preview) && \Elementor\Plugin::$instance->preview->is_preview_mode())) { return; }
    ?>
<script data-no-optimize="1" data-cfasync="false">
(function(){
  window.wzWebsiteAttributionV4=true;
  if(window.wzConsent)return;
  var key='wz_consent_v1', choice={analytics:false,ads:false,decided:false};
  function read(){try{var c=JSON.parse(localStorage.getItem(key)||'null');if(c&&c.decided===true&&typeof c.analytics==='boolean'&&typeof c.ads==='boolean')return c;}catch(e){}return null;}
  var stored=read();if(stored)choice=stored;
  window.dataLayer=window.dataLayer||[];
  function gtag(){window.dataLayer.push(arguments);}
  function settings(c){return {analytics_storage:c.analytics?'granted':'denied',ad_storage:c.ads?'granted':'denied',ad_user_data:c.ads?'granted':'denied',ad_personalization:'denied'};}
  gtag('consent','default',settings({analytics:false,ads:false}));
  gtag('set','ads_data_redaction',true);
  if(stored)gtag('consent','update',settings(choice));
  function clearAds(){try{sessionStorage.removeItem('wz_attribution_v4');sessionStorage.removeItem('wz_attribution_v5');['utm_source','utm_medium','utm_campaign','gclid'].forEach(function(k){sessionStorage.removeItem('kommo_'+k);});}catch(e){}try{document.cookie='wz_wa_ref=; Max-Age=0; path=/; SameSite=Lax; Secure';}catch(e){}}
  if(!choice.ads)clearAds();
  function save(analytics,ads){choice={analytics:!!analytics,ads:!!ads,decided:true};try{localStorage.setItem(key,JSON.stringify(choice));}catch(e){}if(!choice.ads)clearAds();gtag('consent','update',settings(choice));window.dispatchEvent(new Event('wz-consent-change'));}
  window.wzConsent={get:function(){return Object.assign({},choice);},save:save};
  function ui(){
    if(document.getElementById('wz-privacy-settings'))return;
    var panel=document.createElement('section');panel.id='wz-privacy-panel';panel.setAttribute('aria-label','Privacy choices');panel.style.cssText='position:fixed;bottom:80px;left:12px;right:12px;max-width:490px;z-index:100000;background:#fff;color:#152733;border:1px solid #b7c3c9;border-radius:12px;padding:16px;box-shadow:0 6px 24px #0003;font:14px/1.5 system-ui,sans-serif';
    panel.innerHTML='<strong>Privacy choices</strong><p style="margin:8px 0">Optional analytics help us improve the website. Advertising measurement links ad visits to enquiries and may send your contact information to Google for measurement. You can decline and still enquire or book.</p><label style="display:block"><input type="checkbox" id="wz-analytics-choice"> Analytics</label><label style="display:block"><input type="checkbox" id="wz-ads-choice"> Advertising measurement</label><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px"><button type="button" data-choice="accept">Accept all</button><button type="button" data-choice="reject">Reject optional</button><button type="button" data-choice="save">Save choices</button></div>';
    var btn=document.createElement('button');btn.type='button';btn.id='wz-privacy-settings';btn.textContent='Privacy settings';btn.style.cssText='position:fixed;bottom:82px;right:12px;z-index:99999;font:12px system-ui;background:#fff;color:#152733;border:1px solid #b7c3c9;border-radius:6px;padding:6px 10px;cursor:pointer';
    document.body.appendChild(btn);document.body.appendChild(panel);
    function show(){panel.querySelector('#wz-analytics-choice').checked=choice.analytics;panel.querySelector('#wz-ads-choice').checked=choice.ads;panel.hidden=false;}
    btn.addEventListener('click',show);
    panel.querySelectorAll('button').forEach(function(b){b.style.cssText='font:inherit;cursor:pointer;background:#fff;color:#152733;border:1px solid #64748b;border-radius:6px;padding:7px 10px';b.addEventListener('click',function(){var a=b.dataset.choice;save(a==='accept'||(a==='save'&&panel.querySelector('#wz-analytics-choice').checked),a==='accept'||(a==='save'&&panel.querySelector('#wz-ads-choice').checked));panel.hidden=true;});});
    panel.hidden=choice.decided;if(!choice.decided)show();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ui);else ui();
})();
</script>
    <?php
}, -9999);

add_action('wp_footer', function () {
    if (is_admin() || is_customize_preview() || isset($_GET['elementor-preview'])) { return; }
    ?>
<script data-no-optimize="1" data-cfasync="false" id="wz-utm-whatsapp">
(function(){
  'use strict';
  if(window.wzAttributionV4)return;
  window.wzAttributionV4=true;
  window.wzAttributionV5=true;
  var endpoint='https://glw-india-ops.mrrtechsolutions.com/api/click-refs', key='wz_attribution_v5';
  var keys=['gclid','gbraid','wbraid','fbclid','utm_source','utm_medium','utm_campaign','utm_content','utm_term','campaign_id','adgroup_id','creative_id','matchtype','device','network'];
  var page=location.origin+location.pathname, incoming={}, state={params:{},page:page}, pending=null;
  var defaultText='Hi, I would like to inquire about this booking.';
  function allowed(){return !!(window.wzConsent&&window.wzConsent.get().ads);}
  function id(p){return p.gclid||p.gbraid||p.wbraid||'';}
  function newRef(){var a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',b=new Uint8Array(6);if(window.crypto&&window.crypto.getRandomValues)window.crypto.getRandomValues(b);else for(var i=0;i<6;i++)b[i]=Math.floor(Math.random()*256);return 'WZ-'+Array.from(b,function(n){return a[n%a.length];}).join('');}
  try{var q=new URLSearchParams(location.search);keys.forEach(function(k){var v=q.get(k);if(v&&v.length<=250&&!/[{}\x00-\x1f\x7f]/.test(v)&&(!/^(campaign_id|adgroup_id|creative_id)$/.test(k)||/^\d{1,25}$/.test(v)))incoming[k]=v;});}catch(e){}
  // Infer only a coarse source from the referrer host. Never send full referrer URLs.
  function externalSource(){
    try {
      var h=new URL(document.referrer).hostname.toLowerCase().replace(/^www\./,'');
      if(h==='waterz.in'||h.endsWith('.waterz.in'))return null;
      if(h==='gemini.google.com')return {utm_source:h,utm_medium:'ai_referral'};
      if(/(^|\.)google\.(com|co\.in|co\.uk|in)$/.test(h))return {utm_source:'google',utm_medium:'organic'};
      if(/(^|\.)(bing\.com|search\.yahoo\.com|duckduckgo\.com)$/.test(h))return {utm_source:h,utm_medium:'organic'};
      if(/(^|\.)(chatgpt\.com|chat\.openai\.com|perplexity\.ai|gemini\.google\.com)$/.test(h))return {utm_source:h,utm_medium:'ai_referral'};
      if(/(^|\.)(facebook\.com|instagram\.com|tiktok\.com|linkedin\.com|x\.com|twitter\.com)$/.test(h))return {utm_source:h,utm_medium:'social'};
      return {utm_source:'other_referral',utm_medium:'referral'};
    } catch(e){return null;}
  }
  function acquisition(){
    var data=Object.assign({},incoming), ext=externalSource();
    if(id(data)){if(!data.utm_source)data.utm_source='google';if(!data.utm_medium)data.utm_medium='cpc';}
    else if(data.fbclid){if(!data.utm_source)data.utm_source='facebook';if(!data.utm_medium)data.utm_medium='unknown';}
    else if(ext){if(!data.utm_source)data.utm_source=ext.utm_source;if(!data.utm_medium && !incoming.utm_source)data.utm_medium=ext.utm_medium;}
    if(!data.utm_source)data.utm_source='unknown';
    if(!data.utm_medium)data.utm_medium='unknown';
    return data;
  }
  var explicit=Object.keys(incoming).length>0, ext=externalSource(), visit=acquisition(), generation=0;
  function persist(){if(allowed())try{sessionStorage.setItem(key,JSON.stringify(state));['utm_source','utm_medium','utm_campaign','gclid'].forEach(function(k){if(state.legacyParams&&state.legacyParams[k])sessionStorage.setItem('kommo_'+k,state.legacyParams[k]);else sessionStorage.removeItem('kommo_'+k);});}catch(e){}}
  function load(){
    if(!allowed()){generation++;state={params:{},page:page};pending=null;return;}
    var old=null;
    try{old=JSON.parse(sessionStorage.getItem(key)||'null');}catch(e){}
    var fresh=old&&old.params&&old.page&&Date.now()-old.at<24*60*60*1000;
    // Internal navigation retains the original acquisition. A fresh explicit campaign or external source starts a new visit.
    var same=JSON.stringify(visit)===JSON.stringify(fresh&&old.params);
    if(fresh&&((!explicit&&!ext)||same)){if(!pending)state=old;return;}
    generation++;pending=null;
    state={params:visit,page:page,at:Date.now(),legacyParams:Object.assign({},incoming)};
    persist();
  }
  function attributable(){return allowed();}
  function legacy(){if(!allowed())return '';var p=state.legacyParams||{},s=p.utm_source,c=p.utm_campaign;function safe(v){return String(v||'').replace(/[^A-Za-z0-9 ._-]/g,'').slice(0,80);}return s?' [Ref: '+safe(s)+(c?'_'+safe(c):'')+']':(state.params.utm_source==='unknown'?' [Ref: Direct]':'');}
  function ensure(){
    if(!attributable()||state.sent||pending)return;
    var epoch=generation, current=state;
    function send(body){return fetch(endpoint,{method:'POST',credentials:'omit',keepalive:true,mode:'cors',headers:{'Content-Type':'text/plain'},body:JSON.stringify(body)});}
    function valid(){return epoch===generation&&allowed()&&state===current;}
    var record={};
    pending=record;
    // New codes are generated by the API and used only after confirmed storage.
    record.promise=Promise.resolve().then(function(){return send(Object.assign({version:2,consent:true,page:current.page},current.params));})
      .then(function(r){if(!r.ok)throw Error('v2 unavailable');return r.json();})
      .then(function(r){if(!valid())return;if(!r||!/^WZ-[A-HJ-NP-Z2-9]{12}$/.test(r.ref))throw Error('invalid reference');current.ref=r.ref;current.sent=true;persist();all();})
      .catch(function(){
        // Preserve legacy paid attribution when the new service is disabled/unavailable.
        if(!valid()||!id(current.params))return;
        if(!current.fallbackRef){current.fallbackRef=newRef();persist();}
        var legacyBody=Object.assign({},current.params,{ref:current.fallbackRef,page:current.page});
        delete legacyBody.fbclid;
        return send(legacyBody).then(function(r){if(r.ok&&valid()){current.ref=current.fallbackRef;current.sent=true;persist();all();}}).catch(function(){});
      }).finally(function(){if(pending===record)pending=null;});
  }
  function message(raw){
    var text=raw.replace(/\s*\(Ref: WZ-[A-Z0-9]{6,12}\)/g,'').replace(/\s*\[Ref: [^\]]*\]/g,'');
    if(attributable()&&state.sent&&state.ref)text+=' (Ref: '+state.ref+')';
    return text+legacy();
  }
  function tag(a){
    try{
      var u=new URL(a.getAttribute('href'),location.href);
      if(!(/^(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)$/i.test(u.hostname)&&/^https?:$/.test(u.protocol))&&u.protocol!=='whatsapp:')return;
      var raw=u.searchParams.get('text')||defaultText, next=message(raw);
      if(next!==raw||(!u.searchParams.has('text')&&allowed())){u.searchParams.set('text',next);a.setAttribute('href',u.toString());}
    }catch(e){}
  }
  function tagCtc(){
    var v=window.ht_ctc_chat_var;
    if(v&&typeof v.pre_filled==='string')v.pre_filled=message(v.pre_filled);
  }
  window.wzDecorateWhatsAppMessage=message;
  function all(){document.querySelectorAll('a[href*="whatsapp"],a[href*="wa.me"]').forEach(tag);tagCtc();}
  function refresh(){load();if(attributable())ensure();all();}
  refresh();
  window.addEventListener('wz-consent-change',refresh);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',all);
  window.addEventListener('load',all);
  setTimeout(all,1500);setTimeout(all,4000);
  document.addEventListener('click',function(e){try{if(attributable())ensure();var a=e.target&&e.target.closest&&e.target.closest('a[href]');if(a)tag(a);tagCtc();}catch(x){}},true);
  var timer;try{new MutationObserver(function(){clearTimeout(timer);timer=setTimeout(all,200);}).observe(document.documentElement,{childList:true,subtree:true});}catch(e){}
})();
</script>
    <?php
}, 100);

