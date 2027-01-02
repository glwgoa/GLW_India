import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { REF_PATTERN, REF_PREFIXES } from "@/lib/click-refs";
import { readAttribution, UNIVERSAL_ATTRIBUTION, LOY_GBP_ATTRIBUTION, isLoyGbpPayload, isUniversalRef } from "@/lib/ads-attribution";

/**
 * POST /api/click-refs, called by the GTM "WhatsApp ref code" tag on the brand websites and by
 * the lead form on dinnercruise.goacruising.com.
 * Body (JSON, sent as text/plain to skip the CORS preflight):
 *   {ref, gclid?, gbraid?, wbraid?, page?, utm_campaign?}
 *   form leads add: {source: "form", name, phone (E.164), travel_date?, guests?}
 * Ad-click refs are stored once; repeats are ignored. A form lead needs no click ID and fills in
 * its details on the ref row (also when the GTM tag created that row first). Returns no data.
 */

const UNIVERSAL_ORIGINS: Record<string, string> = Object.fromEntries(
  Object.entries({
    "waterz.in": "WZ", "lifeonyachts.in": "LOY", "goacruising.com": "GC",
    "goarivercruise.com": "GRC", "goayachtrental.com": "GYR",
    "cruisegoa.in": "CG", "dinnercruisegoa.co.in": "DCG",
    "dinnercruise.goacruising.com": "GC",
  }).flatMap(([host, prefix]) => [[`https://${host}`, prefix], [`https://www.${host}`, prefix]]),
);
const ALLOWED_ORIGINS = new Set(
  [
    "https://goacruising.com",
    "https://www.goacruising.com",
    "https://dinnercruise.goacruising.com",
    "https://lifeonyachts.in",
    "https://www.lifeonyachts.in",
    "https://goarivercruise.com",
    "https://www.goarivercruise.com",
    "https://waterz.in",
    "https://www.waterz.in",
    ...(UNIVERSAL_ATTRIBUTION ? Object.keys(UNIVERSAL_ORIGINS) : []),
    ...(process.env.CLICK_REFS_ORIGINS || "").split(","),
  ]
    .map((o) => o.trim())
    .filter(Boolean),
);


// Known website origins may only submit references for their own brand.
// Additional origins require an explicit prefix mapping, not just CORS permission.
const ORIGIN_PREFIXES: Record<string, string> = {
  "https://goacruising.com": "GC",
  "https://www.goacruising.com": "GC",
  "https://dinnercruise.goacruising.com": "GC",
  "https://lifeonyachts.in": "LOY",
  "https://www.lifeonyachts.in": "LOY",
  "https://goarivercruise.com": "GRC",
  "https://www.goarivercruise.com": "GRC",
  "https://waterz.in": "WZ",
  "https://www.waterz.in": "WZ",
};
function originPrefix(origin: string): string | undefined {
  if (Object.prototype.hasOwnProperty.call(ORIGIN_PREFIXES, origin)) return ORIGIN_PREFIXES[origin];
  try {
    const extra = JSON.parse(process.env.CLICK_REF_ORIGIN_PREFIXES_JSON || "{}");
    const prefix = Object.prototype.hasOwnProperty.call(extra, origin) ? extra[origin] : undefined;
    return typeof prefix === "string" && Object.prototype.hasOwnProperty.call(REF_PREFIXES, prefix) ? prefix : undefined;
  } catch { return undefined; }
}

// Per-instance limit; enough to stop a single script hammering the table.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;
const hits = new Map<string, { count: number; start: number }>();

function rateLimited(ip: string) {
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const h = hits.get(ip);
  if (!h || now - h.start > WINDOW_MS) {
    hits.set(ip, { count: 1, start: now });
    return false;
  }
  return ++h.count > MAX_PER_WINDOW;
}

function cors(origin: string | null) {
  const headers: Record<string, string> = { Vary: "Origin" };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

/** Trimmed string up to `max` characters of a safe charset, or null. */
function clean(v: unknown, max: number, pattern = /^[A-Za-z0-9_\-.]+$/) {
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, max);
  return s && pattern.test(s) ? s : null;
}

