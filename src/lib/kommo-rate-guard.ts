// Injectable, fail-closed pacing policy. No HTTP retries are performed here.
export type Slot = { permitted: boolean; wait_ms: number; paused: boolean };
export type GuardStore = {
  reserve: () => Promise<Slot>;
  pause: (status: 403 | 429, seconds: number) => Promise<void>;
};
export class KommoGuardError extends Error {
  readonly reason: "paused" | "busy" | "unavailable";
  constructor(reason: "paused" | "busy" | "unavailable") {
    super("Kommo API guard: " + reason);
    this.reason = reason;
  }
}
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
export async function acquireKommoSlot(
  store: GuardStore, now = Date.now, delay = sleep, budgetMs = 8_000,
) {
  const deadline = now() + budgetMs;
  for (;;) {
    let slot: Slot;
    try { slot = await store.reserve(); }
    catch { throw new KommoGuardError("unavailable"); }
    if (slot.paused) throw new KommoGuardError("paused");
    if (slot.permitted) return;
    const wait = Math.max(50, Math.ceil(slot.wait_ms));
    if (!Number.isFinite(wait) || now() + wait > deadline) throw new KommoGuardError("busy");
    await delay(wait);
  }
}
export function retryAfterSeconds(value: string | null, now = Date.now()) {
  if (value && /^\d+$/.test(value)) return Math.min(86400, Math.max(300, Number(value)));
  const date = Date.parse(value || "");
  return Number.isFinite(date) ? Math.min(86400, Math.max(300, Math.ceil((date-now)/1000))) : 300;
}
