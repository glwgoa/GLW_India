# Offline booking conversion v2 — staged rollout
This draft is deliberately inactive. No historical sent/error rows are cleared or re-uploaded, and no Google Ads campaign, action, budget or booking calculation is changed.

## Activation checklist (separate approval)
1. Review the PR and run `npm run build` and `node --test tests/ads-conversion-policy.test.mjs`. Preview must never submit live uploads; its booking workflow remains independent.
2. Confirm actual payment verification with reservations: the draft requires positive recorded advance, nonblank transaction reference and positive computed profit, and excludes cancelled/refunded bookings. A transaction reference is evidence, not independent bank verification; cash/no-reference cases remain held. Note the existing booking creation timestamp/value/UUID semantics are retained to avoid changing order identity.
3. Apply the additive Supabase migration only after approval. Existing rows remain untouched. Confirm the legacy CSV feed remains empty and the current action IDs are correct.
4. Verify the production cron scheduler is actually calling the existing authenticated /api/cron/google-ads-conversions route (vercel.json does not declare a schedule). The status check is intentionally on cron only, at least 30 min after acceptance, 5 requests per invocation. Establish monitoring and a schedule before activation.
5. Set ADS_CONVERSION_V2_START_AT to the explicit go-live UTC timestamp, not a historical date. Set ADS_CONVERSION_V2_ENABLED=true in production only, after confirming any previous deployment/in-flight uploader is drained. Leave ADS_CONVERSION_PHONE_MATCH_ENABLED unset unless first-party data permission, account enhanced conversions setup, and consent handling have been verified. This flag is not a grant of individual consent. No fake test GCLIDs, real contact data or test bookings are to be sent to production. Use synthetic mocked unit tests and isolate any validate-only test from customer data.
6. Observe first genuine booking and confirm request ID and accepted -> processed status; processed is not attributed. Review Google Ads by conversion date separately. Never count accepted status as attributed.
7. Keep existing conversion goals and campaign settings unchanged. Evaluate after reporting accrues.

## Failure/rollback
Atomic reservation prevents simultaneous v2 workers from sending the same row; sentinel also protects rollback to legacy. Interrupted requests may remain submitting or uncertain (or partial_review/failed/rejected); they require human reconciliation, not automatic replay. A partial batch cannot be resolved to individual records from aggregate status. Review in Google before any specific resubmission; repeated transaction IDs may act as adjustments. No automated refund/retraction yet. Do not clear historical sent/error markers. For rollback first disable uploads/stop in-flight workers and review pending claims before switching legacy behavior back on; do not just clear flags while workers run. V2 activation is global for the three existing brands; use explicit operator approval to activate. No other brands are included.

## Known limitations
- Existing auto-link trigger matches on phone and may be cross-brand; new uploader refuses unknown/different brand, later lead, conflicting IDs, synthetic ID prefixes. It does not rewrite old CRM links.
- Phone fallback limited to same-brand Google/CPC lead evidence and single Indian mobile format; requires separately approved matching policy. No consent is fabricated. The current legacy path remains unchanged when v2 is disabled.
- Status polling stores status and initial warning count; error/partial diagnosis requires manual review in Google. No PII in diagnostic messages. The upload API still uses existing booking creation timestamp rather than an independently verified payment timestamp.
- The existing scheduler is not assumed to exist. Build/preview and live observation are required before rollout.
