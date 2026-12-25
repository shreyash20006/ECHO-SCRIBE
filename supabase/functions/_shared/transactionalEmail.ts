import {
  env,
  escapeEmailHtml,
  executeWithRetry,
  getBrevoConfig,
  sanitizeEmailLink,
  sendBrevoEmail,
  serviceKey,
  serviceRest,
} from "./notifications.ts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ResolvedRecipient {
  userId: string;
  email: string;
  fullName: string;
  phone: string;
}

export interface ReceiptRow {
  label: string;
  value: string;
  highlight?: boolean;
}

export function formatInrFromPaise(amountPaise: number, currency = "INR"): string {
  const safePaise = Number.isFinite(amountPaise) ? amountPaise : 0;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
      maximumFractionDigits: safePaise % 100 === 0 ? 0 : 2,
    }).format(safePaise / 100);
  } catch {
    return `INR ${(safePaise / 100).toFixed(2)}`;
  }
}

export function formatIstDateTime(iso?: string | null): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) {
    return new Date().toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    });
  }
  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
}

export function formatShortOrderCode(orderId: string): string {
  return String(orderId || "").replace(/-/g, "").slice(0, 8).toUpperCase() || "ORDER";
}

function getEffectiveBrevoConfig() {
  const cfg = getBrevoConfig();
  if (cfg) return cfg;
  const apiKey = env("BREVO_API_KEY");
  if (!apiKey) return null;
  return {
    apiKey,
    senderEmail: env("BREVO_SENDER_EMAIL") || "no-reply@echoscribe.shop",
    senderName: env("BREVO_SENDER_NAME") || "Echo Scribe",
  };
}

export async function resolveUserRecipient(userId: string): Promise<ResolvedRecipient | null> {
  if (!userId) return null;
  const url = env("SUPABASE_URL");
  const authAdminKey = env("SUPABASE_SERVICE_ROLE_KEY") || serviceKey();
  if (!url || !authAdminKey) return null;

  const [authResp, profileRows] = await Promise.all([
    fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      headers: {
        apikey: authAdminKey,
        Authorization: `Bearer ${authAdminKey}`,
      },
    }).catch(() => null),
    serviceRest(`profiles?id=eq.${encodeURIComponent(userId)}&select=id,full_name,phone`).catch(() => []),
  ]);

  if (!authResp || !authResp.ok) return null;
  const authPayload = await authResp.json().catch(() => null);
  const authUser = authPayload?.user ?? authPayload;
  const email = String(authUser?.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return null;

  const profile = Array.isArray(profileRows) ? profileRows[0] : null;
  const metaName = String(
    authUser?.user_metadata?.full_name ||
      authUser?.user_metadata?.name ||
      authUser?.user_metadata?.display_name ||
      "",
  ).trim();
  const profileName = String(profile?.full_name || "").trim();
  const fallbackName = email.split("@")[0] || "Student";
  const fullName = profileName || metaName || fallbackName;
  const phone = String(profile?.phone || authUser?.phone || authUser?.user_metadata?.phone || "").trim();

  return { userId, email, fullName, phone };
}

