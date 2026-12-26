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

const UUID_RE = /^[0-9a-f-]{36}$/i;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatInr(paise: number): string {
  return `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

async function sendWalletTopupEmail(params: {
  toEmail: string;
  toName: string;
  addedPaise: number;
  updatedBalancePaise: number;
  cfPaymentId: string;
  cashfreeOrderId: string;
  methodName: string;
}) {
  const apiKey = env("BREVO_API_KEY");
  if (!apiKey || !params.toEmail) return;
  const senderEmail = env("BREVO_SENDER_EMAIL") || "no-reply@echoscribe.shop";
  const senderName = env("BREVO_SENDER_NAME") || "Echo Scribe";
  const addedLabel = formatInr(params.addedPaise);
  const balanceLabel = formatInr(params.updatedBalancePaise);
  const safeName = escapeHtml(params.toName || "Student");
  const safeMethod = escapeHtml((params.methodName || "Cashfree").toUpperCase());
  const safeOrderId = escapeHtml(params.cashfreeOrderId);
  const safePaymentId = escapeHtml(params.cfPaymentId);
  const istTime = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const htmlContent = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#0A0A0A;color:#F5F5F0;font-family:Inter,Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#171817;border:1px solid #343834;border-radius:18px;overflow:hidden;">
      <tr>
        <td style="padding:24px 28px;border-bottom:1px solid #292D28;background:#111211;">
          <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#B6F20D;color:#0A0A0A;font-size:11px;font-weight:800;letter-spacing:0.08em;">ECHO WALLET</span>
          <h1 style="margin:14px 0 4px;font-size:24px;line-height:1.2;color:#F5F5F0;">${addedLabel} Added Successfully!</h1>
          <p style="margin:0;font-size:13px;color:#92978F;">Cashfree verified top-up receipt · ${istTime} IST</p>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 28px;">
          <p style="margin:0 0 18px;font-size:14px;color:#D7DAD0;">Hi <strong>${safeName}</strong>,<br/>Your Echo Wallet top-up has been verified and credited instantly.</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0A0A0A;border:1px solid #343834;border-radius:14px;padding:16px;">
            <tr>
              <td style="padding:6px 0;font-size:13px;color:#92978F;">Amount Added</td>
              <td align="right" style="padding:6px 0;font-size:16px;font-weight:800;color:#86EFAC;">+${addedLabel}</td>
            </tr>
            <tr>
              <td style="padding:6px 0;font-size:13px;color:#92978F;border-top:1px solid #222522;">Updated Wallet Balance</td>
              <td align="right" style="padding:6px 0;font-size:18px;font-weight:800;color:#B6F20D;border-top:1px solid #222522;">${balanceLabel}</td>
            </tr>
            <tr>
              <td style="padding:6px 0;font-size:12px;color:#92978F;border-top:1px solid #222522;">Payment Method</td>
              <td align="right" style="padding:6px 0;font-size:12px;color:#F5F5F0;border-top:1px solid #222522;">${safeMethod}</td>
            </tr>
            <tr>
              <td style="padding:6px 0;font-size:12px;color:#92978F;">Cashfree Payment ID</td>
              <td align="right" style="padding:6px 0;font-size:12px;color:#F5F5F0;">${safePaymentId}</td>
            </tr>
            <tr>
              <td style="padding:6px 0;font-size:12px;color:#92978F;">Order Reference</td>
              <td align="right" style="padding:6px 0;font-size:12px;color:#C8CDC4;">${safeOrderId}</td>
            </tr>
          </table>
          <div style="margin:24px 0 12px;">
            <a href="https://echoscribe.shop/app/wallet" style="display:inline-block;padding:12px 22px;border-radius:10px;background:#B6F20D;color:#0A0A0A;text-decoration:none;font-size:13.5px;font-weight:800;">Open Echo Wallet &rarr;</a>
          </div>
          <p style="margin:14px 0 0;font-size:12px;color:#92978F;line-height:1.6;">
            Use your Echo Credits on the <a href="https://echoscribe.shop/library/store" style="color:#B6F20D;">Notes &amp; PYQ Store</a> or <a href="https://echoscribe.shop/app/services" style="color:#B6F20D;">Mini-Services Hub</a>.<br/>
            Need help? Reply or email <a href="mailto:support@echoscribe.shop" style="color:#B6F20D;">support@echoscribe.shop</a>.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: params.toEmail, name: params.toName || "Student" }],
      subject: `${addedLabel} Added to Your Echo Wallet — Balance ${balanceLabel}`,
      htmlContent,
      replyTo: { email: "support@echoscribe.shop", name: senderName },
    }),
  }).catch(() => {});
}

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

      // Create pending wallet transaction via authenticated JWT RPC? Use serviceRest for simplicity scoped to user.id.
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

        let updatedBalancePaise = expectedPaise;
        try {
          const wRows = await serviceRest(
            `echo_wallets?user_id=eq.${encodeURIComponent(user.id)}&select=balance_paise`,
          );
          if (Array.isArray(wRows) && wRows[0]?.balance_paise != null) {
            updatedBalancePaise = Number(wRows[0].balance_paise);
          }
        } catch {
          // Fallback to credited amount if balance read fails.
        }

        if (newlyCaptured === true && user.email) {
          const studentName = String(
            user?.user_metadata?.full_name || user?.user_metadata?.name || user.email.split("@")[0] || "Student",
          ).trim();
          await sendWalletTopupEmail({
            toEmail: user.email,
            toName: studentName,
            addedPaise: expectedPaise,
            updatedBalancePaise,
            cfPaymentId: String(successPayment.cf_payment_id),
            cashfreeOrderId,
            methodName,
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
        await serviceRest(`echo_wallet_transactions?id=eq.${encodeURIComponent(txn.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "failed" }),
        }).catch(() => {});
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
