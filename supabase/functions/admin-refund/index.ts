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
      ...(params.metadata ? { details: params.metadata } : {}),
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
      const refundRef = `REF_${String(targetId).replace(/-/g, "").slice(0, 8).toUpperCase()}_${Date.now().toString(36).toUpperCase()}`;
      const reservedRows = await serviceRpc("admin_reserve_order_refund", {
        p_payment_id: targetId,
        p_amount_paise: requestedPaise,
        p_reason: reason,
        p_actor_id: user.id,
        p_refund_ref: refundRef,
        p_refund_mode: refundMode,
      }).catch((error: any) => {
        throw new Error(error?.databaseMessage || "Could not reserve this refund.");
      });
      const reserved = Array.isArray(reservedRows) ? reservedRows[0] : reservedRows;
      if (!reserved?.refund_id) {
        return json({ error: "Could not reserve this refund." }, 409, corsFor(req));
      }

      const alreadyRefunded = Number(reserved.already_refunded || 0);
      const isFullRefund = alreadyRefunded + requestedPaise >= Number(reserved.payment_amount || 0);
      let providerRefundId = refundRef;
      let providerStatus = "SUCCESS";
      let refundStatus: "processed" | "processing" | "partially_refunded" = isFullRefund
        ? "processed"
        : "partially_refunded";
      let updatedWalletPaise: number | null = null;
      let destinationLabel = "Instant Echo Wallet Credit";
      let providerCommitted = false;

      try {
        if (refundMode === "cashfree_source") {
          if (!appId || !secretKey) {
            throw new Error("Cashfree credentials are not configured on server.");
          }
          const cfOrderId = String(reserved.cashfree_order_id || "").trim();
          if (!cfOrderId) {
            throw new Error("No Cashfree order ID found for this payment (use Echo Wallet refund for legacy Razorpay orders).");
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
            throw new Error(String(cfData?.message || `Cashfree refund failed (HTTP ${cfRes.status})`));
          }
          providerRefundId = String(cfData?.cf_refund_id || cfData?.refund_id || refundRef);
          providerStatus = String(cfData?.refund_status || "PENDING").toUpperCase();
          if (providerStatus === "PENDING") refundStatus = "processing";
          providerCommitted = true;
        } else {
          const nextBal = await serviceRpc("admin_credit_wallet_refund", {
            p_user_id: String(reserved.customer_id),
            p_amount_paise: requestedPaise,
            p_description: `Order #${String(reserved.order_id).slice(0, 8).toUpperCase()} refund: ${reason}`,
            p_reference_id: refundRef,
          });
          updatedWalletPaise = Number(nextBal ?? (await getWalletBalancePaise(String(reserved.customer_id))) ?? 0);
          providerRefundId = `WALLET_${refundRef}`;
          providerStatus = "WALLET_CREDITED";
          providerCommitted = true;
        }

        await serviceRpc("admin_finalize_order_refund", {
          p_refund_id: reserved.refund_id,
          p_provider_refund_id: providerRefundId,
          p_provider_status: providerStatus,
          p_refund_status: refundStatus,
        });
      } catch (refundError) {
        if (!providerCommitted) {
          await serviceRpc("admin_fail_order_refund", {
            p_refund_id: reserved.refund_id,
            p_reason: refundError instanceof Error ? refundError.message : "refund_failed",
          }).catch(() => undefined);
        }
        return json({
          error: providerCommitted
            ? "Refund was submitted but could not be finalized. Do not retry this amount; contact finance."
            : (refundError instanceof Error ? refundError.message : "Unable to process refund."),
        }, 502, corsFor(req));
      }

      await writeAuditLog({
        actorId: user.id,
        action: refundMode === "echo_wallet" ? "refund.wallet_issued" : "refund.cashfree_issued",
        entityType: "payment",
        entityId: String(reserved.payment_id),
        metadata: { amount_paise: requestedPaise, refund_ref: providerRefundId, reason },
      });

      const contact = await lookupUserContact(String(reserved.customer_id));
      await sendRefundEmail({
        eventKey: `admin_refund:order:${providerRefundId}`,
        toEmail: contact?.email || "",
        toName: contact?.name || "Student",
        amountPaise: requestedPaise,
        updatedWalletPaise,
        destinationLabel,
        targetLabel: `Order #${String(reserved.order_id).slice(0, 8).toUpperCase()}`,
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
    const refundRef = `MREF_${String(targetId).replace(/-/g, "").slice(0, 8).toUpperCase()}_${Date.now().toString(36).toUpperCase()}`;
    const reservedRows = await serviceRpc("admin_reserve_mentorship_refund", {
      p_booking_id: targetId,
      p_amount_paise: requestedPaise,
      p_reason: reason,
      p_actor_id: user.id,
      p_refund_ref: refundRef,
      p_refund_mode: refundMode,
    }).catch((error: any) => {
      throw new Error(error?.databaseMessage || "Could not reserve this mentorship refund.");
    });
    const reserved = Array.isArray(reservedRows) ? reservedRows[0] : reservedRows;
    if (!reserved?.refund_id) {
      return json({ error: "Could not reserve this mentorship refund." }, 409, corsFor(req));
    }

    const sRows = await serviceRest(
      `mentorship_sessions?id=eq.${encodeURIComponent(String(reserved.session_id || ""))}&select=title`,
    ).catch(() => []);
    const sessionTitle = Array.isArray(sRows) && sRows[0]?.title ? String(sRows[0].title) : "Mentorship Session";
    const bookingRows = await serviceRest(
      `mentorship_bookings?id=eq.${encodeURIComponent(targetId)}&select=student_name,student_email`,
    ).catch(() => []);
    const booking = Array.isArray(bookingRows) ? bookingRows[0] : null;

    let providerRefundId = refundRef;
    let providerStatus = "SUCCESS";
    let updatedWalletPaise: number | null = null;
    let destinationLabel = "Instant Echo Wallet Credit";
    let providerCommitted = false;

    try {
      if (refundMode === "cashfree_source") {
        if (!appId || !secretKey) {
          throw new Error("Cashfree credentials are not configured on server.");
        }
        const cfOrderId = String(reserved.cashfree_order_id || "").trim();
        if (!cfOrderId) {
          throw new Error("No Cashfree order ID linked to this booking. Use Echo Wallet refund instead.");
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
          throw new Error(String(cfData?.message || `Cashfree refund failed (HTTP ${cfRes.status})`));
        }
        providerRefundId = String(cfData?.cf_refund_id || cfData?.refund_id || refundRef);
        providerStatus = String(cfData?.refund_status || "PENDING").toUpperCase();
        providerCommitted = true;
      } else {
        const nextBal = await serviceRpc("admin_credit_wallet_refund", {
          p_user_id: String(reserved.student_id),
          p_amount_paise: requestedPaise,
          p_description: `Mentorship refund (${sessionTitle}): ${reason}`,
          p_reference_id: refundRef,
        });
        updatedWalletPaise = Number(nextBal ?? (await getWalletBalancePaise(String(reserved.student_id))) ?? 0);
        providerRefundId = `WALLET_${refundRef}`;
        providerStatus = "WALLET_CREDITED";
        providerCommitted = true;
      }

      await serviceRpc("admin_finalize_mentorship_refund", {
        p_refund_id: reserved.refund_id,
        p_provider_refund_id: providerRefundId,
        p_provider_status: providerStatus,
      });
    } catch (refundError) {
      if (!providerCommitted) {
        await serviceRpc("admin_fail_mentorship_refund", {
          p_refund_id: reserved.refund_id,
          p_reason: refundError instanceof Error ? refundError.message : "refund_failed",
        }).catch(() => undefined);
      }
      return json({
        error: providerCommitted
          ? "Refund was submitted but could not be finalized. Do not retry this amount; contact finance."
          : (refundError instanceof Error ? refundError.message : "Unable to process refund."),
      }, 502, corsFor(req));
    }

    await writeAuditLog({
      actorId: user.id,
      action: refundMode === "echo_wallet" ? "mentorship_refund.wallet_issued" : "mentorship_refund.cashfree_issued",
      entityType: "mentorship_booking",
      entityId: String(reserved.booking_id),
      metadata: { amount_paise: requestedPaise, refund_ref: providerRefundId, reason },
    });

    await sendRefundEmail({
      eventKey: `admin_refund:mentor:${providerRefundId}`,
      toEmail: String(booking?.student_email || ""),
      toName: String(booking?.student_name || "Student"),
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
        message: `${formatInr(requestedPaise)} refunded (${refundMode === "echo_wallet" ? "Instant Echo Wallet credit" : providerStatus})!`,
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
