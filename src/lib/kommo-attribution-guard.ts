import "server-only";
import { createClient } from "@supabase/supabase-js";
import { kommoFetch, KommoError } from "@/lib/kommo";

/** Scoped exclusively to the shared attribution webhook. Off until staged rollout. */
export function attributionGuardEnabled() {
  return process.env.KOMMO_ATTRIBUTION_GUARD_ENABLED === "1";
}

/** Existing fallback behavior is kept when the opt-in is off. In guarded mode,
 * fail the journal event rather than marking an incomplete sync successful. */
export function rethrowGuardFailure(error: unknown) {
  if (attributionGuardEnabled()) throw error;
}

class AttributionDeferred extends Error {}

function guardClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new AttributionDeferred("Rate guard not configured");
  return createClient(url, key, { auth: { persistSession: false } });
}

const wait = (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds));

/**
 * The DB gate serializes admission across independent Vercel invocations.
 * Fail closed on gate errors, and never automatically replay a write.
 * A 403 opens the circuit until an operator clears it after Kommo Support review.
 */
export async function attributionKommoFetch<T>(
  subdomain: string,
  token: string,
  path: string,
  init?: { method?: "GET" | "POST" | "PATCH"; body?: unknown },
): Promise<T | null> {
  if (!attributionGuardEnabled()) return kommoFetch<T>(subdomain, token, path, init);
  const client = guardClient();
  const deadline = Date.now() + 6000;
  let admitted = false;
  while (Date.now() < deadline) {
    const { data, error } = await client.rpc("reserve_kommo_attribution_slot");
    if (error || typeof data !== "number" || !Number.isFinite(data)) {
      throw new AttributionDeferred("Rate gate unavailable");
    }
    if (data < 0) throw new AttributionDeferred("Kommo attribution circuit open");
    if (data === 0) { admitted = true; break; }
    if (Date.now() + data >= deadline) throw new AttributionDeferred("Rate gate busy");
    await wait(Math.max(20, data));
  }
  if (!admitted) throw new AttributionDeferred("Rate gate timeout");
  try {
    return await kommoFetch<T>(subdomain, token, path, init);
  } catch (error) {
    if (error instanceof KommoError && (error.status === 403 || error.status === 429)) {
      // 429 gets a conservative minimum cooldown. A 403 must not be retried until support clears it.
      let delaySeconds = 900;
      if (error.status === 429) {
        const retryAfter = error.message.match(/"retry_after"\s*:\s*(\d+)/);
        if (retryAfter) delaySeconds = Math.max(delaySeconds, Number(retryAfter[1]));
      }
      const { error: pauseError } = await client.rpc("pause_kommo_attribution_gate", {
        p_status: error.status, p_seconds: delaySeconds,
      });
      if (pauseError) console.error("Kommo attribution: failed to persist circuit state");
    }
    throw error;
  }
}
