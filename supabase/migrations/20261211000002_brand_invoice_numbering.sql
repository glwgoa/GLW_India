-- Tax invoices are numbered per issuing brand, e.g. WZ-26-27-5687.
-- Invoices with GST are issued by MRR; invoices without GST by the brand itself
-- (same rule as sellerFor() in src/lib/gst-config.ts).
-- All prefixes share ONE sequence, so the last four digits never repeat across brands.
-- Proformas, quotations and credit notes keep their existing numbering.
create sequence if not exists gst_brand_invoice_seq;
select setval('gst_brand_invoice_seq', 5686); -- next number is 5687
grant usage on sequence gst_brand_invoice_seq to authenticated;

create or replace function public.set_gst_doc_number()
returns trigger language plpgsql as $$
declare
  fy_start int := extract(year from new.doc_date)::int - (case when extract(month from new.doc_date) < 4 then 1 else 0 end);
  fy text := fy_start || '-' || lpad(((fy_start + 1) % 100)::text, 2, '0');
  fy_short text := lpad((fy_start % 100)::text, 2, '0') || '-' || lpad(((fy_start + 1) % 100)::text, 2, '0');
  has_gst boolean;
  prefix text;
begin
  if new.doc_number is null or new.doc_number = '' then
    if new.doc_type = 'invoice' then
      has_gst := coalesce(new.gst_rate, 0) > 0
        or coalesce(new.cgst, 0) + coalesce(new.sgst, 0) + coalesce(new.igst, 0) > 0
        or (jsonb_typeof(new.line_items) = 'array' and exists (
          select 1 from jsonb_array_elements(new.line_items) e
          where coalesce((e->>'gst_rate')::numeric, 0) > 0
        ));
      prefix := case
        when has_gst then 'MRR'
        when new.brand = 'Waterz Goa' then 'WZ'
        when new.brand = 'Life on Yachts' then 'LOY'
        when new.brand = 'GoaCruising' then 'GC'
        when new.brand = 'GoWaterz' then 'GWZ'
        when new.brand = 'Cruise Goa' then 'CG'
        else 'MRR'
      end;
      new.doc_number := prefix || '-' || fy_short || '-' || lpad(nextval('gst_brand_invoice_seq')::text, 4, '0');
    else
      new.doc_number := case new.doc_type
        when 'proforma' then 'PF/' || fy || '/' || lpad(nextval('gst_proforma_seq')::text, 4, '0')
        when 'quotation' then 'QTN/' || fy || '/' || lpad(nextval('gst_quotation_seq')::text, 4, '0')
        else 'CN/' || fy || '/' || lpad(nextval('gst_credit_note_seq')::text, 4, '0')
      end;
    end if;
  end if;
  return new;
end;
$$;
