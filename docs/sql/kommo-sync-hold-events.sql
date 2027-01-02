-- Additive service-role-only hold queue. No existing tables, triggers, policies, or cron changes.
create table public.kommo_sync_hold_events (
  event_id uuid primary key default gen_random_uuid(),
  received_at timestamptz not null default clock_timestamp(),
  sync_ids bigint[] not null default '{}',
  delete_ids bigint[] not null default '{}',
  reference_events jsonb not null default '[]'::jsonb,
  state text not null default 'pending' check (state in ('pending','review','resolved')),
  check (jsonb_typeof(reference_events)='array')
);
alter table public.kommo_sync_hold_events enable row level security;
revoke all on public.kommo_sync_hold_events from public, anon, authenticated;
grant select, insert on public.kommo_sync_hold_events to service_role;
create index kommo_sync_hold_pending_idx on public.kommo_sync_hold_events(received_at,event_id) where state='pending';
