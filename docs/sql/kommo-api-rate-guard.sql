-- STAGING / REVIEW ONLY. No live schema was changed.
-- This singleton coordinates every participating GLW backend instance, not external clients.
begin;
create table public.kommo_api_rate_guard (
  id integer primary key check (id = 1),
  next_at timestamptz not null default '-infinity',
  blocked_until timestamptz not null default '-infinity',
  blocked_403 boolean not null default false,
  last_status integer
);
alter table public.kommo_api_rate_guard enable row level security;
revoke all on table public.kommo_api_rate_guard from public, anon, authenticated;
grant select, update on table public.kommo_api_rate_guard to service_role;
insert into public.kommo_api_rate_guard(id) values (1);
create function public.kommo_api_guard_reserve()
returns table(permitted boolean, wait_ms integer, paused boolean)
language plpgsql security invoker set search_path = ''
as $$
declare
  g public.kommo_api_rate_guard%rowtype;
  t timestamptz;
begin
  select * into strict g from public.kommo_api_rate_guard where id=1 for update;
  t := clock_timestamp();
  if g.blocked_403 or g.blocked_until > t then
    return query select false, 0, true; return;
  end if;
  if g.next_at > t then
    return query select false, greatest(50,ceil(extract(epoch from (g.next_at-t))*1000)::integer), false;
    return;
  end if;
  -- Conservative request START pacing: no more than three slots per second,
  -- leaving headroom beneath Kommo's documented limit of seven.
  update public.kommo_api_rate_guard set next_at=t+interval '400 milliseconds' where id=1;
  return query select true, 0, false;
end;
$$;
create function public.kommo_api_guard_pause(p_status integer, p_seconds integer)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  if p_status not in (403,429) then raise exception 'Unsupported status'; end if;
  update public.kommo_api_rate_guard set
    blocked_403 = blocked_403 or p_status=403,
    blocked_until = greatest(blocked_until,clock_timestamp()+make_interval(secs=>greatest(300,least(86400,coalesce(p_seconds,300))))),
    last_status = p_status
  where id=1;
end;
$$;
revoke execute on function public.kommo_api_guard_reserve() from public, anon, authenticated;
revoke execute on function public.kommo_api_guard_pause(integer,integer) from public, anon, authenticated;
grant execute on function public.kommo_api_guard_reserve() to service_role;
grant execute on function public.kommo_api_guard_pause(integer,integer) to service_role;
commit;