export function buildEchoReceiptAndStatusEmailHtml(params: {
  eyebrow: string;
  headline: string;
  recipientName: string;
  intro: string;
  highlightLabel?: string;
  highlightValue?: string;
  highlightBadge?: string;
  rows?: ReceiptRow[];
  footerNote?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  secondaryLabel?: string;
  secondaryUrl?: string;
}) {
  const eyebrow = escapeEmailHtml(params.eyebrow.trim());
  const headline = escapeEmailHtml(params.headline.trim());
  const greetingName = escapeEmailHtml(params.recipientName.trim() || "there");
  const intro = escapeEmailHtml(params.intro.trim()).replace(/\r?\n/g, "<br />");
  const ctaLabel = escapeEmailHtml((params.ctaLabel || "Open Order Tracker").trim());
  const ctaUrl = escapeEmailHtml(sanitizeEmailLink(params.ctaUrl, "https://echoscribe.shop/app/orders"));
  const secondaryLabel = params.secondaryLabel ? escapeEmailHtml(params.secondaryLabel.trim()) : "";
  const secondaryUrl = params.secondaryUrl
    ? escapeEmailHtml(sanitizeEmailLink(params.secondaryUrl, "https://echoscribe.shop/app/orders"))
    : "";

  const rowsHtml = (params.rows || [])
    .filter(r => r && r.label && r.value)
    .map(
      row => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #292D28;font-size:13px;color:#92978F;vertical-align:top;">${escapeEmailHtml(row.label)}</td>
        <td align="right" style="padding:10px 0 10px 16px;border-bottom:1px solid #292D28;font-size:13px;font-weight:${row.highlight ? "800" : "600"};color:${row.highlight ? "#B6F20D" : "#F5F5F0"};vertical-align:top;word-break:break-word;">${escapeEmailHtml(row.value)}</td>
      </tr>`,
    )
    .join("");

  const highlightBlock =
    params.highlightValue
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;background-color:#222522;border:1px solid #343834;border-radius:12px;">
          <tr>
            <td style="padding:16px 18px;">
              ${params.highlightLabel ? `<div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#92978F;margin-bottom:4px;">${escapeEmailHtml(params.highlightLabel)}</div>` : ""}
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="font-size:28px;font-weight:900;line-height:1.15;color:#B6F20D;letter-spacing:-0.02em;">${escapeEmailHtml(params.highlightValue)}</td>
                  ${params.highlightBadge ? `<td align="right" valign="middle"><span style="display:inline-block;padding:5px 10px;border-radius:999px;background-color:#143520;color:#86EFAC;font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;">${escapeEmailHtml(params.highlightBadge)}</span></td>` : ""}
                </tr>
              </table>
            </td>
          </tr>
        </table>`
      : "";

  const detailsTable = rowsHtml
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;border-top:1px solid #292D28;">
        ${rowsHtml}
      </table>`
    : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${headline}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#0A0A0A;color:#F5F5F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0A0A0A" style="background-color:#0A0A0A;">
      <tr>
        <td align="center" style="padding:28px 14px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#171817;border:1px solid #343834;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:18px 24px;border-bottom:1px solid #292D28;background-color:#111211;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td align="left" valign="middle">
                      <a href="https://echoscribe.shop/" style="text-decoration:none;display:inline-block;">
                        <img src="https://echoscribe.shop/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" width="44" height="44" style="display:inline-block;vertical-align:middle;border-radius:10px;border:2px solid #B6F20D;background-color:#B6F20D;" />
                        <span style="display:inline-block;vertical-align:middle;margin-left:10px;font-size:17px;font-weight:900;letter-spacing:0.04em;color:#F5F5F0;">ECHO <span style="color:#B6F20D;">SCRIBE</span></span>
                      </a>
                    </td>
                    <td align="right" valign="middle" style="font-size:11px;font-weight:700;letter-spacing:0.12em;color:#92978F;text-transform:uppercase;">
                      Campus Dispatch
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 24px 24px;">
                <p style="margin:0 0 8px;font-size:11px;font-weight:800;letter-spacing:0.14em;color:#B6F20D;text-transform:uppercase;">${eyebrow}</p>
                <h1 style="margin:0 0 14px;font-size:24px;line-height:1.2;font-weight:800;color:#F5F5F0;letter-spacing:-0.02em;">${headline}</h1>
                <p style="margin:0 0 10px;font-size:15px;line-height:1.55;font-weight:700;color:#F5F5F0;">Hi ${greetingName},</p>
                <p style="margin:0 0 20px;font-size:14px;line-height:1.65;color:#D6DAD0;">${intro}</p>
                ${highlightBlock}
                ${detailsTable}
                ${params.footerNote ? `<p style="margin:0 0 20px;font-size:12px;line-height:1.6;color:#92978F;">${escapeEmailHtml(params.footerNote)}</p>` : ""}
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="border-radius:12px;background-color:#B6F20D;">
                      <a href="${ctaUrl}" style="display:inline-block;padding:13px 22px;font-size:14px;font-weight:800;color:#0A0A0A;text-decoration:none;border-radius:12px;">${ctaLabel}</a>
                    </td>
                    ${secondaryUrl && secondaryLabel ? `<td style="padding-left:12px;"><a href="${secondaryUrl}" style="display:inline-block;padding:12px 16px;font-size:13px;font-weight:700;color:#F5F5F0;text-decoration:none;border:1px solid #343834;border-radius:12px;background-color:#222522;">${secondaryLabel}</a></td>` : ""}
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 24px 22px;border-top:1px solid #292D28;background-color:#111211;">
                <p style="margin:0 0 6px;font-size:12px;line-height:1.6;color:#F5F5F0;">
                  <strong>Website:</strong> <a href="https://echoscribe.shop/" style="color:#B6F20D;text-decoration:none;">https://echoscribe.shop</a>
                  &nbsp;&middot;&nbsp;
                  <strong>Support:</strong> <a href="mailto:support@echoscribe.shop" style="color:#C8CCC3;text-decoration:none;">support@echoscribe.shop</a>
                </p>
                <p style="margin:0;font-size:11px;line-height:1.5;color:#6D726A;">
                  Student to student. On campus. Automated transactional update from ECHO SCRIBE.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function claimEmailDedupeKey(dedupeKey: string, metadata: Record<string, unknown> = {}): Promise<boolean> {
  if (!dedupeKey) return true;
  try {
    const inserted = await serviceRest("transactional_email_logs?on_conflict=dedupe_key", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Prefer: "resolution=ignore-duplicates,return=representation",
      },
      body: JSON.stringify({
        dedupe_key: dedupeKey.slice(0, 180),
        metadata,
      }),
    });
    return Array.isArray(inserted) && inserted.length > 0;
  } catch {
    // Table is optional on live DB; fail open so transactional emails still deliver.
    return true;
  }
}

