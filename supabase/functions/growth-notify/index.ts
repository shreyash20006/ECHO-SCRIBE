import {
  allowedOrigin,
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
  getAdminAlertEmails,
  getWalletBalancePaise,
  lookupUserContact,
  sendBrevoEmail,
  updateNotificationLog,
} from "../_shared/echoMailer.ts";
import { isWhatsAppConfigured, sendWhatsAppTemplate } from "../_shared/whatsapp.ts";

const UUID_RE = /^[0-9a-f-]{36}$/i;
const MAX_FRESHNESS_MS = 15 * 60 * 1000;

function isFresh(createdAt: unknown): boolean {
  const ts = Date.parse(String(createdAt || ""));
  if (!Number.isFinite(ts)) return false;
  return Math.abs(Date.now() - ts) <= MAX_FRESHNESS_MS;
}

async function sendOnce(params: {
  key: string;
  eventType: string;
  toEmail: string;
  toName: string;
  subject: string;
  htmlContent: string;
  tags?: string[];
}): Promise<boolean> {
  if (!params.toEmail) return false;
  if (!(await claimNotificationKey(params.key, "email", params.eventType, params.toEmail))) {
    return false;
  }
  const res = await sendBrevoEmail({
    toEmail: params.toEmail,
    toName: params.toName,
    subject: params.subject,
    htmlContent: params.htmlContent,
    tags: params.tags,
  });
  await updateNotificationLog(
    params.key,
    res.sent ? "sent" : res.skipped ? "skipped" : "failed",
    res.error,
  );
  return res.sent;
}

async function sendWhatsAppOnce(params: {
  key: string;
  eventType: string;
  toPhone: string;
  templateName: string;
  bodyParams: string[];
}): Promise<boolean> {
  if (!params.toPhone || !isWhatsAppConfigured()) return false;
  if (!(await claimNotificationKey(params.key, "whatsapp", params.eventType, params.toPhone))) {
    return false;
  }
  const res = await sendWhatsAppTemplate({
    to: params.toPhone,
    templateName: params.templateName,
    bodyParams: params.bodyParams,
  });
  await updateNotificationLog(
    params.key,
    res.sent ? "sent" : res.skipped ? "skipped" : "failed",
    res.error,
  );
  return res.sent;
}

