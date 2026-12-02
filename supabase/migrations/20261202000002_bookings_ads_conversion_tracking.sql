-- Tracks which bookings have been uploaded to Google Ads as offline conversions.
alter table public.bookings
  add column if not exists ads_conversion_sent_at timestamptz,
  add column if not exists ads_conversion_error text;

-- Speeds up the hourly "what still needs uploading" lookup.
create index if not exists bookings_ads_conversion_pending_idx
  on public.bookings (created_at)
  where ads_conversion_sent_at is null and ads_conversion_error is null;