export function OPTIONS(request: NextRequest) {
  return new NextResponse(null, { status: 204, headers: cors(request.headers.get("origin")) });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const headers = cors(origin);
  if (!origin || !ALLOWED_ORIGINS.has(origin)) {
    return new NextResponse(null, { status: 403, headers });
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (rateLimited(ip)) return new NextResponse(null, { status: 429, headers });

  const raw = await request.text();
  if (raw.length > 4000) return new NextResponse(null, { status: 413, headers });
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid payload");
  } catch {
    return new NextResponse(null, { status: 400, headers });
  }

  // New opt-in protocol is additive: never change legacy ref ingestion.
  if (body.version === 2) {
    const prefix = UNIVERSAL_ORIGINS[origin];
    const loyPilot = LOY_GBP_ATTRIBUTION && prefix === "LOY" && isLoyGbpPayload(body);
    if ((!UNIVERSAL_ATTRIBUTION && !loyPilot) || !prefix || body.consent !== true)
      return new NextResponse(null, { status: 403, headers });
    let page: URL;
    try { page = new URL(String(body.page)); } catch { return new NextResponse(null, { status: 400, headers }); }
    if (page.origin !== origin || page.username || page.password)
      return new NextResponse(null, { status: 400, headers });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return new NextResponse(null, { status: 503, headers });
    const table = createClient(url, key, { auth: { persistSession: false } }).from("click_refs");
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const attribution = readAttribution(body);
    const payload = {
      brand: REF_PREFIXES[prefix],
      source: (clean(body.gclid, 255) || clean(body.gbraid, 255) || clean(body.wbraid, 255)) ? "ad" : "website",
      landing_page: (page.host + page.pathname).slice(0, 300),
      gclid: clean(body.gclid, 255), gbraid: clean(body.gbraid, 255), wbraid: clean(body.wbraid, 255),
      fbclid: clean(body.fbclid, 255),
      utm_campaign: clean(body.utm_campaign, 200, /^[\w\-.%+ |:()]+$/),
      ...attribution,
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      const ref = prefix + "-" + Array.from(randomBytes(12), n => alphabet[n & 31]).join("");
      const { data, error } = await table.upsert({ ...payload, ref }, { onConflict: "ref", ignoreDuplicates: true }).select("ref").maybeSingle();
      if (error) { console.error("universal click reference insert failed", error.code); return new NextResponse(null, { status: 503, headers }); }
      if (data) return NextResponse.json({ ref }, { status: 201, headers: { ...headers, "Cache-Control": "no-store" } });
    }
    return new NextResponse(null, { status: 503, headers });
  }

  const ref = typeof body.ref === "string" ? body.ref.trim().toUpperCase() : "";
  if (!REF_PATTERN.test(ref) || isUniversalRef(ref)) return new NextResponse(null, { status: 400, headers });
  const prefix = ref.split("-")[0];
  const extendedPrefixes = new Set(["GC", "LOY", "WZ"]);
  const expectedPrefix = originPrefix(origin);
  if ((extendedPrefixes.has(prefix) || (expectedPrefix && extendedPrefixes.has(expectedPrefix))) && expectedPrefix !== prefix) return new NextResponse(null, { status: 403, headers });
  // Preserve existing GRC ownership until its separate migration.
  const brand = prefix === "GRC" ? "River Cruise Goa" : REF_PREFIXES[prefix];

  const gclid = clean(body.gclid, 255);
  const gbraid = clean(body.gbraid, 255);
  const wbraid = clean(body.wbraid, 255);

  // Form lead: name + phone required; the click IDs are optional (organic visitors fill it too).
  const isForm = body.source === "form";
  const phone = isForm ? clean(body.phone, 16, /^\+[1-9]\d{7,14}$/) : null;
  const name = isForm ? clean(body.name, 80, /^[\p{L}\p{M} .'-]+$/u) : null;
  if (isForm && (!phone || !name)) return new NextResponse(null, { status: 400, headers });
  if (!isForm && !gclid && !gbraid && !wbraid) return new NextResponse(null, { status: 400, headers });

  // Page path only (no query string), so nothing personal from the URL is stored.
  let landingPage: string | null = null;
  if (typeof body.page === "string") {
    try {
      const u = new URL(body.page);
      landingPage = (u.host + u.pathname).slice(0, 300);
    } catch {
      landingPage = null;
    }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return new NextResponse(null, { status: 500, headers });
  const attribution = readAttribution(body);
  const utmCampaign = clean(body.utm_campaign, 200, /^[\w\-.%+ |:()]+$/);
  const table = createClient(url, key, { auth: { persistSession: false } }).from("click_refs");
  // Non-pilot brands retain their existing ingestion behaviour.
  if (!extendedPrefixes.has(prefix)) {
    const { error } = isForm
      ? // Update an existing row's details but never blank out click IDs it already has.
        await table.upsert(
          {
            ref,
            brand,
            source: "form",
            name,
            phone,
            travel_date: clean(body.travel_date, 10, /^\d{4}-\d{2}-\d{2}$/),
            guests: clean(body.guests, 20, /^[0-9A-Za-z +\u2013-]+$/),
            landing_page: landingPage,
            ...(gclid && { gclid }),
            ...(gbraid && { gbraid }),
            ...(wbraid && { wbraid }),
            ...(utmCampaign && { utm_campaign: utmCampaign }),
          },
          { onConflict: "ref" },
        )
      : await table.upsert(
          { ref, brand, gclid, gbraid, wbraid, landing_page: landingPage, utm_campaign: utmCampaign },
          { onConflict: "ref", ignoreDuplicates: true },
        );
  
    if (error) { console.error("click-refs: legacy insert failed", error.message); return new NextResponse(null, { status: 500, headers }); }
    return new NextResponse(null, { status: 204, headers });
  }
  // Insert first, never overwrite an existing reference by upsert.
  const clickFields = { ref, brand, gclid, gbraid, wbraid, landing_page: landingPage, utm_campaign: utmCampaign, ...attribution };
  const formFields = { source: "form", name, phone,
    travel_date: clean(body.travel_date, 10, /^\d{4}-\d{2}-\d{2}$/),
    guests: clean(body.guests, 20, /^[0-9A-Za-z +\u2013-]+$/) };
  const { data: inserted, error: insertError } = await table.upsert(
    isForm ? { ...clickFields, ...formFields } : clickFields,
    { onConflict: "ref", ignoreDuplicates: true },
  ).select("ref").maybeSingle();
  if (insertError) {
    console.error("click-refs: insert failed", insertError.message);
    return new NextResponse(null, { status: 500, headers });
  }
  if (inserted) return new NextResponse(null, { status: 204, headers });
  // Legacy GTM may have created a click row before a form is submitted.
  // Permit filling that row only once, while unclaimed, with matching brand and click IDs.
  const { data: existing, error: lookupError } = await table.select("brand,gclid,gbraid,wbraid,phone,kommo_lead_id").eq("ref", ref).maybeSingle();
  if (lookupError) return new NextResponse(null, { status: 500, headers });
  if (!existing || existing.brand !== brand || existing.gclid !== gclid || existing.gbraid !== gbraid || existing.wbraid !== wbraid)
    return new NextResponse(null, { status: 409, headers });
  if (!isForm) return new NextResponse(null, { status: 204, headers });
  if (existing.phone || existing.kommo_lead_id != null) return new NextResponse(null, { status: 409, headers });
  let query = table.update(formFields).eq("ref", ref).eq("brand", brand).is("phone", null).is("kommo_lead_id", null);
  for (const [column, value] of Object.entries({gclid, gbraid, wbraid})) {
    query = value === null ? query.is(column, null) : query.eq(column, value);
  }
  const { data: filled, error } = await query.select("ref").maybeSingle();
  if (!error && !filled) return new NextResponse(null, { status: 409, headers });
  if (error) {
    console.error("click-refs: insert failed", error.message);
    return new NextResponse(null, { status: 500, headers });
  }
  return new NextResponse(null, { status: 204, headers });
}

