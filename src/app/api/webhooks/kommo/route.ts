import { randomUUID, timingSafeEqual } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import { createClient as createServiceRoleClient } from "@supabase/supabase-js";
import { normalizeLeadSource, phoneDigits } from "@/lib/lead-source";
import { KommoError } from "@/lib/kommo";
import { attributionKommoFetch as kommoFetch, attributionGuardEnabled, rethrowGuardFailure } from "@/lib/kommo-attribution-guard";
import { findRef, REF_PREFIXES } from "@/lib/click-refs";
import { ADS_FIELDS, ATTR_KEYS, CLICK_COLUMNS, canonicalBrand, adgroupName, UNIVERSAL_ATTRIBUTION, WEBSITE_REFERENCE_FIELD, isUniversalRef } from "@/lib/ads-attribution";

/**
 * Kommo "lead added / lead status changed" webhook: /api/webhooks/kommo?secret=...
 * One Kommo account and one Goa pipeline (KOMMO_PIPELINE_LOY_WZ) serve both brands;
 * the lead's source decides the brand. Each brand has keywords (KOMMO_BRAND_LOY / KOMMO_BRAND_WZ,
 * comma-separated; defaults below) matched against the source name, tags and custom field values.
 * Kommo wants a reply within ~2s, so we answer at once and fetch the full lead afterwards.
 */

const BRAND_KEYWORDS: { name: string; envKey: string; defaults: string }[] = [
  {
    name: "Life on Yachts",
    envKey: "KOMMO_BRAND_LOY",
    defaults: "loy,life on yachts,lifeonyachts",
  },
  { name: "Waterz Goa", envKey: "KOMMO_BRAND_WZ", defaults: "wz,waterz" },
];

/** Whole-word, case-insensitive match, so "wz" doesn't hit inside other words. */
function hasKeyword(text: string, keyword: string) {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, "i").test(text);
}

/** Brand from the lead's source text, or null when no brand (or both brands) match. */
function brandFromSource(texts: (string | null | undefined)[]) {
  const text = texts.filter(Boolean).join(" | ");
  const matches = BRAND_KEYWORDS.filter(({ envKey, defaults }) =>
    (process.env[envKey] || defaults)
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean)
      .some((k) => hasKeyword(text, k)),
  );
  return matches.length === 1 ? matches[0].name : null;
}

/**
 * The brand picked in Kommo's "LEAD SOURCE" select (KOMMO_BRAND_FIELD_ID, default 1886161).
 * Variants of the two main brands ("Waterz FB", "Life On Yachts Goa") are folded into their canonical
 * name; any other option ("Goa Cruising", ...) is used as-is so new Kommo options show up on their own.
 */
function brandFromSelect(fields: KommoCustomField[] | null | undefined) {
  const id = Number(process.env.KOMMO_BRAND_FIELD_ID || 1886161);
  const raw = fields?.find((f) => f.field_id === id)?.values?.[0]?.value;
  const value = raw == null ? "" : String(raw).trim();
  if (!value) return null;
  if (/life\s*on\s*yachts|\bloy\b/i.test(value)) return "Life on Yachts";
  if (/waterz|gowaterz|\bwz\b/i.test(value)) return "Waterz Goa";
  return value;
}

/**
 * Pipeline IDs we save leads from (KOMMO_PIPELINE_LOY_WZ, comma-separated). Empty means every pipeline.
 * Each entry may be the ID or the pipeline's URL (".../leads/pipeline/6262459"); the last number is used.
 */
function allowedPipeline(pipelineId: number | undefined) {
  const ids = (process.env.KOMMO_PIPELINE_LOY_WZ ?? "")
    .split(",")
    .map((x) => x.trim().match(/(\d+)\/?$/)?.[1])
    .filter((x): x is string => Boolean(x))
    .map(Number);
  return ids.length === 0 || (pipelineId != null && ids.includes(pipelineId));
}

type KommoCustomField = {
  field_id?: number | null;
  field_code?: string | null;
  field_name?: string | null;
  values?: { value?: unknown; enum_code?: string | null; enum_id?: number }[];
};

type KommoLead = {
  id: number;
  name?: string;
  status_id?: number;
  pipeline_id?: number;
  source_id?: number | null;
  created_at?: number;
  custom_fields_values?: KommoCustomField[] | null;
  _embedded?: {
    contacts?: { id: number; is_main?: boolean }[];
    tags?: { name?: string }[];
    source?: { name?: string } | null;
  };
};

type KommoContact = {
  id: number;
  name?: string;
  custom_fields_values?: KommoCustomField[] | null;
};

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Lead IDs from Kommo's form-encoded body: leads[add|status|update][0][id]=123 are re-synced,
 * leads[delete][0][id]=123 are removed from the dashboard.
 */
