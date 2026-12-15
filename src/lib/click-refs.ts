/**
 * Ad-click ref codes ("GC-4K7Q2X") that the brand websites add to pre-filled WhatsApp messages.
 * Six characters from an alphabet without 0/O/1/I so staff can read them back without mistakes.
 */
export const REF_PREFIXES = {
  GC: "GoaCruising",
  LOY: "Life on Yachts",
  GRC: "River Cruise Goa",
  WZ: "Waterz Goa",
  CG: "Cruise Goa",
} as const;

const REF_BODY = "[A-HJ-NP-Z2-9]{6}";
export const REF_PATTERN = new RegExp(`^(${Object.keys(REF_PREFIXES).join("|")})-${REF_BODY}$`);
const REF_IN_TEXT = new RegExp(`\\b(?:${Object.keys(REF_PREFIXES).join("|")})-${REF_BODY}\\b`, "i");

/** The first ref code in a piece of text (a WhatsApp message, a lead name, a field value), upper-cased. */
export function findRef(text: string | null | undefined) {
  const m = text ? REF_IN_TEXT.exec(text) : null;
  return m ? m[0].toUpperCase() : null;
}
