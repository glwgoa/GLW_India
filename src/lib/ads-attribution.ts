/** Shared Google Ads attribution for every brand. No account-specific ad group guesses. */
export const ATTR_KEYS = ["utm_source", "utm_medium", "utm_content", "utm_term", "campaign_id", "adgroup_id", "creative_id", "matchtype", "device", "network"] as const;
export type AttrKey = typeof ATTR_KEYS[number];
export type AdsAttribution = Partial<Record<AttrKey, string | null>>;
export function readAttribution(body: Record<string, unknown>): AdsAttribution {
  const out: AdsAttribution = {};
  for (const key of ATTR_KEYS) {
    const raw = body[key];
    if (typeof raw !== "string") continue;
    const value = raw.trim();
    if (!value || value.length > 250 || /[{}]/.test(value) || Array.from(value).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) continue;
    if (["campaign_id","adgroup_id","creative_id"].includes(key) && !/^\d{1,25}$/.test(value)) continue;
    out[key] = value;
  }
  return out;
}
export const ADS_FIELDS = { campaign_id: 1893343, adgroup_id: 1893345, adgroup_name: 1893347, creative_id: 1893349, matchtype: 1893351, device: 1893353, network: 1893355, landing_page: 1893357, ref_code: 1893359 } as const;
// First production release must remain inactive regardless of environment configuration.
export const UNIVERSAL_ATTRIBUTION_RELEASE_APPROVED: boolean = false;
export const UNIVERSAL_ATTRIBUTION = UNIVERSAL_ATTRIBUTION_RELEASE_APPROVED && process.env.UNIVERSAL_ATTRIBUTION_ENABLED === "true";
// Narrow, independently reversible pilot: only LOY GBP organic traffic.
export const LOY_GBP_ATTRIBUTION = process.env.LOY_GBP_ATTRIBUTION_ENABLED === "true";
export function isLoyGbpPayload(body: Record<string, unknown>) {
  return body.utm_source === "google" && body.utm_medium === "organic" &&
    body.utm_campaign === "gbp_lifeonyachts" &&
    !["gclid","gbraid","wbraid","fbclid","campaign_id","adgroup_id","creative_id"].some(k => body[k] != null && body[k] !== "");
}
export function isEnabledUniversalRef(ref: string) {
  return isUniversalRef(ref) && (UNIVERSAL_ATTRIBUTION || (LOY_GBP_ATTRIBUTION && ref.startsWith("LOY-")));
}
export const WEBSITE_REFERENCE_FIELD = 1893381;
export function isUniversalRef(ref: string) { return /^[A-Z]{2,8}-[A-HJ-NP-Z2-9]{12}$/.test(ref); }
export const CLICK_COLUMNS = "ref, brand, gclid, kommo_lead_id, gbraid, wbraid, landing_page, utm_campaign, utm_source, utm_medium, utm_content, utm_term, campaign_id, adgroup_id, creative_id, matchtype, device, network" + (UNIVERSAL_ATTRIBUTION ? ", fbclid" : "");
export function canonicalBrand(value: string | null | undefined): string | null {
  if (!value) return null;
  const key = value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const names: Record<string, string> = { goacruising: "GoaCruising", lifeonyachts: "Life on Yachts", lifeonyachtsgoa: "Life on Yachts", waterzgoa: "Waterz Goa", waterz: "Waterz Goa", goarivercruise: "Goa River Cruise", cruisegoa: "Cruise Goa" };
  if (UNIVERSAL_ATTRIBUTION) Object.assign(names, {goacruisingfb:"GoaCruising",waterzfb:"Waterz Goa",gowaterz:"Waterz Goa",lifeonyachtsfb:"Life on Yachts",goayachtrentals:"Goa Yacht Rentals",dinnercruisegoa:"Dinner Cruise Goa"});
  return Object.prototype.hasOwnProperty.call(names, key) ? names[key] : null;
}
/** Names must come from a verified ID mapping, never from a guessed keyword. */
export function adgroupName(id: string | null | undefined): string | null {
  if (!id) return null;
  try {
    const mapping = JSON.parse(process.env.GOOGLE_AD_GROUP_NAMES_JSON || "{}") as Record<string, unknown>;
    const name = Object.prototype.hasOwnProperty.call(mapping, id) ? mapping[id] : null;
    return typeof name === "string" && name.trim() && name.length <= 250 ? name.trim() : null;
  } catch { return null; }
}

