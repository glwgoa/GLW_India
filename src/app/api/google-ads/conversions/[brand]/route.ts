import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Retired. Bookings now go to Google Ads the moment they're saved (see lib/ads-conversions.ts).
 * Google's scheduled import may still fetch these URLs, so they stay up but list nothing,
 * which keeps the schedules from failing and from re-uploading old bookings.
 */
export async function GET(request: Request) {
  const user = process.env.GOOGLE_ADS_FEED_USER;
  const pass = process.env.GOOGLE_ADS_FEED_PASSWORD;
  const ok = !!user && !!pass && request.headers.get("authorization") === `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
  if (!ok) {
    return new NextResponse("Unauthorized", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="google-ads-feed"' } });
  }
  return new NextResponse(
    "Google Click ID,Phone,Conversion Name,Conversion Time,Conversion Value,Conversion Currency,Order ID,Event Source\n",
    { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store" } },
  );
}
