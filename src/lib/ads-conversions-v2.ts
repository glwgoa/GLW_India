import "server-only";
import { createClient } from "@supabase/supabase-js";
import { computeProfit } from "@/lib/booking-pricing";
import { isGoogleAdsConfigured, uploadClickConversions, retrieveConversionRequestStatus } from "@/lib/google-ads";
import { selectBookingConversion, processingState, type LeadEvidence } from "@/lib/ads-conversion-policy";
import type { BookingRow } from "@/types/booking";
import type { SyncResult } from "@/lib/ads-conversions";

type DestinationMap = Record<string, { customerId: string; actionId: string }>;
type Candidate = BookingRow & { lead: LeadEvidence | null };
const CLAIM = "V2 upload reserved; manual review if interrupted";

/** Activation requires migration + explicit production cutoff. No historical replay. */
export async function syncAdsConversionsV2(destinations: DestinationMap, opts: { validateOnly?: boolean; checkStatus?: boolean }): Promise<SyncResult> {
  const result: SyncResult = { sent: 0, rejected: 0, skipped: 0 };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const cutoff = Date.parse(process.env.ADS_CONVERSION_V2_START_AT || "");
  if (process.env.VERCEL_ENV !== "production" || !url || !key || !isGoogleAdsConfigured() || !Number.isFinite(cutoff)) {
    return { ...result, error: "V2 requires production, explicit cutoff, and configured credentials." };
  }
  const supabase = createClient(url, key, { auth: { persistSession: false } });

  if (opts.checkStatus && !opts.validateOnly) {
    // Only check requests after 30 minutes; one query per request, not per row.
    const now = Date.now();
    const { data: pending, error } = await supabase.from("bookings")
      .select("brand,ads_conversion_request_id")
      .eq("ads_conversion_processing_state", "accepted")
      .not("ads_conversion_request_id", "is", null)
      .lte("ads_conversion_checked_at", new Date(now - 30 * 60_000).toISOString())
      .order("ads_conversion_checked_at", { ascending: true }).limit(500);
    if (error) return { ...result, error: "Cannot read upload status; check migration." };
    const requests = new Map<string, string>();
    for (const row of pending ?? []) {
      if (row.brand && destinations[row.brand] && row.ads_conversion_request_id) requests.set(row.ads_conversion_request_id, row.brand);
    }
    for (const [requestId, brand] of Array.from(requests).slice(0, 5)) {
      const dest = destinations[brand];
      let state = "accepted";
      try {
        state = processingState(await retrieveConversionRequestStatus(requestId, dest.customerId, dest.actionId));
      } catch {
        result.error = "One or more status checks failed; will retry on a later cron call.";
      }
      const { error: updateError } = await supabase.from("bookings").update({
        ads_conversion_checked_at: new Date().toISOString(),
        ads_conversion_processing_state: state,
        ...(state === "failed" || state === "partial_review" ? { ads_conversion_error: "Google processing requires manual review; do not auto-replay." } : {}),
      }).eq("brand", brand).eq("ads_conversion_request_id", requestId).eq("ads_conversion_processing_state", "accepted");
      if (updateError) result.error = "Could not persist Google processing status.";
    }
  }

  const { data, error } = await supabase.from("bookings")
    .select("*, item:catalog_items(category), lead:kommo_leads(brand,gclid,gbraid,wbraid,lead_created_at,created_at,utm_source,utm_medium)")
    .in("brand", Object.keys(destinations))
    .gt("advance_amount", 0)
    .not("transaction_id", "is", null)
    .not("status", "in", "(cancelled,cancelled_refunded)")
    .is("ads_conversion_sent_at", null)
    .is("ads_conversion_error", null)
    .is("ads_conversion_processing_state", null)
    .gte("created_at", new Date(Math.max(cutoff, Date.now() - 85 * 86400_000)).toISOString())
    .order("created_at", { ascending: true }).limit(500);
  if (error) return { ...result, error: "Cannot read eligible bookings; check migration." };

  const allowPhone = process.env.ADS_CONVERSION_PHONE_MATCH_ENABLED === "true";
  const grouped = new Map<string, { row: Candidate; conv: NonNullable<ReturnType<typeof selectBookingConversion>> & { orderId: string } }[]>();
  for (const row of (data ?? []) as unknown as Candidate[]) {
    const payload = selectBookingConversion(row, row.lead, computeProfit(row), allowPhone);
    if (!payload || !row.brand) { result.skipped++; continue; }
    const list = grouped.get(row.brand) ?? [];
    list.push({ row, conv: { ...payload, orderId: row.id } });
    grouped.set(row.brand, list);
  }
  for (const [brand, candidates] of grouped) {
    const dest = destinations[brand];
    const chunk: typeof candidates = [];
    for (const item of candidates.slice(0, 25)) {
      if (opts.validateOnly) { chunk.push(item); continue; }
      // Atomic claim. Existing uploader also skips the error sentinel, protecting rollback.
      const { data: claimed, error: claimError } = await supabase.from("bookings").update({
        ads_conversion_processing_state: "submitting", ads_conversion_error: CLAIM,
        ads_conversion_checked_at: new Date().toISOString(),
      }).eq("id", item.row.id).eq("brand", brand).eq("advance_amount", item.row.advance_amount!)
        .eq("transaction_id", item.row.transaction_id!).eq("status", item.row.status)
        .is("ads_conversion_sent_at", null).is("ads_conversion_error", null).is("ads_conversion_processing_state", null)
        .select("id").maybeSingle();
      if (claimError) { result.error = "Could not reserve booking conversion."; continue; }
      if (!claimed) { result.skipped++; continue; }
      chunk.push(item);
    }
    if (!chunk.length) continue;
    try {
      const outcomes = await uploadClickConversions(dest.customerId, dest.actionId, chunk.map(c => c.conv), opts);
      if (opts.validateOnly) {
        outcomes.forEach(o => o.ok ? result.sent++ : result.rejected++);
        continue;
      }
      for (let i = 0; i < chunk.length; i++) {
        const o = outcomes[i];
        const now = new Date().toISOString();
        const patch = o.ok && o.requestId ? {
          ads_conversion_sent_at: now, ads_conversion_request_id: o.requestId,
          ads_conversion_processing_state: "accepted", ads_conversion_checked_at: now,
          ads_conversion_warning_count: o.warningCount ?? 0, ads_conversion_error: null,
        } : {
          ads_conversion_processing_state: o.ok ? "uncertain" : "rejected",
          ads_conversion_error: o.ok ? "Google accepted without request ID; manual review." : "Google rejected upload; manual review.",
          ads_conversion_checked_at: now,
        };
        const { error: writeError } = await supabase.from("bookings").update(patch)
          .eq("id", chunk[i].row.id).eq("ads_conversion_processing_state", "submitting");
        if (writeError) { result.error = "Upload result not saved; reservation prevents automatic replay."; continue; }
        if (o.ok && o.requestId) result.sent++; else result.rejected++;
      }
    } catch {
      // Ambiguous transport failures must not trigger reuploads/adjustments.
      if (!opts.validateOnly) {
        const { error: writeError } = await supabase.from("bookings").update({
          ads_conversion_processing_state: "uncertain", ads_conversion_error: "Upload outcome unknown; manual review required.",
        }).in("id", chunk.map(c => c.row.id)).eq("ads_conversion_processing_state", "submitting");
        if (writeError) result.error = "Uncertain upload; reservation prevents automatic replay.";
      }
      result.error = "Upload outcome unknown; inspect Google before retrying.";
    }
  }
  return result;
}
