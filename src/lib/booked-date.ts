/**
 * "Date of booking" follows the booking date until staff type their own.
 * Call this from the booking date input's onChange.
 */
export function followBookingDate(bookingDateInput: HTMLInputElement) {
  const booked = bookingDateInput.form?.elements.namedItem("bookedDate");
  if (!(booked instanceof HTMLInputElement)) return;
  const previous = booked.dataset.follows ?? "";
  if (!booked.value || booked.value === previous) booked.value = bookingDateInput.value;
  booked.dataset.follows = bookingDateInput.value;
}
