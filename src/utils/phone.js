// Normalises a phone number to digits only, including the country code.
// Accepts values such as "+91 85309 55850", "91-85309-55850" or
// "(85309) 55850". A bare 10-digit Indian mobile number (starting 6-9)
// gets the "91" country code prepended.
export function normalizePhone(input) {
  let value = String(input ?? "").trim();

  // Strip spaces, dashes and brackets.
  value = value.replace(/[\s\-()[\]{}]/g, "");

  // Strip a leading "+", if any.
  value = value.replace(/^\+/, "");

  // Anything left that is not a digit makes the value invalid.
  if (!/^\d+$/.test(value)) {
    return "";
  }

  if (value.length === 10 && /^[6-9]/.test(value)) {
    value = `91${value}`;
  }

  if (value.length < 11 || value.length > 15) {
    return "";
  }

  return value;
}
