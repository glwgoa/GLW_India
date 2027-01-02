import { UNIVERSAL_ATTRIBUTION, LOY_GBP_ATTRIBUTION } from "@/lib/ads-attribution";

/**
 * Ad-click ref codes ("GC-4K7Q2X") that the brand websites add to pre-filled WhatsApp messages.
 * Six characters from an alphabet without 0/O/1/I so staff can read them back without mistakes.
 */
const DEFAULT_PREFIXES: Record<string, string> = {
  GC: "GoaCruising",
  LOY: "Life on Yachts",
  GRC: "Goa River Cruise",
  WZ: "Waterz Goa",
  CG: "Cruise Goa",
  ...(UNIVERSAL_ATTRIBUTION ? {GYR: "Goa Yacht Rentals", DCG: "Dinner Cruise Goa"} : {}),
};

/** Additional brands may be registered through server configuration. Existing prefixes cannot be overridden. */
function configuredPrefixes(): Record<string, string> {
  const out = { ...DEFAULT_PREFIXES };
  try {
    const extra = JSON.parse(process.env.CLICK_REF_BRANDS_JSON || "{}");
    for (const [prefix, name] of Object.entries(extra ?? {})) {
      if (/^[A-Z]{2,8}$/.test(prefix) && !Object.prototype.hasOwnProperty.call(out, prefix) && typeof name === "string" && name.trim() && name.length <= 100) out[prefix] = name.trim();
    }
  } catch { /* Invalid optional configuration must not break existing brands. */ }
  return out;
}
export const REF_PREFIXES = configuredPrefixes();

const REF_BODY = UNIVERSAL_ATTRIBUTION ? "[A-HJ-NP-Z2-9]{12}|[A-HJ-NP-Z2-9]{6}" : "[A-HJ-NP-Z2-9]{6}";
export const REF_PATTERN = new RegExp(`^(${Object.keys(REF_PREFIXES).join("|")})-(?:${REF_BODY})$`);
const LOY_PILOT_PATTERN = LOY_GBP_ATTRIBUTION ? "|LOY-[A-HJ-NP-Z2-9]{12}" : "";
const REF_IN_TEXT = new RegExp(`\\b(?:(?:${Object.keys(REF_PREFIXES).join("|")})-(?:${REF_BODY})${LOY_PILOT_PATTERN})\\b`, "i");

/** The first ref code in a piece of text (a WhatsApp message, a lead name, a field value), upper-cased. */
export function findRef(text: string | null | undefined) {
  const m = text ? REF_IN_TEXT.exec(text) : null;
  return m ? m[0].toUpperCase() : null;
}

