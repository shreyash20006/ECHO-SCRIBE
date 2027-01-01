export const CASHFREE_API_VERSION = "2023-08-01";

export const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Origin": "https://echoscribe.shop",
  "Vary": "Origin",
};

function isEchoPreviewOrigin(origin: string) {
  try {
    const url = new URL(origin);
    return url.protocol === "https:" && (
      url.hostname === "echoscribe123.netlify.app" ||
      url.hostname.endsWith("--echoscribe123.netlify.app")
    );
  } catch {
    return false;
  }
}

export function allowedOrigin(origin: string | null) {
  return (
    origin === "https://echoscribe.shop" ||
    origin === "https://www.echoscribe.shop" ||
    origin === "https://echo-scribe-seven.vercel.app" ||
    origin === "http://localhost:5173" ||
    origin === "https://localhost" ||
    origin === "capacitor://localhost" ||
    (origin !== null && isEchoPreviewOrigin(origin))
  );
}

/** USER_DROPPED while the Cashfree order is still ACTIVE is not a terminal failure. */
export function cashfreePaymentsAreTerminalFailure(
  payments: Array<{ payment_status?: string | null }>,
  orderStatus?: string | null,
) {
  const statuses = payments.map((p) => String(p?.payment_status ?? "").toUpperCase());
  if (statuses.includes("SUCCESS") || statuses.includes("PENDING")) return false;
  const failed = statuses.filter((status) => ["FAILED", "CANCELLED", "USER_DROPPED", "VOID"].includes(status));
  if (!failed.length) return false;
  const onlyDropped = failed.every((status) => status === "USER_DROPPED");
  if (onlyDropped && String(orderStatus || "").toUpperCase() === "ACTIVE") return false;
  return true;
}

export function corsFor(req: Request): HeadersInit {
  const origin = req.headers.get("Origin");
  return {
    ...corsHeaders,
    "Access-Control-Allow-Origin": allowedOrigin(origin) ? origin! : "https://echoscribe.shop",
  };
}

export function json(data: unknown, status = 200, extra: HeadersInit = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      ...extra,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export function env(name: string) {
  return Deno.env.get(name)?.trim() ?? "";
}

function keyFromJson(name: string) {
  const raw = env(name);
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed.default === "string" ? parsed.default : "";
  } catch {
    return "";
  }
}

export function publishableKey() {
  return keyFromJson("SUPABASE_PUBLISHABLE_KEYS") || env("SUPABASE_ANON_KEY");
}

export function secretApiKey() {
  return keyFromJson("SUPABASE_SECRET_KEYS") || env("SUPABASE_SERVICE_ROLE_KEY");
}

export function cashfreeConfig() {
  const appId = env("CASHFREE_APP_ID") || env("CASHFREE_CLIENT_ID");
  const secretKey = env("CASHFREE_SECRET_KEY") || env("CASHFREE_CLIENT_SECRET");
  const webhookSecret = env("CASHFREE_WEBHOOK_SECRET") || secretKey;
  const rawEnv = (env("CASHFREE_ENV") || "sandbox").toLowerCase();
  const environment: "production" | "sandbox" = rawEnv === "production" || rawEnv === "prod" ? "production" : "sandbox";
  const baseUrl = environment === "production" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg";
  return { appId, secretKey, webhookSecret, environment, baseUrl };
}

export function cashfreeHeaders(appId: string, secretKey: string): HeadersInit {
  return {
    "Content-Type": "application/json",
    "x-api-version": CASHFREE_API_VERSION,
    "x-client-id": appId,
    "x-client-secret": secretKey,
  };
}

export async function requireUser(req: Request) {
  const url = env("SUPABASE_URL");
  const apiKey = publishableKey();
  const authorization = req.headers.get("Authorization") ?? "";
  if (!url || !apiKey || !authorization.startsWith("Bearer ")) throw new Error("Authentication required");
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: apiKey, Authorization: authorization },
  });
  if (!response.ok) throw new Error("Authentication required");
  const user = await response.json();
  if (typeof user?.id !== "string") throw new Error("Authentication required");
  return { user, authorization };
}