function leadIdsFromForm(form: URLSearchParams) {
  const sync = new Set<number>();
  const remove = new Set<number>();
  for (const [key, value] of form) {
    const m = key.match(/^leads\[(add|status|update|delete)\]\[\d+\]\[id\]$/);
    const id = Number(value);
    if (!m || !Number.isFinite(id) || id <= 0) continue;
    (m[1] === "delete" ? remove : sync).add(id);
  }
  return { sync: [...sync], remove: [...remove] };
}

/**
 * Incoming chat messages from Kommo's form body: message[add][0][text], [entity_type], [entity_id],
 * [contact_id], [type]. Only incoming messages that contain an ad-click ref code are kept.
 */
function refMessagesFromForm(form: URLSearchParams) {
  const byIndex = new Map<string, Record<string, string>>();
  for (const [key, value] of form) {
    const m = key.match(/^message\[add\]\[(\d+)\]\[(\w+)\]$/);
    if (!m) continue;
    if (!byIndex.has(m[1])) byIndex.set(m[1], {});
    byIndex.get(m[1])![m[2]] = value;
  }
  const out: { ref: string; leadId: number | null; contactId: number | null }[] = [];
  for (const msg of byIndex.values()) {
    if (msg.type && msg.type !== "incoming") continue;
    const ref = findRef(msg.text);
    if (!ref) continue;
    const entityId = Number(msg.entity_id ?? msg.element_id);
    const isLead = (msg.entity_type ?? msg.element_type) === "lead" || msg.element_type === "2";
    const contactId = Number(msg.contact_id);
    out.push({
      ref,
      leadId: isLead && entityId > 0 ? entityId : null,
      contactId: contactId > 0 ? contactId : null,
    });
  }
  return out;
}

function fieldValue(
  fields: KommoCustomField[] | null | undefined,
  ...names: string[]
) {
  const wanted = names.map((n) => n.toLowerCase());
  const field = fields?.find(
    (f) =>
      wanted.includes((f.field_code ?? "").toLowerCase()) ||
      wanted.includes((f.field_name ?? "").toLowerCase()),
  );
  const v = field?.values?.[0]?.value;
  return v == null || v === "" ? null : String(v);
}

function fieldById(fields: KommoCustomField[] | null | undefined, id: number) {
  const value = fields?.find(f => f.field_id === id)?.values?.[0]?.value;
  return value == null || value === "" ? null : String(value);
}
function present(key: string, value: string | null | undefined) {
  return value ? { [key]: value } : {};
}
function extendedAttributionBrand(brand: string) {
  const canonical = canonicalBrand(brand);
  return canonical === "GoaCruising" || canonical === "Life on Yachts" || canonical === "Waterz Goa";
}
// Exact current Brand Master select enum IDs; never assign or change them from a message.
const BRAND_SELECTIONS: Record<string, {brand: number; sources: number[]}> = {
  WZ: {brand:1309643,sources:[1303957,1304341,1307885]},
  LOY: {brand:1309645,sources:[1303961,1304387]},
  GC: {brand:1309647,sources:[1303959,1304339]},
  GYR: {brand:1309809,sources:[1309817]},
  GRC: {brand:1309811,sources:[1303963]},
  CG: {brand:1309813,sources:[1304003]},
  DCG: {brand:1309815,sources:[1309819]},
};
function universalBrandMatches(lead: KommoLead, click: ClickRef, ready: boolean) {
  const prefix = click.ref.split("-")[0];
  const rule = BRAND_SELECTIONS[prefix];
  if (!rule || REF_PREFIXES[prefix] !== click.brand) return false;
  const enumId = (id: number) => lead.custom_fields_values?.find(f => f.field_id === id)?.values?.[0]?.enum_id;
  const source = enumId(1886161), brand = enumId(1893223);
  if (ready && (!source || !brand)) return false;
  return (!source || rule.sources.includes(source)) && (!brand || brand === rule.brand);
}
function extendedClick(click: ClickRef) {
  return (UNIVERSAL_ATTRIBUTION && isUniversalRef(click.ref)) || extendedAttributionBrand(click.brand);
}
function compatibleClick(lead: KommoLead, click: ClickRef) {
  const fields = lead.custom_fields_values;
  const existingGclid = fieldValue(fields, "GCLID") ?? fieldById(fields, Number(process.env.KOMMO_GCLID_FIELD_ID || 579936));
  if (existingGclid && existingGclid !== click.gclid) return false;
  const existingRef = fieldById(fields, ADS_FIELDS.ref_code);
  const websiteRef = fieldById(fields, WEBSITE_REFERENCE_FIELD);
  if (UNIVERSAL_ATTRIBUTION && websiteRef && websiteRef !== click.ref) return false;
  if (isUniversalRef(click.ref)) {
    if (!UNIVERSAL_ATTRIBUTION || !universalBrandMatches(lead, click, false)) return false;
  }
  if (existingRef && existingRef !== click.ref) return false;
  const selected = brandFromSelect(fields);
  if (!selected) return true;
  return (canonicalBrand(selected) ?? selected.toLowerCase()) === (canonicalBrand(click.brand) ?? click.brand.toLowerCase());
}

