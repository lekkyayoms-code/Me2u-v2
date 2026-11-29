// Single allowed browser origin for CORS. Set ALLOWED_ORIGIN to your production site, e.g. https://me2u.example (no trailing slash).
// If it is unset the old permissive "*" behaviour is kept so nothing breaks, but a warning is logged on every cold start.
// All user-authenticated endpoints use Authorization headers (not cookies), so "*" is not a CSRF hole, but a fixed origin is still the safer default.
const raw = (Deno.env.get("ALLOWED_ORIGIN") ?? "").trim().replace(/\/+$/, "");
export const ORIGIN = raw && /^https?:\/\/[^\s/]+$/.test(raw) ? raw : "*";
if (ORIGIN === "*") console.warn("ALLOWED_ORIGIN is not set to a valid origin: CORS is open to every site");
