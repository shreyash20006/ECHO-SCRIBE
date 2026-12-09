export const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Origin": "https://echoscribe.shop",
  "Vary": "Origin",
};

export function json(data: unknown, status = 200, extra: HeadersInit = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, ...extra, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export function corsFor(req: Request): HeadersInit {
  const origin = req.headers.get("Origin");
  return { ...corsHeaders, "Access-Control-Allow-Origin": allowedOrigin(origin) ? origin! : "https://echoscribe.shop" };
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

export function razorpayConfig() {
  return { keyId: env("RAZORPAY_KEY_ID"), keySecret: env("RAZORPAY_KEY_SECRET"), webhookSecret: env("RAZORPAY_WEBHOOK_SECRET") };
}

export async function requireUser(req: Request) {
  const url = env("SUPABASE_URL");
  const apiKey = publishableKey();
  const authorization = req.headers.get("Authorization") ?? "";
  if (!url || !apiKey || !authorization.startsWith("Bearer ")) throw new Error("Authentication required");
  const response = await fetch(`${url}/auth/v1/user`, { headers: { apikey: apiKey, Authorization: authorization } });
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
  // New sb_secret keys are not JWTs and must never be sent as Bearer tokens.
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
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  if (!response.ok) throw new Error(`Database request failed (${response.status})`);
  return body;
}

export function serviceRpc(name: string, args: Record<string, unknown>) {
  return serviceRest(`rpc/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(args) });
}

export function razorpayAuthorization(keyId: string, keySecret: string) {
  return `Basic ${btoa(`${keyId}:${keySecret}`)}`;
}

export async function hmacHex(secret: string, message: string | Uint8Array) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = typeof message === "string" ? new TextEncoder().encode(message) : message;
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes));
  return Array.from(signature, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

export function allowedOrigin(origin: string | null) {
  return (
    origin === "https://echoscribe.shop" ||
    origin === "https://www.echoscribe.shop" ||
    origin === "http://localhost:5173" ||
    origin === "https://localhost" ||
    origin === "capacitor://localhost"
  );
}
