import {
  allowedOrigin,
  corsFor,
  json,
  requireUser,
  serviceRpc,
} from "../_shared/cashfree.ts";
import {
  isWhatsAppConfigured,
  normalizeIndianWhatsAppPhone,
  sendWhatsAppTemplate,
  WHATSAPP_TEMPLATES,
  type WhatsAppTemplateName,
} from "../_shared/whatsapp.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !allowedOrigin(req.headers.get("Origin"))) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const { user } = await requireUser(req);
    const isAdmin = await serviceRpc("finance_actor_is_admin", { p_actor_id: user.id }).catch(() => false);
    if (isAdmin !== true) {
      return json({ error: "Admin access required." }, 403, corsFor(req));
    }

    const body = await req.json().catch(() => null);
    const action = String(body?.action ?? "status").trim();

    if (action === "status") {
      return json(
        {
          configured: isWhatsAppConfigured(),
          templates: WHATSAPP_TEMPLATES,
          required_secrets: ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"],
        },
        200,
        corsFor(req),
      );
    }

    if (action === "send_template") {
      const to = normalizeIndianWhatsAppPhone(String(body?.to ?? ""));
      const templateName = String(body?.template_name ?? "").trim() as WhatsAppTemplateName;
      const bodyParams = Array.isArray(body?.params)
        ? body.params.map((v: unknown) => String(v ?? ""))
        : [];
      const languageCode = String(body?.language_code ?? "en").trim() || "en";

      if (!to) {
        return json({ error: "Valid Indian phone number is required." }, 400, corsFor(req));
      }
      if (!templateName || !(templateName in WHATSAPP_TEMPLATES)) {
        return json(
          { error: `Unknown template. Allowed: ${Object.keys(WHATSAPP_TEMPLATES).join(", ")}` },
          400,
          corsFor(req),
        );
      }

      const result = await sendWhatsAppTemplate({
        to,
        templateName,
        bodyParams,
        languageCode,
      });

      if (!result.sent) {
        return json(
          {
            ok: false,
            skipped: Boolean(result.skipped),
            error: result.error || "WhatsApp send failed.",
          },
          result.skipped ? 503 : 502,
          corsFor(req),
        );
      }

      return json({ ok: true, message_id: result.messageId, to }, 200, corsFor(req));
    }

    return json({ error: "Unsupported action." }, 400, corsFor(req));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please sign in again." }, 401, corsFor(req));
    }
    return json({ error: "Unable to process WhatsApp notification." }, 500, corsFor(req));
  }
});
