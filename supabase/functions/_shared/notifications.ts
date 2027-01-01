export const ALLOWED_ORIGINS = new Set([
  "https://echoscribe.shop",
  "https://www.echoscribe.shop",
  "https://echo-scribe-seven.vercel.app",
  "http://localhost:5173",
  "https://localhost",
  "capacitor://localhost",
]);

export function isAllowedOrigin(origin: string | null) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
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

export function corsFor(req: Request): HeadersInit {
  const origin = req.headers.get("Origin");
  return {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-echo-internal-secret",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Origin": isAllowedOrigin(origin) ? origin! : "https://echoscribe.shop",
    Vary: "Origin",
  };
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsFor(new Request("https://echoscribe.shop")),
      ...headers,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export function env(name: string) {
  return Deno.env.get(name)?.trim() ?? "";
}

function parseSupabaseKeyEnv(raw: string): string {
  if (!raw) return "";
  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (typeof parsed.default === "string" && parsed.default.trim()) {
          return parsed.default.trim();
        }
        for (const val of Object.values(parsed)) {
          if (typeof val === "string" && val.trim()) {
            return val.trim();
          }
        }
        return "";
      }
    } catch {
      return "";
    }
  }
  return raw;
}

export function serviceKey() {
  return parseSupabaseKeyEnv(env("SUPABASE_SECRET_KEYS")) || parseSupabaseKeyEnv(env("SUPABASE_SERVICE_ROLE_KEY"));
}

export function publishableKey() {
  return parseSupabaseKeyEnv(env("SUPABASE_PUBLISHABLE_KEYS")) || parseSupabaseKeyEnv(env("SUPABASE_ANON_KEY"));
}

export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const viewA = new Uint8Array(digestA);
  const viewB = new Uint8Array(digestB);
  let diff = 0;
  for (let i = 0; i < viewA.length; i += 1) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

export class ServiceHttpError extends Error {
  readonly status: number;
  readonly pgCode: string | null;

  constructor(status: number, pgCode: string | null = null) {
    super(`Database request failed (${status})`);
    this.name = "ServiceHttpError";
    this.status = status;
    this.pgCode = pgCode;
  }
}

export async function requireUser(req: Request) {
  const url = env("SUPABASE_URL");
  const key = publishableKey();
  const authorization = req.headers.get("Authorization") ?? "";
  if (!url || !key || !authorization.startsWith("Bearer ")) {
    throw new Error("Authentication required");
  }
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: key, Authorization: authorization },
  });
  if (!response.ok) throw new Error("Authentication required");
  const user = await response.json();
  if (typeof user?.id !== "string") throw new Error("Authentication required");
  return { user };
}

export async function serviceRest(path: string, init: RequestInit = {}) {
  const url = env("SUPABASE_URL");
  const key = serviceKey();
  if (!url || !key) throw new Error("Supabase server configuration is unavailable");
  const headers: Record<string, string> = {
    apikey: key,
    ...(init.headers as Record<string, string> | undefined),
  };
  if (!key.startsWith("sb_secret_")) {
    headers.Authorization = `Bearer ${key}`;
  }
  const response = await fetch(`${url}/rest/v1/${path}`, { ...init, headers });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!response.ok) {
    const pgCode =
      body && typeof body === "object" && typeof (body as Record<string, unknown>).code === "string"
        ? String((body as Record<string, unknown>).code)
        : null;
    throw new ServiceHttpError(response.status, pgCode);
  }
  return body;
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

export async function serviceRpc(name: string, args: Record<string, unknown>) {
  const url = env("SUPABASE_URL");
  const key = serviceKey();
  if (!url || !key) throw new Error("Supabase server configuration is unavailable");
  const headers: Record<string, string> = {
    apikey: key,
    "Content-Type": "application/json",
  };
  if (!key.startsWith("sb_secret_")) {
    headers.Authorization = `Bearer ${key}`;
  }
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify(args),
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!response.ok) {
    const pgCode =
      body && typeof body === "object" && typeof (body as Record<string, unknown>).code === "string"
        ? String((body as Record<string, unknown>).code)
        : null;
    throw new ServiceHttpError(response.status, pgCode);
  }
  return body;
}

export type FcmServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
};

