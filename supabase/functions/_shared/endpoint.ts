// Only genuine browser push services are accepted. This prevents a user registering an arbitrary URL and
// turning the server into a request relay (SSRF). Pure function: no imports, unit-tested in tests/edge-logic.test.mjs.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];
export function isAllowedEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.username && !u.password && endpoint.length <= 1024 && PUSH_HOSTS.some((r) => r.test(u.hostname));
  } catch { return false; }
}
