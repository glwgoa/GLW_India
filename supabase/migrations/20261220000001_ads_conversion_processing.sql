-- Additive only: no historical rows changed or reset.
alter table public.bookings
  add column if not exists ads_conversion_request_id text,
  add column if not exists ads_conversion_processing_state text,
  add column if not exists ads_conversion_checked_at timestamptz,
  add column if not exists ads_conversion_warning_count integer;
create index if not exists bookings_ads_processing_pending_idx
  on public.bookings (ads_conversion_checked_at)
  where ads_conversion_processing_state = 'accepted';