async function kommoGet<T>(
  subdomain: string,
  token: string,
  path: string,
): Promise<T | null> {
  try {
    return await kommoFetch<T>(subdomain, token, path);
  } catch (e) {
    if (e instanceof KommoError && e.status === 404) return null;
    throw e;
  }
}

type KommoEnv = {
  subdomain: string;
  token: string;
  supabaseUrl: string;
  serviceRoleKey: string;
};

function kommoEnv(): KommoEnv | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const subdomain = process.env.KOMMO_SUBDOMAIN;
  const token = process.env.KOMMO_LONG_LIVED_TOKEN;
  if (!supabaseUrl || !serviceRoleKey || !subdomain || !token) {
    console.error("Kommo webhook: missing Supabase or Kommo env vars");
    return null;
  }
  return { subdomain, token, supabaseUrl, serviceRoleKey };
}

function serviceClient(env: KommoEnv) {
  return createServiceRoleClient(env.supabaseUrl, env.serviceRoleKey, {
    auth: { persistSession: false },
  });
}

function mainContactId(lead: KommoLead) {
  return (
    lead._embedded?.contacts?.find((c) => c.is_main)?.id ??
    lead._embedded?.contacts?.[0]?.id ??
    null
  );
}

/** Source names by ID, looked up once per run (failures fall back to null; other hints still work). */
function sourceLookup(env: KommoEnv) {
  const cache = new Map<number, Promise<string | null>>();
  return (id: number | null | undefined) => {
    if (!id) return Promise.resolve(null);
    if (!cache.has(id)) {
      cache.set(
        id,
        kommoGet<{ name?: string }>(env.subdomain, env.token, `/sources/${id}`)
          .then((s) => s?.name ?? null)
          .catch((error) => { rethrowGuardFailure(error); return null; }),
      );
    }
    return cache.get(id)!;
  };
}

/** The kommo_leads row for a lead, its main contact and its source name. */
function legacyLeadRow(
  lead: KommoLead,
  contact: KommoContact | null,
  sourceName: string | null,
  click: ClickRef | null = null,
) {
  const fields = lead.custom_fields_values;
  const phone = fieldValue(contact?.custom_fields_values, "PHONE");
  const utmSource = fieldValue(fields, "UTM_SOURCE");
  const utmMedium = fieldValue(fields, "UTM_MEDIUM");
  const utmCampaign = fieldValue(fields, "UTM_CAMPAIGN");
  // A matched website ref code fills the gclid when Kommo's own GCLID field is empty.
  const gclid = fieldValue(fields, "GCLID") ?? click?.gclid ?? null;
  const refCode =
    fieldValue(fields, "REF_CODE", "Ref code", "Reference code") ?? click?.ref ?? null;
  const tags = (lead._embedded?.tags ?? []).map((t) => t.name);
  const channel = [sourceName, lead._embedded?.source?.name, lead.name, ...tags]
    .filter(Boolean)
    .join(" ");
  const fieldTexts = (fields ?? []).flatMap((f) =>
    (f.values ?? []).map((v) => (v.value == null ? null : String(v.value))),
  );
  // A website ref code names its brand ("GRC-…" = River Cruise Goa) when the select is empty.
  const refPrefix = refCode?.split("-")[0] as keyof typeof REF_PREFIXES | undefined;
  const brand =
    brandFromSelect(fields) ??
    (refPrefix === "GRC" ? (click?.brand ?? "River Cruise Goa") : refPrefix && REF_PREFIXES[refPrefix] ? REF_PREFIXES[refPrefix] : null) ??
    brandFromSource([
      sourceName,
      lead._embedded?.source?.name,
      ...tags,
      ...fieldTexts,
      lead.name,
    ]);
  return {
    kommo_lead_id: lead.id,
    brand,
    contact_name: contact?.name ?? null,
    phone,
    phone_digits: phoneDigits(phone),
    source: normalizeLeadSource({ utmSource, utmMedium, gclid, channel }),
    utm_source: utmSource,
    utm_medium: utmMedium,
    utm_campaign: utmCampaign,
    ref_code: refCode,
    gclid,
    status: lead.status_id != null ? String(lead.status_id) : null,
    raw_payload: { lead, contact },
    lead_created_at: lead.created_at
      ? new Date(lead.created_at * 1000).toISOString()
      : null,
    updated_at: new Date().toISOString(),
  };
}