export function getFcmServiceAccount(): FcmServiceAccount | null {
  const raw = env("FCM_SERVICE_ACCOUNT_JSON");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.project_id === "string"
      && typeof parsed?.client_email === "string"
      && typeof parsed?.private_key === "string"
      && parsed.project_id
      && parsed.client_email
      && parsed.private_key.includes("BEGIN PRIVATE KEY")
    ) {
      return {
        project_id: parsed.project_id,
        client_email: parsed.client_email,
        private_key: parsed.private_key,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function getBrevoConfig() {
  const apiKey = env("BREVO_API_KEY");
  const senderEmail = env("BREVO_SENDER_EMAIL");
  const senderName = env("BREVO_SENDER_NAME") || "ECHO SCRIBE";
  if (!apiKey || !senderEmail) return null;
  return { apiKey, senderEmail, senderName };
}

export function redactEmails(input: string): string {
  return String(input || "").replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]");
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

let cachedFcmToken: { token: string; expiresAt: number; projectId: string } | null = null;

export function clearFcmAccessTokenCache() {
  cachedFcmToken = null;
}

export async function getFcmAccessToken(sa: FcmServiceAccount, forceRefresh = false): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (!forceRefresh && cachedFcmToken && cachedFcmToken.projectId === sa.project_id && cachedFcmToken.expiresAt - 120 > nowSec) {
    return cachedFcmToken.token;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: nowSec,
    exp: nowSec + 3600,
  }));
  const unsigned = `${header}.${payload}`;

  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(unsigned),
  );
  const assertion = `${unsigned}.${base64UrlEncode(new Uint8Array(signature))}`;

  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || typeof data?.access_token !== "string") {
    throw new Error("Unable to mint FCM OAuth access token");
  }

  cachedFcmToken = {
    token: data.access_token,
    expiresAt: nowSec + Number(data.expires_in || 3600),
    projectId: sa.project_id,
  };
  return cachedFcmToken.token;
}

