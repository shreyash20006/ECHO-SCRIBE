import {
  constantTimeEqual,
  isAllowedOrigin,
  corsFor,
  env,
  json,
  requireUser,
  serviceKey,
  serviceRpc,
  vaultSecretMatches,
} from "../_shared/notifications.ts";
import {
  ORDER_EMAIL_EVENTS,
  type OrderEmailEvent,
  sendOrderLifecycleEmails,
} from "../_shared/transactionalEmail.ts";

const UUID_RE = /^[0-9a-f-]{36}$/i;

async function isAuthorizedInternalCall(req: Request): Promise<boolean> {
  const internalSecret = env("ORDER_EMAIL_DISPATCH_SECRET") || env("PUSH_DISPATCH_SECRET");
  const headerSecret = req.headers.get("x-echo-internal-secret") ?? "";
  if (internalSecret && headerSecret && await constantTimeEqual(headerSecret, internalSecret)) {
    return true;
  }
  if (headerSecret && await vaultSecretMatches("order_email", headerSecret)) {
    return true;
  }
  const srvKey = serviceKey();
  const auth = req.headers.get("Authorization") ?? "";
  const apiKey = req.headers.get("apikey") ?? "";
  if (srvKey && auth.startsWith("Bearer ") && await constantTimeEqual(auth.slice(7).trim(), srvKey)) {
    return true;
  }
  if (srvKey && apiKey && await constantTimeEqual(apiKey.trim(), srvKey)) {
    return true;
  }
  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));

  const origin = req.headers.get("Origin");
  if (origin && !isAllowedOrigin(origin)) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const internalCall = await isAuthorizedInternalCall(req);
    let actorUserId = "system";
    let actorIsAdmin = internalCall;

    if (!internalCall) {
      const { user } = await requireUser(req);
      actorUserId = user.id;
      const isAdmin = await serviceRpc("finance_actor_is_admin", { p_actor_id: user.id }).catch(() => false);
      actorIsAdmin = isAdmin === true;
    }

    const body = await req.json().catch(() => null);
    const orderId = String(body?.order_id ?? body?.record?.order_id ?? body?.record?.id ?? "").trim();
    const event = String(body?.event ?? "").trim() as OrderEmailEvent;

    if (!UUID_RE.test(orderId)) {
      return json({ error: "Invalid order reference." }, 400, corsFor(req));
    }
    if (!ORDER_EMAIL_EVENTS.has(event)) {
      return json({ error: "Unsupported lifecycle email event." }, 400, corsFor(req));
    }

    const outcome = await sendOrderLifecycleEmails({
      orderId,
      event,
      actorUserId,
      actorIsAdmin,
    });

    if (outcome.reason === "forbidden_not_participant") {
      return json({ error: "You are not authorized for this order." }, 403, corsFor(req));
    }
    if (outcome.reason === "order_not_found") {
      return json({ error: "Order not found." }, 404, corsFor(req));
    }

    return json({ ok: true, ...outcome }, 200, corsFor(req));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Request failed";
    if (message === "Authentication required") {
      return json({ error: "Authentication required." }, 401, corsFor(req));
    }
    return json({ error: "Unable to process lifecycle email notification." }, 500, corsFor(req));
  }
});