function leadRow(
  lead: KommoLead,
  contact: KommoContact | null,
  sourceName: string | null,
  click: ClickRef | null = null,
) {
  // Goa Cruising, Life on Yachts and Waterz use the extended attribution payload.
  if (click && isUniversalRef(click.ref) && (!UNIVERSAL_ATTRIBUTION || !universalBrandMatches(lead, click, true))) click = null;
  if (!click || !extendedClick(click)) return legacyLeadRow(lead, contact, sourceName, click);
  if (click && !compatibleClick(lead, click)) click = null;
  const fields = lead.custom_fields_values;
  const phone = fieldValue(contact?.custom_fields_values, "PHONE");
  const utmSource = fieldValue(fields, "UTM_SOURCE") ?? click?.utm_source ?? null;
  const utmMedium = fieldValue(fields, "UTM_MEDIUM") ?? click?.utm_medium ?? null;
  const utmCampaign = fieldValue(fields, "UTM_CAMPAIGN") ?? click?.utm_campaign ?? null;
  // A matched website ref code fills the gclid when Kommo's own GCLID field is empty.
  const gclid = fieldValue(fields, "GCLID") ?? click?.gclid ?? null;
  const refCode =
    fieldById(fields, ADS_FIELDS.ref_code) ?? fieldValue(fields, "REF_CODE", "Ref code", "Reference code") ?? click?.ref ?? null;
  const tags = (lead._embedded?.tags ?? []).map((t) => t.name);
  const channel = [sourceName, lead._embedded?.source?.name, lead.name, ...tags]
    .filter(Boolean)
    .join(" ");
  const fieldTexts = (fields ?? []).flatMap((f) =>
    (f.values ?? []).map((v) => (v.value == null ? null : String(v.value))),
  );
  // Use the stored click brand, never infer historical GRC ownership from its reused prefix.
  const brand =
    brandFromSelect(fields) ??
    click?.brand ??
    brandFromSource([
      sourceName,
      lead._embedded?.source?.name,
      ...tags,
      ...fieldTexts,
      lead.name,
    ]);
  return {
    kommo_lead_id: lead.id,
    brand,
    contact_name: contact?.name ?? null,
    phone,
    phone_digits: phoneDigits(phone),
    source: normalizeLeadSource({ utmSource, utmMedium, gclid, channel }),
    utm_source: utmSource,
    utm_medium: utmMedium,
    utm_campaign: utmCampaign,
    ...Object.fromEntries(ATTR_KEYS.filter(k => k !== "utm_source" && k !== "utm_medium").flatMap(k => {
      const id = ADS_FIELDS[k as keyof typeof ADS_FIELDS];
      const value = (id ? fieldById(fields, id) : fieldValue(fields, k)) ?? click?.[k];
      return value ? [[k, value]] : [];
    })),
    ...present("adgroup_name", fieldById(fields, ADS_FIELDS.adgroup_name) ?? adgroupName(fieldById(fields, ADS_FIELDS.adgroup_id) ?? click?.adgroup_id)),
    ...present("landing_page", fieldById(fields, ADS_FIELDS.landing_page) ?? click?.landing_page),
    ...present("gbraid", click?.gbraid),
    ...present("wbraid", click?.wbraid),
    ...(UNIVERSAL_ATTRIBUTION && isUniversalRef(click?.ref ?? "") ? present("fbclid", click?.fbclid) : {}),
    ref_code: refCode,
    gclid,
    status: lead.status_id != null ? String(lead.status_id) : null,
    raw_payload: { lead, contact },
    lead_created_at: lead.created_at
      ? new Date(lead.created_at * 1000).toISOString()
      : null,
    updated_at: new Date().toISOString(),
  };
}

type ClickRef = { ref: string; brand: string; gclid: string | null; kommo_lead_id: number | null } & Partial<Record<typeof ATTR_KEYS[number] | "gbraid" | "wbraid" | "landing_page" | "utm_campaign" | "fbclid", string | null>>;

/** A ref code staff pasted into the lead (name, a REF_CODE field or any other field value). */
function refFromLead(lead: KommoLead) {
  const texts = [
    ...(UNIVERSAL_ATTRIBUTION ? [fieldById(lead.custom_fields_values, ADS_FIELDS.ref_code), fieldById(lead.custom_fields_values, WEBSITE_REFERENCE_FIELD)] : []),
    lead.name,
    ...(lead.custom_fields_values ?? []).flatMap((f) =>
      (f.values ?? []).map((v) => (v.value == null ? null : String(v.value))),
    ),
  ];
  for (const t of texts) {
    const ref = findRef(t);
    if (ref) return ref;
  }
  return null;
}

/**
 * The website click for a lead: by a ref code found on the lead, else one already linked to it
 * (from its first WhatsApp message). Links the ref to the lead the first time it is seen.
 */
