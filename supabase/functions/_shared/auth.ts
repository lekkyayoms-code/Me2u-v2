// Constant-time comparison for shared secrets (x-cron-secret), so the check does not leak the secret through timing.
export function safeEqual(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return false;
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
