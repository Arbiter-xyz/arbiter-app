// Validates the redirect target returned by POST /billing/checkout (#265).
//
// The URL comes from our own backend, which builds it from the payment
// provider's checkout session, so the trust boundary is intentional. But the
// page navigates the whole window to it, so a compromised or misconfigured
// backend (or anything in between) could otherwise send the customer to a
// `javascript:` / `data:` URL or a plain-http page. Only well-formed https
// URLs are followed.
export function isSafeCheckoutUrl(value) {
  if (typeof value !== 'string' || value.length === 0) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0 && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}