async function clickForLead(env: KommoEnv, lead: KommoLead): Promise<ClickRef | null> {
  const supabase = serviceClient(env);
  const ref = refFromLead(lead);
  const { data, error } = ref
    ? await supabase.from("click_refs").select(CLICK_COLUMNS).eq("ref", ref).maybeSingle()
    : await supabase
        .from("click_refs")
        .select(CLICK_COLUMNS)
        .eq("kommo_lead_id", lead.id)
        .order("matched_at", { ascending: true })
        .limit(1)
        .maybeSingle();
  if (error) {
    console.error(`Kommo webhook: click_refs lookup for lead ${lead.id} failed`, error.message);
    if (attributionGuardEnabled()) throw new Error("Click reference lookup failed");
    return null;
  }
  const click = data as unknown as ClickRef | null;
  if (!click || !compatibleClick(lead, click)) return null;
  if (click.kommo_lead_id != null) return click.kommo_lead_id === lead.id ? click : null;
  await linkRef(env, click.ref, lead.id);
  const { data: linked, error: linkedError } = await supabase.from("click_refs").select(CLICK_COLUMNS).eq("ref", click.ref).eq("kommo_lead_id", lead.id).maybeSingle();
  if (linkedError && attributionGuardEnabled()) throw new Error("Click reference verification failed");
  return linked as unknown as ClickRef | null;
}

/** Record that `ref` belongs to `leadId`. First lead wins; later matches are ignored. */
async function linkRef(env: KommoEnv, ref: string, leadId: number) {
  const { error } = await serviceClient(env)
    .from("click_refs")
    .update({ kommo_lead_id: leadId, matched_at: new Date().toISOString() })
    .eq("ref", ref)
    .is("kommo_lead_id", null);
  if (error) {
    if (attributionGuardEnabled()) throw new Error("Click reference link failed");
    console.error(`Kommo webhook: linking ${ref} to lead ${leadId} failed`, error.message);
  }
}

/**
 * Write the click's gclid into the lead's GCLID field in Kommo (KOMMO_GCLID_FIELD_ID, default 579936)
 * and leave a note, so staff see the ad click in Kommo too. Only when the field is still empty.
 */
async function legacyWriteGclidToKommo(env: KommoEnv, lead: KommoLead, click: ClickRef) {
  if (!click.gclid || fieldValue(lead.custom_fields_values, "GCLID")) return;
  const fieldId = Number(process.env.KOMMO_GCLID_FIELD_ID || 579936);
  try {
    await kommoFetch(env.subdomain, env.token, `/leads/${lead.id}`, {
      method: "PATCH",
      body: { custom_fields_values: [{ field_id: fieldId, values: [{ value: click.gclid }] }] },
    });
    await kommoFetch(env.subdomain, env.token, `/leads/${lead.id}/notes`, {
      method: "POST",
      body: [
        {
          note_type: "common",
          params: { text: `Google Ads click matched from website (ref ${click.ref}). GCLID saved.` },
        },
      ],
    });
  } catch (e) {
    rethrowGuardFailure(e);
    console.error(
      `Kommo webhook: writing GCLID to lead ${lead.id} failed`,
      e instanceof Error ? e.message : e,
    );
  }
}


async function writeGclidToKommo(env: KommoEnv, lead: KommoLead, click: ClickRef) {
  if (isUniversalRef(click.ref) && (!UNIVERSAL_ATTRIBUTION || !universalBrandMatches(lead, click, true))) return;
  if (!extendedClick(click)) return legacyWriteGclidToKommo(env, lead, click);
  const fields = lead.custom_fields_values;
  const updates: { field_id: number; values: { value: string }[] }[] = [];
  function add(id: number | undefined, value: string | null | undefined) {
    if (id && value && !fieldById(fields, id)) updates.push({ field_id: id, values: [{ value }] });
  }
  const existingGclid = fieldValue(fields, "GCLID");
  if (existingGclid && click.gclid && existingGclid !== click.gclid) return;
  if (!existingGclid) add(Number(process.env.KOMMO_GCLID_FIELD_ID || 579936), click.gclid);
  let metadata: Promise<{ _embedded?: { custom_fields?: KommoCustomField[] } } | null> | undefined;
  for (const key of ["utm_source","utm_medium","utm_campaign","utm_content","utm_term"] as const) {
    const field = fields?.find(f => [f.field_code, f.field_name].some(n => n?.toLowerCase() === key));
    // Built-in empty statistics fields may be absent from the lead response; resolve metadata below.
    if (!fieldValue(fields, key)) {
      if (isUniversalRef(click.ref)) {
        const ids = {utm_source:579926,utm_medium:579922,utm_campaign:579924,utm_content:579920,utm_term:579928};
        add(ids[key], click[key]);
      } else if (field?.field_id) add(field.field_id, click[key]);
      else if (click[key]) {
        try {
          const meta = await (metadata ??= kommoGet<{ _embedded?: { custom_fields?: KommoCustomField[] } }>(env.subdomain, env.token, "/leads/custom_fields?limit=250"));
          const match = meta?._embedded?.custom_fields?.find(f => [f.field_code, f.field_name, (f as {code?:string}).code, (f as {name?:string}).name].some(n => n?.toLowerCase() === key));
          const id = match?.field_id ?? (match as {id?:number} | undefined)?.id;
          add(id ?? undefined, click[key]);
        } catch (error) { rethrowGuardFailure(error); console.warn("Kommo attribution: statistics metadata unavailable"); }
      }
    }
  }
  for (const key of ["campaign_id","adgroup_id","creative_id","matchtype","device","network","landing_page"] as const) add(ADS_FIELDS[key], click[key]);
  const existingGroup = fieldById(fields, ADS_FIELDS.adgroup_id);
  if (!existingGroup || existingGroup === click.adgroup_id) add(ADS_FIELDS.adgroup_name, adgroupName(existingGroup ?? click.adgroup_id));
  add(ADS_FIELDS.ref_code, click.ref);
  if (UNIVERSAL_ATTRIBUTION) {
    add(WEBSITE_REFERENCE_FIELD, click.ref);
    if (isUniversalRef(click.ref)) add(579938, click.fbclid);
  }
  if (!updates.length) return;
  try {
    await kommoFetch(env.subdomain, env.token, `/leads/${lead.id}`, { method: "PATCH", body: { custom_fields_values: updates } });
  } catch (e) {
    rethrowGuardFailure(e);
    console.error(`Kommo webhook: attribution write failed for lead ${lead.id}`, e instanceof Error ? e.message : e);
  }
}

