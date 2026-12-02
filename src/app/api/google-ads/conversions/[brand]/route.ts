import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { computeProfit } from "@/lib/booking-pricing";
import { adsDateTime, toE164 } from "@/lib/google-ads";
import type { BookingRow } from "@/types/booking";

export const dynamic = "force-dynamic";

// Google matches clicks for 90 days, so older bookings can't be attributed.
const MAX_AGE_DAYS = 85;
// URL slug -> bookings.brand. Google needs the URL to end in .csv, so the brand lives in the path.
const BRANDS: Record<string, string> = {
  "life-on-yachts": "Life on Yachts",
  "waterz-goa": "Waterz Goa",
  goacruising: "GoaCruising",
};
const CONVERSION_NAME = "Booking (profit)";

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function authorized(request: Request) {
  const user = process.env.GOOGLE_ADS_FEED_USER;
  const pass = process.env.GOOGLE_ADS_FEED_PASSWORD;
  if (!user || !pass) return false;
  const header = request.headers.get("authorization") ?? "";
  return header === `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
}

/**
 * CSV feed for Google Ads' scheduled "HTTPS" conversion import.
 * Lists confirmed bookings (advance received, not cancelled) from the last 85 days with a
 * profit above 0. Google dedupes on "Order ID", so repeated fetches are safe.
 * One feed per brand: /api/google-ads/conversions/<brand-slug>.csv.
 * Protected with HTTP basic auth (GOOGLE_ADS_FEED_USER / GOOGLE_ADS_FEED_PASSWORD).
 */
export async function GET(request: Request, { params }: { params: Promise<{ brand: string }> }) {
  if (!authorized(request)) {
    return new NextResponse("Unauthorized", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="google-ads-feed"' },
    });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Supabase env missing" }, { status: 500 });
  const supabase = createClient(url, key, { auth: { persistSession: false } });

  // One feed per brand (each brand has its own Google Ads account): /conversions/life-on-yachts.csv
  const slug = (await params).brand.replace(/\.csv$/, "");
  const brand = BRANDS[slug];
  if (!brand) return NextResponse.json({ error: `Unknown brand. Use one of: ${Object.keys(BRANDS).join(", ")}` }, { status: 404 });

  const since = new Date(Date.now() - MAX_AGE_DAYS * 86400 * 1000).toISOString();
  const { data, error } = await supabase
    .from("bookings")
    .select("*, item:catalog_items(category)")
    .or("gclid.not.is.null,customer_contact.not.is.null")
    .eq("brand", brand)
    .gt("advance_amount", 0)
    .not("status", "in", "(cancelled,cancelled_refunded)")
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(5000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const lines = ["Google Click ID,Phone,Conversion Name,Conversion Time,Conversion Value,Conversion Currency,Order ID,Event Source"];
  for (const row of (data ?? []) as unknown as BookingRow[]) {
    const profit = computeProfit(row);
    const phone = toE164(row.customer_contact);
    if (profit == null || profit <= 0 || (!row.gclid && !phone)) continue;
    lines.push(
      [
        row.gclid ?? "",
        phone ?? "",
        CONVERSION_NAME,
        adsDateTime(new Date(row.created_at)),
        Math.round(profit * 100) / 100,
        "INR",
        row.id,
        "OTHER",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return new NextResponse(lines.join("\n") + "\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store" },
  });
}
