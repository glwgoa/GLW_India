export type BookingStatus =
  | "pending"
  | "assigned"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "cancelled_refunded";

/** One priced add-on on a booking. Prices are rupees; b2b_price is our cost, sale_price what the customer pays. */
export type AddOnItem = {
  name: string;
  b2b_price: number;
  sale_price: number;
  product_id?: string;
  product_name?: string;
};

export type TransportType = "pickup_drop" | "direct_jetty";

export type BookingProduct = {
  id: string;
  name: string;
  sale_price: number | null;
  b2b_price?: number | null;
  kids_sale_price: number | null;
  category: string | null;
  sub_category?: string | null;
  vendor_id: string | null;
  sailing_price?: number | null;
  anchorage_price?: number | null;
  morning_sailing_price?: number | null;
  morning_anchorage_price?: number | null;
};

export type BookingRow = {
  id: string;
  customer_name: string;
  customer_contact: string | null;
  region_id: string | null;
  assigned_vendor_id: string | null;
  assigned_employee_id: string | null;
  created_by: string | null;
  item_id: string | null;
  sale_price: number | null;
  advance_amount: number | null;
  status: BookingStatus;
  booking_date: string;
  enquiry_date: string | null;
  booked_date: string | null;
  start_time: string | null;
  end_time: string | null;
  sailing_hours: number | null;
  anchorage_hours: number | null;
  add_ons: string[] | null;
  add_on_items: AddOnItem[] | null;
  guest_count: number | null;
  kids_count: number | null;
  kids_price: number | null;
  /** B2B prices frozen on the booking at creation; catalog price changes never alter them. */
  b2b_price: number | null;
  /** True when staff typed the yacht B2B price instead of it being computed from rates. */
  b2b_price_manual: boolean;
  kids_b2b_price: number | null;
  adv_paid_to: string | null;
  pickup_location: string | null;
  agent_name: string | null;
  agent_number: string | null;
  agent_commission: number | null;
  /** 5 or 18; null means no GST on this booking. */
  gst_rate: number | null;
  gst_status: string | null;
  kids_below_5_count: number | null;
  transport_type: TransportType | null;
  pickup_drop_price: number | null;
  pickup_drop_guest_count: number | null;
  brand: string | null;
  /** Where the customer came from (one of LEAD_SOURCES), set from a linked Kommo lead or by hand. */
  source: string | null;
  kommo_lead_id: string | null;
  /** Last time the confirmation was sent to the customer on WhatsApp through Kommo. */
  confirmation_sent_at: string | null;
  utm_campaign: string | null;
  gclid: string | null;
  transaction_id: string | null;
  created_at: string;
  vendor: { name: string; contact_phone: string | null } | null;
  employee: { full_name: string } | null;
  creator: { full_name: string } | null;
  item: {
    name: string;
    b2b_price: number | null;
    kids_b2b_price: number | null;
    kids_sale_price: number | null;
    category: string | null;
    reporting_time: string | null;
    jetty_name: string | null;
    jetty_location_url: string | null;
    parking_url: string | null;
    sub_category: string | null;
    coordinator_name: string | null;
    coordinator_phone: string | null;
  } | null;
};

/** A lead saved from the Kommo webhook. */
export type KommoLead = {
  id: string;
  kommo_lead_id: number;
  brand: string | null;
  contact_name: string | null;
  phone: string | null;
  phone_digits: string | null;
  source: string | null;
  utm_campaign: string | null;
  gclid: string | null;
  created_at: string;
};