/** A chat message carried a ref code: link it to the lead, then re-sync that lead. */
async function handleRefMessage(msg: { ref: string; leadId: number | null; contactId: number | null }) {
  const env = kommoEnv();
  if (!env) return;
  let leadId = msg.leadId;
  if (!leadId && msg.contactId) {
    // Contact-only messages are ambiguous when multiple leads exist.
    const contact = await kommoGet<{ _embedded?: { leads?: { id: number }[] } }>(
      env.subdomain,
      env.token,
      `/contacts/${msg.contactId}?with=leads`,
    );
    const ids = (contact?._embedded?.leads ?? []).map((l) => l.id);
    leadId = (isUniversalRef(msg.ref) || /^(GC|LOY|WZ)-/.test(msg.ref)) ? (ids.length === 1 ? ids[0] : null) : (ids.length ? Math.max(...ids) : null);
  }
  if (!leadId) {
    console.warn(`Kommo webhook: ref ${msg.ref} seen but no lead to attach it to`);
    return;
  }
  const lead = await kommoGet<KommoLead>(env.subdomain, env.token, `/leads/${leadId}?with=contacts,source_id`);
  const { data, error: refError } = await serviceClient(env).from("click_refs").select(CLICK_COLUMNS).eq("ref", msg.ref).maybeSingle();
  if (refError && attributionGuardEnabled()) throw new Error("Message reference lookup failed");
  const click = data as unknown as ClickRef | null;
  if (!lead || !allowedPipeline(lead.pipeline_id) || !click || !compatibleClick(lead, click)) return;
  await linkRef(env, msg.ref, leadId);
  await syncLead(leadId, attributionGuardEnabled() ? lead : undefined);
  return leadId;
}

/** Remove a lead deleted in Kommo. Linked bookings keep their data; their kommo_lead_id becomes null. */
async function deleteLead(leadId: number) {
  const env = kommoEnv();
  if (!env) return;
  const { error } = await serviceClient(env)
    .from("kommo_leads")
    .delete()
    .eq("kommo_lead_id", leadId);
  if (error) throw new Error(`delete lead ${leadId}: ${error.message}`);
}

/** Fetch one lead plus its main contact and save it. Safe to repeat: upserts on kommo_lead_id. */
async function syncLead(leadId: number, knownLead?: KommoLead) {
  const env = kommoEnv();
  if (!env) return;

  const lead = knownLead ?? await kommoGet<KommoLead>(
    env.subdomain,
    env.token,
    `/leads/${leadId}?with=contacts,source_id`,
  );
  if (!lead) {
    // Gone from Kommo (deleted): drop it from the dashboard too.
    await deleteLead(leadId);
    return;
  }
  if (!allowedPipeline(lead.pipeline_id)) {
    console.warn(
      `Kommo webhook: lead ${leadId} skipped, pipeline ${lead.pipeline_id} is not in KOMMO_PIPELINE_LOY_WZ`,
    );
    return;
  }

  const contactId = mainContactId(lead);
  const contact = contactId
    ? await kommoGet<KommoContact>(
        env.subdomain,
        env.token,
        `/contacts/${contactId}`,
      )
    : null;
  const sourceName = await sourceLookup(env)(lead.source_id);
  const click = await clickForLead(env, lead);
  if (click) await writeGclidToKommo(env, lead, click);

  const { error } = await serviceClient(env)
    .from("kommo_leads")
    .upsert(leadRow(lead, contact, sourceName, click), {
      onConflict: "kommo_lead_id",
    });
  if (error) {
    if (attributionGuardEnabled()) throw new Error("Attribution CRM upsert failed");
    console.error(`Kommo webhook: saving lead ${leadId} failed`, error.message);
  }
}

