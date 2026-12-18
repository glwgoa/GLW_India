# Universal website attribution — staged rollout

This change extends the existing `click_refs` and Kommo webhook flow. **It is not a production cutover.** The first production release is hard-disabled by `UNIVERSAL_ATTRIBUTION_RELEASE_APPROVED=false`, regardless of the deployment environment. Activation requires a separate reviewed release changing that constant and setting `UNIVERSAL_ATTRIBUTION_ENABLED=true`. Existing bookings, payment automation, WhatsApp numbers, Salesbots, cron jobs, and Ads conversion uploads are untouched.

## Scope

| Origin | Reference prefix | Kommo Brand enum |
|---|---|---|
| waterz.in | WZ | 1309643 |
| lifeonyachts.in | LOY | 1309645 |
| goayachtrental.com | GYR | 1309809 |
| goacruising.com | GC | 1309647 |
| goarivercruise.com | GRC | 1309811 |
| cruisegoa.in | CG | 1309813 |
| dinnercruisegoa.co.in | DCG | 1309815 |

The www versions and the existing dinnercruise.goacruising.com subdomain are also allowed. The inactive lifeonyacht.com site is not included. New brands require an explicit origin, brand prefix and verified enum mapping; new campaigns require no new bot. Existing six-character codes remain readable. New 12-character references are generated server-side and returned only after successful storage. URL query strings, customer names and phone numbers are not sent by the new tracker. Ref codes are measurement identifiers, not proof of booking or authority to change Brand/LEAD SOURCE. The webhook never changes those two select fields; it fills empty attribution fields only after their enum IDs agree with the registered website. A message that arrives before source assignment may be linked but cannot populate CRM attribution until the correct source and brand have been set. Existing cross-brand routing must not be changed until verified separately.

The existing Kommo `Reference Code` (1893359) is retained; the new `Website Tracking Reference` (1893381) mirrors the matched code. Existing GCLID/UTM/campaign/ad group and landing-page fields are reused. Only actual provided values are written. Ad group names require the existing verified ID/name mapping; a Google campaign ID is not a campaign name. FBCLID is supported, but a Facebook click ID alone is not proof of a paid Meta campaign. Unknown values stay unknown.

## Before activation

1. Review, test and merge this change through the normal GitHub deployment process, with the environment flag **absent/false**. Run `node tests/website-attribution-v2.test.mjs` on Node 24 and the repository's normal lint/build. The included offline test uses no genuine leads and no network calls; it is not a live integration test.
2. Apply the additive `20261218000000_universal_website_attribution.sql` migration to the existing Supabase project only after confirming the target. Do not change existing RLS or production data. This adds nullable FBCLID columns only.
3. Verify the existing Kommo webhook includes `add_message` and `update_lead`, the correct pipeline(s), and all declared custom field IDs. Keep the current webhook URL/secret. Do not display secrets. Verify old integrations still function with the flag false, including booking and payment automation.
4. Approve the separate release gate and enable the environment flag only after the database migration and build are verified. Confirm that the existing `click_refs` path and JS file are served. Roll out to one site first, then observe genuine inbound enquiries with customer consent. No dummy CRM leads or outbound test messages. If the tracker is unavailable or consent is declined, WhatsApp still opens normally, without a new tracking code. An immediate click before tracking is ready may also be untracked.
5. Add the website client once per site. New standalone site: load `<script src="https://glw-india-ops.mrrtechsolutions.com/website-attribution-v2.js" defer></script>`. It offers a separate, optional measurement choice. If the site has an existing consent manager, use `data-consent="external"` and supply `window.waterzMeasurementAllowed()` from that manager; emit `waterz-measurement-change` after any changes. Do not run two consent managers or two reference injectors. Existing WordPress/Click to Chat/form-specific plugins must be audited and integrated individually rather than blindly replaced. For buttons that open WhatsApp programmatically, use `window.WaterzAttribution?.decorate(url) ?? url` immediately before opening; leave the original fallback link unchanged. Existing ad tags and conversion events are not modified by this script.
6. Inspect existing Ads final URL suffixes and consent settings per account; merge missing ValueTrack parameters without removing existing suffixes or modifying conversion actions. Campaign/ad group IDs, keyword and match type can only appear when supplied by the visit. Verify the first genuine ref-tagged lead: reference IDs agree; source and brand stay correct; campaign fields match captured data. Records without attribution are not retrospectively guessed. Revenue/conversion reconciliation and shared WhatsApp number migration are separate cutovers.

## Rollback

Stop loading the client on the affected site (restore that site's previous deployment). Turning the flag off disables new protocol ingestion; existing six-character references continue through their legacy paths. Keep the additive nullable columns. No need to edit or remove the CRM webhook, bots, booking workers or existing fields. Do not delete archived click-ref rows or re-run historical lead imports during peak season.
