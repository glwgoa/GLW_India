// Offline regression tests. No network, real credentials, CRM, Supabase, or production events.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
const path = process.argv[2] ?? "src/lib/kommo-attribution-guard.ts";
const original = readFileSync(path, "utf8");
const stripped = stripTypeScriptTypes(original
  .replace('import "server-only";', "")
  .replace('import { createClient } from "@supabase/supabase-js";', 'const createClient = () => globalThis.testGuard.client;')
  .replace('import { kommoFetch, KommoError } from "@/lib/kommo";', 'const { kommoFetch, KommoError } = globalThis.testGuard;'), {mode:"transform"});
let calls = [], results = [], failure;
class KommoError extends Error { constructor(status, detail="") { super(detail); this.status = status; } }
globalThis.testGuard = {
  KommoError,
  kommoFetch: async () => { calls.push("fetch"); if (failure) throw failure; return {ok: true}; },
  client: {rpc: async (name, args) => { calls.push([name, args]); if(name==="reserve_kommo_attribution_slot") return results.shift() ?? {data:0}; return {data:null}; }},
};
const { attributionKommoFetch: request } = await import("data:text/javascript;base64,"+Buffer.from(stripped).toString("base64"));
const run = () => request("test", "synthetic-not-a-real-token", "/leads/123");
const reset = (enabled, reservations = [], error) => {
  process.env.KOMMO_ATTRIBUTION_GUARD_ENABLED=enabled?"1":"0";
  process.env.NEXT_PUBLIC_SUPABASE_URL="https://example.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY="synthetic-not-a-real-key";
  calls=[];results=reservations;failure=error;
};
reset(false); await run(); assert.deepEqual(calls,["fetch"]);
reset(true,[{data:0}]); await run(); assert.equal(calls.filter(x=>x==="fetch").length,1);
reset(true,[{data:-1}]); await assert.rejects(run,/circuit open/); assert.equal(calls.includes("fetch"),false);
reset(true,[{error:{message:"test failure"}}]); await assert.rejects(run,/gate unavailable/); assert.equal(calls.includes("fetch"),false);
reset(true,[{data:10000}]); await assert.rejects(run,/gate busy/); assert.equal(calls.includes("fetch"),false);
reset(true,[{data:20},{data:0}]); await run(); assert.equal(calls.filter(x=>x==="fetch").length,1);
reset(true,[{data:0}],new KommoError(403)); await assert.rejects(run,KommoError); assert.deepEqual(calls.at(-1),["pause_kommo_attribution_gate",{p_status:403,p_seconds:900}]); assert.equal(calls.filter(x=>x==="fetch").length,1);
reset(true,[{data:0}],new KommoError(429,'{"retry_after":1200}')); await assert.rejects(run,KommoError); assert.deepEqual(calls.at(-1),["pause_kommo_attribution_gate",{p_status:429,p_seconds:1200}]); assert.equal(calls.filter(x=>x==="fetch").length,1);
reset(true,[{data:0}],new KommoError(404)); await assert.rejects(run,KommoError); assert.equal(calls.length,2);
delete globalThis.testGuard;
console.log("PASS: 9 offline rate-guard regression cases");
