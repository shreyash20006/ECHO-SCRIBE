import {
  allowedOrigin,
  corsFor,
  env,
  json,
  publishableKey,
  secretApiKey,
  serviceRest,
} from "../_shared/cashfree.ts";

const USERNAME_RE = /^[a-z0-9][a-z0-9._]{2,23}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_ONLY_RE = /^\+?\d[\d\s-]{7,}$/;

const GENERIC_ERROR = "Invalid username/email or password.";

function normalizeIdentifier(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, "");
}

async function resolveEmailByUsername(username: string): Promise<string | null> {
  const url = env("SUPABASE_URL");
  const serviceKey = secretApiKey();
  if (!url || !serviceKey) return null;

  const rows = await serviceRest(
    `profiles?username=eq.${encodeURIComponent(username)}&select=id&limit=1`,
  ).catch(() => []);
  const profile = Array.isArray(rows) ? rows[0] : null;
  if (!profile?.id) return null;

  const headers = new Headers();
  headers.set("apikey", serviceKey);
  if (!serviceKey.startsWith("sb_secret_")) headers.set("Authorization", `Bearer ${serviceKey}`);

  const adminRes = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(String(profile.id))}`, {
    method: "GET",
    headers,
  }).catch(() => null);
  if (!adminRes?.ok) return null;
  const adminUser = await adminRes.json().catch(() => null);
  const email = typeof adminUser?.email === "string" ? adminUser.email.trim().toLowerCase() : "";
  return EMAIL_RE.test(email) ? email : null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !allowedOrigin(req.headers.get("Origin"))) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const body = await req.json().catch(() => null);
    const rawIdentifier = String(body?.identifier ?? body?.username ?? "").trim();
    const password = String(body?.password ?? "");

    if (!rawIdentifier || password.length < 6 || password.length > 256) {
      return json({ error: GENERIC_ERROR }, 401, corsFor(req));
    }

    // Explicitly reject phone-number sign-in (ECHO SCRIBE does NOT offer phone/SMS login)
    if (PHONE_ONLY_RE.test(rawIdentifier)) {
      return json({ error: "Phone number login is not supported. Sign in with your email, username, or Google." }, 400, corsFor(req));
    }

    const cleaned = normalizeIdentifier(rawIdentifier);
    let email: string | null = null;

    if (EMAIL_RE.test(cleaned)) {
      email = cleaned;
    } else if (USERNAME_RE.test(cleaned)) {
      email = await resolveEmailByUsername(cleaned);
    } else {
      return json({ error: GENERIC_ERROR }, 401, corsFor(req));
    }

    if (!email) {
      // Return generic 401 so callers cannot enumerate valid usernames
      return json({ error: GENERIC_ERROR }, 401, corsFor(req));
    }

    const url = env("SUPABASE_URL");
    const anonKey = publishableKey();
    if (!url || !anonKey) {
      return json({ error: "Authentication service unavailable." }, 503, corsFor(req));
    }

    const tokenRes = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: anonKey,
      },
      body: JSON.stringify({ email, password }),
    });

    const tokenData = await tokenRes.json().catch(() => null);
    if (!tokenRes.ok || !tokenData?.access_token || !tokenData?.refresh_token) {
      const errMsg = String(tokenData?.error_description || tokenData?.msg || "");
      if (/email not confirmed/i.test(errMsg)) {
        return json(
          { error: "Your email address is not verified yet. Sign in with an Email OTP code first." },
          403,
          corsFor(req),
        );
      }
      return json({ error: GENERIC_ERROR }, 401, corsFor(req));
    }

    // Return ONLY the session tokens & user — never echo resolved email on failures
    return json(
      {
        session: {
          access_token: String(tokenData.access_token),
          refresh_token: String(tokenData.refresh_token),
          expires_in: Number(tokenData.expires_in ?? 3600),
          expires_at: tokenData.expires_at ?? null,
          token_type: String(tokenData.token_type ?? "bearer"),
        },
        user: tokenData.user ?? null,
      },
      200,
      corsFor(req),
    );
  } catch {
    return json({ error: "Unable to sign in right now. Please try again." }, 500, corsFor(req));
  }
});