export async function sendCashfreePaymentReceiptEmail(params: {
  paymentId: string;
  cfPaymentId?: string | null;
  cashfreeOrderId?: string | null;
  methodName?: string | null;
  source?: string;
}): Promise<{ sent: boolean; reason?: string; messageId?: string }> {
  const brevo = getEffectiveBrevoConfig();
  if (!brevo) return { sent: false, reason: "brevo_unconfigured" };

  const paymentRows = await serviceRest(
    `payments?id=eq.${encodeURIComponent(params.paymentId)}&select=id,order_id,customer_id,payment_type,amount_paise,currency,status,receipt,cashfree_order_id,cf_payment_id,payment_method,captured_at,created_at`,
  ).catch(() => []);
  const payment = Array.isArray(paymentRows) ? paymentRows[0] : null;
  if (!payment?.id || !payment.order_id || !payment.customer_id) {
    return { sent: false, reason: "payment_not_found" };
  }

  const dedupeOk = await claimEmailDedupeKey(`payment-receipt:${payment.id}`, {
    payment_id: payment.id,
    order_id: payment.order_id,
    source: params.source || "capture",
  });
  if (!dedupeOk) {
    return { sent: false, reason: "already_sent" };
  }

  const [recipient, orderRows, allCapturedRows, codRows] = await Promise.all([
    resolveUserRecipient(String(payment.customer_id)),
    serviceRest(
      `orders?id=eq.${encodeURIComponent(String(payment.order_id))}&select=id,status,page_count,final_quote,total_amount_paise,pickup_location,deadline_at,created_at`,
    ).catch(() => []),
    serviceRest(
      `payments?order_id=eq.${encodeURIComponent(String(payment.order_id))}&status=eq.captured&select=amount_paise`,
    ).catch(() => []),
    serviceRest(
      `cod_collections?order_id=eq.${encodeURIComponent(String(payment.order_id))}&select=amount_paise`,
    ).catch(() => []),
  ]);

  if (!recipient?.email) {
    return { sent: false, reason: "recipient_email_unavailable" };
  }

  const order = Array.isArray(orderRows) ? orderRows[0] : null;
  const currency = String(payment.currency || "INR").toUpperCase();
  const thisPaymentPaise = Number(payment.amount_paise || 0);
  const orderTotalPaise = Number(order?.total_amount_paise ?? Math.round(Number(order?.final_quote || 0) * 100));
  const capturedSumPaise = (Array.isArray(allCapturedRows) ? allCapturedRows : []).reduce(
    (sum: number, row: any) => sum + Number(row?.amount_paise || 0),
    0,
  );
  const codSumPaise = (Array.isArray(codRows) ? codRows : []).reduce(
    (sum: number, row: any) => sum + Number(row?.amount_paise || 0),
    0,
  );
  const paidToDatePaise = Math.max(capturedSumPaise + codSumPaise, thisPaymentPaise);
  const balancePaise = orderTotalPaise > 0 ? Math.max(orderTotalPaise - paidToDatePaise, 0) : 0;

  const shortOrder = formatShortOrderCode(String(payment.order_id));
  const amountText = formatInrFromPaise(thisPaymentPaise, currency);
  const methodLabel = String(params.methodName || payment.payment_method || "Cashfree Checkout").toUpperCase();
  const paymentKind = String(payment.payment_type || "payment").replaceAll("_", " ").toUpperCase();
  const receiptNumber = String(payment.receipt || shortOrder);
  const cfRef = String(params.cfPaymentId || payment.cf_payment_id || "");
  const cfOrder = String(params.cashfreeOrderId || payment.cashfree_order_id || "");
  const capturedAtLabel = formatIstDateTime(payment.captured_at || payment.created_at);
  const pageCount = Number(order?.page_count || 0);

  const rows: ReceiptRow[] = [
    { label: "Paid by", value: recipient.fullName },
    ...(recipient.phone ? [{ label: "Phone", value: recipient.phone }] : []),
    { label: "Order Reference", value: `#${shortOrder}`, highlight: true },
    ...(pageCount > 0 ? [{ label: "Manual Pages", value: `${pageCount} pages` }] : []),
    ...(order?.pickup_location ? [{ label: "Campus Pickup", value: String(order.pickup_location) }] : []),
    ...(orderTotalPaise > 0 ? [{ label: "Order Total", value: formatInrFromPaise(orderTotalPaise, currency) }] : []),
    { label: "This Payment", value: amountText, highlight: true },
    { label: "Total Paid to Date", value: formatInrFromPaise(paidToDatePaise, currency) },
    ...(orderTotalPaise > 0
      ? [
          {
            label: "Remaining Balance",
            value: balancePaise === 0 ? "Paid in full (INR 0)" : formatInrFromPaise(balancePaise, currency),
          },
        ]
      : []),
    { label: "Payment Type", value: paymentKind },
    { label: "Payment Method", value: methodLabel },
    { label: "Receipt Number", value: receiptNumber },
    ...(cfRef ? [{ label: "Cashfree Payment ID", value: cfRef }] : []),
    ...(cfOrder ? [{ label: "Gateway Order Ref", value: cfOrder }] : []),
    { label: "Captured At (IST)", value: capturedAtLabel },
  ];

  const htmlContent = buildEchoReceiptAndStatusEmailHtml({
    eyebrow: "PAYMENT CONFIRMED · OFFICIAL RECEIPT",
    headline: `Payment Receipt — ${amountText}`,
    recipientName: recipient.fullName,
    intro: `Your payment of ${amountText} for Order #${shortOrder} has been verified and recorded by ECHO SCRIBE. Your itemized receipt is below.`,
    highlightLabel: "Verified Amount Paid",
    highlightValue: amountText,
    highlightBadge: balancePaise === 0 ? "PAID IN FULL" : "CAPTURED",
    rows,
    footerNote: "Keep this receipt for your campus handover record. You can also print or download a PDF copy anytime from My Orders.",
    ctaLabel: "Track Order & Receipt",
    ctaUrl: `https://echoscribe.shop/app/orders?track=${encodeURIComponent(String(payment.order_id))}`,
  });

  const textContent = [
    `Hi ${recipient.fullName},`,
    "",
    `Your ECHO SCRIBE payment of ${amountText} for Order #${shortOrder} is confirmed.`,
    `Receipt Number: ${receiptNumber}`,
    ...(cfRef ? [`Cashfree Payment ID: ${cfRef}`] : []),
    `Payment Type: ${paymentKind}`,
    `Method: ${methodLabel}`,
    `Total Paid to Date: ${formatInrFromPaise(paidToDatePaise, currency)}`,
    ...(orderTotalPaise > 0 ? [`Remaining Balance: ${formatInrFromPaise(balancePaise, currency)}`] : []),
    `Captured At (IST): ${capturedAtLabel}`,
    "",
    `Track your order: https://echoscribe.shop/app/orders?track=${encodeURIComponent(String(payment.order_id))}`,
    "",
    "ECHO SCRIBE — Student to student. On campus.",
  ].join("\n");

  const result = await executeWithRetry(
    () =>
      sendBrevoEmail({
        brevo,
        toEmail: recipient.email,
        toName: recipient.fullName,
        subject: `Payment Receipt ${amountText} — Order #${shortOrder} | ECHO SCRIBE`,
        htmlContent,
        textContent,
        replyToEmail: "support@echoscribe.shop",
      }),
    3,
    200,
  );

  if (!result.ok) {
    return { sent: false, reason: result.error || "brevo_delivery_failed" };
  }
  return { sent: true, messageId: result.messageId };
}

export const ORDER_EMAIL_EVENTS = new Set([
  "order_submitted",
  "quote_ready",
  "quote_confirmed",
  "writer_assigned",
  "runner_assigned",
  "handover_customer_to_runner",
  "handover_runner_to_writer",
  "writer_in_progress",
  "ready_for_collection",
  "handover_writer_to_runner",
  "handover_runner_to_customer",
  "cancellation_requested",
] as const);

export type OrderEmailEvent =
  | "order_submitted"
  | "quote_ready"
  | "quote_confirmed"
  | "writer_assigned"
  | "runner_assigned"
  | "handover_customer_to_runner"
  | "handover_runner_to_writer"
  | "writer_in_progress"
  | "ready_for_collection"
  | "handover_writer_to_runner"
  | "handover_runner_to_customer"
  | "cancellation_requested";

