import { env, secretApiKey, serviceRest } from "./cashfree.ts";

export function escapeHtml(value: string): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatInr(paise: number): string {
  return `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatIstNow(): string {
  return new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export interface EmailHighlightBox {
  label: string;
  value: string;
  tone?: "neutral" | "positive" | "lime" | "warn";
}

export interface EmailMetaRow {
  label: string;
  value: string;
  mono?: boolean;
  href?: string;
}

export interface BuildEchoEmailParams {
  badge: string;
  eyebrow: string;
  eyebrowColor?: string;
  title: string;
  greetingName: string;
  introText: string;
  highlights?: [EmailHighlightBox, EmailHighlightBox?];
  rows?: EmailMetaRow[];
  calloutHtml?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNoteHtml?: string;
  preheader?: string;
}

/**
 * Branded ECHO SCRIBE dark-mode-safe, mobile-friendly HTML email template.
 * Uses stacked metadata rows to eliminate mobile Gmail overlap and explicit
 * inline colors so Android Gmail dark mode keeps text crisp and readable.
 */
export function buildEchoEmailHtml(params: BuildEchoEmailParams): string {
  const safeBadge = escapeHtml(params.badge.toUpperCase());
  const safeEyebrow = escapeHtml(params.eyebrow);
  const eyebrowColor = params.eyebrowColor || "#86EFAC";
  const safeTitle = escapeHtml(params.title);
  const safeName = escapeHtml(params.greetingName || "Student");
  const safeIntro = escapeHtml(params.introText);
  const preheader = params.preheader ? escapeHtml(params.preheader) : `${safeTitle} — ECHO SCRIBE`;

  const boxStyle = (tone: EmailHighlightBox["tone"] = "neutral") => {
    if (tone === "lime") {
      return { bg: "#1F2B00", border: "#5D8200", label: "#D7FF81", value: "#B6F20D" };
    }
    if (tone === "positive") {
      return { bg: "#0D1A12", border: "#225435", label: "#86EFAC", value: "#86EFAC" };
    }
    if (tone === "warn") {
      return { bg: "#261E09", border: "#664C12", label: "#FDE68A", value: "#FCD34D" };
    }
    return { bg: "#0D0F0D", border: "#2B302B", label: "#92978F", value: "#F5F5F0" };
  };

  let highlightsHtml = "";
  if (params.highlights && params.highlights[0]) {
    const first = params.highlights[0];
    const second = params.highlights[1];
    const s1 = boxStyle(first.tone);
    if (second) {
      const s2 = boxStyle(second.tone);
      highlightsHtml = `
      <tr>
        <td style="padding:14px 22px 6px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate;border-spacing:0;">
            <tr>
              <td width="48%" valign="top" style="background-color:${s1.bg};border:1px solid ${s1.border};border-radius:14px;padding:14px;">
                <div style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${s1.label};">${escapeHtml(first.label)}</div>
                <div style="font-size:21px;font-weight:800;color:${s1.value};margin-top:5px;line-height:1.15;">${escapeHtml(first.value)}</div>
              </td>
              <td width="4%">&nbsp;</td>
              <td width="48%" valign="top" style="background-color:${s2.bg};border:1px solid ${s2.border};border-radius:14px;padding:14px;">
                <div style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${s2.label};">${escapeHtml(second.label)}</div>
                <div style="font-size:21px;font-weight:800;color:${s2.value};margin-top:5px;line-height:1.15;">${escapeHtml(second.value)}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>`;
    } else {
      highlightsHtml = `
      <tr>
        <td style="padding:14px 22px 6px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td style="background-color:${s1.bg};border:1px solid ${s1.border};border-radius:14px;padding:14px 16px;">
                <div style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${s1.label};">${escapeHtml(first.label)}</div>
                <div style="font-size:22px;font-weight:800;color:${s1.value};margin-top:5px;line-height:1.15;">${escapeHtml(first.value)}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>`;
    }
  }

  let rowsHtml = "";
  if (params.rows && params.rows.length > 0) {
    const inner = params.rows.map((row, idx) => {
      const border = idx === params.rows!.length - 1 ? "" : "border-bottom:1px solid #222622;";
      const font = row.mono ? "font-family:Menlo,Consolas,monospace;font-size:12px;" : "font-size:13px;";
      const safeValue = escapeHtml(row.value);
      const renderedValue = row.href
        ? `<a href="${escapeHtml(row.href)}" style="color:#B6F20D;text-decoration:underline;word-break:break-all;">${safeValue}</a>`
        : safeValue;
      return `
            <tr>
              <td style="padding:11px 16px;${border}">
                <div style="font-size:10.5px;text-transform:uppercase;letter-spacing:0.06em;color:#8A9087;">${escapeHtml(row.label)}</div>
                <div style="${font}font-weight:600;color:#F5F5F0;margin-top:2px;word-break:break-word;">${renderedValue}</div>
              </td>
            </tr>`;
    }).join("");

    rowsHtml = `
      <tr>
        <td style="padding:10px 22px 6px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#0D0F0D;border:1px solid #2B302B;border-radius:14px;">
            ${inner}
          </table>
        </td>
      </tr>`;
  }

  const calloutHtml = params.calloutHtml
    ? `<tr><td style="padding:8px 22px 4px;">${params.calloutHtml}</td></tr>`
    : "";

  const ctaHtml = params.ctaLabel && params.ctaUrl
    ? `
      <tr>
        <td style="padding:16px 22px 10px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td align="center" bgcolor="#B6F20D" style="border-radius:12px;background-color:#B6F20D;">
                <a href="${escapeHtml(params.ctaUrl)}" style="display:block;padding:13px 20px;font-size:14px;font-weight:800;color:#0A0A0A !important;text-decoration:none;border-radius:12px;">
                  <span style="color:#0A0A0A;">${escapeHtml(params.ctaLabel)}</span>
                </a>
              </td>
            </tr>
          </table>
        </td>
      </tr>`
    : "";

  const footerLinks = params.footerNoteHtml ??
    `Explore <a href="https://echoscribe.shop/library/store" style="color:#B6F20D;text-decoration:none;font-weight:600;">Notes &amp; PYQ Store</a> &middot; <a href="https://echoscribe.shop/app/services" style="color:#B6F20D;text-decoration:none;font-weight:600;">Mini-Services</a> &middot; <a href="https://echoscribe.shop/app/refer" style="color:#B6F20D;text-decoration:none;font-weight:600;">Refer &amp; Earn ₹25</a>`;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <meta name="color-scheme" content="dark only" />
    <meta name="supported-color-schemes" content="dark only" />
    <title>${safeTitle}</title>
  </head>
  <body style="margin:0;padding:18px 12px;background-color:#0A0A0A;color:#F5F5F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;margin:0 auto;background-color:#151715;border:1px solid #2D322D;border-radius:20px;overflow:hidden;">
      <tr>
        <td style="padding:20px 22px;background-color:#101210;border-bottom:1px solid #262A26;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td width="48" valign="middle" style="padding-right:12px;">
                <img src="https://echoscribe.shop/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" width="40" height="40" style="display:block;width:40px;height:40px;border-radius:10px;border:1.5px solid #B6F20D;object-fit:cover;" />
              </td>
              <td valign="middle">
                <div style="font-size:15px;font-weight:800;letter-spacing:0.04em;color:#F5F5F0;line-height:1.15;">ECHO <span style="color:#B6F20D;">SCRIBE</span></div>
                <div style="font-size:11px;color:#92978F;margin-top:2px;">Student to student · On campus</div>
              </td>
              <td align="right" valign="middle">
                <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#263500;border:1px solid #4C6B00;color:#D7FF81;font-size:10px;font-weight:700;letter-spacing:0.08em;white-space:nowrap;">${safeBadge}</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 22px 8px;">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:${eyebrowColor};margin-bottom:6px;">${safeEyebrow}</div>
          <h1 style="margin:0;font-size:25px;font-weight:800;line-height:1.2;color:#F5F5F0;">${safeTitle}</h1>
          <p style="margin:8px 0 0;font-size:13.5px;line-height:1.55;color:#B8BEB4;">Hi <strong style="color:#F5F5F0;">${safeName}</strong>, ${safeIntro}</p>
        </td>
      </tr>
      ${highlightsHtml}
      ${calloutHtml}
      ${rowsHtml}
      ${ctaHtml}
      <tr>
        <td style="padding:12px 22px 22px;border-top:1px solid #262A26;">
          <p style="margin:6px 0;font-size:12px;line-height:1.55;color:#92978F;">${footerLinks}</p>
          <p style="margin:0;font-size:11.5px;color:#72776F;">Questions? Email <a href="mailto:support@echoscribe.shop" style="color:#C8CDC4;text-decoration:underline;">support@echoscribe.shop</a> &middot; &copy; 2026 ECHO SCRIBE</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendBrevoEmail(params: {
  toEmail: string;
  toName?: string;
  subject: string;
  htmlContent: string;
  replyToEmail?: string;
  tags?: string[];
}): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  const apiKey = env("BREVO_API_KEY");
  if (!apiKey) return { sent: false, skipped: true, error: "BREVO_API_KEY not configured" };
  const toEmail = String(params.toEmail || "").trim();
  if (!toEmail || !toEmail.includes("@")) {
    return { sent: false, skipped: true, error: "Invalid recipient email" };
  }
  const senderEmail = env("BREVO_SENDER_EMAIL") || "no-reply@echoscribe.shop";
  const senderName = env("BREVO_SENDER_NAME") || "Echo Scribe";

  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-key": apiKey,
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: toEmail, name: String(params.toName || "Student").slice(0, 120) }],
        subject: params.subject,
        htmlContent: params.htmlContent,
        replyTo: { email: params.replyToEmail || "support@echoscribe.shop", name: senderName },
        ...(params.tags?.length ? { tags: params.tags } : {}),
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return { sent: false, error: `Brevo ${res.status}: ${txt.slice(0, 180)}` };
    }
    return { sent: true };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : "Network error" };
  }
}

export function getAdminAlertEmails(): string[] {
  const configured = env("ADMIN_ALERT_EMAILS") || env("ADMIN_ALERT_EMAIL") || "support@echoscribe.shop";
  return Array.from(
    new Set(
      configured
        .split(",")
        .map(s => s.trim().toLowerCase())
        .filter(s => s.includes("@")),
    ),
  );
}

export async function lookupUserContact(userId: string): Promise<{
  email: string;
  name: string;
  phone: string;
} | null> {
  const url = env("SUPABASE_URL");
  const key = secretApiKey();
  if (!url || !key || !userId) return null;
  try {
    const headers: Record<string, string> = { apikey: key };
    if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;
    const res = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, { headers });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const email = String(data?.email || "").trim();
    const meta = data?.user_metadata || {};
    const name = String(meta.full_name || meta.name || (email ? email.split("@")[0] : "Student")).trim();
    const phone = String(meta.phone || data?.phone || "").trim();
    return { email, name, phone };
  } catch {
    return null;
  }
}

export async function claimNotificationKey(
  eventKey: string,
  channel: "email" | "whatsapp",
  eventType: string,
  recipient: string,
): Promise<boolean> {
  try {
    const inserted = await serviceRest("growth_notification_logs?on_conflict=event_key", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Prefer: "resolution=ignore-duplicates,return=representation",
      },
      body: JSON.stringify({
        event_key: eventKey.slice(0, 220),
        channel,
        event_type: eventType.slice(0, 80),
        recipient: recipient.slice(0, 160),
        status: "pending",
      }),
    });
    if (Array.isArray(inserted) && inserted.length > 0) return true;

    const existing = await serviceRest(
      `growth_notification_logs?event_key=eq.${encodeURIComponent(eventKey.slice(0, 220))}&select=status,created_at`,
    ).catch(() => []);
    const row = Array.isArray(existing) ? existing[0] : null;
    const status = String(row?.status || "");
    if (status === "failed") {
      await serviceRest(`growth_notification_logs?event_key=eq.${encodeURIComponent(eventKey.slice(0, 220))}&status=eq.failed`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ status: "pending", safe_error: null, created_at: new Date().toISOString() }),
      });
      return true;
    }
    const createdAt = Date.parse(String(row?.created_at || ""));
    if (status === "pending" && Number.isFinite(createdAt) && Date.now() - createdAt > 10 * 60 * 1000) {
      const cutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const reclaimed = await serviceRest(
        `growth_notification_logs?event_key=eq.${encodeURIComponent(eventKey.slice(0, 220))}&status=eq.pending&created_at=lt.${encodeURIComponent(cutoff)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Prefer: "return=representation" },
          body: JSON.stringify({ created_at: new Date().toISOString(), safe_error: null }),
        },
      ).catch(() => []);
      return Array.isArray(reclaimed) && reclaimed.length > 0;
    }
    return false;
  } catch {
    // If the optional log table isn't migrated yet, allow send rather than blocking notifications.
    return true;
  }
}

export async function updateNotificationLog(
  eventKey: string,
  status: "sent" | "skipped" | "failed",
  safeError?: string,
) {
  await serviceRest(`growth_notification_logs?event_key=eq.${encodeURIComponent(eventKey)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({
      status,
      safe_error: safeError ? safeError.slice(0, 300) : null,
    }),
  }).catch(() => {});
}

export async function getWalletBalancePaise(userId: string): Promise<number | null> {
  try {
    const rows = await serviceRest(
      `echo_wallets?user_id=eq.${encodeURIComponent(userId)}&select=balance_paise`,
    );
    if (Array.isArray(rows) && rows[0]?.balance_paise != null) {
      return Number(rows[0].balance_paise);
    }
    return null;
  } catch {
    return null;
  }
}
