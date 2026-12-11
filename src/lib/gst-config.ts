import type { GstDocType } from "@/types/gst-document";

/**
 * Seller details printed on GST documents.
 * A document that carries GST is issued by MRR (the GST-registered entity).
 * A document without GST is issued in the brand's own name, with its own bank account.
 */
export type GstSeller = {
  legalName: string;
  gstin: string;
  address: string;
  stateCode: string;
  phone: string;
  email: string;
  /** Printed under "Payment Instructions". Empty hides the section's bank lines. */
  bankLines: string[];
};

function bank(name: string, accNo: string, ifsc: string, bankName: string, branch: string, type?: string) {
  return [
    "Send to bank",
    `A/c Name - ${name}`,
    `A/c No - ${accNo}`,
    ...(type ? [`A/c Type - ${type}`] : []),
    `IFSC Code - ${ifsc}`,
    `Bank - ${bankName}`,
    `Branch - ${branch}`,
  ];
}

export const MRR_SELLER: GstSeller = {
  legalName: "MRR Technology Solutions PvtLtd",
  gstin: "29AAMCM8868P1Z3",
  address: "#3/60, Pinto Compound Kannur Post, Mangalore - 575007",
  stateCode: "29", // Karnataka
  phone: "",
  email: "info@waterz.in",
  bankLines: bank("MRR Technology Solutions Pvt Ltd", "44302676536", "SBIN0040149", "STATE BANK OF INDIA", "MANGALORE"),
};

// TODO: addresses and emails for the non-GST brands, and Cruise Goa's bank account.
function nonGst(legalName: string, bankLines: string[]): GstSeller {
  return { legalName, gstin: "", address: "", stateCode: "30", phone: "", email: "", bankLines };
}

/** Brands that can issue documents. GoWaterz bills here but is not a booking brand. */
export const INVOICE_BRANDS = ["Waterz Goa", "GoaCruising", "Life on Yachts", "Cruise Goa", "GoWaterz"] as const;

/** Each brand's own (non-GST) seller details. */
export const BRAND_SELLERS: Record<string, GstSeller> = {
  "Waterz Goa": nonGst("WATERZ", bank("WATERZ", "13520200007898", "FDRL0001352", "FEDERAL BANK", "PANAJI, GOA", "Current")),
  "Life on Yachts": nonGst("LIFE ON YACHTS", bank("LIFE ON YACHTS", "13520200008037", "FDRL0001352", "FEDERAL BANK", "PANAJI, GOA")),
  GoaCruising: nonGst("GOA CRUISING", bank("GOA CRUISING", "13520200008136", "FDRL0001352", "FEDERAL BANK", "PANAJI, GOA")),
  GoWaterz: nonGst(
    "GOWATERZ VENTURES PVT LTD",
    bank("GOWATERZ VENTURES PVT LTD", "147561900000161", "YESB0000233", "YES BANK", "PANAJI, GOA"),
  ),
  "Cruise Goa": nonGst("CRUISE GOA", []),
};

/** Who issues a document: MRR when it carries GST, otherwise the brand itself. */
export function sellerFor(doc: {
  brand: string;
  gst_rate?: number | null;
  cgst?: number | null;
  sgst?: number | null;
  igst?: number | null;
  line_items?: { gst_rate: number }[] | null;
}): GstSeller {
  const hasGst =
    (doc.gst_rate ?? 0) > 0 ||
    (doc.cgst ?? 0) + (doc.sgst ?? 0) + (doc.igst ?? 0) > 0 ||
    (doc.line_items ?? []).some((l) => l.gst_rate > 0);
  return hasGst ? MRR_SELLER : (BRAND_SELLERS[doc.brand] ?? MRR_SELLER);
}

/** Printed under "Terms" on invoices, proformas and quotations. */
export const INVOICE_TERMS = [
  "50% of the payment to be made in advance to confirm the booking.",
  "Balance payment to be settled two days before the event.",
  "We require at least 72 hours notice for any cancellations.",
  "Cancellations received less than the above stated period will incur 100% cancellation fee.",
  "100% charge will apply to all no-shows.",
  "Any refunds due will be processed after the trip date and will incur a 20% admin fee.",
  "Refunds can take 5-7 working days to show back into the account.",
];

/** TODO: set the SAC code used on your invoices. */
export const DEFAULT_HSN_SAC = "";
export const DEFAULT_GST_RATE = 5;
export const GST_RATES = [0, 5, 12, 18, 28] as const;

export const GST_DOC_LABEL: Record<GstDocType, string> = {
  invoice: "Tax Invoice",
  proforma: "Proforma Invoice",
  quotation: "Quotation",
  credit_note: "Credit Note",
};

export const INDIAN_STATES: { code: string; name: string }[] = [
  { code: "01", name: "Jammu & Kashmir" },
  { code: "02", name: "Himachal Pradesh" },
  { code: "03", name: "Punjab" },
  { code: "04", name: "Chandigarh" },
  { code: "05", name: "Uttarakhand" },
  { code: "06", name: "Haryana" },
  { code: "07", name: "Delhi" },
  { code: "08", name: "Rajasthan" },
  { code: "09", name: "Uttar Pradesh" },
  { code: "10", name: "Bihar" },
  { code: "11", name: "Sikkim" },
  { code: "12", name: "Arunachal Pradesh" },
  { code: "13", name: "Nagaland" },
  { code: "14", name: "Manipur" },
  { code: "15", name: "Mizoram" },
  { code: "16", name: "Tripura" },
  { code: "17", name: "Meghalaya" },
  { code: "18", name: "Assam" },
  { code: "19", name: "West Bengal" },
  { code: "20", name: "Jharkhand" },
  { code: "21", name: "Odisha" },
  { code: "22", name: "Chhattisgarh" },
  { code: "23", name: "Madhya Pradesh" },
  { code: "24", name: "Gujarat" },
  { code: "26", name: "Dadra & Nagar Haveli and Daman & Diu" },
  { code: "27", name: "Maharashtra" },
  { code: "29", name: "Karnataka" },
  { code: "30", name: "Goa" },
  { code: "31", name: "Lakshadweep" },
  { code: "32", name: "Kerala" },
  { code: "33", name: "Tamil Nadu" },
  { code: "34", name: "Puducherry" },
  { code: "35", name: "Andaman & Nicobar Islands" },
  { code: "36", name: "Telangana" },
  { code: "37", name: "Andhra Pradesh" },
  { code: "38", name: "Ladakh" },
];

export function stateName(code: string) {
  return INDIAN_STATES.find((s) => s.code === code)?.name ?? code;
}