export async function sendFcmMessage(params: {
  sa: FcmServiceAccount;
  accessToken: string;
  deviceToken: string;
  title: string;
  body: string;
  channelId: string;
  actionUrl?: string | null;
  category?: string;
  notificationId?: string | null;
  orderId?: string | null;
}) {
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(params.sa.project_id)}/messages:send`;
  const sentAt = new Date().toISOString();
  const isHighPriority = params.channelId !== "echo_announcements";
  const androidNotification: Record<string, unknown> = {
    channel_id: params.channelId,
    notification_priority: isHighPriority ? "PRIORITY_HIGH" : "PRIORITY_DEFAULT",
    default_sound: true,
    default_vibrate_timings: true,
    event_time: sentAt,
  };
  if (params.notificationId) {
    androidNotification.tag = `echo-${params.notificationId}`;
  }

  const resp = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: {
        token: params.deviceToken,
        notification: {
          title: params.title,
          body: params.body,
        },
        android: {
          priority: "HIGH",
          notification: androidNotification,
        },
        data: {
          action_url: String(params.actionUrl || "/app"),
          category: String(params.category || "orders"),
          notification_id: String(params.notificationId || ""),
          order_id: String(params.orderId || ""),
          channel_id: params.channelId,
          sent_at: sentAt,
        },
      },
    }),
  });

  const payload = await resp.json().catch(() => null);
  if (resp.ok && typeof payload?.name === "string") {
    return {
      ok: true as const,
      retryable: false,
      invalidToken: false,
      authExpired: false,
      permanentFailure: false,
      messageId: payload.name as string,
    };
  }

  const details = Array.isArray(payload?.error?.details) ? payload.error.details : [];
  const detailErrorCodes = details
    .map((d: any) => String(d?.errorCode || "").toUpperCase())
    .filter(Boolean);
  const fcmStatus = String(payload?.error?.status || "").toUpperCase();
  const message = String(payload?.error?.message || `FCM error ${resp.status}`);
  const isInvalidToken =
    detailErrorCodes.includes("UNREGISTERED")
    || detailErrorCodes.includes("SENDER_ID_MISMATCH")
    || (
      (resp.status === 400 || fcmStatus === "INVALID_ARGUMENT")
      && /(not a valid fcm registration token|invalid registration token|registration token.*invalid|requested entity was not found)/i.test(message)
    );

  const authExpired = resp.status === 401;
  const isRetryable = authExpired || resp.status === 429 || resp.status >= 500;
  const permanentFailure = !isInvalidToken && !isRetryable && resp.status >= 400 && resp.status < 500;
  return {
    ok: false as const,
    retryable: isRetryable && !isInvalidToken,
    invalidToken: isInvalidToken,
    authExpired,
    permanentFailure,
    invalidReason: detailErrorCodes[0] || fcmStatus || `http_${resp.status}`,
    error: message,
  };
}

export function escapeEmailHtml(input: string): string {
  return String(input || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function sanitizeEmailLink(rawUrl: unknown, fallback = "https://echoscribe.shop/"): string {
  const input = String(rawUrl ?? "").trim();
  if (!input) return fallback;
  if (input.startsWith("/") && !input.startsWith("//")) {
    return `https://echoscribe.shop${input}`;
  }
  try {
    const parsed = new URL(input);
    if (parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:") {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function buildEchoBrandedEmailHtml(params: {
  eyebrow?: string;
  headline: string;
  message: string;
  ctaLabel?: string;
  ctaUrl?: string;
  secondaryLabel?: string;
  secondaryUrl?: string;
  includeUnsubscribe?: boolean;
}) {
  const eyebrow = escapeEmailHtml((params.eyebrow || "Campus service, reimagined").trim());
  const headline = escapeEmailHtml(params.headline.trim()).replace(/\r?\n/g, "<br />");
  const message = escapeEmailHtml(params.message.trim()).replace(/\r?\n/g, "<br />");
  const ctaLabel = escapeEmailHtml((params.ctaLabel || "Open ECHO SCRIBE ↗").trim());
  const ctaUrl = escapeEmailHtml(sanitizeEmailLink(params.ctaUrl, "https://echoscribe.shop/login"));
  const secondaryLabel = escapeEmailHtml((params.secondaryLabel || "Become a Writer →").trim());
  const secondaryUrl = params.secondaryUrl ? escapeEmailHtml(sanitizeEmailLink(params.secondaryUrl, "https://echoscribe.shop/join/writer")) : "";
  const unsubscribeLine = params.includeUnsubscribe
    ? ' · <a href="{{ unsubscribe }}" style="color:#92978F;text-decoration:underline;">Unsubscribe</a>'
    : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeEmailHtml(params.headline.trim())}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#0A0A0A;color:#F5F5F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0A0A0A" style="background-color:#0A0A0A;">
      <tr>
        <td align="center" style="padding:30px 14px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;background-color:#171817;border:1px solid #343834;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:20px 26px;border-bottom:1px solid #292D28;background-color:#111211;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td align="left" valign="middle">
                      <a href="https://echoscribe.shop/" style="text-decoration:none;display:inline-block;">
                        <img src="https://echoscribe.shop/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" width="52" height="52" style="display:inline-block;vertical-align:middle;border-radius:10px;border:2px solid #B6F20D;background-color:#B6F20D;" />
                        <span style="display:inline-block;vertical-align:middle;margin-left:12px;font-size:18px;font-weight:900;letter-spacing:0.04em;color:#F5F5F0;">ECHO <span style="color:#B6F20D;">SCRIBE</span></span>
                      </a>
                    </td>
                    <td align="right" valign="middle" style="font-size:11px;font-weight:700;letter-spacing:0.12em;color:#92978F;text-transform:uppercase;">
                      Student to Student
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:30px 26px 22px;">
                <p style="margin:0 0 10px;font-size:11px;font-weight:800;letter-spacing:0.14em;color:#B6F20D;text-transform:uppercase;">${eyebrow}</p>
                <h1 style="margin:0 0 16px;font-size:28px;line-height:1.15;font-weight:800;color:#F5F5F0;letter-spacing:-0.02em;">
                  ${headline}
                </h1>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.65;color:#D6DAD0;">
                  ${message}
                </p>
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="border-radius:12px;background-color:#B6F20D;">
                      <a href="${ctaUrl}" style="display:inline-block;padding:14px 24px;font-size:15px;font-weight:800;color:#0A0A0A;text-decoration:none;border-radius:12px;">
                        ${ctaLabel}
                      </a>
                    </td>
                    ${secondaryUrl ? `<td style="padding-left:14px;">
                      <a href="${secondaryUrl}" style="display:inline-block;padding:13px 18px;font-size:14px;font-weight:700;color:#F5F5F0;text-decoration:none;border:1px solid #343834;border-radius:12px;background-color:#222522;">
                        ${secondaryLabel}
                      </a>
                    </td>` : ""}
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 26px 24px;border-top:1px solid #292D28;background-color:#111211;">
                <p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#F5F5F0;">
                  <strong>Website:</strong> <a href="https://echoscribe.shop/" style="color:#B6F20D;text-decoration:none;">https://echoscribe.shop</a><br />
                  <strong>Instagram:</strong> <a href="https://www.instagram.com/echoscribe.shop/" style="color:#B6F20D;text-decoration:none;">@echoscribe.shop</a><br />
                  <strong>Support:</strong> <a href="mailto:support@echoscribe.shop" style="color:#C8CCC3;text-decoration:none;">support@echoscribe.shop</a>
                </p>
                <p style="margin:0;font-size:11px;line-height:1.5;color:#6D726A;">
                  Student to student. On campus.${unsubscribeLine}
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendBrevoEmail(params: {
  brevo: { apiKey: string; senderEmail: string; senderName: string };
  toEmail: string;
  toName?: string;
  subject?: string;
  textContent?: string;
  htmlContent?: string;
  templateId?: number;
  templateParams?: Record<string, string | number>;
  replyToEmail?: string;
}) {
  const bodyPayload: Record<string, unknown> = {
    sender: {
      email: params.brevo.senderEmail,
      name: params.brevo.senderName,
    },
    to: [
      {
        email: params.toEmail,
        ...(params.toName ? { name: params.toName } : {}),
      },
    ],
    ...(params.replyToEmail ? { replyTo: { email: params.replyToEmail } } : {}),
  };
  if (typeof params.templateId === "number" && params.templateId > 0) {
    bodyPayload.templateId = params.templateId;
    if (params.templateParams && Object.keys(params.templateParams).length > 0) {
      bodyPayload.params = params.templateParams;
    }
    if (params.subject) bodyPayload.subject = params.subject;
  } else {
    if (params.subject) bodyPayload.subject = params.subject;
    if (params.htmlContent) bodyPayload.htmlContent = params.htmlContent;
    if (params.textContent) bodyPayload.textContent = params.textContent;
  }

  const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": params.brevo.apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(bodyPayload),
  });

  const payload = await resp.json().catch(() => null);
  if (resp.ok) {
    return {
      ok: true as const,
      retryable: false,
      messageId: typeof payload?.messageId === "string" ? payload.messageId : "brevo_accepted",
    };
  }
  const isRetryable = resp.status === 429 || resp.status >= 500;
  return {
    ok: false as const,
    retryable: isRetryable,
    error: String(payload?.message || `Brevo HTTP ${resp.status}`),
  };
}

