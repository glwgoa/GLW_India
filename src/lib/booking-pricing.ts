import { hasKidsPriceFields, isPerGuestCategory } from "@/lib/booking-yacht";
import type { AddOnItem, BookingRow } from "@/types/booking";

/**
 * For Dinner Cruise and Sunset Cruise bookings, sale price and B2B price
 * are entered per guest — multiply by guest_count to get the booking's
 * actual totals. Private Yachts treat sale_price/b2b_price as flat,
 * already-total amounts (guest_count multiplier of 1).
 */
function guestMultiplier(booking: Pick<BookingRow, "item" | "guest_count">) {
  const isPerGuest = isPerGuestCategory(booking.item?.category);
  return isPerGuest && booking.guest_count ? booking.guest_count : 1;
}

/**
 * Kids (5-10 yrs) pricing is live for Dinner Cruise and Goa Trip bookings —
 * Sunset Cruise keeps the plain guest-only math until this is rolled
 * out there too.
 */
function hasKidsPricing(booking: Pick<BookingRow, "item">) {
  return hasKidsPriceFields(booking.item?.category);
}

/**
 * Total sale price = (sale price x number of guests) + (kids price x
 * number of kids). The kids price is entered per booking (kids_price),
 * separate from the adult sale_price.
 */
/** Sum of the add-ons' B2B prices (our cost). */
export function addOnsB2bTotal(items: AddOnItem[] | null | undefined) {
  return (items ?? []).reduce((sum, i) => sum + (Number(i.b2b_price) || 0), 0);
}

/** Sum of the add-ons' customer prices. Display only: the typed sale price already includes them. */
export function addOnsSaleTotal(items: AddOnItem[] | null | undefined) {
  return (items ?? []).reduce((sum, i) => sum + (Number(i.sale_price) || 0), 0);
}

export function effectiveSalePrice(
  booking: Pick<BookingRow, "item" | "guest_count" | "kids_count" | "kids_price" | "sale_price">,
) {
  const kidsTotal =
    hasKidsPricing(booking) && booking.kids_count && booking.kids_price != null
      ? booking.kids_price * booking.kids_count
      : 0;
  if (booking.sale_price == null) return kidsTotal > 0 ? kidsTotal : null;
  return booking.sale_price * guestMultiplier(booking) + kidsTotal;
}

/**
 * Base B2B price (per guest for Dinner Cruise) times guests, plus the
 * Pickup/Drop transport fee — multiplied by pickup_drop_guest_count when
 * set (only some guests may need pickup/drop), falling back to the total
 * guest count otherwise — plus the Kids B2B cost (kids_b2b_price x
 * number of kids) for Dinner Cruise. Both base prices are read from the
 * booking's own frozen copy, so later changes to the shared catalog
 * prices never alter existing bookings.
 */
export function effectiveB2bPrice(
  booking: Pick<
    BookingRow,
    | "item"
    | "guest_count"
    | "kids_count"
    | "b2b_price"
    | "kids_b2b_price"
    | "transport_type"
    | "pickup_drop_price"
    | "pickup_drop_guest_count"
    | "add_on_items"
  >,
) {
  const addOnsB2b = addOnsB2bTotal(booking.add_on_items);
  const kidsB2bCost =
    hasKidsPricing(booking) && booking.kids_count
      ? (booking.kids_b2b_price ?? 0) * booking.kids_count
      : 0;
  if (booking.b2b_price == null) {
    const partial = kidsB2bCost + addOnsB2b;
    return partial > 0 ? partial : null;
  }
  const multiplier = guestMultiplier(booking);
  const base = booking.b2b_price * multiplier;
  const pickupDropMultiplier = booking.pickup_drop_guest_count ?? multiplier;
  const extra =
    booking.transport_type === "pickup_drop"
      ? (booking.pickup_drop_price ?? 0) * pickupDropMultiplier
      : 0;
  return base + extra + kidsB2bCost + addOnsB2b;
}

/**
 * Profit = total sale price - B2B price, where B2B price already
 * includes the Kids B2B cost for Dinner Cruise bookings (see
 * effectiveB2bPrice above).
 */
export function computeProfit(
  booking: Pick<
    BookingRow,
    | "item"
    | "guest_count"
    | "kids_count"
    | "kids_price"
    | "sale_price"
    | "b2b_price"
    | "kids_b2b_price"
    | "transport_type"
    | "pickup_drop_price"
    | "pickup_drop_guest_count"
    | "add_on_items"
  >,
) {
  // The staff-typed sale price already INCLUDES the add-ons' customer prices,
  // so they are not added on top here; only add-on B2B costs reduce profit.
  const salePrice = effectiveSalePrice(booking);
  const b2bPrice = effectiveB2bPrice(booking);
  if (salePrice == null || b2bPrice == null) return null;
  return salePrice - b2bPrice;
}
