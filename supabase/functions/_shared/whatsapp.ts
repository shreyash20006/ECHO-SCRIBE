import { env } from "./cashfree.ts";

export interface WhatsAppConfig {
  accessToken: string;
  phoneNumberId: string;
  apiVersion: string;
  configured: boolean;
}

export function whatsappConfig(): WhatsAppConfig {
  const accessToken = env("WHATSAPP_ACCESS_TOKEN");
  const phoneNumberId = env("WHATSAPP_PHONE_NUMBER_ID");
  const apiVersion = env("WHATSAPP_API_VERSION") || "v21.0";
  return {
    accessToken,
    phoneNumberId,
    apiVersion,
    configured: Boolean(accessToken && phoneNumberId),
  };
}

export function isWhatsAppConfigured(): boolean {
  return whatsappConfig().configured;
}

/**
 * Normalizes Indian phone numbers to E.164 digits without leading "+"
 * as required by the Meta WhatsApp Cloud API (e.g. "919876543210").
 */
export function normalizeIndianWhatsAppPhone(phone?: string | null): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith("91")) return digits;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return "";
}

/**
 * Registry of approved Meta Utility Template names expected in Business Manager.
 * Keep variable counts exact when creating templates in Meta WhatsApp Manager.
 */
export const WHATSAPP_TEMPLATES = {
  echo_wallet_topup: {
    label: "Wallet Top-Up Confirmation",
    params: ["name", "added_amount", "new_balance"],
  },
  echo_mentorship_confirmed: {
    label: "Mentorship Seat Confirmed",
    params: ["name", "session_title", "date_time", "meet_link"],
  },
  echo_order_quote_ready: {
    label: "Order Quote Ready",
    params: ["name", "order_code", "amount"],
  },
  echo_runner_arriving: {
    label: "Runner Arriving Soon",
    params: ["name", "order_code", "eta"],
  },
  echo_order_delivered: {
    label: "Order Delivered",
    params: ["name", "order_code"],
  },
  echo_mini_service_update: {
    label: "Mini-Service Update",
    params: ["name", "service_title", "status"],
  },
  echo_referral_reward: {
    label: "Referral Bonus Credited",
    params: ["name", "bonus_amount", "new_balance"],
  },
} as const;

export type WhatsAppTemplateName = keyof typeof WHATSAPP_TEMPLATES;

export async function sendWhatsAppTemplate(params: {
  to: string | null | undefined;
  templateName: string;
  bodyParams: string[];
  languageCode?: string;
}): Promise<{ sent: boolean; skipped?: boolean; messageId?: string; error?: string }> {
  const cfg = whatsappConfig();
  if (!cfg.configured) {
    return { sent: false, skipped: true, error: "WhatsApp Cloud API secrets not configured" };
  }

  const recipient = normalizeIndianWhatsAppPhone(params.to);
  if (!recipient) {
    return { sent: false, skipped: true, error: "Missing or invalid phone number" };
  }

  const components = params.bodyParams.length > 0
    ? [
      {
        type: "body",
        parameters: params.bodyParams.map(val => ({
          type: "text",
          text: String(val ?? "").slice(0, 1024) || "-",
        })),
      },
    ]
    : [];

  try {
    const res = await fetch(
      `https://graph.facebook.com/${cfg.apiVersion}/${encodeURIComponent(cfg.phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.accessToken}`,
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipient,
          type: "template",
          template: {
            name: params.templateName,
            language: { code: params.languageCode || "en" },
            ...(components.length > 0 ? { components } : {}),
          },
        }),
      },
    );

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = String(data?.error?.message || `Meta API HTTP ${res.status}`);
      return { sent: false, error: msg.slice(0, 240) };
    }
    const messageId = String(data?.messages?.[0]?.id || "");
    return { sent: true, messageId };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : "Network error" };
  }
}

/**
 * Sends a free-form plain-text WhatsApp reply inside Meta's 24-hour
 * user-initiated customer service conversation window.
 */
export async function sendWhatsAppText(params: {
  to: string | null | undefined;
  body: string;
  phoneNumberId?: string;
}): Promise<{ sent: boolean; skipped?: boolean; messageId?: string; error?: string }> {
  const cfg = whatsappConfig();
  const phoneId = (params.phoneNumberId || cfg.phoneNumberId || "").trim();
  if (!cfg.accessToken || !phoneId) {
    return { sent: false, skipped: true, error: "WhatsApp Cloud API secrets not configured" };
  }

  const recipient = normalizeIndianWhatsAppPhone(params.to);
  if (!recipient) {
    return { sent: false, skipped: true, error: "Missing or invalid phone number" };
  }

  const text = String(params.body || "").trim().slice(0, 4096);
  if (!text) {
    return { sent: false, skipped: true, error: "Empty message body" };
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/${cfg.apiVersion}/${encodeURIComponent(phoneId)}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.accessToken}`,
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipient,
          type: "text",
          text: { preview_url: true, body: text },
        }),
      },
    );

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = String(data?.error?.message || `Meta API HTTP ${res.status}`);
      return { sent: false, error: msg.slice(0, 240) };
    }
    const messageId = String(data?.messages?.[0]?.id || "");
    return { sent: true, messageId };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : "Network error" };
  }
}
