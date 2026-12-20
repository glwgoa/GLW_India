// Pure, side-effect-free eligibility rules for the opt-in conversion uploader.
export type ClickKeys = { gclid?: string | null; gbraid?: string | null; wbraid?: string | null };
export type LeadEvidence = ClickKeys & { brand?: string | null; lead_created_at?: string | null; created_at?: string | null; utm_source?: string | null; utm_medium?: string | null };
export type BookingEvidence = ClickKeys & {
  brand: string | null; created_at: string; status: string; advance_amount: number | null;
  transaction_id: string | null; customer_contact: string | null; kommo_lead_id: string | null;
};
const brandKey = (brand?: string | null) => (brand ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const safeClick = (value?: string | null) => {
  const v = value?.trim();
  return v && /^[A-Za-z0-9_-]{6,512}$/.test(v) && !/^(test|mock|fake|dummy|synthetic)([-_]|$)/i.test(v) ? v : undefined;
};
export function selectBookingConversion(b: BookingEvidence, lead: LeadEvidence | null, profit: number | null, allowPhone: boolean, now = Date.now()) {
  const at = Date.parse(b.created_at);
  if (!Number.isFinite(at) || at > now || !b.advance_amount || b.advance_amount <= 0 ||
      !b.transaction_id?.trim() || /^(test|mock|fake|dummy|synthetic)([-_]|$)/i.test(b.transaction_id.trim()) ||
      ["cancelled", "cancelled_refunded"].includes(b.status) || profit == null || !Number.isFinite(profit) || profit <= 0) return null;
  if (b.kommo_lead_id && (!lead || !brandKey(lead.brand) || brandKey(b.brand) !== brandKey(lead.brand))) return null;
  if (lead) {
    const leadAt = Date.parse(lead.lead_created_at || lead.created_at || "");
    if (!Number.isFinite(leadAt) || leadAt > at) return null;
  }
  // The legacy phone-based trigger can copy a wrong click into a booking. Never
  // use a conflicting ID; never use a booking-only ID when a linked lead disagrees.
  const direct = safeClick(b.gclid);
  const linked = safeClick(lead?.gclid);
  if (b.gclid && !direct || lead?.gclid && !linked || lead?.gbraid && !safeClick(lead.gbraid) || lead?.wbraid && !safeClick(lead.wbraid)) return null;
  if (direct && lead && direct !== linked) return null;
  const gclid = linked || direct;
  const gbraid = gclid ? undefined : safeClick(lead?.gbraid);
  const wbraid = gclid || gbraid ? undefined : safeClick(lead?.wbraid);
  // Phone-only matching needs verified paid lead source and an independently
  // approved phone data policy. Reject multi-number or malformed strings.
  const raw = b.customer_contact?.trim();
  const phone = allowPhone && raw && /^\+?[\d ()-]+$/.test(raw) && /^(?:\+?91|0)?[6-9]\d{9}$/.test(raw.replace(/[ ()-]/g, "")) ? raw : undefined;
  const paid = lead?.utm_source?.toLowerCase() === "google" && lead?.utm_medium?.toLowerCase() === "cpc";
  if (!gclid && !gbraid && !wbraid && !(phone && paid)) return null;
  return { gclid, gbraid, wbraid, phone, value: profit, at: new Date(at) };
}
export function processingState(status: string) {
  return status === "SUCCESS" ? "processed" : status === "FAILED" ? "failed" : status === "PARTIAL_SUCCESS" ? "partial_review" : "accepted";
}
