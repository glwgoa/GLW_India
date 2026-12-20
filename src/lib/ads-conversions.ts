import "server-only";
import { createClient } from "@supabase/supabase-js";
import { computeProfit } from "@/lib/booking-pricing";
import { isGoogleAdsConfigured, toE164, uploadClickConversions, type ClickConversion } from "@/lib/google-ads";
import type { BookingRow } from "@/types/booking";
import { syncAdsConversionsV2 } from "@/lib/ads-conversions-v2";

// Google matches clicks for 90 days, so older bookings can't be attributed.
const MAX_AGE_DAYS = 85;

/**
 * Where each brand's bookings go: the brand's Google Ads account and the
 * conversion action its daily CSV feed also fills. Using the same action lets
 * Google dedupe on Order ID, so a booking is never counted twice.
 */
const DESTINATIONS: Record<string, { customerId: string; actionId: string }> = {
  GoaCruising: { customerId: "7969064980", actionId: "7926515994" },
  "Life on Yachts": { customerId: "7873478125", actionId: "7926395662" },
  "Waterz Goa": { customerId: "4956140611", actionId: "7926444227" },
};

export type SyncResult = { sent: number; rejected: number; skipped: number; error?: string };

/**
 * Sends every confirmed booking (advance received, not cancelled, profit above 0,
 * gclid or phone) that hasn't gone to Google Ads yet, valued at its profit and
 * timed at the booking's creation (same as the CSV feed). Marks each row sent or
 * rejected. Network/auth failures leave rows untouched for the next run.
 */
export async function syncAdsConversions(opts: { validateOnly?: boolean; checkStatus?: boolean } = {}): Promise<SyncResult> {
  const result: SyncResult = { sent: 0, rejected: 0, skipped: 0 };
  // Never let a preview deployment upload live conversions, even with production credentials.
  if (process.env.VERCEL_ENV === "preview" || process.env.VERCEL_ENV === "development") {
    return { ...result, error: "Conversion uploads disabled outside production." };
  }
  if (process.env.ADS_CONVERSION_V2_ENABLED === "true") {
    return syncAdsConversionsV2(DESTINATIONS, opts);
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !isGoogleAdsConfigured()) return { ...result, error: "Google Ads or Supabase is not configured." };
  const supabase = createClient(url, key, { auth: { persistSession: false } });

  const since = new Date(Date.now() - MAX_AGE_DAYS * 86400 * 1000).toISOString();
  const { data, error } = await supabase
    .from("bookings")
    .select("*, item:catalog_items(category)")
    .in("brand", Object.keys(DESTINATIONS))
    .or("gclid.not.is.null,customer_contact.not.is.null")
    .gt("advance_amount", 0)
    .not("status", "in", "(cancelled,cancelled_refunded)")
    .is("ads_conversion_sent_at", null)
    .is("ads_conversion_error", null)
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) return { ...result, error: error.message };

  // Group eligible bookings by brand account.
  const byBrand = new Map<string, { row: BookingRow; conv: ClickConversion }[]>();
  for (const row of (data ?? []) as unknown as BookingRow[]) {
    const profit = computeProfit(row);
    if (profit == null || profit <= 0 || (!row.gclid && !toE164(row.customer_contact))) {
      result.skipped++; // no usable value or match key yet; picked up again once the booking changes
      continue;
    }
    const list = byBrand.get(row.brand as string) ?? [];
    list.push({
      row,
      conv: { gclid: row.gclid, phone: row.customer_contact, orderId: row.id, value: profit, at: new Date(row.created_at) },
    });
    byBrand.set(row.brand as string, list);
  }

  for (const [brand, list] of byBrand) {
    const dest = DESTINATIONS[brand];
    // Google allows up to 2000 conversions per request.
    for (let i = 0; i < list.length; i += 2000) {
      const chunk = list.slice(i, i + 2000);
      let outcomes;
      try {
        outcomes = await uploadClickConversions(dest.customerId, dest.actionId, chunk.map((c) => c.conv), opts);
      } catch (e) {
        result.error = `${brand}: ${(e as Error).message}`;
        continue;
      }
      if (opts.validateOnly) {
        outcomes.forEach((o) => (o.ok ? result.sent++ : result.rejected++));
        continue;
      }
      const now = new Date().toISOString();
      const sentIds: string[] = [];
      for (let j = 0; j < chunk.length; j++) {
        const o = outcomes[j];
        if (o.ok) {
          sentIds.push(chunk[j].row.id);
          result.sent++;
        } else {
          result.rejected++;
          await supabase.from("bookings").update({ ads_conversion_error: o.message.slice(0, 500) }).eq("id", chunk[j].row.id);
        }
      }
      if (sentIds.length) await supabase.from("bookings").update({ ads_conversion_sent_at: now }).in("id", sentIds);
    }
  }
  return result;
}
