"use server";

import { getCurrentProfile } from "@/lib/auth/get-current-profile";
import { syncAdsConversions, type SyncResult } from "@/lib/ads-conversions";

/** Called after a booking is saved: sends any newly confirmed bookings to Google Ads right away. */
export async function pushBookingConversions(): Promise<SyncResult> {
  await getCurrentProfile(); // signed-in users only
  try {
    return await syncAdsConversions();
  } catch (e) {
    return { sent: 0, rejected: 0, skipped: 0, error: (e as Error).message };
  }
}
