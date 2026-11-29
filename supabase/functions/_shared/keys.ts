function getDefaultKey(variable: string): string {
  const raw = Deno.env.get(variable);

  if (!raw) {
    throw new Error(`${variable} is unavailable`);
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${variable} contains invalid JSON`);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${variable} has an invalid structure`);
  }

  const key = (parsed as Record<string, unknown>).default;

  if (typeof key !== "string" || !key) {
    throw new Error(`${variable} has no default key`);
  }

  return key;
}

export const getPublishableKey = () =>
  getDefaultKey("SUPABASE_PUBLISHABLE_KEYS");

export const getSecretKey = () =>
  getDefaultKey("SUPABASE_SECRET_KEYS");
