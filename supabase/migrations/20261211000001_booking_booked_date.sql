-- The day the customer booked, as opposed to booking_date (the trip date).
-- Null means it was never set; reports then fall back to booking_date.
alter table public.bookings
  add column if not exists booked_date date;
