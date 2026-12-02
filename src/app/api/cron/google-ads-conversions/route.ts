import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { computeProfit } from "@/lib/booking-pricing";
import { uploadClickConversion } from "@/lib/google-ads";
import type { BookingRow } from "@/types/booking";

export const dynamic = "force-dynamic";

// Google matches clicks for 90 days, so older bookings can't be attributed.
const MAX_AGE_DAYS = 85;

/**
 * Hourly cron: sends every booking that has an advance payment and a gclid or phone number
 * to Google Ads as an offline conversion, valued at the booking's profit.
 * Protected by CRON_SECRET (Vercel sends it as a Bearer token).
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Supabase env missing" }, { status: 500 });
  const supabase = createClient(url, key, { auth: { persistSession: false } });

  const since = new Date(Date.now() - MAX_AGE_DAYS * 86400 * 1000).toISOString();
  const { data, error } = await supabase
    .from("bookings")
    .select("*, item:catalog_items(category)")
    .or("gclid.not.is.null,customer_contact.not.is.null")
    .gt("advance_amount", 0)
    .not("status", "in", "(cancelled,cancelled_refunded)")
    .is("ads_conversion_sent_at", null)
    .is("ads_conversion_error", null)
    .gte("created_at", since)
    .limit(50);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let sent = 0;
  let rejected = 0;
  let skipped = 0;
  for (const row of (data ?? []) as unknown as BookingRow[]) {
    const profit = computeProfit(row);
    if (profit == null || profit <= 0) {
      skipped++; // no usable value yet; picked up again if the prices change
      continue;
    }
    try {
      const failure = await uploadClickConversion({
        gclid: row.gclid,
        phone: row.customer_contact,
        orderId: row.id,
        value: profit,
        at: new Date(),
      });
      if (failure) {
        rejected++;
        await supabase.from("bookings").update({ ads_conversion_error: failure.slice(0, 500) }).eq("id", row.id);
      } else {
        sent++;
        await supabase.from("bookings").update({ ads_conversion_sent_at: new Date().toISOString() }).eq("id", row.id);
      }
    } catch (e) {
      // Network/auth problem: leave the row untouched so the next run retries it.
      return NextResponse.json({ sent, rejected, skipped, error: (e as Error).message }, { status: 502 });
    }
  }
  return NextResponse.json({ sent, rejected, skipped });
}
