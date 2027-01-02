import "server-only";
import { createClient } from "@supabase/supabase-js";
import { acquireKommoSlot, retryAfterSeconds, type GuardStore, type Slot } from "@/lib/kommo-rate-guard";

// Default off. Requires the reviewed service-role-only SQL and controlled rollout.
function guardStore(): GuardStore | null {
  if (process.env.KOMMO_RATE_GUARD_ENABLED !== "true") return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Kommo guard: missing service configuration");
  const db = createClient(url, key, { auth: { persistSession: false } });
  return {
    reserve: async () => {
      const { data, error } = await db.rpc("kommo_api_guard_reserve");
      if (error || !Array.isArray(data) || data.length !== 1) throw new Error("Kommo guard unavailable");
      return data[0] as Slot;
    },
    pause: async (status, seconds) => {
      const { error } = await db.rpc("kommo_api_guard_pause", { p_status: status, p_seconds: seconds });
      if (error) throw new Error("Kommo guard pause failed");
    },
  };
}

export class KommoError extends Error {
  constructor(
    public status: number,
    public path: string,
    detail?: string,
  ) {
    super(`Kommo ${path} → ${status}${detail ? `: ${detail}` : ""}`);
  }
}

/** Accept "acme", "acme.kommo.com" or "https://acme.kommo.com/". */
function kommoHost(subdomain: string) {
  return subdomain
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/\.kommo\.com$/, "");
}

/**
 * Authenticated call to the Kommo v4 API. Returns the parsed JSON, or null for an empty body
 * (204, or the 202 that queued tasks like a Salesbot launch return). Throws KommoError otherwise.
 */
export async function kommoFetch<T>(
  subdomain: string,
  token: string,
  path: string,
  init?: { method?: "GET" | "POST" | "PATCH"; body?: unknown },
): Promise<T | null> {
  const guard = guardStore();
  if (guard) await acquireKommoSlot(guard);
  const res = await fetch(`https://${kommoHost(subdomain)}.kommo.com/api/v4${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body !== undefined && { "Content-Type": "application/json" }),
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  if (guard && (res.status === 403 || res.status === 429)) {
    // Respect provider restrictions, never retry the forbidden request or change the egress.
    await guard.pause(res.status, retryAfterSeconds(res.headers.get("retry-after")));
  }
  const text = await res.text();
  if (!res.ok) throw new KommoError(res.status, path, text.slice(0, 300));
  return text.trim() ? (JSON.parse(text) as T) : null;
}
