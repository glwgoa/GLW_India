-- STAGED ONLY: apply in an approved non-production test environment first.
-- This migration does not touch existing CRM tables, message queues or Salesbots.
create table public.kommo_attribution_rate_gate (
  singleton boolean primary key default true check (singleton),
  next_allowed_at timestamptz not null default '-infinity',
  blocked_until timestamptz not null default '-infinity',
  last_status integer,
  updated_at timestamptz not null default now()
);
-- Begin in a safe, paused state until the support-confirmed recovery window.
insert into public.kommo_attribution_rate_gate(singleton,blocked_until) values(true,'infinity');
alter table public.kommo_attribution_rate_gate enable row level security;
revoke all on public.kommo_attribution_rate_gate from anon, authenticated, public;
grant select, update on public.kommo_attribution_rate_gate to service_role;

create function public.reserve_kommo_attribution_slot() returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  gate public.kommo_attribution_rate_gate%rowtype;
  current_timepoint timestamptz;
begin
  select * into strict gate from public.kommo_attribution_rate_gate where singleton for update;
  current_timepoint := clock_timestamp();
  if gate.blocked_until > current_timepoint then return -1; end if;
  if gate.next_allowed_at > current_timepoint then
    return greatest(1, ceil(extract(epoch from gate.next_allowed_at - current_timepoint) * 1000)::integer);
  end if;
  update public.kommo_attribution_rate_gate
     set next_allowed_at = current_timepoint + interval '250 milliseconds', updated_at = current_timepoint
     where singleton;
  return 0;
end;
$$;
revoke all on function public.reserve_kommo_attribution_slot() from public, anon, authenticated;
grant execute on function public.reserve_kommo_attribution_slot() to service_role;

create function public.pause_kommo_attribution_gate(p_status integer, p_seconds integer) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if p_status not in (403,429) then raise exception 'Unsupported circuit status'; end if;
  update public.kommo_attribution_rate_gate
    set blocked_until = greatest(blocked_until,
      case when p_status = 403 then 'infinity'::timestamptz
           else clock_timestamp() + make_interval(secs => greatest(900, p_seconds)) end),
        last_status = p_status, updated_at = clock_timestamp()
    where singleton;
end;
$$;
revoke all on function public.pause_kommo_attribution_gate(integer,integer) from public, anon, authenticated;
grant execute on function public.pause_kommo_attribution_gate(integer,integer) to service_role;

create table public.kommo_attribution_webhook_events (
  id uuid primary key,
  sync_ids bigint[] not null default '{}',
  deleted_ids bigint[] not null default '{}',
  ref_messages jsonb not null default '[]',
  state text not null default 'pending' check (state in ('pending','processing','done','review')),
  failure_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.kommo_attribution_webhook_events enable row level security;
revoke all on public.kommo_attribution_webhook_events from public, anon, authenticated;
grant select, insert, update, delete on public.kommo_attribution_webhook_events to service_role;
create index kommo_attribution_webhook_review_idx on public.kommo_attribution_webhook_events (state,created_at);
-- Operator-only recovery after support confirms restriction lifted:
-- UPDATE public.kommo_attribution_rate_gate SET blocked_until='-infinity', next_allowed_at=now(), last_status=null WHERE singleton;