export function chunkArray<T>(items: T[], chunkSize = 20): T[][] {
  const size = Math.max(1, chunkSize);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export async function executeWithRetry<T extends { ok: boolean; retryable?: boolean; error?: string }>(
  operation: (attempt: number) => Promise<T>,
  maxAttempts = 3,
  baseDelayMs = 200,
): Promise<T & { attempts: number }> {
  let attempt = 0;
  let last: T | null = null;
  while (attempt < maxAttempts) {
    attempt += 1;
    try {
      const res = await operation(attempt);
      last = res;
      if (res.ok || !res.retryable) {
        return { ...res, attempts: attempt };
      }
    } catch (err) {
      last = {
        ok: false,
        retryable: true,
        error: err instanceof Error ? err.message : "Transient error",
      } as T;
    }
    if (attempt < maxAttempts) {
      await new Promise(resolve => setTimeout(resolve, baseDelayMs * (2 ** (attempt - 1))));
    }
  }
  return {
    ...(last ?? ({ ok: false, retryable: false, error: "Delivery failed" } as T)),
    attempts: attempt,
  };
}

export function shouldDeliverByPrefs(params: {
  category: string;
  channel: "in_app" | "push" | "email";
  isEssential: boolean;
  prefs?: {
    order_updates?: boolean;
    delivery_updates?: boolean;
    payment_payout_updates?: boolean;
    announcements?: boolean;
    push_enabled?: boolean;
    email_enabled?: boolean;
  } | null;
}): boolean {
  const p = {
    order_updates: true,
    delivery_updates: true,
    payment_payout_updates: true,
    announcements: true,
    push_enabled: true,
    email_enabled: true,
    ...(params.prefs || {}),
  };
  if (params.channel === "push" && !p.push_enabled) return false;
  if (params.channel === "email" && !p.email_enabled) return false;
  if (params.isEssential) return true;
  switch (params.category) {
    case "delivery":
      return Boolean(p.delivery_updates);
    case "payments":
      return Boolean(p.payment_payout_updates);
    case "announcements":
      return Boolean(p.announcements);
    case "applications":
    default:
      return Boolean(p.order_updates);
  }
}
