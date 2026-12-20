import {
  ALLOWED_ORIGINS,
  corsFor,
  json,
  requireUser,
  serviceRpc,
} from "../_shared/notifications.ts";
import {
  ORDER_EMAIL_EVENTS,
  type OrderEmailEvent,
  sendOrderLifecycleEmails,
} from "../_shared/transactionalEmail.ts";

const UUID_RE = /^[0-9a-f-]{36}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));

  const origin = req.headers.get("Origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const { user } = await requireUser(req);
    const body = await req.json().catch(() => null);
    const orderId = String(body?.order_id ?? "").trim();
    const event = String(body?.event ?? "").trim() as OrderEmailEvent;

    if (!UUID_RE.test(orderId)) {
      return json({ error: "Invalid order reference." }, 400, corsFor(req));
    }
    if (!ORDER_EMAIL_EVENTS.has(event)) {
      return json({ error: "Unsupported lifecycle email event." }, 400, corsFor(req));
    }

    const isAdmin = await serviceRpc("finance_actor_is_admin", { p_actor_id: user.id }).catch(() => false);
    const outcome = await sendOrderLifecycleEmails({
      orderId,
      event,
      actorUserId: user.id,
      actorIsAdmin: isAdmin === true,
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