function serviceHeaders(extra: HeadersInit = {}) {
  const key = secretApiKey();
  if (!key) throw new Error("Supabase server key is not configured");
  const headers = new Headers(extra);
  headers.set("apikey", key);
  if (!key.startsWith("sb_secret_")) headers.set("Authorization", `Bearer ${key}`);
  return headers;
}

export async function serviceRest(path: string, init: RequestInit = {}) {
  const url = env("SUPABASE_URL");
  if (!url) throw new Error("Supabase URL is not configured");
  const headers = serviceHeaders(init.headers);
  const response = await fetch(`${url}/rest/v1/${path}`, { ...init, headers });
  const text = await response.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) {
    const error = new Error(`Database request failed (${response.status})`);
    Object.assign(error, { databaseMessage: typeof body?.message === "string" ? body.message : "" });
    throw error;
  }
  return body;
}

export function serviceRpc(name: string, args: Record<string, unknown>) {
  return serviceRest(`rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
}

export async function vaultSecretMatches(kind: string, secret: string) {
  if (!secret) return false;
  try {
    const matched = await serviceRpc("verify_echo_internal_secret", {
      p_kind: kind,
      p_secret: secret,
    });
    return matched === true;
  } catch {
    return false;
  }
}

export async function hmacBase64(secret: string, message: string | Uint8Array) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = typeof message === "string" ? new TextEncoder().encode(message) : message;
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes));
  let binary = "";
  for (let i = 0; i < sig.length; i++) binary += String.fromCharCode(sig[i]);
  return btoa(binary);
}

export function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function normalizeCashfreePhone(phone?: string | null): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return "9999999999";
}

export function cashfreeDiscountPaise(paymentObj: any, fallbackOffers?: any): number {
  const offers = Array.isArray(paymentObj?.payment_offers)
    ? paymentObj.payment_offers
    : Array.isArray(fallbackOffers)
      ? fallbackOffers
      : [];
  let discountPaise = 0;
  for (const offer of offers) {
    const redemption = offer?.offer_redemption;
    const status = String(redemption?.redemption_status ?? "").toUpperCase();
    if (status && status !== "SUCCESS") continue;
    const amount = Number(redemption?.discount_amount ?? 0);
    if (Number.isFinite(amount) && amount > 0) {
      discountPaise += Math.round(amount * 100);
    }
  }
  return discountPaise;
}

export function matchesCashfreePaymentAmount(
  paymentObj: any,
  expectedPaise: number,
  expectedCurrency: string,
  orderAmountRupees?: unknown,
  fallbackOffers?: any,
): { matched: boolean; paidPaise: number; discountPaise: number } {
  const currency = String(paymentObj?.payment_currency ?? expectedCurrency).toUpperCase();
  const paidPaise = Math.round(Number(paymentObj?.payment_amount ?? orderAmountRupees ?? 0) * 100);
  if (currency !== expectedCurrency.toUpperCase() || !Number.isSafeInteger(expectedPaise) || expectedPaise <= 0) {
    return { matched: false, paidPaise, discountPaise: 0 };
  }
  if (paidPaise === expectedPaise) {
    return { matched: true, paidPaise, discountPaise: 0 };
  }
  const orderPaise = Math.round(Number(paymentObj?.order_amount ?? orderAmountRupees ?? 0) * 100);
  const discountPaise = cashfreeDiscountPaise(paymentObj, fallbackOffers);
  if (discountPaise > 0 && orderPaise === expectedPaise && paidPaise > 0 && paidPaise + discountPaise === expectedPaise) {
    return { matched: true, paidPaise, discountPaise };
  }
  return { matched: false, paidPaise, discountPaise };
}
