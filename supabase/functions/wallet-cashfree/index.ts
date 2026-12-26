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
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <meta name="color-scheme" content="dark only" />
    <meta name="supported-color-schemes" content="dark only" />
    <title>ECHO Wallet Receipt</title>
  </head>
  <body style="margin:0;padding:18px 12px;background-color:#0A0A0A;color:#F5F5F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;margin:0 auto;background-color:#151715;border:1px solid #2D322D;border-radius:20px;overflow:hidden;">
      <!-- Brand Header -->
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
                <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#263500;border:1px solid #4C6B00;color:#D7FF81;font-size:10px;font-weight:700;letter-spacing:0.08em;white-space:nowrap;">WALLET</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- Hero Status -->
      <tr>
        <td style="padding:24px 22px 8px;">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:#86EFAC;margin-bottom:6px;">&#10003; PAYMENT VERIFIED</div>
          <h1 style="margin:0;font-size:26px;font-weight:800;line-height:1.2;color:#F5F5F0;">${addedLabel} Added!</h1>
          <p style="margin:8px 0 0;font-size:13.5px;line-height:1.55;color:#B8BEB4;">Hi <strong style="color:#F5F5F0;">${safeName}</strong>, your Cashfree top-up is confirmed and credited instantly to your Echo Wallet.</p>
        </td>
      </tr>

      <!-- Side-by-side Balance Highlights -->
      <tr>
        <td style="padding:14px 22px 6px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate;border-spacing:0;">
            <tr>
              <td width="48%" valign="top" style="background-color:#0D0F0D;border:1px solid #2B302B;border-radius:14px;padding:14px 14px;">
                <div style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#92978F;">Amount Added</div>
                <div style="font-size:22px;font-weight:800;color:#86EFAC;margin-top:5px;line-height:1.1;">+${addedLabel}</div>
              </td>
              <td width="4%">&nbsp;</td>
              <td width="48%" valign="top" style="background-color:#1F2B00;border:1px solid #5D8200;border-radius:14px;padding:14px 14px;">
                <div style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#D7FF81;">New Balance</div>
                <div style="font-size:22px;font-weight:800;color:#B6F20D;margin-top:5px;line-height:1.1;">${balanceLabel}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- Clean Stacked Metadata (Zero Mobile Wrapping Collisions) -->
      <tr>
        <td style="padding:10px 22px 6px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#0D0F0D;border:1px solid #2B302B;border-radius:14px;">
            <tr>
              <td style="padding:11px 16px;border-bottom:1px solid #222622;">
                <div style="font-size:10.5px;text-transform:uppercase;letter-spacing:0.06em;color:#8A9087;">Date &amp; Time</div>
                <div style="font-size:13px;font-weight:600;color:#F5F5F0;margin-top:2px;">${istTime} IST</div>
              </td>
            </tr>
            <tr>
              <td style="padding:11px 16px;border-bottom:1px solid #222622;">
                <div style="font-size:10.5px;text-transform:uppercase;letter-spacing:0.06em;color:#8A9087;">Payment Method</div>
                <div style="font-size:13px;font-weight:600;color:#F5F5F0;margin-top:2px;">${safeMethod}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:11px 16px;border-bottom:1px solid #222622;">
                <div style="font-size:10.5px;text-transform:uppercase;letter-spacing:0.06em;color:#8A9087;">Cashfree Payment ID</div>
                <div style="font-size:13px;font-weight:600;color:#F5F5F0;margin-top:2px;font-family:Menlo,Consolas,monospace;word-break:break-all;">${safePaymentId}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:11px 16px;">
                <div style="font-size:10.5px;text-transform:uppercase;letter-spacing:0.06em;color:#8A9087;">Order Reference</div>
                <div style="font-size:12px;font-weight:600;color:#C8CDC4;margin-top:2px;font-family:Menlo,Consolas,monospace;word-break:break-all;">${safeOrderId}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- Full-Width High-Contrast CTA -->
      <tr>
        <td style="padding:16px 22px 10px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td align="center" bgcolor="#B6F20D" style="border-radius:12px;background-color:#B6F20D;">
                <a href="https://echoscribe.shop/app/wallet" style="display:block;padding:13px 20px;font-size:14px;font-weight:800;color:#0A0A0A !important;text-decoration:none;border-radius:12px;">
                  <span style="color:#0A0A0A;">Open Echo Wallet &rarr;</span>
                </a>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- Footer -->
      <tr>
        <td style="padding:10px 22px 22px;border-top:1px solid #262A26;margin-top:8px;">
          <p style="margin:8px 0 6px;font-size:12px;line-height:1.55;color:#92978F;">
            Spend Echo Credits on <a href="https://echoscribe.shop/library/store" style="color:#B6F20D;text-decoration:none;font-weight:600;">Notes &amp; PYQ Store</a> &middot; <a href="https://echoscribe.shop/app/services" style="color:#B6F20D;text-decoration:none;font-weight:600;">Mini-Services</a> &middot; <a href="https://echoscribe.shop/app/refer" style="color:#B6F20D;text-decoration:none;font-weight:600;">Refer &amp; Earn ₹25</a>
          </p>
          <p style="margin:0;font-size:11.5px;color:#72776F;">
            Questions? Email <a href="mailto:support@echoscribe.shop" style="color:#C8CDC4;text-decoration:underline;">support@echoscribe.shop</a> &middot; &copy; 2026 ECHO SCRIBE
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