export interface OrderEmailDispatchOutcome {
  sent: number;
  skipped: number;
  failed: number;
  reason?: string;
}

const IN_MEMORY_SENT_KEYS = new Set<string>();

function resolveBrevoTemplateId(event: OrderEmailEvent, role: "student" | "writer" | "runner"): number | undefined {
  const raw = env("BREVO_ORDER_TEMPLATES_JSON");
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const roleSpecific = Number(parsed[`${event}_${role}`] ?? 0);
    if (Number.isInteger(roleSpecific) && roleSpecific > 0) return roleSpecific;
    const eventDefault = Number(parsed[event] ?? 0);
    if (Number.isInteger(eventDefault) && eventDefault > 0) return eventDefault;
    const masterId = Number(parsed.default ?? parsed.master ?? 0);
    if (Number.isInteger(masterId) && masterId > 0) return masterId;
  } catch {
    return undefined;
  }
  return undefined;
}

function stageFromEvent(event: OrderEmailEvent): string | null {
  switch (event) {
    case "handover_customer_to_runner":
      return "customer_to_runner";
    case "handover_runner_to_writer":
      return "runner_to_writer";
    case "handover_writer_to_runner":
      return "writer_to_runner";
    case "handover_runner_to_customer":
      return "runner_to_customer";
    default:
      return null;
  }
}

