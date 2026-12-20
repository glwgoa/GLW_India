import { NextResponse } from "next/server";
import { syncAdsConversions } from "@/lib/ads-conversions";

export const dynamic = "force-dynamic";

/**
 * Cron/backup: sends every confirmed booking not yet in Google Ads (same logic the
 * booking screens trigger after each save). Protected by CRON_SECRET (Vercel sends it as a Bearer token).
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await syncAdsConversions({ checkStatus: true });
  return NextResponse.json(result, { status: result.error ? 502 : 200 });
}
