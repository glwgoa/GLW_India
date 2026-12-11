-- Private Yacht bookings can take a B2B price typed in by staff instead of the
-- one computed from the yacht's hourly rates. This flag records which one
-- b2b_price holds, so editing the booking later never overwrites a typed price.
alter table public.bookings
  add column if not exists b2b_price_manual boolean not null default false;
