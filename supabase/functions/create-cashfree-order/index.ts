import {
  allowedOrigin,
  cashfreeConfig,
  cashfreeHeaders,
  corsFor,
  env,
  json,
  normalizeCashfreePhone,
  requireUser,
  serviceRest,
  serviceRpc,
} from "../_shared/cashfree.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !allowedOrigin(req.headers.get("Origin"))) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const { user } = await requireUser(req);
    const { appId, secretKey, environment, baseUrl } = cashfreeConfig();
    if (!appId || !secretKey) {
      return json({ error: "Cashfree is not configured yet. Please contact ECHO SCRIBE support." }, 503, corsFor(req));
    }

    const body = await req.json();
    const orderId = String(body?.order_id ?? "");
    const paymentType = String(body?.payment_type ?? "");
    const idempotencyKey = String(body?.idempotency_key ?? "");
    if (
      !/^[0-9a-f-]{36}$/i.test(orderId) ||
      !["advance", "full", "balance", "cod_advance"].includes(paymentType) ||
      !/^[A-Za-z0-9_-]{12,128}$/.test(idempotencyKey)
    ) {
      return json({ error: "Invalid payment request." }, 400, corsFor(req));
    }

    const result = await serviceRpc("create_cashfree_payment_attempt", {
      p_customer_id: user.id,
      p_order_id: orderId,
      p_payment_type: paymentType,
      p_idempotency_key: idempotencyKey,
    });
    const attempt = Array.isArray(result) ? result[0] : result;
    if (!attempt?.id || !Number.isSafeInteger(Number(attempt.amount_paise)) || Number(attempt.amount_paise) < 1) {
      return json({ error: "Unable to prepare payment." }, 409, corsFor(req));
    }
    if (attempt.status === "failed") {
      return json({ error: "That payment attempt failed. Start a new attempt." }, 409, corsFor(req));
    }
    if (attempt.cashfree_order_id && attempt.payment_session_id) {
      return json(
        {
          payment_id: attempt.id,
          cashfree_order_id: attempt.cashfree_order_id,
          payment_session_id: attempt.payment_session_id,
          environment,
          amount_paise: Number(attempt.amount_paise),
          currency: "INR",
        },
        200,
        corsFor(req),
      );
    }

    const profileRows = await serviceRest(
      `profiles?id=eq.${encodeURIComponent(user.id)}&select=full_name,phone&limit=1`,
    ).catch(() => []);
    const profile = Array.isArray(profileRows) ? profileRows[0] : null;
    const customerName = String(profile?.full_name || user?.user_metadata?.full_name || "ECHO Student").trim().slice(0, 100);
    const customerPhone = normalizeCashfreePhone(profile?.phone || user?.phone || "");
    const supabaseUrl = env("SUPABASE_URL");
    const amountRupees = Number((Number(attempt.amount_paise) / 100).toFixed(2));
    const merchantOrderId = String(attempt.receipt);

    const response = await fetch(`${baseUrl}/orders`, {
      method: "POST",
      headers: cashfreeHeaders(appId, secretKey),
      body: JSON.stringify({
        order_id: merchantOrderId,
        order_amount: amountRupees,
        order_currency: "INR",
        customer_details: {
          customer_id: user.id,
          customer_name: customerName || "ECHO Student",
          customer_email: typeof user.email === "string" && user.email ? user.email : "student@echoscribe.shop",
          customer_phone: customerPhone,
        },
        order_meta: {
          return_url: `https://www.echoscribe.shop/app/orders?cf_order=${encodeURIComponent(merchantOrderId)}&payment_id=${encodeURIComponent(attempt.id)}`,
          ...(supabaseUrl ? { notify_url: `${supabaseUrl}/functions/v1/cashfree-webhook` } : {}),
        },
        order_note: `ECHO SCRIBE Order ${orderId.slice(0, 8)} (${paymentType})`,
        order_tags: {
          echo_payment_id: String(attempt.id),
          echo_order_id: orderId,
        },
      }),
    });

    const provider = await response.json().catch(() => null);
    if (!response.ok || !provider?.order_id || !provider?.payment_session_id) {
      if (response.status >= 400 && response.status < 500) {
        await serviceRpc("mark_cashfree_attempt_failed", {
          p_payment_id: attempt.id,
          p_failure_code: "provider_rejected",
          p_failure_description: "Cashfree rejected order creation.",
        }).catch(() => undefined);
      }
      return json({ error: "Unable to start Cashfree checkout. Please retry or contact support." }, 502, corsFor(req));
    }

    await serviceRpc("attach_cashfree_order", {
      p_payment_id: attempt.id,
      p_cashfree_order_id: String(provider.order_id),
      p_payment_session_id: String(provider.payment_session_id),
    });

    return json(
      {
        payment_id: attempt.id,
        cashfree_order_id: String(provider.order_id),
        payment_session_id: String(provider.payment_session_id),
        environment,
        amount_paise: Number(attempt.amount_paise),
        currency: "INR",
      },
      200,
      corsFor(req),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please log in again." }, 401, corsFor(req));
    }
    if (message.includes("Database request failed")) {
      const databaseMessage =
        error && typeof error === "object" && "databaseMessage" in error && typeof error.databaseMessage === "string"
          ? error.databaseMessage
          : "";
      const publicMessages: Record<string, string> = {
        "A confirmed final quote is required before payment": "Confirm the final quote before paying.",
        "Order is not eligible for payment": "This order is not currently eligible for payment. Refresh your requests.",
        "An advance or payment attempt already exists": "An advance or payment is already in progress. Refresh payment history before retrying.",
        "A payment attempt is already in progress": "A payment is already in progress. Refresh payment history before retrying.",
        "Choose the approved COD advance option": "This order uses approved pay on delivery. Use the COD advance option.",
        "Cash on delivery has not been approved": "Pay on delivery has not been approved for this order.",
        "Remaining payment is available at final handover": "The remaining balance is payable at final handover.",
        "No captured advance payment exists": "A verified advance payment is required before paying the balance.",
        "This order has no online balance due": "There is no online balance due for this order.",
      };
      return json(
        { error: publicMessages[databaseMessage] || "Unable to prepare payment. Refresh the order and try again." },
        409,
        corsFor(req),
      );
    }
    return json({ error: "Unable to start Cashfree checkout. Please retry or contact support." }, 500, corsFor(req));
  }
});
