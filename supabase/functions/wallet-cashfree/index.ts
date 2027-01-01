import {
  allowedOrigin,
  cashfreeConfig,
  cashfreeHeaders,
  corsFor,
  env,
  json,
  matchesCashfreePaymentAmount,
  normalizeCashfreePhone,
  requireUser,
  serviceRest,
  serviceRpc,
} from "../_shared/cashfree.ts";
import { sendWalletTopupNotifications } from "../_shared/captureAlerts.ts";
import { formatInr, getWalletBalancePaise } from "../_shared/echoMailer.ts";

const UUID_RE = /^[0-9a-f-]{36}$/i;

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

    const body = await req.json().catch(() => null);
    const action = String(body?.action ?? "create_topup").trim();

    if (action === "create_topup") {
      const amountRupees = Math.round(Number(body?.amount_rupees ?? 0));
      if (!Number.isFinite(amountRupees) || amountRupees < 10 || amountRupees > 5000) {
        return json({ error: "Wallet top-up amount must be between ₹10 and ₹5,000." }, 400, corsFor(req));
      }
      const amountPaise = amountRupees * 100;

      const insertRows = await serviceRest("echo_wallet_transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify({
          user_id: user.id,
          direction: "credit",
          txn_type: "topup",
          amount_paise: amountPaise,
          status: "pending",
          description: `Cashfree Echo Wallet Top-Up (₹${amountRupees})`,
        }),
      });
      const txn = Array.isArray(insertRows) ? insertRows[0] : null;
      if (!txn?.id) {
        return json({ error: "Could not initialize wallet top-up." }, 500, corsFor(req));
      }

      const supabaseUrl = env("SUPABASE_URL");
      const merchantOrderId = `WALLET_${String(txn.id).replace(/-/g, "").slice(0, 12).toUpperCase()}_${Date.now().toString(36).toUpperCase()}`;
      const customerName = String(user?.user_metadata?.full_name || user?.user_metadata?.name || "ECHO Student").trim().slice(0, 100);
      const customerEmail = String(user.email || "student@echoscribe.shop").trim();
      const customerPhone = normalizeCashfreePhone(user?.user_metadata?.phone || user?.phone || "");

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
            customer_email: customerEmail,
            customer_phone: customerPhone,
          },
          order_meta: {
            return_url: `https://echoscribe.shop/app/wallet?cf_txn=${encodeURIComponent(txn.id)}&cf_order=${encodeURIComponent(merchantOrderId)}`,
            ...(supabaseUrl ? { notify_url: `${supabaseUrl}/functions/v1/cashfree-webhook` } : {}),
          },
          order_note: `ECHO SCRIBE Wallet Top-Up (${String(txn.id).slice(0, 8)})`,
          order_tags: {
            echo_wallet_txn_id: String(txn.id),
            echo_user_id: String(user.id),
          },
        }),
      });

      const provider = await response.json().catch(() => null);
      if (!response.ok || !provider?.order_id || !provider?.payment_session_id) {
        return json({ error: "Unable to start Cashfree wallet checkout. Please retry in a moment." }, 502, corsFor(req));
      }

      await serviceRpc("attach_wallet_cashfree_order", {
        p_txn_id: txn.id,
        p_cashfree_order_id: String(provider.order_id),
        p_payment_session_id: String(provider.payment_session_id),
      });

      return json(
        {
          txn_id: txn.id,
          cashfree_order_id: String(provider.order_id),
          payment_session_id: String(provider.payment_session_id),
          environment,
          amount_paise: amountPaise,
          currency: "INR",
        },
        200,
        corsFor(req),
      );
    }

    if (action === "verify_topup") {
      const txnId = String(body?.txn_id ?? "").trim();
      if (!UUID_RE.test(txnId)) {
        return json({ error: "Invalid wallet transaction reference." }, 400, corsFor(req));
      }

      const rows = await serviceRest(
        `echo_wallet_transactions?id=eq.${encodeURIComponent(txnId)}&user_id=eq.${encodeURIComponent(user.id)}&select=id,amount_paise,status,cashfree_order_id,cf_payment_id,payment_method`,
      );
      const txn = Array.isArray(rows) ? rows[0] : null;
      if (!txn?.id) {
        return json({ error: "Wallet transaction not found." }, 404, corsFor(req));
      }

      if (txn.status === "success") {
        return json(
          { status: "captured", message: "Wallet top-up already verified and credited!", cf_payment_id: txn.cf_payment_id ?? null },
          200,
          corsFor(req),
        );
      }

      const cashfreeOrderId = String(body?.cashfree_order_id || txn.cashfree_order_id || "").trim();
      if (!cashfreeOrderId || cashfreeOrderId !== String(txn.cashfree_order_id || "")) {
        return json({ error: "Cashfree order reference mismatch." }, 400, corsFor(req));
      }

      const response = await fetch(`${baseUrl}/orders/${encodeURIComponent(cashfreeOrderId)}/payments`, {
        method: "GET",
        headers: cashfreeHeaders(appId, secretKey),
      });
      const providerPayments = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(providerPayments)) {
        return json(
          { status: "verification_pending", message: "Payment is still syncing with Cashfree. Retry Verify shortly." },
          202,
          corsFor(req),
        );
      }

      const expectedPaise = Number(txn.amount_paise || 0);
      const successPayment = providerPayments.find(
        (p: any) =>
          p?.payment_status === "SUCCESS" &&
          matchesCashfreePaymentAmount(p, expectedPaise, "INR").matched,
      );

      if (successPayment?.cf_payment_id) {
        const methodName = String(
          successPayment.payment_group || Object.keys(successPayment.payment_method || {})[0] || "cashfree",
        ).slice(0, 64);

        const newlyCaptured = await serviceRpc("record_wallet_cashfree_capture", {
          p_txn_id: txn.id,
          p_cashfree_order_id: cashfreeOrderId,
          p_cf_payment_id: String(successPayment.cf_payment_id),
          p_amount_paise: expectedPaise,
          p_method: methodName,
        });

        const updatedBalancePaise = (await getWalletBalancePaise(user.id)) ?? expectedPaise;

        if (newlyCaptured === true) {
          const studentName = String(
            user?.user_metadata?.full_name || user?.user_metadata?.name || user.email?.split("@")[0] || "Student",
          ).trim();
          const studentPhone = String(user?.user_metadata?.phone || user?.phone || "").trim();
          await sendWalletTopupNotifications({
            userId: user.id,
            toEmail: user.email || undefined,
            toName: studentName,
            toPhone: studentPhone || undefined,
            addedPaise: expectedPaise,
            updatedBalancePaise,
            cfPaymentId: String(successPayment.cf_payment_id),
            cashfreeOrderId,
            methodName,
            source: "verify",
          }).catch(() => {});
        }

        return json(
          {
            status: "captured",
            message: `${formatInr(expectedPaise)} credited to your Echo Wallet! Receipt emailed to ${user.email || "your inbox"}.`,
            cf_payment_id: String(successPayment.cf_payment_id),
            payment_method: methodName,
            updated_balance_paise: updatedBalancePaise,
          },
          200,
          corsFor(req),
        );
      }

      const failedPayment = providerPayments.find((p: any) =>
        ["FAILED", "CANCELLED", "USER_DROPPED", "VOID"].includes(String(p?.payment_status ?? "").toUpperCase()),
      );
      if (failedPayment && !providerPayments.some((p: any) => p?.payment_status === "PENDING")) {
        // Atomic guard: ONLY mark failed if row is STILL 'pending' (never overwrite a webhook 'success' capture!)
        const updatedRows = await serviceRest(
          `echo_wallet_transactions?id=eq.${encodeURIComponent(txn.id)}&status=eq.pending`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Prefer: "return=representation" },
            body: JSON.stringify({ status: "failed" }),
          },
        ).catch(() => []);
        if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
          const freshRows = await serviceRest(
            `echo_wallet_transactions?id=eq.${encodeURIComponent(txn.id)}&select=status,cf_payment_id`,
          ).catch(() => []);
          const fresh = Array.isArray(freshRows) ? freshRows[0] : null;
          if (fresh?.status === "success") {
            return json(
              { status: "captured", message: "Wallet top-up already verified and credited!", cf_payment_id: fresh.cf_payment_id ?? null },
              200,
              corsFor(req),
            );
          }
        }
        return json(
          { status: "failed", message: "Payment failed or was cancelled. No amount was added." },
          200,
          corsFor(req),
        );
      }

      return json(
        { status: "verification_pending", message: "Awaiting Cashfree confirmation. Click Verify shortly." },
        202,
        corsFor(req),
      );
    }

    return json({ error: "Unsupported action." }, 400, corsFor(req));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please sign in again." }, 401, corsFor(req));
    }
    return json({ error: "Unable to process Cashfree wallet top-up." }, 500, corsFor(req));
  }
});
