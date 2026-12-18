/* Waterz Group: website tracking v2. No conversion events, no CRM credentials, no booking changes. */
(function () {
  "use strict";
  if (window.WaterzAttribution) return;
  var brand = ({"waterz.in":"WZ","lifeonyachts.in":"LOY","goacruising.com":"GC",
    "dinnercruise.goacruising.com":"GC","goarivercruise.com":"GRC","goayachtrental.com":"GYR",
    "cruisegoa.in":"CG","dinnercruisegoa.co.in":"DCG"})[location.hostname.replace(/^www\./,"")];
  if (!brand) return;
  var endpoint = "https://glw-india-ops.mrrtechsolutions.com/api/click-refs";
  var keys = ["gclid","gbraid","wbraid","fbclid","utm_source","utm_medium","utm_campaign","utm_content","utm_term",
    "campaign_id","adgroup_id","creative_id","matchtype","device","network"];
  var storageKey="waterz_web_attribution_v2", consentKey="waterz_website_measurement_v2";
  var consent=false, ref=null, pending=null, generation=0, state=null;
  var control=document.currentScript && document.currentScript.getAttribute("data-consent");
  function read(key,store) { try { return store.getItem(key); } catch(e) {return null;} }
  function write(key,value,store) { try { store.setItem(key,value); } catch(e) {} }
  function erase() { try {sessionStorage.removeItem(storageKey);} catch(e) {} }
  function allowed() {
    if (control==="external") {
      try {return typeof window.waterzMeasurementAllowed==="function" && window.waterzMeasurementAllowed()===true;} catch(e){return false;}
    }
    return consent;
  }
  function clean(v,k) { return typeof v==="string" && v.length<=250 && !/[{}\x00-\x1f\x7f]/.test(v) &&
    (!/^(campaign_id|adgroup_id|creative_id)$/.test(k)||/^\d{1,25}$/.test(v)); }
  function current() {
    var data={}, q=new URLSearchParams(location.search);
    keys.forEach(function(k){var v=q.get(k);if(v&&clean(v,k))data[k]=v;});
    return {params:data,page:location.origin+location.pathname};
  }
  function register() {
    if(!allowed()) {generation++;ref=null;pending=null;state=null;erase();return;}
    var visit=current(), old=null;
    try {old=JSON.parse(read(storageKey,sessionStorage)||"null");} catch(e){}
    if(old && old.page && old.params && Date.now()-old.at<24*60*60*1000 &&
      (!Object.keys(visit.params).length||JSON.stringify(visit.params)===JSON.stringify(old.params))) visit=old;
    if(visit.ref && new RegExp("^"+brand+"-[A-HJ-NP-Z2-9]{12}$").test(visit.ref)) {ref=visit.ref;state=visit;return;}
    if(pending) return;
    state=visit;state.at=Date.now();write(storageKey,JSON.stringify(state),sessionStorage);
    var epoch=generation;
    var body=Object.assign({version:2,consent:true,page:visit.page},visit.params);
    var promise=fetch(endpoint,{method:"POST",credentials:"omit",mode:"cors",headers:{"Content-Type":"text/plain"},body:JSON.stringify(body),keepalive:true})
    .then(function(r){return r.ok?r.json():null;}).then(function(result){
      if(epoch===generation && allowed() && result && new RegExp("^"+brand+"-[A-HJ-NP-Z2-9]{12}$").test(result.ref)){
        ref=result.ref;state.ref=ref;write(storageKey,JSON.stringify(state),sessionStorage);
      }
    }).catch(function(){}).finally(function(){if(pending===promise)pending=null;});
    pending=promise;
  }
  function decorate(link) {
    try {
      var u=new URL(link,location.href);
      if(!["wa.me","api.whatsapp.com","web.whatsapp.com"].includes(u.hostname)||u.protocol!=="https:")return link;
      if(!allowed()||!ref)return link;
      var raw=u.searchParams.get("text")||"Hi, I'd like to enquire.";
      // Leave legacy tracking intact; switch those sites only after removing old injectors.
      if(/\b(?:WZ|LOY|GC|GRC|CG|GYR|DCG)-[A-HJ-NP-Z2-9]{6,12}\b/i.test(raw))return link;
      u.searchParams.set("text",raw+" (Ref: "+ref+")");return u.toString();
    } catch(e){return link;}
  }
  window.WaterzAttribution={decorate:decorate,refresh:register};
  // Decorate at the last moment, preserving the existing destination and message.
  document.addEventListener("click",function(e){
    var a=e.target&&e.target.closest&&e.target.closest("a[href]");
    if(!a)return;
    var old=a.getAttribute("href"), next=decorate(old);
    if(next!==old){
      a.setAttribute("href",next);
      setTimeout(function(){if(a.getAttribute("href")===next)a.setAttribute("href",old);},0);
    }
    if(allowed()&&!ref&&!pending)register();
  },true);
  if(control==="external") {
    window.addEventListener("waterz-measurement-change",register);register();return;
  }
  consent=read(consentKey,localStorage)==="yes";
  function start() {
    var button=document.createElement("button");
    button.type="button";button.textContent="Privacy choices";
    button.style.cssText="position:fixed;bottom:100px;left:10px;z-index:9000;background:white;color:#233;border:1px solid #999;border-radius:6px;padding:6px 10px;font:12px system-ui;cursor:pointer";
    var panel=document.createElement("section");panel.setAttribute("aria-label","Website enquiry measurement");panel.hidden=true;
    panel.style.cssText="position:fixed;bottom:140px;left:10px;right:10px;max-width:350px;z-index:9001;background:white;color:#233;border:1px solid #999;border-radius:10px;padding:14px;font:14px/1.5 system-ui;box-shadow:0 4px 20px #0003";
    var p=document.createElement("p");p.textContent="Allow optional advertising measurement to connect your website visit to an enquiry. You can decline and still use every booking option.";panel.appendChild(p);
    function choice(label,yes){var b=document.createElement("button");b.type="button";b.textContent=label;b.style.cssText="margin:4px;padding:8px;border:1px solid #999;border-radius:5px;background:white;color:#233;cursor:pointer";b.onclick=function(){consent=yes;write(consentKey,yes?"yes":"no",localStorage);panel.hidden=true;register();};panel.appendChild(b);}
    choice("Allow measurement",true);choice("Decline",false);
    button.onclick=function(){panel.hidden=!panel.hidden;};
    document.body.appendChild(button);document.body.appendChild(panel);
    if(!read(consentKey,localStorage))panel.hidden=false;
    register();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();