/**
 * Import every lead created since `fromDate` (YYYY-MM-DD, India time), 250 per page,
 * with contacts fetched in batches. Safe to repeat: upserts on kommo_lead_id.
 */
async function backfillLeads(fromDate: string) {
  const env = kommoEnv();
  if (!env) return;
  const supabase = serviceClient(env);
  const sourceName = sourceLookup(env);
  const from = Math.floor(
    new Date(`${fromDate}T00:00:00+05:30`).getTime() / 1000,
  );
  const pipelineIds = (process.env.KOMMO_PIPELINE_LOY_WZ ?? "")
    .split(",")
    .map((x) => x.trim().match(/(\d+)\/?$/)?.[1])
    .filter(Boolean);

  let saved = 0;
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({
      with: "contacts,source_id",
      limit: "250",
      page: String(page),
      "filter[created_at][from]": String(from),
    });
    for (const id of pipelineIds) query.append("filter[pipeline_id][]", id!);
    const res = await kommoGet<{ _embedded?: { leads?: KommoLead[] } }>(
      env.subdomain,
      env.token,
      `/leads?${query}`,
    );
    const leads = (res?._embedded?.leads ?? []).filter((l) =>
      allowedPipeline(l.pipeline_id),
    );
    if (leads.length === 0 && !res?._embedded?.leads?.length) break;

    const contactIds = [
      ...new Set(
        leads.map(mainContactId).filter((id): id is number => id != null),
      ),
    ];
    const contacts = new Map<number, KommoContact>();
    for (let i = 0; i < contactIds.length; i += 250) {
      const q = new URLSearchParams({ limit: "250" });
      for (const id of contactIds.slice(i, i + 250))
        q.append("filter[id][]", String(id));
      const batch = await kommoGet<{
        _embedded?: { contacts?: KommoContact[] };
      }>(env.subdomain, env.token, `/contacts?${q}`);
      for (const c of batch?._embedded?.contacts ?? []) contacts.set(c.id, c);
    }

    // Keep gclids already matched from website ref codes.
    const clicks = new Map<number, ClickRef>();
    if (leads.length) {
      const { data } = await supabase
        .from("click_refs")
        .select(CLICK_COLUMNS)
        .in(
          "kommo_lead_id",
          leads.map((l) => l.id),
        );
      for (const c of (data ?? []) as unknown as ClickRef[]) if (c.kommo_lead_id && !clicks.has(c.kommo_lead_id)) clicks.set(c.kommo_lead_id, c);
    }

    const rows = await Promise.all(
      leads.map(async (lead) => {
        const id = mainContactId(lead);
        return leadRow(
          lead,
          id ? (contacts.get(id) ?? null) : null,
          await sourceName(lead.source_id),
          (() => { const c = clicks.get(lead.id); return c && compatibleClick(lead, c) ? c : null; })(),
        );
      }),
    );
    if (rows.length) {
      const { error } = await supabase
        .from("kommo_leads")
        .upsert(rows, { onConflict: "kommo_lead_id", defaultToNull: false });
      if (error) {
        console.error(
          `Kommo backfill: saving page ${page} failed`,
          error.message,
        );
        return;
      }
      saved += rows.length;
    }
    console.log(`Kommo backfill: page ${page}, ${saved} leads saved so far`);
    if ((res?._embedded?.leads?.length ?? 0) < 250) break;
  }
  console.log(`Kommo backfill from ${fromDate} done: ${saved} leads`);
}

