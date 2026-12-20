import test from "node:test";
import assert from "node:assert/strict";
import { selectBookingConversion, processingState } from "../src/lib/ads-conversion-policy.ts";
const now = Date.parse("2026-12-21T00:00:00Z");
const booking = { brand: "GoaCruising", created_at: "2026-12-20T10:00:00Z", status: "pending", advance_amount: 400,
  transaction_id: "payment-example", customer_contact: "+919000000001", kommo_lead_id: "example" };
const lead = { brand: "Goa Cruising", lead_created_at: "2026-12-20T09:00:00Z", gclid: "sampleClick12345", utm_source: "google", utm_medium: "cpc" };
const choose = (b = booking, l = lead, p = 300, phone = false) => selectBookingConversion(b, l, p, phone, now);
test("same-brand linked GCLID and positive profit", () => { assert.equal(choose().gclid, lead.gclid); assert.equal(choose().value, 300); assert.equal(choose().phone, undefined); });
test("cross-brand, unknown brand, later lead and differing IDs held", () => {
  assert.equal(choose(booking, {...lead, brand:"Waterz Goa"}), null);
  assert.equal(choose(booking, {...lead, brand:null}), null);
  assert.equal(choose(booking, {...lead, lead_created_at:"2026-12-20T11:00:00Z"}), null);
  assert.equal(choose({...booking, gclid:"otherClick12345"}), null);
});
test("braid click identifiers recovered", () => {
  assert.equal(choose(booking, {...lead, gclid:null, gbraid:"braidExample123"}).gbraid, "braidExample123");
  assert.equal(choose(booking, {...lead, gclid:null, wbraid:"webBraidExample123"}).wbraid, "webBraidExample123");
});
test("unpaid, cancelled, missing payment reference, fake click and negative profit held", () => {
  assert.equal(choose({...booking, advance_amount:0}), null);
  assert.equal(choose({...booking, status:"cancelled"}), null);
  assert.equal(choose({...booking, transaction_id:null}), null);
  assert.equal(choose(booking, {...lead, gclid:"TEST-WZ-001"}), null);
  assert.equal(choose(booking, lead, -50), null);
});
test("phone fallback requires approval and paid source", () => {
  const noClick = {...lead,gclid:null};
  assert.equal(choose(booking,noClick),null);
  assert.equal(choose(booking,noClick,300,true).phone,booking.customer_contact);
  assert.equal(choose(booking,{...noClick,utm_medium:"organic"},300,true),null);
  assert.equal(choose({...booking,customer_contact:"9000000001 / 9000000002"},noClick,300,true),null);
});
test("unknown or processing is not success; partial requires review", () => {
  assert.equal(processingState("SUCCESS"),"processed");
  assert.equal(processingState("FAILED"),"failed");
  assert.equal(processingState("PARTIAL_SUCCESS"),"partial_review");
  assert.equal(processingState("PROCESSING"),"accepted");
  assert.equal(processingState("REQUEST_STATUS_UNKNOWN"),"accepted");
});