async function notifyAdmins(params: {
  keyPrefix: string;
  eventType: string;
  subject: string;
  title: string;
  introText: string;
  rows: Array<{ label: string; value: string; mono?: boolean; href?: string }>;
  ctaUrl?: string;
  ctaLabel?: string;
}) {
  const admins = getAdminAlertEmails();
  for (const adminEmail of admins) {
    await sendOnce({
      key: `${params.keyPrefix}:admin:${adminEmail}`,
      eventType: params.eventType,
      toEmail: adminEmail,
      toName: "ECHO Admin",
      subject: params.subject,
      htmlContent: buildEchoEmailHtml({
        badge: "ADMIN ALERT",
        eyebrow: "ACTION REQUIRED",
        eyebrowColor: "#B6F20D",
        title: params.title,
        greetingName: "Admin",
        introText: params.introText,
        rows: params.rows,
        ctaLabel: params.ctaLabel || "Open Admin Console →",
        ctaUrl: params.ctaUrl || "https://echoscribe.shop/admin",
      }),
      tags: ["admin-alert", params.eventType],
    });
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !allowedOrigin(req.headers.get("Origin"))) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const { user } = await requireUser(req);
    const body = await req.json().catch(() => null);
    const event = String(body?.event ?? "").trim();

    const requireAdmin = async () => {
      const ok = await serviceRpc("finance_actor_is_admin", { p_actor_id: user.id }).catch(() => false);
      return ok === true;
    };

    // ------------------------------------------------------------------
    // 1. MINI-SERVICE BOOKED (user-triggered, verified in DB + freshness)
    // ------------------------------------------------------------------
    if (event === "mini_service_booked") {
      const orderId = String(body?.order_id ?? "").trim();
      if (!UUID_RE.test(orderId)) return json({ error: "Invalid order_id" }, 400, corsFor(req));

      const rows = await serviceRest(
        `mini_service_orders?id=eq.${encodeURIComponent(orderId)}&user_id=eq.${encodeURIComponent(user.id)}&select=id,service_title,price_paise,payment_status,target_deadline,instructions,reference_url,created_at`,
      );
      const order = Array.isArray(rows) ? rows[0] : null;
      if (!order?.id) return json({ error: "Mini-service order not found" }, 404, corsFor(req));
      if (!isFresh(order.created_at)) return json({ ok: true, skipped: "stale" }, 200, corsFor(req));

      const contact = await lookupUserContact(user.id);
      const toEmail = contact?.email || user.email || "";
      const toName = contact?.name || "Student";
      const priceLabel = formatInr(Number(order.price_paise));
      const paidWallet = order.payment_status === "paid_wallet";
      const balancePaise = paidWallet ? await getWalletBalancePaise(user.id) : null;

      await sendOnce({
        key: `mini_svc_booked:${order.id}:student`,
        eventType: "mini_service_booked",
        toEmail,
        toName,
        subject: `Booked: ${order.service_title} (${priceLabel}) | ECHO SCRIBE`,
        htmlContent: buildEchoEmailHtml({
          badge: "SERVICES",
          eyebrow: paidWallet ? "✓ PAID VIA ECHO WALLET" : "REQUEST RECEIVED",
          eyebrowColor: paidWallet ? "#86EFAC" : "#FCD34D",
          title: String(order.service_title),
          greetingName: toName,
          introText: paidWallet
            ? "your booking is confirmed and paid via Echo Wallet. Our team has started reviewing your brief!"
            : "your mini-service request is received. Our team will confirm payment and timeline shortly.",
          highlights: balancePaise !== null
            ? [
              { label: "Amount Debited", value: `-${priceLabel}`, tone: "neutral" },
              { label: "Wallet Balance", value: formatInr(balancePaise), tone: "lime" },
            ]
            : [{ label: "Service Fee", value: priceLabel, tone: "lime" }],
          rows: [
            { label: "Order ID", value: String(order.id).slice(0, 8).toUpperCase(), mono: true },
            { label: "Payment Status", value: paidWallet ? "Paid (Echo Wallet)" : "Pending confirmation" },
            ...(order.target_deadline ? [{ label: "Target Date", value: String(order.target_deadline) }] : []),
            { label: "Submitted At", value: `${formatIstNow()} IST` },
          ],
          ctaLabel: "Track My Service Order →",
          ctaUrl: "https://echoscribe.shop/app/services",
        }),
        tags: ["mini-service", "booked"],
      });

      await notifyAdmins({
        keyPrefix: `mini_svc_booked:${order.id}`,
        eventType: "admin_mini_service_booked",
        subject: `[Admin] Mini-Service: ${order.service_title} (${priceLabel})`,
        title: `${priceLabel} Mini-Service Booking`,
        introText: "a student booked a new mini-service from the hub.",
        rows: [
          { label: "Service", value: String(order.service_title) },
          { label: "Student", value: `${toName} (${toEmail})` },
          { label: "Payment", value: paidWallet ? "Paid via Echo Wallet" : "Pending" },
          { label: "Target Date", value: order.target_deadline || "Not specified" },
          { label: "Instructions", value: String(order.instructions || "").slice(0, 260) },
          ...(order.reference_url ? [{ label: "Reference Link", value: String(order.reference_url), href: String(order.reference_url) }] : []),
        ],
      });

      if (contact?.phone) {
        await sendWhatsAppOnce({
          key: `mini_svc_booked:${order.id}:wa`,
          eventType: "mini_service_booked",
          toPhone: contact.phone,
          templateName: "echo_mini_service_update",
          bodyParams: [toName, String(order.service_title), paidWallet ? "Confirmed (Paid)" : "Request Received"],
        });
      }

      return json({ ok: true }, 200, corsFor(req));
    }

    // ------------------------------------------------------------------
    // 2. MINI-SERVICE DELIVERED (admin-only)
    // ------------------------------------------------------------------
    if (event === "mini_service_delivered") {
      if (!(await requireAdmin())) return json({ error: "Admin access required" }, 403, corsFor(req));
      const orderId = String(body?.order_id ?? "").trim();
      if (!UUID_RE.test(orderId)) return json({ error: "Invalid order_id" }, 400, corsFor(req));

      const rows = await serviceRest(
        `mini_service_orders?id=eq.${encodeURIComponent(orderId)}&select=id,user_id,service_title,deliverable_url,order_status`,
      );
      const order = Array.isArray(rows) ? rows[0] : null;
      if (!order?.id) return json({ error: "Mini-service order not found" }, 404, corsFor(req));

      const contact = await lookupUserContact(String(order.user_id));
      const deliverUrl = String(order.deliverable_url || "https://echoscribe.shop/app/services");
      if (contact?.email) {
        await sendOnce({
          key: `mini_svc_delivered:${order.id}:student`,
          eventType: "mini_service_delivered",
          toEmail: contact.email,
          toName: contact.name,
          subject: `Ready! ${order.service_title} Delivered | ECHO SCRIBE`,
          htmlContent: buildEchoEmailHtml({
            badge: "DELIVERED",
            eyebrow: "✓ READY FOR YOU",
            eyebrowColor: "#86EFAC",
            title: String(order.service_title),
            greetingName: contact.name,
            introText: "great news! Your mini-service deliverable is ready. Click below to open or download it.",
            rows: [
              { label: "Order ID", value: String(order.id).slice(0, 8).toUpperCase(), mono: true },
              { label: "Deliverable Link", value: deliverUrl, href: deliverUrl },
            ],
            ctaLabel: "Open Deliverable →",
            ctaUrl: deliverUrl,
          }),
          tags: ["mini-service", "delivered"],
        });
      }
      if (contact?.phone) {
        await sendWhatsAppOnce({
          key: `mini_svc_delivered:${order.id}:wa`,
          eventType: "mini_service_delivered",
          toPhone: contact.phone,
          templateName: "echo_mini_service_update",
          bodyParams: [contact.name, String(order.service_title), "Completed — Check email/app"],
        });
      }
      return json({ ok: true }, 200, corsFor(req));
    }

    // ------------------------------------------------------------------
    // 3. PAID NOTE PURCHASED (buyer receipt + creator 70% earning alert)
    // ------------------------------------------------------------------
    if (event === "note_purchased") {
      const resourceId = String(body?.resource_id ?? "").trim();
      if (!UUID_RE.test(resourceId)) return json({ error: "Invalid resource_id" }, 400, corsFor(req));

      const pRows = await serviceRest(
        `library_resource_purchases?user_id=eq.${encodeURIComponent(user.id)}&resource_id=eq.${encodeURIComponent(resourceId)}&select=id,price_paise,creator_share_paise,created_at`,
      );
      const purchase = Array.isArray(pRows) ? pRows[0] : null;
      if (!purchase?.id) return json({ error: "Purchase not found" }, 404, corsFor(req));
      if (!isFresh(purchase.created_at)) return json({ ok: true, skipped: "stale" }, 200, corsFor(req));

      const rRows = await serviceRest(
        `library_resources?id=eq.${encodeURIComponent(resourceId)}&select=id,title,subject_name,created_by`,
      );
      const resource = Array.isArray(rRows) ? rRows[0] : null;
      if (!resource?.id) return json({ ok: true }, 200, corsFor(req));

      const buyer = await lookupUserContact(user.id);
      const buyerBal = await getWalletBalancePaise(user.id);
      const priceLabel = formatInr(Number(purchase.price_paise));
      const openUrl = `https://echoscribe.shop/library/resource/${encodeURIComponent(resourceId)}`;

      if (buyer?.email) {
        await sendOnce({
          key: `note_purchase:${purchase.id}:buyer`,
          eventType: "note_purchased",
          toEmail: buyer.email,
          toName: buyer.name,
          subject: `Unlocked: ${resource.title} | ECHO SCRIBE`,
          htmlContent: buildEchoEmailHtml({
            badge: "NOTES STORE",
            eyebrow: "✓ UNLOCKED INSTANTLY",
            eyebrowColor: "#86EFAC",
            title: String(resource.title),
            greetingName: buyer.name,
            introText: "your study material is unlocked permanently! Open or download it anytime from your Library.",
            highlights: buyerBal !== null
              ? [
                { label: "Amount Paid", value: `-${priceLabel}`, tone: "neutral" },
                { label: "Wallet Balance", value: formatInr(buyerBal), tone: "lime" },
              ]
              : [{ label: "Amount Paid", value: priceLabel, tone: "lime" }],
            rows: [
              { label: "Subject", value: String(resource.subject_name || "-") },
              { label: "Purchased At", value: `${formatIstNow()} IST` },
            ],
            ctaLabel: "Open Unlocked PDF →",
            ctaUrl: openUrl,
          }),
          tags: ["notes-store", "buyer"],
        });
      }

      // Creator 70% earning email
      const creatorId = String(resource.created_by || "");
      const creatorShare = Number(purchase.creator_share_paise || 0);
      if (creatorId && creatorId !== user.id && creatorShare > 0) {
        const creator = await lookupUserContact(creatorId);
        const creatorBal = await getWalletBalancePaise(creatorId);
        const earnLabel = formatInr(creatorShare);
        if (creator?.email) {
          await sendOnce({
            key: `note_purchase:${purchase.id}:creator`,
            eventType: "note_creator_earning",
            toEmail: creator.email,
            toName: creator.name,
            subject: `You Earned ${earnLabel}! Note Sold — ${resource.title}`,
            htmlContent: buildEchoEmailHtml({
              badge: "CREATOR 70%",
              eyebrow: "🎉 NOTE SOLD",
              eyebrowColor: "#B6F20D",
              title: `+${earnLabel} Earned!`,
              greetingName: creator.name,
              introText: "a student just unlocked your notes on the ECHO Store. Your 70% creator share has been credited to your Echo Wallet!",
              highlights: creatorBal !== null
                ? [
                  { label: "70% Earning", value: `+${earnLabel}`, tone: "positive" },
                  { label: "Wallet Balance", value: formatInr(creatorBal), tone: "lime" },
                ]
                : [{ label: "70% Earning", value: `+${earnLabel}`, tone: "positive" }],
              rows: [
                { label: "Resource", value: String(resource.title) },
                { label: "Sale Price", value: priceLabel },
              ],
              ctaLabel: "View My Echo Wallet →",
              ctaUrl: "https://echoscribe.shop/app/wallet",
            }),
            tags: ["notes-store", "creator-earning"],
          });
        }
      }

      return json({ ok: true }, 200, corsFor(req));
    }

    // ------------------------------------------------------------------
    // 4. NOTE SUBMITTED FOR REVIEW (contributor + admin alert)
    // ------------------------------------------------------------------
    if (event === "note_submitted") {
      const submissionId = String(body?.submission_id ?? "").trim();
      if (!UUID_RE.test(submissionId)) return json({ error: "Invalid submission_id" }, 400, corsFor(req));

      const rows = await serviceRest(
        `library_contributor_submissions?id=eq.${encodeURIComponent(submissionId)}&user_id=eq.${encodeURIComponent(user.id)}&select=id,title,subject_name,suggested_price_paise,file_url,created_at`,
      );
      const sub = Array.isArray(rows) ? rows[0] : null;
      if (!sub?.id) return json({ error: "Submission not found" }, 404, corsFor(req));
      if (!isFresh(sub.created_at)) return json({ ok: true, skipped: "stale" }, 200, corsFor(req));

      const contact = await lookupUserContact(user.id);
      const toEmail = contact?.email || user.email || "";
      const toName = contact?.name || "Topper";
      const priceLabel = Number(sub.suggested_price_paise || 0) > 0
        ? formatInr(Number(sub.suggested_price_paise))
        : "Free";

      await sendOnce({
        key: `note_submitted:${sub.id}:creator`,
        eventType: "note_submitted",
        toEmail,
        toName,
        subject: `Notes Received for Review: ${sub.title} | ECHO SCRIBE`,
        htmlContent: buildEchoEmailHtml({
          badge: "CREATOR",
          eyebrow: "SUBMITTED FOR REVIEW",
          eyebrowColor: "#FCD34D",
          title: String(sub.title),
          greetingName: toName,
          introText: "thank you for contributing! Our team will verify quality and publish your notes soon. You earn 70% into your Echo Wallet on every paid sale.",
          rows: [
            { label: "Subject", value: String(sub.subject_name || "-") },
            { label: "Suggested Price", value: priceLabel },
          ],
          ctaLabel: "Open Notes Store →",
          ctaUrl: "https://echoscribe.shop/library/store",
        }),
        tags: ["notes-store", "submitted"],
      });

      await notifyAdmins({
        keyPrefix: `note_submitted:${sub.id}`,
        eventType: "admin_note_submitted",
        subject: `[Admin] Note Submission: ${sub.title} (${priceLabel})`,
        title: "New Topper Note Submission",
        introText: "a student submitted notes for review on the ECHO Notes Store.",
        rows: [
          { label: "Title", value: String(sub.title) },
          { label: "Subject", value: String(sub.subject_name || "-") },
          { label: "Creator", value: `${toName} (${toEmail})` },
          { label: "Suggested Price", value: priceLabel },
          ...(sub.file_url ? [{ label: "PDF Link", value: String(sub.file_url), href: String(sub.file_url) }] : []),
        ],
      });

      return json({ ok: true }, 200, corsFor(req));
    }

    // ------------------------------------------------------------------
    // 5. REFERRAL BONUS CREDITED (₹25 Welcome + ₹25 Referrer)
    // ------------------------------------------------------------------
    if (event === "referral_redeemed") {
      const rows = await serviceRest(
        `referral_redemptions?referred_user_id=eq.${encodeURIComponent(user.id)}&select=id,referred_user_id,referrer_user_id,code,bonus_paise,created_at`,
      );
      const red = Array.isArray(rows) ? rows[0] : null;
      if (!red?.id) return json({ ok: true }, 200, corsFor(req));
      if (!isFresh(red.created_at)) return json({ ok: true, skipped: "stale" }, 200, corsFor(req));

      const bonusPaise = Number(red.bonus_paise || 2500);
      const bonusLabel = formatInr(bonusPaise);

      const referred = await lookupUserContact(String(red.referred_user_id));
      const referredBal = await getWalletBalancePaise(String(red.referred_user_id));
      if (referred?.email) {
        await sendOnce({
          key: `referral:${red.id}:referred`,
          eventType: "referral_welcome",
          toEmail: referred.email,
          toName: referred.name,
          subject: `+${bonusLabel} Welcome Bonus Added! | ECHO SCRIBE`,
          htmlContent: buildEchoEmailHtml({
            badge: "REFERRAL",
            eyebrow: "🎁 WELCOME BONUS",
            eyebrowColor: "#B6F20D",
            title: `+${bonusLabel} Echo Credits!`,
            greetingName: referred.name,
            introText: `you successfully applied referral code ${red.code}. Your welcome bonus is now live in your Echo Wallet!`,
            highlights: referredBal !== null
              ? [
                { label: "Bonus Added", value: `+${bonusLabel}`, tone: "positive" },
                { label: "New Balance", value: formatInr(referredBal), tone: "lime" },
              ]
              : [{ label: "Bonus Added", value: `+${bonusLabel}`, tone: "positive" }],
            ctaLabel: "Open Echo Wallet →",
            ctaUrl: "https://echoscribe.shop/app/wallet",
          }),
          tags: ["referral", "welcome"],
        });
      }

      const referrer = await lookupUserContact(String(red.referrer_user_id));
      const referrerBal = await getWalletBalancePaise(String(red.referrer_user_id));
      if (referrer?.email) {
        await sendOnce({
          key: `referral:${red.id}:referrer`,
          eventType: "referral_bonus",
          toEmail: referrer.email,
          toName: referrer.name,
          subject: `You Earned +${bonusLabel}! Friend Used Your Code`,
          htmlContent: buildEchoEmailHtml({
            badge: "REFERRAL",
            eyebrow: "🎉 REFERRAL REWARD",
            eyebrowColor: "#86EFAC",
            title: `+${bonusLabel} Credited!`,
            greetingName: referrer.name,
            introText: `a classmate joined ECHO SCRIBE using your code ${red.code}. Keep sharing in your batch WhatsApp group to earn more!`,
            highlights: referrerBal !== null
              ? [
                { label: "Reward Earned", value: `+${bonusLabel}`, tone: "positive" },
                { label: "New Balance", value: formatInr(referrerBal), tone: "lime" },
              ]
              : [{ label: "Reward Earned", value: `+${bonusLabel}`, tone: "positive" }],
            ctaLabel: "Share & Earn More →",
            ctaUrl: "https://echoscribe.shop/app/refer",
          }),
          tags: ["referral", "reward"],
        });
      }
      if (referrer?.phone) {
        await sendWhatsAppOnce({
          key: `referral:${red.id}:referrer:wa`,
          eventType: "referral_bonus",
          toPhone: referrer.phone,
          templateName: "echo_referral_reward",
          bodyParams: [referrer.name, bonusLabel, referrerBal !== null ? formatInr(referrerBal) : bonusLabel],
        });
      }

      return json({ ok: true }, 200, corsFor(req));
    }

    // ------------------------------------------------------------------
    // 6. CAMPUS AMBASSADOR APPLICATION (applicant + admin alert)
    // ------------------------------------------------------------------
    if (event === "ambassador_applied") {
      const rows = await serviceRest(
        `campus_ambassadors?user_id=eq.${encodeURIComponent(user.id)}&select=id,full_name,college_name,city,course_semester,whatsapp_or_instagram,created_at`,
      );
      const app = Array.isArray(rows) ? rows[0] : null;
      if (!app?.id) return json({ error: "Application not found" }, 404, corsFor(req));
      if (!isFresh(app.created_at)) return json({ ok: true, skipped: "stale" }, 200, corsFor(req));

      const contact = await lookupUserContact(user.id);
      const toEmail = contact?.email || user.email || "";
      const toName = String(app.full_name || contact?.name || "Student");

      await sendOnce({
        key: `ambassador_applied:${app.id}:applicant`,
        eventType: "ambassador_applied",
        toEmail,
        toName,
        subject: "Campus Ambassador Application Received | ECHO SCRIBE",
        htmlContent: buildEchoEmailHtml({
          badge: "AMBASSADOR",
          eyebrow: "APPLICATION RECEIVED",
          eyebrowColor: "#FCD34D",
          title: "We got your application!",
          greetingName: toName,
          introText: "thanks for applying to represent ECHO SCRIBE at your college. Our team will review your profile and reply within 48 hours.",
          rows: [
            { label: "College", value: `${app.college_name}, ${app.city}` },
            { label: "Course", value: String(app.course_semester) },
            { label: "Handle / Group", value: String(app.whatsapp_or_instagram) },
          ],
          ctaLabel: "Check Application Status →",
          ctaUrl: "https://echoscribe.shop/app/refer",
        }),
        tags: ["ambassador", "applied"],
      });

      await notifyAdmins({
        keyPrefix: `ambassador_applied:${app.id}`,
        eventType: "admin_ambassador_applied",
        subject: `[Admin] Ambassador Application: ${toName} (${app.college_name})`,
        title: "New Campus Ambassador Lead",
        introText: "a student applied for the Campus Ambassador program.",
        rows: [
          { label: "Applicant", value: `${toName} (${toEmail})` },
          { label: "College", value: `${app.college_name}, ${app.city}` },
          { label: "Course", value: String(app.course_semester) },
          { label: "WhatsApp / IG", value: String(app.whatsapp_or_instagram) },
        ],
      });

      return json({ ok: true }, 200, corsFor(req));
    }

    // ------------------------------------------------------------------
    // 7. ADMIN-ONLY: AMBASSADOR STATUS UPDATE
    // ------------------------------------------------------------------
    if (event === "ambassador_status_updated") {
      if (!(await requireAdmin())) return json({ error: "Admin access required" }, 403, corsFor(req));
      const applicationId = String(body?.application_id ?? "").trim();
      if (!UUID_RE.test(applicationId)) return json({ error: "Invalid application_id" }, 400, corsFor(req));

      const rows = await serviceRest(
        `campus_ambassadors?id=eq.${encodeURIComponent(applicationId)}&select=id,user_id,full_name,college_name,status`,
      );
      const app = Array.isArray(rows) ? rows[0] : null;
      if (!app?.id) return json({ error: "Application not found" }, 404, corsFor(req));

      const contact = await lookupUserContact(String(app.user_id));
      const refRows = await serviceRest(
        `referral_codes?user_id=eq.${encodeURIComponent(String(app.user_id))}&select=code`,
      ).catch(() => []);
      const code = Array.isArray(refRows) && refRows[0]?.code ? String(refRows[0].code) : "";
      const approved = app.status === "approved";

      if (contact?.email) {
        await sendOnce({
          key: `ambassador_status:${app.id}:${app.status}`,
          eventType: "ambassador_status_updated",
          toEmail: contact.email,
          toName: String(app.full_name || contact.name),
          subject: approved
            ? `Welcome! You're an Official ECHO Campus Ambassador 🎉`
            : "Update on Your ECHO Campus Ambassador Application",
          htmlContent: buildEchoEmailHtml({
            badge: "AMBASSADOR",
            eyebrow: approved ? "✓ APPROVED" : "APPLICATION UPDATE",
            eyebrowColor: approved ? "#86EFAC" : "#FCD34D",
            title: approved ? `Welcome, ${app.full_name}!` : "Thank you for applying",
            greetingName: String(app.full_name || contact.name),
            introText: approved
              ? `congratulations! You are now an official ECHO SCRIBE Campus Ambassador for ${app.college_name}. Share your referral code to earn ₹25 credits on every classmate signup.`
              : `we reviewed your application for ${app.college_name} and cannot approve it right now. You can still earn ₹25 per friend using Refer & Earn!`,
            ...(approved && code
              ? { highlights: [{ label: "Your Referral Code", value: code, tone: "lime" as const }] }
              : {}),
            ctaLabel: "Open Refer & Ambassador Hub →",
            ctaUrl: "https://echoscribe.shop/app/refer",
          }),
          tags: ["ambassador", app.status],
        });
      }
      return json({ ok: true }, 200, corsFor(req));
    }

    // ------------------------------------------------------------------
    // 8. ADMIN-ONLY: WRITER / RUNNER PAYOUT PROCESSED
    // ------------------------------------------------------------------
    if (event === "payout_processed") {
      if (!(await requireAdmin())) return json({ error: "Admin access required" }, 403, corsFor(req));
      const targetUserId = String(body?.user_id ?? "").trim();
      const amountPaise = Math.round(Number(body?.amount_paise ?? 0));
      const utr = String(body?.reference_id ?? "").trim().slice(0, 80);
      const payoutMethod = String(body?.method ?? "UPI").trim().slice(0, 40);
      if (!UUID_RE.test(targetUserId) || !Number.isFinite(amountPaise) || amountPaise <= 0) {
        return json({ error: "Invalid payout details" }, 400, corsFor(req));
      }

      const contact = await lookupUserContact(targetUserId);
      const amountLabel = formatInr(amountPaise);
      if (contact?.email) {
        await sendOnce({
          key: `payout:${targetUserId}:${utr || Date.now()}`,
          eventType: "payout_processed",
          toEmail: contact.email,
          toName: contact.name,
          subject: `Payout Sent: ${amountLabel} | ECHO SCRIBE`,
          htmlContent: buildEchoEmailHtml({
            badge: "PAYOUT",
            eyebrow: "✓ TRANSFERRED",
            eyebrowColor: "#86EFAC",
            title: `${amountLabel} Payout Sent!`,
            greetingName: contact.name,
            introText: "your ECHO SCRIBE payout has been processed to your registered payment account.",
            highlights: [{ label: "Amount Transferred", value: amountLabel, tone: "positive" }],
            rows: [
              { label: "Method", value: payoutMethod },
              ...(utr ? [{ label: "UTR / Reference", value: utr, mono: true }] : []),
              { label: "Date & Time", value: `${formatIstNow()} IST` },
            ],
            ctaLabel: "Open Dashboard →",
            ctaUrl: "https://echoscribe.shop/login",
          }),
          tags: ["payout"],
        });
      }
      return json({ ok: true }, 200, corsFor(req));
    }

    // ------------------------------------------------------------------
    // 9. ADMIN-ONLY: WALLET REFUND / CREDIT ADJUSTMENT
    // ------------------------------------------------------------------
    if (event === "wallet_refund_credited") {
      if (!(await requireAdmin())) return json({ error: "Admin access required" }, 403, corsFor(req));
      const targetUserId = String(body?.user_id ?? "").trim();
      const amountPaise = Math.round(Number(body?.amount_paise ?? 0));
      const reason = String(body?.reason ?? "Wallet refund credited").trim().slice(0, 180);
      const refId = String(body?.reference_id ?? "").trim().slice(0, 80);
      if (!UUID_RE.test(targetUserId) || !Number.isFinite(amountPaise) || amountPaise <= 0) {
        return json({ error: "Invalid refund details" }, 400, corsFor(req));
      }

      const contact = await lookupUserContact(targetUserId);
      const bal = await getWalletBalancePaise(targetUserId);
      const amountLabel = formatInr(amountPaise);
      if (contact?.email) {
        await sendOnce({
          key: `wallet_refund:${targetUserId}:${refId || Date.now()}`,
          eventType: "wallet_refund_credited",
          toEmail: contact.email,
          toName: contact.name,
          subject: `Refund Credited: +${amountLabel} to Your Echo Wallet`,
          htmlContent: buildEchoEmailHtml({
            badge: "REFUND",
            eyebrow: "✓ REFUND PROCESSED",
            eyebrowColor: "#86EFAC",
            title: `+${amountLabel} Credited`,
            greetingName: contact.name,
            introText: `${reason}. The amount is immediately available in your Echo Wallet.`,
            highlights: bal !== null
              ? [
                { label: "Refund Added", value: `+${amountLabel}`, tone: "positive" },
                { label: "New Balance", value: formatInr(bal), tone: "lime" },
              ]
              : [{ label: "Refund Added", value: `+${amountLabel}`, tone: "positive" }],
            rows: [
              ...(refId ? [{ label: "Reference", value: refId, mono: true }] : []),
              { label: "Processed At", value: `${formatIstNow()} IST` },
            ],
            ctaLabel: "View Echo Wallet →",
            ctaUrl: "https://echoscribe.shop/app/wallet",
          }),
          tags: ["wallet-refund"],
        });
      }
      return json({ ok: true }, 200, corsFor(req));
    }

    // ------------------------------------------------------------------
    // 10. WELCOME EMAIL (self-triggered once per user)
    // ------------------------------------------------------------------
    if (event === "welcome_email") {
      const contact = await lookupUserContact(user.id);
      const toEmail = contact?.email || user.email || "";
      const toName = contact?.name || "Student";
      await sendOnce({
        key: `welcome:${user.id}`,
        eventType: "welcome_email",
        toEmail,
        toName,
        subject: "Welcome to ECHO SCRIBE — Your Campus Marketplace!",
        htmlContent: buildEchoEmailHtml({
          badge: "WELCOME",
          eyebrow: "ON CAMPUS · STUDENT POWERED",
          eyebrowColor: "#B6F20D",
          title: "Welcome to ECHO SCRIBE!",
          greetingName: toName,
          introText: "you're all set! Here are 4 quick things you can explore today:",
          rows: [
            { label: "1. Free Digital Library", value: "B.Pharm & B.Tech syllabi, portals & notes", href: "https://echoscribe.shop/library" },
            { label: "2. Echo Wallet", value: "Instant Cashfree top-ups starting ₹10", href: "https://echoscribe.shop/app/wallet" },
            { label: "3. Refer & Earn ₹25", value: "Give ₹25, get ₹25 for every classmate invite", href: "https://echoscribe.shop/app/refer" },
            { label: "4. Mini-Services Hub", value: "Viva Q&A, ATS Resume, Report Formatting & more", href: "https://echoscribe.shop/app/services" },
          ],
          ctaLabel: "Open My Dashboard →",
          ctaUrl: "https://echoscribe.shop/app/wallet",
        }),
        tags: ["welcome"],
      });
      return json({ ok: true }, 200, corsFor(req));
    }

    return json({ error: "Unsupported growth notification event." }, 400, corsFor(req));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please sign in again." }, 401, corsFor(req));
    }
    return json({ error: "Unable to process notification." }, 500, corsFor(req));
  }
});
