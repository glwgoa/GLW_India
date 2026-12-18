-- Apply before enabling UNIVERSAL_ATTRIBUTION_ENABLED. Existing reference records unchanged.
ALTER TABLE public.click_refs ADD COLUMN IF NOT EXISTS fbclid text;
ALTER TABLE public.kommo_leads ADD COLUMN IF NOT EXISTS fbclid text;

