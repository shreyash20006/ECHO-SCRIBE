import {
  ALLOWED_ORIGINS,
  ServiceHttpError,
  buildEchoBrandedEmailHtml,
  chunkArray,
  corsFor,
  env,
  executeWithRetry,
  json,
  redactEmails,
  requireUser,
  sendBrevoEmail,
  serviceKey,
  serviceRest,
  serviceRpc,
} from "../_shared/notifications.ts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_REGISTERED_AUDIENCES = new Set(["all_users", "students", "writers", "runners"]);
const ALLOWED_ACTIONS = new Set(["status", "send_test", "send_campaign", "send_registered_users"]);

function getAdminMailerConfig() {
  const apiKey = env("BREVO_API_KEY");
  const senderEmail = env("BREVO_SENDER_EMAIL") || "no-reply@echoscribe.shop";
  const senderName = env("BREVO_SENDER_NAME") || "Echo Scribe";
  return { apiKey, senderEmail, senderName, configured: Boolean(apiKey) };
}

async function brevoFetch(apiKey: string, path: string, init: RequestInit = {}) {
  const resp = await fetch(`https://api.brevo.com/v3${path}`, {
    ...init,
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const payload = await resp.json().catch(() => null);
  return { ok: resp.ok, status: resp.status, payload };
}

async function verifyAdminActor(userId: string) {
  const isAdmin = await serviceRpc("finance_actor_is_admin", { p_actor_id: userId });
  return isAdmin === true;
}

async function listAuthUsers(): Promise<Array<{ id: string; email: string; fullName: string }>> {
  const url = env("SUPABASE_URL");
  const authAdminKey = env("SUPABASE_SERVICE_ROLE_KEY") || serviceKey();
  if (!url || !authAdminKey) return [];

  const out: Array<{ id: string; email: string; fullName: string }> = [];
  for (let page = 1; page <= 5; page += 1) {
    const resp = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=1000`, {
      headers: {
        apikey: authAdminKey,
        Authorization: `Bearer ${authAdminKey}`,
      },
    });
    if (!resp.ok) break;
    const payload = await resp.json().catch(() => null);
    const users = Array.isArray(payload?.users) ? payload.users : [];
    for (const u of users) {
      const id = String(u?.id || "");
      const email = String(u?.email || "").trim().toLowerCase();
      const metaName = String(
        u?.user_metadata?.full_name || u?.user_metadata?.name || u?.user_metadata?.display_name || "",
      ).trim();
      if (id && EMAIL_RE.test(email)) {
        out.push({ id, email, fullName: metaName });
      }
    }
    if (users.length < 1000) break;
  }
  return out;
}

async function resolveRegisteredUsers(audience: string) {
  const [authUsers, profilesRaw, writersRaw, runnersRaw] = await Promise.all([
    listAuthUsers(),
    serviceRest("profiles?select=id,full_name").catch(() => []),
    audience === "writers" || audience === "students"
      ? serviceRest("writer_applications?status=eq.approved&select=user_id").catch(() => [])
      : Promise.resolve([]),
    audience === "runners" || audience === "students"
      ? serviceRest("delivery_partner_applications?status=eq.approved&select=user_id").catch(() => [])
      : Promise.resolve([]),
  ]);

  const nameById = new Map<string, string>();
  if (Array.isArray(profilesRaw)) {
    for (const row of profilesRaw) {
      const id = String(row?.id || "");
      const name = String(row?.full_name || "").trim();
      if (id && name) nameById.set(id, name);
    }
  }

  const writerIds = new Set(Array.isArray(writersRaw) ? writersRaw.map((r: any) => String(r?.user_id || "")) : []);
  const runnerIds = new Set(Array.isArray(runnersRaw) ? runnersRaw.map((r: any) => String(r?.user_id || "")) : []);

  const seenEmails = new Set<string>();
  const targets: Array<{ userId: string; fullName: string; email: string }> = [];
  for (const u of authUsers) {
    if (seenEmails.has(u.email)) continue;
    if (audience === "writers" && !writerIds.has(u.id)) continue;
    if (audience === "runners" && !runnerIds.has(u.id)) continue;
    if (audience === "students" && (writerIds.has(u.id) || runnerIds.has(u.id))) continue;

    seenEmails.add(u.email);
    targets.push({
      userId: u.id,
      fullName: nameById.get(u.id) || u.fullName,
      email: u.email,
    });
  }
  return targets;
}

function buildComposerHtml(input: Record<string, unknown>, includeUnsubscribe: boolean) {
  const subject = String(input.subject ?? "").trim();
  const headline = String(input.headline ?? subject).trim();
  const message = String(input.message ?? "").trim();
  if (subject.length < 2 || subject.length > 160) {
    return { ok: false as const, error: "Subject must be between 2 and 160 characters." };
  }
  if (headline.length < 2 || headline.length > 160 || message.length < 4 || message.length > 4000) {
    return { ok: false as const, error: "Headline (2-160 chars) and message (4-4000 chars) are required." };
  }
  const html = buildEchoBrandedEmailHtml({
    eyebrow: String(input.eyebrow ?? "Campus service, reimagined"),
    headline,
    message,
    ctaLabel: String(input.cta_label ?? "Join & Register Now ↗"),
    ctaUrl: input.cta_url ?? "https://echoscribe.shop/login",
    secondaryLabel: String(input.secondary_label ?? ""),
    secondaryUrl: input.secondary_url ? String(input.secondary_url) : undefined,
    includeUnsubscribe,
  });
  return { ok: true as const, subject, previewText: String(input.preview_text ?? "").trim(), html };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsFor(req) });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed." }, 405, corsFor(req));
  }
  const origin = req.headers.get("Origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return json({ error: "Origin not allowed." }, 403, corsFor(req));
  }

  try {
    const { user } = await requireUser(req);
    const isAdmin = await verifyAdminActor(user.id);
    if (!isAdmin) {
      return json({ error: "Administrator access required." }, 403, corsFor(req));
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Invalid request payload." }, 400, corsFor(req));
    }

    const action = String((body as Record<string, unknown>).action ?? "status").trim();
    if (!ALLOWED_ACTIONS.has(action)) {
      return json({ error: `Unsupported action: ${action}` }, 400, corsFor(req));
    }

    const mailer = getAdminMailerConfig();
    if (action === "status") {
      if (!mailer.configured) {
        return json(
          {
            configured: false,
            sender_email: mailer.senderEmail,
            sender_name: mailer.senderName,
            remaining_credits: null,
            lists: [],
            templates: [],
            note: "Set BREVO_API_KEY in Supabase Edge Function Secrets to enable direct Brevo sending.",
          },
          200,
          corsFor(req),
        );
      }

      const [accountRes, listsRes, templatesRes] = await Promise.all([
        brevoFetch(mailer.apiKey, "/account"),
        brevoFetch(mailer.apiKey, "/contacts/lists?limit=50&offset=0&sort=desc"),
        brevoFetch(mailer.apiKey, "/smtp/templates?templateStatus=true&limit=50&offset=0"),
      ]);

      const plans = Array.isArray(accountRes.payload?.plan) ? accountRes.payload.plan : [];
      const freeOrSubPlan = plans.find((p: any) => typeof p?.credits === "number" && p?.creditsType === "sendLimit") || plans[0];
      const lists = Array.isArray(listsRes.payload?.lists)
        ? listsRes.payload.lists.map((l: any) => ({
            id: Number(l.id),
            name: String(l.name || `List #${l.id}`),
            unique_subscribers: Number(l.uniqueSubscribers ?? l.totalSubscribers ?? 0),
          }))
        : [];
      const templates = Array.isArray(templatesRes.payload?.templates)
        ? templatesRes.payload.templates.map((t: any) => ({
            id: Number(t.id),
            name: String(t.name || `Template #${t.id}`),
            subject: String(t.subject || ""),
          }))
        : [];

      return json(
        {
          configured: accountRes.ok,
          sender_email: mailer.senderEmail,
          sender_name: mailer.senderName,
          remaining_credits: typeof freeOrSubPlan?.credits === "number" ? freeOrSubPlan.credits : null,
          plan_type: typeof freeOrSubPlan?.type === "string" ? freeOrSubPlan.type : null,
          lists,
          templates,
          ...(accountRes.ok ? {} : { note: String(accountRes.payload?.message || `Brevo returned HTTP ${accountRes.status}`) }),
        },
        200,
        corsFor(req),
      );
    }

    if (!mailer.configured) {
      return json({ error: "BREVO_API_KEY is not configured in Supabase Edge Function Secrets." }, 503, corsFor(req));
    }

    const input = body as Record<string, unknown>;
    const rawTemplateId = Number(input.template_id ?? 0);
    const useTemplate = Number.isInteger(rawTemplateId) && rawTemplateId > 0;

    if (action === "send_test") {
      const testEmail = String(input.test_email ?? "").trim().toLowerCase();
      if (!EMAIL_RE.test(testEmail)) {
        return json({ error: "Enter a valid test recipient email address." }, 400, corsFor(req));
      }

      if (useTemplate) {
        const res = await sendBrevoEmail({
          brevo: mailer,
          toEmail: testEmail,
          templateId: rawTemplateId,
          replyToEmail: mailer.senderEmail,
        });
        if (!res.ok) return json({ error: redactEmails(res.error) }, 502, corsFor(req));
        return json({ ok: true, mode: "template", template_id: rawTemplateId, message_id: res.messageId }, 200, corsFor(req));
      }

      const built = buildComposerHtml(input, false);
      if (!built.ok) return json({ error: built.error }, 400, corsFor(req));

      const res = await sendBrevoEmail({
        brevo: mailer,
        toEmail: testEmail,
        subject: built.subject,
        textContent: String(input.message ?? "").trim(),
        htmlContent: built.html,
        replyToEmail: mailer.senderEmail,
      });
      if (!res.ok) return json({ error: redactEmails(res.error) }, 502, corsFor(req));
      return json({ ok: true, mode: "custom", message_id: res.messageId }, 200, corsFor(req));
    }

    if (action === "send_campaign") {
      const rawListIds = Array.isArray(input.list_ids) ? input.list_ids : [];
      const listIds = Array.from(new Set(rawListIds.map(Number).filter(n => Number.isInteger(n) && n > 0)));
      if (!listIds.length) {
        return json({ error: "Select at least one Brevo contact list." }, 400, corsFor(req));
      }

      let subject = String(input.subject ?? "").trim();
      let previewText = String(input.preview_text ?? "").trim();
      let htmlContent = "";

      if (useTemplate) {
        const tpl = await brevoFetch(mailer.apiKey, `/smtp/templates/${rawTemplateId}`);
        if (!tpl.ok) {
          return json({ error: String(tpl.payload?.message || `Could not load Brevo template #${rawTemplateId}.`) }, 400, corsFor(req));
        }
        if (!subject) subject = String(tpl.payload?.subject || "").trim();
        htmlContent = String(tpl.payload?.htmlContent || "");
        if (!subject || !htmlContent) {
          return json({ error: `Brevo template #${rawTemplateId} is missing a subject or HTML content.` }, 400, corsFor(req));
        }
      } else {
        const built = buildComposerHtml(input, true);
        if (!built.ok) return json({ error: built.error }, 400, corsFor(req));
        subject = built.subject;
        previewText = built.previewText;
        htmlContent = built.html;
      }

      const campaignName = `${subject.slice(0, 80)} (${new Date().toISOString().slice(0, 10)})`;
      const createPayload: Record<string, unknown> = {
        name: campaignName,
        subject,
        sender: { name: mailer.senderName, email: mailer.senderEmail },
        replyTo: mailer.senderEmail,
        recipients: { listIds },
        htmlContent,
        ...(previewText ? { previewText } : {}),
      };

      const created = await brevoFetch(mailer.apiKey, "/emailCampaigns", {
        method: "POST",
        body: JSON.stringify(createPayload),
      });
      const campaignId = Number(created.payload?.id ?? 0);
      if (!created.ok || !campaignId) {
        return json({ error: String(created.payload?.message || `Brevo campaign creation failed (HTTP ${created.status}).`) }, 502, corsFor(req));
      }

      const sentNow = await brevoFetch(mailer.apiKey, `/emailCampaigns/${campaignId}/sendNow`, {
        method: "POST",
      });
      if (!sentNow.ok) {
        return json(
          {
            error: String(sentNow.payload?.message || `Campaign #${campaignId} created as draft, but sendNow failed (HTTP ${sentNow.status}).`),
            campaign_id: campaignId,
          },
          502,
          corsFor(req),
        );
      }

      return json(
        {
          ok: true,
          campaign_id: campaignId,
          campaign_name: campaignName,
          list_ids: listIds,
          status: "sent",
        },
        200,
        corsFor(req),
      );
    }

    // action === "send_registered_users"
    const audience = String(input.registered_audience ?? "all_users").trim();
    if (!VALID_REGISTERED_AUDIENCES.has(audience)) {
      return json({ error: "Choose a valid registered user group." }, 400, corsFor(req));
    }

    let builtSubject = "";
    let builtHtml = "";
    const rawMsg = String(input.message ?? "").trim();
    if (!useTemplate) {
      const built = buildComposerHtml(input, false);
      if (!built.ok) return json({ error: built.error }, 400, corsFor(req));
      builtSubject = built.subject;
      builtHtml = built.html;
    }

    const targets = await resolveRegisteredUsers(audience);
    let deliveredCount = 0;
    let failedCount = 0;

    for (const batch of chunkArray(targets, 10)) {
      await Promise.all(
        batch.map(async target => {
          const res = await executeWithRetry(() =>
            sendBrevoEmail({
              brevo: mailer,
              toEmail: target.email,
              toName: target.fullName || undefined,
              ...(useTemplate
                ? { templateId: rawTemplateId }
                : { subject: builtSubject, textContent: rawMsg, htmlContent: builtHtml }),
              replyToEmail: mailer.senderEmail,
            }),
          );
          if (res.ok) deliveredCount += 1;
          else failedCount += 1;
        }),
      );
    }

    return json(
      {
        ok: true,
        audience,
        total_targets: targets.length,
        delivered_count: deliveredCount,
        failed_count: failedCount,
      },
      200,
      corsFor(req),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please log in again." }, 401, corsFor(req));
    }
    if (error instanceof ServiceHttpError) {
      return json({ error: `Admin verification failed (${error.status}${error.pgCode ? `: ${error.pgCode}` : ""}).` }, 500, corsFor(req));
    }
    return json({ error: "Unable to process Brevo mailer request." }, 500, corsFor(req));
  }
});