export async function POST(request: NextRequest) {
  const expected = process.env.KOMMO_WEBHOOK_SECRET;
  const given = request.nextUrl.searchParams.get("secret") ?? "";
  if (!expected || !safeEqual(given, expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.text();
  const contentType = request.headers.get("content-type") ?? "";
  let leadIds: number[] = [];
  let deletedIds: number[] = [];
  let refMessages: ReturnType<typeof refMessagesFromForm> = [];
  if (contentType.includes("application/json")) {
    // Manual tests: {"lead_id": 123} or {"lead_ids": [1, 2]}
    try {
      const json = JSON.parse(body) as {
        lead_id?: number;
        lead_ids?: number[];
        backfill_from?: string;
      };
      // One-off import: {"backfill_from": "2026-11-01"}
      if (json.backfill_from) {
        if (attributionGuardEnabled()) return NextResponse.json({ error: "Bulk backfill disabled during guarded recovery" }, { status: 409 });
        const fromDate = json.backfill_from;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
          return NextResponse.json(
            { error: "backfill_from must be YYYY-MM-DD" },
            { status: 400 },
          );
        }
        after(() =>
          backfillLeads(fromDate).catch((e) =>
            console.error(
              "Kommo backfill failed",
              e instanceof Error ? e.message : e,
            ),
          ),
        );
        return NextResponse.json({ ok: true, backfill_from: fromDate });
      }
      leadIds = [
        ...(json.lead_ids ?? []),
        ...(json.lead_id ? [json.lead_id] : []),
      ]
        .map(Number)
        .filter((n) => n > 0);
    } catch {
      return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
    }
  } else {
    const form = new URLSearchParams(body);
    ({ sync: leadIds, remove: deletedIds } = leadIdsFromForm(form));
    refMessages = refMessagesFromForm(form);
  }

  // Opt-in only. Journal minimal event coordinates before acknowledging; no raw chat content,
  // contact names, phones, credentials, or access tokens. Failed/abandoned entries remain
  // available for operator-reviewed recovery; no automatic replay is enabled.
  if (attributionGuardEnabled()) {
    const env = kommoEnv();
    if (!env) return NextResponse.json({ error: "Attribution configuration missing" }, { status: 503 });
    const supabase = serviceClient(env);
    const eventId = randomUUID();
    const uniqueRefs = [...new Map(refMessages.map(m => [`${m.ref}:${m.leadId}:${m.contactId}`, m])).values()];
    const uniqueDeletes = [...new Set(deletedIds)];
    const uniqueLeads = [...new Set(leadIds)].filter(id => !uniqueDeletes.includes(id));
    if (!uniqueRefs.length && !uniqueDeletes.length && !uniqueLeads.length) {
      return NextResponse.json({ ok: true, leads: 0, deleted: 0, refs: 0 });
    }
    const { error: journalError } = await supabase.from("kommo_attribution_webhook_events").insert({
      id: eventId, sync_ids: uniqueLeads, deleted_ids: uniqueDeletes, ref_messages: uniqueRefs,
    });
    if (journalError) {
      console.error("Kommo attribution: journal insert failed");
      return NextResponse.json({ error: "Webhook not accepted; journal unavailable" }, { status: 503 });
    }
    after(async () => {
      try {
        const { error: startError } = await supabase.from("kommo_attribution_webhook_events")
          .update({ state: "processing", updated_at: new Date().toISOString() }).eq("id", eventId);
        if (startError) throw new Error("Journal state update failed");
        const synced = new Set<number>();
        for (const id of uniqueDeletes) await deleteLead(id);
        for (const msg of uniqueRefs) {
          if (msg.leadId && uniqueDeletes.includes(msg.leadId)) continue;
          const matched = await handleRefMessage(msg);
          if (matched) synced.add(matched);
        }
        for (const id of uniqueLeads) if (!synced.has(id)) await syncLead(id);
        const { error: doneError } = await supabase.from("kommo_attribution_webhook_events")
          .update({ state: "done", updated_at: new Date().toISOString(), failure_code: null }).eq("id", eventId);
        if (doneError) throw new Error("Journal completion update failed");
      } catch (error) {
        const failureCode = error instanceof KommoError ? `kommo_${error.status}` : "deferred_or_sync_error";
        console.error("Kommo attribution: event requires review", eventId, failureCode);
        const { error: markError } = await supabase.from("kommo_attribution_webhook_events")
          .update({ state: "review", updated_at: new Date().toISOString(), failure_code: failureCode }).eq("id", eventId);
        if (markError) console.error("Kommo attribution: failed to persist review state", eventId);
      }
    });
    return NextResponse.json({ ok: true, queued: true, event_id: eventId });
  }

  after(async () => {
    for (const id of deletedIds) {
      try {
        await deleteLead(id);
      } catch (e) {
        console.error(
          `Kommo webhook: deleting lead ${id} failed`,
          e instanceof Error ? e.message : e,
        );
      }
    }
    for (const msg of refMessages) {
      try {
        await handleRefMessage(msg);
      } catch (e) {
        console.error(
          `Kommo webhook: ref ${msg.ref} failed`,
          e instanceof Error ? e.message : e,
        );
      }
    }
    for (const id of leadIds) {
      try {
        await syncLead(id);
      } catch (e) {
        console.error(
          `Kommo webhook: lead ${id} failed`,
          e instanceof Error ? e.message : e,
        );
      }
    }
  });

  return NextResponse.json({
    ok: true,
    leads: leadIds.length,
    deleted: deletedIds.length,
    refs: refMessages.length,
  });
}

