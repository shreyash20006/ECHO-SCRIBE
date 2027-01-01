import {
  allowedOrigin,
  cashfreeConfig,
  cashfreeHeaders,
  corsFor,
  json,
  requireUser,
  serviceRest,
  serviceRpc,
} from "../_shared/cashfree.ts";
import {
  buildEchoEmailHtml,
  claimNotificationKey,
  formatInr,
  formatIstNow,
  getWalletBalancePaise,
  lookupUserContact,
  sendBrevoEmail,
  updateNotificationLog,
} from "../_shared/echoMailer.ts";

const UUID_RE = /^[0-9a-f-]{36}$/i;

async function writeAuditLog(params: {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
}) {
  await serviceRest("financial_audit_logs", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({
      actor_id: params.actorId,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId,
      ...(params.metadata ? { metadata: params.metadata } : {}),
    }),
  }).catch(() => {});
}

async function sendRefundEmail(params: {
  eventKey: string;
  toEmail: string;
  toName: string;
  amountPaise: number;
  updatedWalletPaise: number | null;
  destinationLabel: string;
  targetLabel: string;
  refundRef: string;
  reason: string;
}) {
  if (!params.toEmail) return;
  if (!(await claimNotificationKey(params.eventKey, "email", "admin_refund", params.toEmail))) return;

  const amountLabel = formatInr(params.amountPaise);
  const highlights: [{ label: string; value: string; tone: "positive" }, { label: string; value: string; tone: "lime" }?] =
    params.updatedWalletPaise !== null
      ? [
        { label: "Refund Amount", value: `+${amountLabel}`, tone: "positive" },
        { label: "Wallet Balance", value: formatInr(params.updatedWalletPaise), tone: "lime" },
      ]
      : [{ label: "Refund Amount", value: amountLabel, tone: "positive" }];

  const htmlContent = buildEchoEmailHtml({
    badge: "REFUND",
    eyebrow: "✓ REFUND INITIATED",
    eyebrowColor: "#86EFAC",
    title: `${amountLabel} Refunded`,
    greetingName: params.toName,
    introText: `your refund for ${params.targetLabel} has been processed (${params.destinationLabel}).`,
    highlights,
    rows: [
      { label: "Destination", value: params.destinationLabel },
      { label: "Reason", value: params.reason },
      { label: "Refund Reference", value: params.refundRef, mono: true },
      { label: "Date & Time", value: `${formatIstNow()} IST` },
    ],
    ctaLabel: params.updatedWalletPaise !== null ? "Open Echo Wallet →" : "Open My Dashboard →",
    ctaUrl: params.updatedWalletPaise !== null ? "https://echoscribe.shop/app/wallet" : "https://echoscribe.shop/login",
  });

  const res = await sendBrevoEmail({
    toEmail: params.toEmail,
    toName: params.toName,
    subject: `Refund Processed: ${amountLabel} — ${params.targetLabel} | ECHO SCRIBE`,
    htmlContent,
    tags: ["refund", "admin"],
  });
  await updateNotificationLog(
    params.eventKey,
    res.sent ? "sent" : res.skipped ? "skipped" : "failed",
    res.error,
  );
}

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
      return json({ error: "Admin access required to issue refunds." }, 403, corsFor(req));
    }

    const body = await req.json().catch(() => null);
    const targetType = String(body?.target_type ?? "").trim();
    const targetId = String(body?.target_id ?? "").trim();
    const refundMode = String(body?.refund_mode ?? "cashfree_source").trim();
    const reason = String(body?.reason ?? "").trim().slice(0, 500);
    const requestedPaise = Math.round(Number(body?.amount_paise ?? 0));

    if (!["order_payment", "mentorship_booking"].includes(targetType)) {
      return json({ error: "Unsupported refund target type." }, 400, corsFor(req));
    }
    if (!UUID_RE.test(targetId)) {
      return json({ error: "Invalid target ID." }, 400, corsFor(req));
    }
    if (!["cashfree_source", "echo_wallet"].includes(refundMode)) {
      return json({ error: "Unsupported refund destination." }, 400, corsFor(req));
    }
    if (reason.length < 5) {
      return json({ error: "Please enter a clear refund reason (minimum 5 characters)." }, 400, corsFor(req));
    }
    if (!Number.isSafeInteger(requestedPaise) || requestedPaise < 100) {
      return json({ error: "Refund amount must be at least ₹1." }, 400, corsFor(req));
    }

    const { appId, secretKey, baseUrl } = cashfreeConfig();

    // =========================================================================
    // CASE 1: ORDER PAYMENT REFUND
    // =========================================================================
    if (targetType === "order_payment") {
      const pRows = await serviceRest(
        `payments?id=eq.${encodeURIComponent(targetId)}&select=id,order_id,customer_id,amount_paise,status,cashfree_order_id,cf_payment_id,payment_gateway`,
      );
      const payment = Array.isArray(pRows) ? pRows[0] : null;
      if (!payment?.id) {
        return json({ error: "Payment record not found." }, 404, corsFor(req));
      }
      if (!["captured", "partially_refunded"].includes(String(payment.status))) {
        return json({ error: `Cannot refund a payment with status "${payment.status}".` }, 409, corsFor(req));
      }

      const existingRefunds = await serviceRest(
        `refunds?payment_id=eq.${encodeURIComponent(payment.id)}&status=neq.failed&status=neq.rejected&select=amount_paise`,
      ).catch(() => []);
      const alreadyRefunded = Array.isArray(existingRefunds)
        ? existingRefunds.reduce((sum: number, r: any) => sum + Number(r.amount_paise || 0), 0)
        : 0;
      const maxRefundable = Number(payment.amount_paise) - alreadyRefunded;
      if (maxRefundable <= 0) {
        return json({ error: "This payment has already been fully refunded." }, 409, corsFor(req));
      }
      if (requestedPaise > maxRefundable) {
        return json(
          { error: `Maximum refundable amount remaining is ${formatInr(maxRefundable)}.` },
          400,
          corsFor(req),
        );
      }

      // Atomic reservation BEFORE calling Cashfree or crediting Echo Wallet (prevents double-refund on retry/double-click)
      const clientIdem = String(body?.idempotency_key ?? "").trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48);
      const refundRef = clientIdem
        ? `REF_${String(payment.id).replace(/-/g, "").slice(0, 8).toUpperCase()}_${clientIdem.slice(0, 16)}`
        : `REF_${String(payment.id).replace(/-/g, "").slice(0, 8).toUpperCase()}_${Date.now().toString(36).toUpperCase()}`;

      let reserved: any;
      try {
        const resRows = await serviceRpc("admin_reserve_order_refund", {
          p_payment_id: payment.id,
          p_amount_paise: requestedPaise,
          p_refund_ref: refundRef,
          p_reason: reason,
          p_admin_id: user.id,
        });
        reserved = Array.isArray(resRows) ? resRows[0] : resRows;
      } catch (reserveErr) {
        const dbMsg =
          reserveErr && typeof reserveErr === "object" && "databaseMessage" in reserveErr && typeof reserveErr.databaseMessage === "string"
            ? reserveErr.databaseMessage
            : "Unable to reserve refund safely.";
        return json({ error: dbMsg }, 409, corsFor(req));
      }

      if (!reserved?.refund_row_id) {
        return json({ error: "Unable to reserve refund row atomically." }, 409, corsFor(req));
      }

      const refundRowId = String(reserved.refund_row_id);
      const isFullRefund = Boolean(reserved.is_full_refund);
      let providerRefundId = refundRef;
      let providerStatus = "SUCCESS";
      let refundStatus: "processed" | "processing" | "partially_refunded" = isFullRefund
        ? "processed"
        : "partially_refunded";
      let updatedWalletPaise: number | null = null;
      let destinationLabel = "Instant Echo Wallet Credit";

      if (refundMode === "cashfree_source") {
        if (!appId || !secretKey) {
          await serviceRpc("admin_release_order_refund", {
            p_refund_row_id: refundRowId,
            p_provider_status: "CONFIG_MISSING",
          }).catch(() => {});
          return json({ error: "Cashfree credentials are not configured on server." }, 503, corsFor(req));
        }
        const cfOrderId = String(payment.cashfree_order_id || "").trim();
        if (!cfOrderId) {
          await serviceRpc("admin_release_order_refund", {
            p_refund_row_id: refundRowId,
            p_provider_status: "NO_CF_ORDER",
          }).catch(() => {});
          return json(
            { error: "No Cashfree order ID found for this payment (use Echo Wallet refund for legacy/wallet orders)." },
            400,
            corsFor(req),
          );
        }
        destinationLabel = "Original Payment Source (Cashfree · 5–7 working days)";
        const cfRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(cfOrderId)}/refunds`, {
          method: "POST",
          headers: cashfreeHeaders(appId, secretKey),
          body: JSON.stringify({
            refund_amount: Number((requestedPaise / 100).toFixed(2)),
            refund_id: refundRef,
            refund_note: reason.slice(0, 200),
          }),
        });
        const cfData = await cfRes.json().catch(() => null);
        if (!cfRes.ok) {
          const cfErr = String(cfData?.message || `Cashfree refund failed (HTTP ${cfRes.status})`);
          // Only release reservation when Cashfree definitively rejected (4xx); keep locked on 5xx timeout to avoid double refund!
          if (cfRes.status >= 400 && cfRes.status < 500) {
            await serviceRpc("admin_release_order_refund", {
              p_refund_row_id: refundRowId,
              p_provider_status: `HTTP_${cfRes.status}`,
            }).catch(() => {});
          }
          return json({ error: cfErr }, 502, corsFor(req));
        }
        providerRefundId = String(cfData?.cf_refund_id || cfData?.refund_id || refundRef);
        providerStatus = String(cfData?.refund_status || "PENDING").toUpperCase();
        if (providerStatus === "PENDING") refundStatus = "processing";
      } else {
        try {
          const nextBal = await serviceRpc("admin_credit_wallet_refund", {
            p_user_id: String(payment.customer_id),
            p_amount_paise: requestedPaise,
            p_description: `Order #${String(payment.order_id).slice(0, 8).toUpperCase()} refund: ${reason}`,
            p_reference_id: refundRef,
          });
          updatedWalletPaise = Number(nextBal ?? (await getWalletBalancePaise(String(payment.customer_id))) ?? 0);
          providerRefundId = `WALLET_${refundRef}`;
          providerStatus = "WALLET_CREDITED";
        } catch (walletErr) {
          await serviceRpc("admin_release_order_refund", {
            p_refund_row_id: refundRowId,
            p_provider_status: "WALLET_ERROR",
          }).catch(() => {});
          throw walletErr;
        }
      }

      // Finalize reserved refund row + update payment status atomically
      await serviceRpc("admin_finalize_order_refund", {
        p_refund_row_id: refundRowId,
        p_provider_refund_id: providerRefundId,
        p_refund_status: refundStatus,
        p_provider_status: providerStatus,
        p_payment_id: payment.id,
        p_payment_status: isFullRefund ? "refunded" : "partially_refunded",
      });

      await writeAuditLog({
        actorId: user.id,
        action: refundMode === "echo_wallet" ? "refund.wallet_issued" : "refund.cashfree_issued",
        entityType: "payment",
        entityId: String(payment.id),
        metadata: { amount_paise: requestedPaise, refund_ref: providerRefundId, reason },
      });

      const contact = await lookupUserContact(String(payment.customer_id));
      await sendRefundEmail({
        eventKey: `admin_refund:order:${providerRefundId}`,
        toEmail: contact?.email || "",
        toName: contact?.name || "Student",
        amountPaise: requestedPaise,
        updatedWalletPaise,
        destinationLabel,
        targetLabel: `Order #${String(payment.order_id).slice(0, 8).toUpperCase()}`,
        refundRef: providerRefundId,
        reason,
      }).catch(() => {});

      return json(
        {
          ok: true,
          refund_id: providerRefundId,
          status: refundStatus,
          amount_paise: requestedPaise,
          refund_mode: refundMode,
          message: `${formatInr(requestedPaise)} refunded (${refundMode === "echo_wallet" ? "Instant Echo Wallet credit" : providerStatus})!`,
        },
        200,
        corsFor(req),
      );
    }

    // =========================================================================
    // CASE 2: MENTORSHIP BOOKING REFUND
    // =========================================================================
    const bRows = await serviceRest(
      `mentorship_bookings?id=eq.${encodeURIComponent(targetId)}&select=id,session_id,student_id,student_name,student_email,booking_status,payment_status,amount_paise,cashfree_order_id`,
    );
    const booking = Array.isArray(bRows) ? bRows[0] : null;
    if (!booking?.id) {
      return json({ error: "Mentorship booking not found." }, 404, corsFor(req));
    }
    if (String(booking.payment_status) !== "success" || Number(booking.amount_paise || 0) <= 0) {
      return json({ error: "Only paid mentorship bookings can be refunded." }, 409, corsFor(req));
    }
    if (requestedPaise > Number(booking.amount_paise)) {
      return json(
        { error: `Maximum refundable amount is ${formatInr(Number(booking.amount_paise))}.` },
        400,
        corsFor(req),
      );
    }

    const sRows = await serviceRest(
      `mentorship_sessions?id=eq.${encodeURIComponent(String(booking.session_id))}&select=title`,
    ).catch(() => []);
    const sessionTitle = Array.isArray(sRows) && sRows[0]?.title ? String(sRows[0].title) : "Mentorship Session";

    const clientMIdem = String(body?.idempotency_key ?? "").trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48);
    const refundRef = clientMIdem
      ? `MREF_${String(booking.id).replace(/-/g, "").slice(0, 8).toUpperCase()}_${clientMIdem.slice(0, 16)}`
      : `MREF_${String(booking.id).replace(/-/g, "").slice(0, 8).toUpperCase()}_${Date.now().toString(36).toUpperCase()}`;

    // Atomic claim: ONLY one concurrent request can transition payment_status='success' -> 'refund_processing'
    const claimedRows = await serviceRest(
      `mentorship_bookings?id=eq.${encodeURIComponent(String(booking.id))}&payment_status=eq.success`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify({
          payment_status: "refund_processing",
          updated_at: new Date().toISOString(),
        }),
      },
    ).catch(() => []);
    if (!Array.isArray(claimedRows) || claimedRows.length === 0) {
      return json({ error: "A refund for this booking is already in progress or completed." }, 409, corsFor(req));
    }

    let providerRefundId = refundRef;
    let providerStatus = "SUCCESS";
    let updatedWalletPaise: number | null = null;
    let destinationLabel = "Instant Echo Wallet Credit";

    if (refundMode === "cashfree_source") {
      if (!appId || !secretKey) {
        await serviceRest(`mentorship_bookings?id=eq.${encodeURIComponent(String(booking.id))}&payment_status=eq.refund_processing`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ payment_status: "success", updated_at: new Date().toISOString() }),
        }).catch(() => {});
        return json({ error: "Cashfree credentials are not configured on server." }, 503, corsFor(req));
      }
      const cfOrderId = String(booking.cashfree_order_id || "").trim();
      if (!cfOrderId) {
        await serviceRest(`mentorship_bookings?id=eq.${encodeURIComponent(String(booking.id))}&payment_status=eq.refund_processing`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ payment_status: "success", updated_at: new Date().toISOString() }),
        }).catch(() => {});
        return json(
          { error: "No Cashfree order ID linked to this booking. Use Echo Wallet refund instead." },
          400,
          corsFor(req),
        );
      }
      destinationLabel = "Original Payment Source (Cashfree · 5–7 working days)";
      const cfRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(cfOrderId)}/refunds`, {
        method: "POST",
        headers: cashfreeHeaders(appId, secretKey),
        body: JSON.stringify({
          refund_amount: Number((requestedPaise / 100).toFixed(2)),
          refund_id: refundRef,
          refund_note: reason.slice(0, 200),
        }),
      });
      const cfData = await cfRes.json().catch(() => null);
      if (!cfRes.ok) {
        if (cfRes.status >= 400 && cfRes.status < 500) {
          await serviceRest(`mentorship_bookings?id=eq.${encodeURIComponent(String(booking.id))}&payment_status=eq.refund_processing`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
            body: JSON.stringify({ payment_status: "success", updated_at: new Date().toISOString() }),
          }).catch(() => {});
        }
        return json({ error: String(cfData?.message || `Cashfree refund failed (HTTP ${cfRes.status})`) }, 502, corsFor(req));
      }
      providerRefundId = String(cfData?.cf_refund_id || cfData?.refund_id || refundRef);
      providerStatus = String(cfData?.refund_status || "PENDING").toUpperCase();
    } else {
      try {
        const nextBal = await serviceRpc("admin_credit_wallet_refund", {
          p_user_id: String(booking.student_id),
          p_amount_paise: requestedPaise,
          p_description: `Mentorship refund (${sessionTitle}): ${reason}`,
          p_reference_id: refundRef,
        });
        updatedWalletPaise = Number(nextBal ?? (await getWalletBalancePaise(String(booking.student_id))) ?? 0);
        providerRefundId = `WALLET_${refundRef}`;
        providerStatus = "WALLET_CREDITED";
      } catch (walletErr) {
        await serviceRest(`mentorship_bookings?id=eq.${encodeURIComponent(String(booking.id))}&payment_status=eq.refund_processing`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ payment_status: "success", updated_at: new Date().toISOString() }),
        }).catch(() => {});
        throw walletErr;
      }
    }

    // Revoke seat & mark refunded
    await serviceRest(`mentorship_bookings?id=eq.${encodeURIComponent(String(booking.id))}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        booking_status: "refunded",
        payment_status: "refunded",
      }),
    });

    await writeAuditLog({
      actorId: user.id,
      action: refundMode === "echo_wallet" ? "mentorship_refund.wallet_issued" : "mentorship_refund.cashfree_issued",
      entityType: "mentorship_booking",
      entityId: String(booking.id),
      metadata: { amount_paise: requestedPaise, refund_ref: providerRefundId, reason },
    });

    await sendRefundEmail({
      eventKey: `admin_refund:mentor:${providerRefundId}`,
      toEmail: String(booking.student_email || ""),
      toName: String(booking.student_name || "Student"),
      amountPaise: requestedPaise,
      updatedWalletPaise,
      destinationLabel,
      targetLabel: `Mentorship: ${sessionTitle}`,
      refundRef: providerRefundId,
      reason,
    }).catch(() => {});

    return json(
      {
        ok: true,
        refund_id: providerRefundId,
        status: providerStatus,
        amount_paise: requestedPaise,
        refund_mode: refundMode,
        message: `${formatInr(requestedPaise)} refunded & seat revoked (${refundMode === "echo_wallet" ? "Instant Echo Wallet credit" : providerStatus})!`,
      },
      200,
      corsFor(req),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please sign in again." }, 401, corsFor(req));
    }
    return json({ error: "Unable to process refund." }, 500, corsFor(req));
  }
});