export async function sendOrderLifecycleEmails(params: {
  orderId: string;
  event: OrderEmailEvent;
  actorUserId: string;
  actorIsAdmin?: boolean;
}): Promise<OrderEmailDispatchOutcome> {
  const brevo = getEffectiveBrevoConfig();
  if (!brevo) return { sent: 0, skipped: 0, failed: 0, reason: "brevo_unconfigured" };

  const [orderRows, assignmentRows, runnerTaskRows, handoverRows, capturedRows, codRows] = await Promise.all([
    serviceRest(
      `orders?id=eq.${encodeURIComponent(params.orderId)}&select=id,customer_id,status,payment_mode,page_count,deadline_at,final_quote,total_amount_paise,pickup_location,created_at,updated_at`,
    ).catch(() => []),
    serviceRest(
      `order_assignments?order_id=eq.${encodeURIComponent(params.orderId)}&select=writer_id,assigned_at`,
    ).catch(() => []),
    serviceRest(
      `runner_tasks?order_id=eq.${encodeURIComponent(params.orderId)}&status=neq.cancelled&select=runner_id,stage,status,assigned_at,completed_at`,
    ).catch(() => []),
    serviceRest(
      `handover_events?order_id=eq.${encodeURIComponent(params.orderId)}&select=stage,verified_at`,
    ).catch(() => []),
    serviceRest(
      `payments?order_id=eq.${encodeURIComponent(params.orderId)}&status=eq.captured&select=amount_paise`,
    ).catch(() => []),
    serviceRest(
      `cod_collections?order_id=eq.${encodeURIComponent(params.orderId)}&select=amount_paise`,
    ).catch(() => []),
  ]);

  const order = Array.isArray(orderRows) ? orderRows[0] : null;
  if (!order?.id || !order.customer_id) {
    return { sent: 0, skipped: 0, failed: 0, reason: "order_not_found" };
  }

  const assignment = Array.isArray(assignmentRows) ? assignmentRows[0] : null;
  const activeTasks = Array.isArray(runnerTaskRows) ? runnerTaskRows : [];
  const handovers = Array.isArray(handoverRows) ? handoverRows : [];
  const writerId = assignment?.writer_id ? String(assignment.writer_id) : "";
  const runnerIds = Array.from(new Set(activeTasks.map((t: any) => String(t?.runner_id || "")).filter(Boolean)));
  const primaryRunnerId = runnerIds[0] || "";

  const isParticipant =
    Boolean(params.actorIsAdmin) ||
    String(order.customer_id) === params.actorUserId ||
    (writerId !== "" && writerId === params.actorUserId) ||
    runnerIds.includes(params.actorUserId);

  if (!isParticipant) {
    return { sent: 0, skipped: 0, failed: 0, reason: "forbidden_not_participant" };
  }

  // Verify database state confirms the milestone actually occurred
  const requiredStage = stageFromEvent(params.event);
  if (requiredStage && !handovers.some((h: any) => h?.stage === requiredStage)) {
    return { sent: 0, skipped: 1, failed: 0, reason: "handover_not_verified" };
  }
  const orderStatus = String(order.status || "");
  if (params.event === "writer_assigned" && !writerId) {
    return { sent: 0, skipped: 1, failed: 0, reason: "writer_not_assigned" };
  }
  if (params.event === "runner_assigned" && !primaryRunnerId) {
    return { sent: 0, skipped: 1, failed: 0, reason: "runner_not_assigned" };
  }
  if (
    params.event === "quote_confirmed" &&
    !["quote_confirmed", "matching", "assigned", "in_progress", "ready_for_collection", "out_for_delivery", "completed"].includes(
      orderStatus,
    )
  ) {
    return { sent: 0, skipped: 1, failed: 0, reason: "quote_not_confirmed" };
  }
  if (
    params.event === "writer_in_progress" &&
    !["in_progress", "ready_for_collection", "out_for_delivery", "completed"].includes(orderStatus)
  ) {
    return { sent: 0, skipped: 1, failed: 0, reason: "not_in_progress" };
  }
  if (
    params.event === "ready_for_collection" &&
    !["ready_for_collection", "out_for_delivery", "completed"].includes(orderStatus)
  ) {
    return { sent: 0, skipped: 1, failed: 0, reason: "not_ready_for_collection" };
  }
  if (
    params.event === "cancellation_requested" &&
    !["cancellation_requested", "cancelled"].includes(orderStatus)
  ) {
    return { sent: 0, skipped: 1, failed: 0, reason: "cancellation_not_requested" };
  }

  const shortOrder = formatShortOrderCode(String(order.id));
  const totalPaise = Number(order.total_amount_paise ?? Math.round(Number(order.final_quote || 0) * 100));
  const paidPaise =
    (Array.isArray(capturedRows) ? capturedRows : []).reduce((s: number, r: any) => s + Number(r?.amount_paise || 0), 0) +
    (Array.isArray(codRows) ? codRows : []).reduce((s: number, r: any) => s + Number(r?.amount_paise || 0), 0);
  const duePaise = totalPaise > 0 ? Math.max(totalPaise - paidPaise, 0) : 0;
  const pageCount = Number(order.page_count || 0);
  const pickupSpot = String(order.pickup_location || "Campus pickup point");
  const deadlineLabel = order.deadline_at ? formatIstDateTime(String(order.deadline_at)) : "";

  const baseRows: ReceiptRow[] = [
    { label: "Order Reference", value: `#${shortOrder}`, highlight: true },
    ...(pageCount > 0 ? [{ label: "Manual Pages", value: `${pageCount} pages` }] : []),
    { label: "Campus Pickup", value: pickupSpot },
    ...(deadlineLabel ? [{ label: "Target Deadline (IST)", value: deadlineLabel }] : []),
    ...(totalPaise > 0 ? [{ label: "Order Total", value: formatInrFromPaise(totalPaise) }] : []),
    ...(duePaise > 0 && paidPaise > 0 ? [{ label: "Balance Remaining", value: formatInrFromPaise(duePaise) }] : []),
  ];

  const [student, writer, runner] = await Promise.all([
    resolveUserRecipient(String(order.customer_id)),
    writerId ? resolveUserRecipient(writerId) : Promise.resolve(null),
    primaryRunnerId ? resolveUserRecipient(primaryRunnerId) : Promise.resolve(null),
  ]);

  type MailTarget = {
    role: "student" | "writer" | "runner";
    recipient: ResolvedRecipient | null;
    dedupeSuffix: string;
    subject: string;
    eyebrow: string;
    headline: string;
    intro: string;
    ctaLabel: string;
    ctaUrl: string;
    highlightLabel?: string;
    highlightValue?: string;
    highlightBadge?: string;
    rows?: ReceiptRow[];
    footerNote?: string;
  };

  const orderTrackUrl = `https://echoscribe.shop/app/orders?track=${encodeURIComponent(String(order.id))}`;
  const writerUrl = "https://echoscribe.shop/app/writer";
  const runnerUrl = "https://echoscribe.shop/app/runner";

  const targets: MailTarget[] = [];

  switch (params.event) {
    case "order_submitted":
      targets.push({
        role: "student",
        recipient: student,
        dedupeSuffix: `order-submitted:${order.id}`,
        subject: `Order Request Received — #${shortOrder} | ECHO SCRIBE`,
        eyebrow: `REQUEST RECEIVED · #${shortOrder}`,
        headline: "We received your manual request",
        intro: `Your manual request #${shortOrder} has been saved. Our verified campus writers and coordinators are reviewing your details and will send a quote soon.`,
        highlightLabel: "Order Status",
        highlightValue: "Request Submitted",
        highlightBadge: "RECEIVED",
        rows: baseRows,
        ctaLabel: "View Order Status",
        ctaUrl: orderTrackUrl,
      });
      break;

    case "quote_ready":
      targets.push({
        role: "student",
        recipient: student,
        dedupeSuffix: `quote-ready:${order.id}:${totalPaise}`,
        subject: `Quote Ready for Order #${shortOrder} | ECHO SCRIBE`,
        eyebrow: `QUOTE READY · #${shortOrder}`,
        headline: "Your manual quote is ready",
        intro: `A quote is ready for Order #${shortOrder}. Review the amount and confirm it in My Orders so we can schedule your writer and campus pickup.`,
        highlightLabel: totalPaise > 0 ? "Order Quote" : "Quote Status",
        highlightValue: totalPaise > 0 ? formatInrFromPaise(totalPaise) : "Quote Available",
        highlightBadge: "REVIEW QUOTE",
        rows: baseRows,
        ctaLabel: "Review & Confirm Quote",
        ctaUrl: orderTrackUrl,
      });
      break;

    case "quote_confirmed":
      targets.push({
        role: "student",
        recipient: student,
        dedupeSuffix: `quote-confirmed:${order.id}`,
        subject: `Quote Confirmed — Order #${shortOrder} | ECHO SCRIBE`,
        eyebrow: `QUOTE CONFIRMED · #${shortOrder}`,
        headline: "Quote confirmed — ready for checkout",
        intro: `Your quote for Order #${shortOrder} is confirmed. Complete your advance or full Cashfree payment in My Orders to dispatch a campus runner.`,
        highlightLabel: duePaise > 0 ? "Payable to Start" : "Quote Status",
        highlightValue: duePaise > 0 ? formatInrFromPaise(duePaise) : "Confirmed",
        highlightBadge: "ACTION NEEDED",
        rows: baseRows,
        ctaLabel: "Pay via Cashfree",
        ctaUrl: orderTrackUrl,
      });
      break;

    case "writer_assigned":
      targets.push({
        role: "student",
        recipient: student,
        dedupeSuffix: `writer-assigned-student:${order.id}:${writerId}`,
        subject: `Writer Assigned — Order #${shortOrder} | ECHO SCRIBE`,
        eyebrow: `WRITER MATCHED · #${shortOrder}`,
        headline: "Your verified campus writer is confirmed",
        intro: `${writer?.fullName || "A verified ECHO writer"} has been assigned to Order #${shortOrder}. ${duePaise > 0 ? "Complete your Cashfree payment in My Orders to dispatch runner pickup." : "Your campus runner pickup is ready to proceed."}`,
        rows: [
          ...baseRows,
          ...(writer?.fullName ? [{ label: "Assigned Writer", value: writer.fullName }] : []),
        ],
        ctaLabel: "Open Order Tracker",
        ctaUrl: orderTrackUrl,
      });
      targets.push({
        role: "writer",
        recipient: writer,
        dedupeSuffix: `writer-assigned-writer:${order.id}:${writerId}`,
        subject: `Order #${shortOrder} Assigned to You | ECHO SCRIBE`,
        eyebrow: `NEW ASSIGNMENT · #${shortOrder}`,
        headline: "You have been assigned a new manual",
        intro: `You are confirmed for Order #${shortOrder} (${student?.fullName || "Student"}). Once the campus runner completes student pickup, meet the runner to verify handover.`,
        rows: [
          ...baseRows,
          ...(student?.fullName ? [{ label: "Student", value: student.fullName }] : []),
        ],
        ctaLabel: "Open Writer Workspace",
        ctaUrl: writerUrl,
      });
      break;

    case "runner_assigned":
      targets.push({
        role: "student",
        recipient: student,
        dedupeSuffix: `runner-assigned-student:${order.id}:${primaryRunnerId}`,
        subject: `Runner Assigned for Pickup — Order #${shortOrder} | ECHO SCRIBE`,
        eyebrow: `PICKUP DISPATCHED · #${shortOrder}`,
        headline: "Your campus runner is assigned for pickup",
        intro: `${runner?.fullName || "Your ECHO SCRIBE runner"} has accepted pickup for Order #${shortOrder} at ${pickupSpot}. Keep your 6-digit handover OTP or QR code ready in My Orders when handing over your materials.`,
        highlightLabel: "Handover Stage",
        highlightValue: "Pickup Scheduled",
        highlightBadge: "RUNNER ASSIGNED",
        rows: [
          ...baseRows,
          ...(runner?.fullName ? [{ label: "Assigned Runner", value: runner.fullName }] : []),
          ...(runner?.phone ? [{ label: "Runner Contact", value: runner.phone }] : []),
        ],
        ctaLabel: "View Pickup OTP / QR",
        ctaUrl: orderTrackUrl,
      });
      targets.push({
        role: "runner",
        recipient: runner,
        dedupeSuffix: `runner-assigned-runner:${order.id}:${primaryRunnerId}`,
        subject: `Pickup Task Assigned — Order #${shortOrder} | ECHO SCRIBE`,
        eyebrow: `RUNNER DISPATCH · #${shortOrder}`,
        headline: "Campus pickup task assigned",
        intro: `Head to ${pickupSpot} to collect Order #${shortOrder} from ${student?.fullName || "the student"} and verify the Stage 1 handover code in Runner Dispatch.`,
        rows: [
          ...baseRows,
          ...(student?.fullName ? [{ label: "Student", value: student.fullName }] : []),
          ...(student?.phone ? [{ label: "Student Contact", value: student.phone }] : []),
        ],
        ctaLabel: "Open Runner Dispatch",
        ctaUrl: runnerUrl,
      });
      break;

    case "handover_customer_to_runner": {
      const verifiedAt = formatIstDateTime(
        handovers.find((h: any) => h?.stage === "customer_to_runner")?.verified_at || new Date().toISOString(),
      );
      targets.push({
        role: "student",
        recipient: student,
        dedupeSuffix: `handover-c2r-student:${order.id}`,
        subject: `Your ECHO SCRIBE pickup is confirmed`,
        eyebrow: `STAGE 1 VERIFIED · #${shortOrder}`,
        headline: "Your ECHO SCRIBE pickup is confirmed",
        intro: `${runner?.fullName || "Your ECHO SCRIBE runner"} has collected your manual for Order #${shortOrder} and verified the handover. It is now in safe transit to your writer.`,
        highlightLabel: "Verified Pickup Time (IST)",
        highlightValue: verifiedAt,
        highlightBadge: "PICKUP CONFIRMED",
        rows: [
          ...baseRows,
          ...(runner?.fullName ? [{ label: "Collected By Runner", value: runner.fullName }] : []),
          { label: "Verified At (IST)", value: verifiedAt },
        ],
        ctaLabel: "Track Live Progress",
        ctaUrl: orderTrackUrl,
      });
      if (runner) {
        targets.push({
          role: "runner",
          recipient: runner,
          dedupeSuffix: `handover-c2r-runner:${order.id}`,
          subject: `New manual pickup assigned`,
          eyebrow: `PICKUP ASSIGNED · #${shortOrder}`,
          headline: "New manual pickup assigned",
          intro: `Pickup verified for Order #${shortOrder}. Transport the manual to ${writer?.fullName || "the assigned writer"}.`,
          rows: [
            ...baseRows,
            { label: "Pickup Verified At (IST)", value: verifiedAt },
          ],
          ctaLabel: "Open Runner Dispatch",
          ctaUrl: runnerUrl,
        });
      }
      break;
    }

    case "handover_runner_to_writer": {
      const verifiedAt = formatIstDateTime(
        handovers.find((h: any) => h?.stage === "runner_to_writer")?.verified_at || new Date().toISOString(),
      );
      targets.push({
        role: "student",
        recipient: student,
        dedupeSuffix: `handover-r2w-student:${order.id}`,
        subject: `Manual Delivered to Writer — Order #${shortOrder} | ECHO SCRIBE`,
        eyebrow: `STAGE 2 VERIFIED · #${shortOrder}`,
        headline: "Your manual has reached your writer",
        intro: `${runner?.fullName || "Your ECHO SCRIBE runner"} has safely handed over Order #${shortOrder} to ${writer?.fullName || "your assigned writer"}. Writing will begin shortly.`,
        highlightLabel: "Handover Verified (IST)",
        highlightValue: verifiedAt,
        highlightBadge: "WITH WRITER",
        rows: [
          ...baseRows,
          ...(writer?.fullName ? [{ label: "Assigned Writer", value: writer.fullName }] : []),
          { label: "Verified At (IST)", value: verifiedAt },
        ],
        ctaLabel: "Track Live Progress",
        ctaUrl: orderTrackUrl,
      });
      if (runner) {
        targets.push({
          role: "runner",
          recipient: runner,
          dedupeSuffix: `handover-r2w-runner:${order.id}`,
          subject: `Manual handover to writer recorded`,
          eyebrow: `STAGE 2 VERIFIED · #${shortOrder}`,
          headline: "Manual handover to writer recorded",
          intro: `You have successfully handed over Order #${shortOrder} to ${writer?.fullName || "the writer"}.`,
          rows: [
            ...baseRows,
            { label: "Handed Over At (IST)", value: verifiedAt },
          ],
          ctaLabel: "Open Runner Dispatch",
          ctaUrl: runnerUrl,
        });
      }
      if (writer) {
        targets.push({
          role: "writer",
          recipient: writer,
          dedupeSuffix: `handover-r2w-writer:${order.id}`,
          subject: `Manual successfully handed over to the writer`,
          eyebrow: `STAGE 2 VERIFIED · #${shortOrder}`,
          headline: "Manual successfully handed over to the writer",
          intro: `Order #${shortOrder} from ${student?.fullName || "the student"} has been handed over to you. Writing phase is active.`,
          rows: [
            ...baseRows,
            { label: "Received At (IST)", value: verifiedAt },
          ],
          ctaLabel: "Open Writer Workspace",
          ctaUrl: writerUrl,
        });
      }
      break;
    }

    case "writer_in_progress":
      targets.push({
        role: "student",
        recipient: student,
        dedupeSuffix: `writer-in-progress:${order.id}`,
        subject: `Writing Started on Order #${shortOrder} | ECHO SCRIBE`,
        eyebrow: `IN PROGRESS · #${shortOrder}`,
        headline: "Your writer has started writing",
        intro: `Work is actively underway on Order #${shortOrder}. We will email you again as soon as your manual is ready for return delivery.`,
        highlightLabel: "Order Stage",
        highlightValue: "Writing in Progress",
        highlightBadge: "IN PROGRESS",
        rows: baseRows,
        ctaLabel: "View Order Tracker",
        ctaUrl: orderTrackUrl,
      });
      break;

    case "ready_for_collection":
      targets.push({
        role: "student",
        recipient: student,
        dedupeSuffix: `ready-for-collection-student:${order.id}`,
        subject: `Manual Ready for Return Pickup — Order #${shortOrder} | ECHO SCRIBE`,
        eyebrow: `READY FOR DELIVERY · #${shortOrder}`,
        headline: "Your handwritten manual is finished!",
        intro: `Your writer has completed Order #${shortOrder}. Return pickup by your campus runner is now scheduled.${duePaise > 0 && order.payment_mode !== "cod" ? ` Remember to clear your remaining balance of ${formatInrFromPaise(duePaise)} before final handover.` : ""}`,
        highlightLabel: duePaise > 0 ? "Remaining Balance" : "Completion Status",
        highlightValue: duePaise > 0 ? formatInrFromPaise(duePaise) : "Ready for Pickup",
        highlightBadge: "COMPLETED BY WRITER",
        rows: baseRows,
        ctaLabel: duePaise > 0 && order.payment_mode !== "cod" ? "Pay Balance & Track" : "Track Return Delivery",
        ctaUrl: orderTrackUrl,
      });
      if (runner) {
        targets.push({
          role: "runner",
          recipient: runner,
          dedupeSuffix: `ready-for-collection-runner:${order.id}:${primaryRunnerId}`,
          subject: `Return Pickup Ready — Order #${shortOrder} | ECHO SCRIBE`,
          eyebrow: `RETURN PICKUP · #${shortOrder}`,
          headline: "Finished manual ready for return pickup",
          intro: `The writer has marked Order #${shortOrder} ready for collection. Collect it from the writer, verify Stage 3 handover, and deliver to ${student?.fullName || "the student"} at ${pickupSpot}.`,
          rows: [
            ...baseRows,
            ...(student?.fullName ? [{ label: "Student", value: student.fullName }] : []),
          ],
          ctaLabel: "Open Runner Dispatch",
          ctaUrl: runnerUrl,
        });
      }
      break;

    case "handover_writer_to_runner": {
      const verifiedAt = formatIstDateTime(
        handovers.find((h: any) => h?.stage === "writer_to_runner")?.verified_at || new Date().toISOString(),
      );
      targets.push({
        role: "student",
        recipient: student,
        dedupeSuffix: `handover-w2r-student:${order.id}`,
        subject: `Out for Return Delivery — Order #${shortOrder} | ECHO SCRIBE`,
        eyebrow: `STAGE 3 VERIFIED · #${shortOrder}`,
        headline: "Your finished manual is on the way back!",
        intro: `${runner?.fullName || "Your ECHO SCRIBE runner"} has collected your completed manual for Order #${shortOrder} from the writer and is heading to ${pickupSpot} for delivery.`,
        highlightLabel: "Collected for Return (IST)",
        highlightValue: verifiedAt,
        highlightBadge: "OUT FOR DELIVERY",
        rows: [
          ...baseRows,
          ...(runner?.fullName ? [{ label: "Delivery Runner", value: runner.fullName }] : []),
          ...(runner?.phone ? [{ label: "Runner Contact", value: runner.phone }] : []),
          { label: "Verified At (IST)", value: verifiedAt },
        ],
        ctaLabel: "View Delivery OTP / QR",
        ctaUrl: orderTrackUrl,
      });
      if (writer) {
        targets.push({
          role: "writer",
          recipient: writer,
          dedupeSuffix: `handover-w2r-writer:${order.id}`,
          subject: `Manual collection confirmed`,
          eyebrow: `STAGE 3 VERIFIED · #${shortOrder}`,
          headline: "Manual collection confirmed",
          intro: `Runner ${runner?.fullName || ""} has collected Order #${shortOrder} from you and verified the handover.`,
          rows: [
            ...baseRows,
            { label: "Collected At (IST)", value: verifiedAt },
          ],
          ctaLabel: "Open Writer Workspace",
          ctaUrl: writerUrl,
        });
      }
      if (runner) {
        targets.push({
          role: "runner",
          recipient: runner,
          dedupeSuffix: `handover-w2r-runner:${order.id}`,
          subject: `Manual collected from writer`,
          eyebrow: `STAGE 3 VERIFIED · #${shortOrder}`,
          headline: "Manual collected from writer",
          intro: `You have collected Order #${shortOrder} from the writer. Deliver it to ${student?.fullName || "the student"} at ${pickupSpot}.`,
          rows: [
            ...baseRows,
            { label: "Collected At (IST)", value: verifiedAt },
          ],
          ctaLabel: "Open Runner Dispatch",
          ctaUrl: runnerUrl,
        });
      }
      break;
    }

    case "handover_runner_to_customer": {
      const verifiedAt = formatIstDateTime(
        handovers.find((h: any) => h?.stage === "runner_to_customer")?.verified_at || new Date().toISOString(),
      );
      if (runner) {
        targets.push({
          role: "runner",
          recipient: runner,
          dedupeSuffix: `handover-r2c-runner:${order.id}`,
          subject: `Order delivery confirmed`,
          eyebrow: `STAGE 4 VERIFIED · #${shortOrder}`,
          headline: "Order delivery confirmed",
          intro: `You have delivered Order #${shortOrder} to ${student?.fullName || "the student"} and verified the final handover.`,
          rows: [
            ...baseRows,
            { label: "Delivered At (IST)", value: verifiedAt },
          ],
          ctaLabel: "Open Runner Dispatch",
          ctaUrl: runnerUrl,
        });
      }
      targets.push({
        role: "student",
        recipient: student,
        dedupeSuffix: `handover-r2c-student:${order.id}`,
        subject: `Your ECHO SCRIBE order has been delivered`,
        eyebrow: `DELIVERED · #${shortOrder}`,
        headline: "Your order is successfully delivered. Thank you for choosing ECHO SCRIBE!",
        intro: `Final campus handover for Order #${shortOrder} has been verified at ${pickupSpot}. We hope you loved our campus manual service!`,
        highlightLabel: "Delivered At (IST)",
        highlightValue: verifiedAt,
        highlightBadge: "DELIVERED",
        rows: [
          ...baseRows,
          { label: "Delivered At (IST)", value: verifiedAt },
        ],
        footerNote: "You can view your order receipt, rate your experience, or place a new manual request anytime in My Orders.",
        ctaLabel: "View Order Receipt",
        ctaUrl: orderTrackUrl,
        secondaryLabel: "Rate & Give Feedback",
        secondaryUrl: `https://echoscribe.shop/app/orders?track=${encodeURIComponent(String(order.id))}&feedback=true`,
      });
      break;
    }

    case "cancellation_requested":
      targets.push({
        role: "student",
        recipient: student,
        dedupeSuffix: `cancellation-requested:${order.id}`,
        subject: `Cancellation Request Received — Order #${shortOrder} | ECHO SCRIBE`,
        eyebrow: `CANCELLATION REQUEST · #${shortOrder}`,
        headline: "We received your cancellation request",
        intro: `Your cancellation request for Order #${shortOrder} has been logged for Admin review. We will update your order status and any eligible refund shortly.`,
        rows: baseRows,
        ctaLabel: "View Order Status",
        ctaUrl: orderTrackUrl,
      });
      break;
  }

  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const target of targets) {
    if (!target.recipient?.email) {
      skipped += 1;
      continue;
    }
    if (IN_MEMORY_SENT_KEYS.has(target.dedupeSuffix)) {
      skipped += 1;
      continue;
    }
    const dbClaimed = await claimEmailDedupeKey(target.dedupeSuffix, {
      order_id: order.id,
      event: params.event,
      role: target.role,
    });
    if (!dbClaimed) {
      IN_MEMORY_SENT_KEYS.add(target.dedupeSuffix);
      skipped += 1;
      continue;
    }

    const htmlContent = buildEchoReceiptAndStatusEmailHtml({
      eyebrow: target.eyebrow,
      headline: target.headline,
      recipientName: target.recipient.fullName,
      intro: target.intro,
      highlightLabel: target.highlightLabel,
      highlightValue: target.highlightValue,
      highlightBadge: target.highlightBadge,
      rows: target.rows,
      footerNote: target.footerNote,
      ctaLabel: target.ctaLabel,
      ctaUrl: target.ctaUrl,
      secondaryLabel: target.secondaryLabel,
      secondaryUrl: target.secondaryUrl,
    });

    const textContent = [
      `Hi ${target.recipient.fullName},`,
      "",
      target.headline,
      target.intro,
      "",
      `Order: #${shortOrder}`,
      `Pickup spot: ${pickupSpot}`,
      `Open: ${target.ctaUrl}`,
      "",
      "ECHO SCRIBE — Student to student. On campus.",
    ].join("\n");

    const templateId = resolveBrevoTemplateId(params.event, target.role);
    const templateParams: Record<string, string | number> = {
      recipientName: target.recipient.fullName,
      orderCode: shortOrder,
      orderId: String(order.id),
      event: params.event,
      role: target.role,
      subject: target.subject,
      eyebrow: target.eyebrow,
      headline: target.headline,
      intro: target.intro,
      highlightLabel: target.highlightLabel || "Order Status",
      highlightValue: target.highlightValue || `#${shortOrder}`,
      highlightBadge: target.highlightBadge || "UPDATE",
      pickupLocation: pickupSpot,
      deadline: deadlineLabel || "Standard campus schedule",
      pageCount: pageCount > 0 ? `${pageCount} pages` : "Not specified",
      orderTotal: totalPaise > 0 ? formatInrFromPaise(totalPaise) : "Pending quote",
      balanceDue: duePaise > 0 ? formatInrFromPaise(duePaise) : "Paid / None",
      writerName: writer?.fullName || "Assigned soon",
      runnerName: runner?.fullName || "Assigned soon",
      runnerPhone: runner?.phone || "",
      footerNote: target.footerNote || "",
      ctaLabel: target.ctaLabel,
      ctaUrl: target.ctaUrl,
      secondaryLabel: target.secondaryLabel || "",
      secondaryUrl: target.secondaryUrl || "",
    };

    const res = await executeWithRetry(
      () =>
        sendBrevoEmail({
          brevo,
          toEmail: target.recipient!.email,
          toName: target.recipient!.fullName,
          subject: target.subject,
          htmlContent: templateId ? undefined : htmlContent,
          textContent: templateId ? undefined : textContent,
          templateId,
          templateParams: templateId ? templateParams : undefined,
          replyToEmail: "support@echoscribe.shop",
        }),
      3,
      200,
    );

    if (res.ok) {
      IN_MEMORY_SENT_KEYS.add(target.dedupeSuffix);
      sent += 1;
    } else {
      failed += 1;
    }
  }

  return { sent, skipped, failed };
}
