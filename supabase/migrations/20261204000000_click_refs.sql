-- Ad-click ref codes from the brand websites (GC first). The site's GTM tag makes a short code
-- like "GC-4K7Q2X" for a visitor who arrived from a Google ad, stores {ref -> gclid} here and adds
-- the code to the pre-filled WhatsApp message. The Kommo webhook finds the code in the first
-- message and copies the gclid onto the lead, so bookings from WhatsApp carry the Google click ID.

create table if not exists click_refs (
  ref text primary key,
  brand text not null,
  gclid text,
  gbraid text,
  wbraid text,
  landing_page text,
  utm_campaign text,
  -- Set once a Kommo lead's message or fields contained this ref.
  kommo_lead_id bigint,
  matched_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists click_refs_kommo_lead_id_idx on click_refs (kommo_lead_id);
create index if not exists click_refs_created_at_idx on click_refs (created_at desc);

alter table click_refs enable row level security;

-- Same readers as kommo_leads. Writes come only from /api/click-refs and the Kommo webhook (service role).
drop policy if exists "click_refs_select" on click_refs;
create policy "click_refs_select" on click_refs for select
  using (is_privileged() or get_user_role() in ('employee', 'accountant', 'project_manager'));

-- Lead form on dinnercruise.goacruising.com: the visitor's details, saved before WhatsApp opens.
-- source: 'ad' (GTM tag, ad click only) or 'form' (lead form; may have no click ID).
alter table click_refs add column if not exists source text not null default 'ad';
alter table click_refs add column if not exists name text;
alter table click_refs add column if not exists phone text;
alter table click_refs add column if not exists travel_date date;
alter table click_refs add column if not exists guests text;
create index if not exists click_refs_phone_idx on click_refs (phone);
