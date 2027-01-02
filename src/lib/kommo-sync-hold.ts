export type RefEvent = { ref: string; leadId: number | null; contactId: number | null };
export type HoldBatch = {sync_ids: number[]; delete_ids: number[]; reference_events: RefEvent[]};
const id = (v: number | null) => typeof v==="number" && Number.isSafeInteger(v) && v>0 ? v : null;
function uniqueIds(ids: number[]) {
  return [...new Set(ids.map(id).filter((v):v is number=>v!==null))];
}
export function buildHoldBatch(sync: number[], removed: number[], refs: RefEvent[]): HoldBatch {
  const seen = new Set<string>();
  const reference_events: RefEvent[] = [];
  for (const r of refs) {
    if (!/^[A-Z]{2,8}-[A-HJ-NP-Z2-9]{6,12}$/.test(r.ref)) continue;
    const item = {ref:r.ref,leadId:id(r.leadId),contactId:id(r.contactId)};
    const k = JSON.stringify(item);
    if (!seen.has(k)) {seen.add(k);reference_events.push(item);}
  }
  // Only coalesce duplicate entries within one delivery. Never delete/reorder
  // deliveries or replay stale deletes; recovery reads the current CRM state.
  return {sync_ids:uniqueIds(sync),delete_ids:uniqueIds(removed),reference_events};
}
export async function holdBatch(batch: HoldBatch, persist: (b: HoldBatch)=>Promise<void>) {
  if (!batch.sync_ids.length && !batch.delete_ids.length && !batch.reference_events.length)
    return {ok:true,queued:false};
  await persist(batch); // acknowledge ONLY after durable insertion
  return {ok:true,queued:true};
}

export type QueueMode = "off" | "capture" | "hold";
// Production capture activation is restricted to the existing GLW custom host.
// Preview/other project domains remain off, and no implicit hold is possible.
export function queueMode(setting: string | undefined, env: string | undefined, host: string): QueueMode {
  if (setting === "off") return "off";
  if (env !== "production" || host !== "glw-india-ops.mrrtechsolutions.com") return "off";
  if (setting === "hold") return "hold";
  if (setting === undefined || setting === "capture") return "capture";
  return "off";
}
export async function captureBatch(batch: HoldBatch, persist: (b: HoldBatch)=>Promise<void>, reportFailure:()=>void) {
  try { await holdBatch(batch,persist); }
  catch { reportFailure(); }
  // Capture is additive: existing processing always continues, even if storage fails.
}
