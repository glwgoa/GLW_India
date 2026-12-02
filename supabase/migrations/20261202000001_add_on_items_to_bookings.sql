-- Priced add-ons on bookings. Each item: { name, b2b_price, sale_price, product_id?, product_name? }.
-- The older text[] column add_ons is left untouched and keeps working.
alter table public.bookings
  add column if not exists add_on_items jsonb;
