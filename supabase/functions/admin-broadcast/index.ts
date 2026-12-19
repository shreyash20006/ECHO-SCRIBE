import {
  ALLOWED_ORIGINS,
  buildEchoBrandedEmailHtml,
  chunkArray,
  corsFor,
  executeWithRetry,
  getBrevoConfig,
  getFcmAccessToken,
  getFcmServiceAccount,
  json,
  redactEmails,
  requireUser,
  sendBrevoEmail,
  sendFcmMessage,
  serviceRest,
  serviceRpc,
  shouldDeliverByPrefs,
} from "../_shared/notifications.ts";

const VALID_AUDIENCES = new Set([
  "all_users",
  "students",
  "writers",
  "runners",
  "admins",
  "approved_writers",
  "approved_runners",
  "custom_filter",
]);
const VALID_CHANNELS = new Set(["in_app", "push", "push_and_in_app", "email"]);
const VALID_FILTER_ROLES = new Set(["student", "customer", "writer", "runner", "admin"]);
const ALLOWED_PAYLOAD_KEYS = new Set([
  "idempotency_key",
  "audience_type",
  "audience_filter",
  "channel",
  "title",
  "body",
  "action_url",
]);
const ALLOWED_FILTER_KEYS = new Set(["role", "course", "city"]);

function sanitizeActionUrl(rawUrl: unknown): string | null {
  const input = String(rawUrl ?? "").trim();
  if (!input) return null;
  if (!input.startsWith("/") || input.startsWith("//")) return null;
  try {
    const parsed = new URL(input, "https://www.echoscribe.shop");
    if (parsed.origin !== "https://www.echoscribe.shop") return null;
    const p = parsed.pathname || "/";
    const allowed = [
      "/app",
      "/app/orders",
      "/app/orders/new",
      "/app/writer",
      "/app/runner",
      "/app/profile",
      "/app/handover",
      "/admin",
      "/how-it-works",
      "/pricing",
    ];
    if (!allowed.includes(p) && !p.startsWith("/app/application/") && !p.startsWith("/admin/runner-applications/")) {
      return null;
    }
    return `${p}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

function validateAndNormalizeAudienceFilter(
  audienceType: string,
  rawFilter: unknown,
): { ok: true; filter: Record<string, string> } | { ok: false; error: string } {
  if (rawFilter === undefined || rawFilter === null) {
    return { ok: true, filter: {} };
  }
  if (typeof rawFilter !== "object" || Array.isArray(rawFilter)) {
    return { ok: false, error: "Invalid audience_filter object." };
  }
  const entries = Object.entries(rawFilter as Record<string, unknown>);
  for (const [k] of entries) {
    if (!ALLOWED_FILTER_KEYS.has(k)) {
      return { ok: false, error: `Unsupported audience_filter key: ${k}.` };
    }
  }
  if (audienceType !== "custom_filter") {
    const hasValues = entries.some(([, v]) => String(v ?? "").trim().length > 0);
    if (hasValues) {
      return { ok: false, error: "audience_filter is only supported with custom_filter audience." };
    }
    return { ok: true, filter: {} };
  }

  const out: Record<string, string> = {};
  const role = String((rawFilter as Record<string, unknown>).role ?? "").trim().toLowerCase();
  if (role) {
    if (!VALID_FILTER_ROLES.has(role)) {
      return { ok: false, error: "Unsupported role filter." };
    }
    out.role = role;
  }

  for (const field of ["course", "city"] as const) {
    const val = String((rawFilter as Record<string, unknown>)[field] ?? "").trim();
    if (!val) continue;
    if (val.length > 60) {
      return { ok: false, error: `${field} filter must be 60 characters or fewer.` };
    }
    if (/[%_\\\u0000-\u001F\u007F]/.test(val)) {
      return { ok: false, error: `${field} filter contains disallowed wildcard or control characters.` };
    }
    out[field] = val;
  }
  return { ok: true, filter: out };
}

function sanitizeBroadcastSummary(raw: any) {
  if (!raw || typeof raw !== "object") return raw;
  return {
    id: raw.id,
    created_by: raw.created_by,
    idempotency_key: raw.idempotency_key,
    audience_type: raw.audience_type,
    audience_filter: raw.audience_filter,
    channel: raw.channel,
    category: raw.category,
    title: raw.title,
    body: raw.body,
    action_url: raw.action_url,
    status: raw.status,
    total_targets: raw.total_targets,
    sent_count: raw.sent_count,
    delivered_count: raw.delivered_count,
    failed_count: raw.failed_count,
    skipped_count: raw.skipped_count,
    notes: raw.notes,
    created_at: raw.created_at,
    completed_at: raw.completed_at,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !ALLOWED_ORIGINS.has(req.headers.get("Origin")!)) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const { user } = await requireUser(req);
    const isAdmin = await serviceRpc("notification_actor_is_admin", { p_actor_id: user.id });
    if (isAdmin !== true) {
      return json({ error: "Administrator access required." }, 403, corsFor(req));
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Invalid request payload." }, 400, corsFor(req));
    }
    for (const key of Object.keys(body as Record<string, unknown>)) {
      if (!ALLOWED_PAYLOAD_KEYS.has(key)) {
        return json({ error: `Unsupported payload field: ${key}.` }, 400, corsFor(req));
      }
    }

    const idempotencyKey = String(body?.idempotency_key ?? "").trim();
    const audienceType = String(body?.audience_type ?? "").trim();
    const channel = String(body?.channel ?? "").trim();
    const title = String(body?.title ?? "").trim();
    const messageBody = String(body?.body ?? "").trim();
    const actionUrl = sanitizeActionUrl(body?.action_url);

    if (!/^[A-Za-z0-9:_-]{8,128}$/.test(idempotencyKey)) {
      return json({ error: "A valid idempotency key is required." }, 400, corsFor(req));
    }
    if (!VALID_AUDIENCES.has(audienceType) || !VALID_CHANNELS.has(channel)) {
      return json({ error: "Invalid broadcast audience or channel." }, 400, corsFor(req));
    }
    if (title.length < 2 || title.length > 140 || messageBody.length < 2 || messageBody.length > 1000) {
      return json({ error: "Provide a valid broadcast title (2-140 chars) and message (2-1000 chars)." }, 400, corsFor(req));
    }
    if (body?.action_url && !actionUrl) {
      return json({ error: "Destination route must be a valid internal ECHO SCRIBE route." }, 400, corsFor(req));
    }

    const filterCheck = validateAndNormalizeAudienceFilter(audienceType, body?.audience_filter);
    if (!filterCheck.ok) {
      return json({ error: filterCheck.error }, 400, corsFor(req));
    }
    const audienceFilter = filterCheck.filter;

    const wantsInApp = channel === "in_app" || channel === "push_and_in_app";
    const wantsPush = channel === "push" || channel === "push_and_in_app";
    const wantsEmail = channel === "email";

    const fcmSa = wantsPush ? getFcmServiceAccount() : null;
    const brevo = wantsEmail ? getBrevoConfig() : null;

    if (channel === "push" && !fcmSa) {
      return json({
        error: "Android push credentials (FCM_SERVICE_ACCOUNT_JSON) are not configured on the server. Use In-app notification or configure Firebase credentials first.",
      }, 503, corsFor(req));
    }
    if (channel === "email" && !brevo) {
      return json({
        error: "Brevo email credentials (BREVO_API_KEY / BREVO_SENDER_EMAIL) are not configured on the server.",
      }, 503, corsFor(req));
    }

    const runResult = await serviceRpc("begin_admin_broadcast_run", {
      p_actor_id: user.id,
      p_idempotency_key: idempotencyKey,
      p_audience_type: audienceType,
      p_audience_filter: audienceFilter,
      p_channel: channel,
      p_title: title,
      p_body: messageBody,
      p_action_url: actionUrl,
      p_lease_seconds: 120,
    });

    const action = String(runResult?.action || "");
    const broadcast = runResult?.broadcast;

    if (action === "payload_mismatch") {
      return json({ error: "Idempotency key already used with different broadcast parameters." }, 409, corsFor(req));
    }
    if (action === "in_progress") {
      return json({ error: "This broadcast is already in progress. Check broadcast history shortly." }, 409, corsFor(req));
    }
    if (action === "replay") {
      return json({ ...sanitizeBroadcastSummary(broadcast), idempotent_replay: true }, 200, corsFor(req));
    }
    if (!broadcast?.id) {
      return json({ error: "Could not initialize broadcast record." }, 500, corsFor(req));
    }

    let totalTargets = Number(broadcast.total_targets || 0);
    const notes: string[] = [];
    let fatalError = false;
    let finalizedRecord: any = broadcast;

    try {
      const [targetsRaw, existingDeliveriesRaw] = await Promise.all([
        serviceRpc("resolve_broadcast_audience", {
          p_audience_type: audienceType,
          p_audience_filter: audienceFilter,
        }),
        serviceRest(
          `admin_broadcast_deliveries?broadcast_id=eq.${encodeURIComponent(broadcast.id)}&select=user_id,delivery_channel,status`,
        ),
      ]);

      const targets: Array<{ user_id: string; email?: string; full_name?: string }> = Array.isArray(targetsRaw)
        ? targetsRaw
        : [];
      totalTargets = targets.length;

      const settledKeys = new Set<string>();
      for (const d of Array.isArray(existingDeliveriesRaw) ? existingDeliveriesRaw : []) {
        if (d.status === "delivered" || d.status === "sent" || d.status === "skipped") {
          settledKeys.add(`${String(d.user_id)}:${String(d.delivery_channel)}`);
        }
      }

      const userIds = targets.map(t => String(t.user_id)).filter(Boolean);
      const prefsMap = new Map<string, any>();
      const tokenMap = new Map<string, any[]>();

      for (const idChunk of chunkArray(userIds, 50)) {
        const encodedIds = idChunk.map(id => encodeURIComponent(id)).join(",");
        const [prefsChunk, tokensChunk] = await Promise.all([
          serviceRest(`notification_preferences?user_id=in.(${encodedIds})&select=*`),
          wantsPush && fcmSa
            ? serviceRest(`user_push_tokens?user_id=in.(${encodedIds})&is_active=eq.true&select=id,user_id,token,platform`)
            : Promise.resolve([]),
        ]);
        for (const p of Array.isArray(prefsChunk) ? prefsChunk : []) {
          prefsMap.set(String(p.user_id), p);
        }
        for (const tk of Array.isArray(tokensChunk) ? tokensChunk : []) {
          const uid = String(tk.user_id);
          tokenMap.set(uid, [...(tokenMap.get(uid) ?? []), tk]);
        }
      }

      if (wantsPush && !fcmSa) {
        notes.push("Push channel skipped because FCM_SERVICE_ACCOUNT_JSON is not configured on the server.");
      }

      let fcmAccessToken: string | null = null;
      let fcmOAuthFailed = false;
      if (wantsPush && fcmSa) {
        try {
          fcmAccessToken = await getFcmAccessToken(fcmSa);
        } catch {
          fcmOAuthFailed = true;
          notes.push("Push delivery failed because Firebase OAuth token could not be minted.");
        }
      }

      for (const targetChunk of chunkArray(targets, 20)) {
        await Promise.all(
          targetChunk.map(async target => {
            const uid = String(target.user_id);
            const prefs = prefsMap.get(uid) ?? null;

            if (wantsInApp && !settledKeys.has(`${uid}:in_app`)) {
              const allowInApp = shouldDeliverByPrefs({
                category: "announcements",
                channel: "in_app",
                isEssential: false,
                prefs,
              });
              if (!allowInApp) {
                await serviceRest("admin_broadcast_deliveries?on_conflict=broadcast_id,user_id,delivery_channel", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
                  body: JSON.stringify({
                    broadcast_id: broadcast.id,
                    user_id: uid,
                    delivery_channel: "in_app",
                    status: "skipped",
                    error_reason: "User muted announcement notifications",
                  }),
                });
              } else {
                try {
                  await serviceRest("marketplace_notifications?on_conflict=broadcast_id,user_id", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
                    body: JSON.stringify({
                      user_id: uid,
                      title,
                      body: messageBody,
                      category: "announcements",
                      source_type: "admin_broadcast",
                      is_essential: false,
                      action_url: actionUrl || "/app",
                      broadcast_id: broadcast.id,
                      metadata: { audience_type: audienceType },
                    }),
                  });
                  await serviceRest("admin_broadcast_deliveries?on_conflict=broadcast_id,user_id,delivery_channel", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
                    body: JSON.stringify({
                      broadcast_id: broadcast.id,
                      user_id: uid,
                      delivery_channel: "in_app",
                      status: "delivered",
                      error_reason: null,
                    }),
                  });
                } catch (err) {
                  const errMsg = err instanceof Error ? redactEmails(err.message) : "Insert failed";
                  await serviceRest("admin_broadcast_deliveries?on_conflict=broadcast_id,user_id,delivery_channel", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
                    body: JSON.stringify({
                      broadcast_id: broadcast.id,
                      user_id: uid,
                      delivery_channel: "in_app",
                      status: "failed",
                      error_reason: errMsg.slice(0, 240),
                    }),
                  });
                }
              }
            }

            if (wantsPush && !settledKeys.has(`${uid}:push`)) {
              if (!fcmSa) {
                await serviceRest("admin_broadcast_deliveries?on_conflict=broadcast_id,user_id,delivery_channel", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
                  body: JSON.stringify({
                    broadcast_id: broadcast.id,
                    user_id: uid,
                    delivery_channel: "push",
                    status: "skipped",
                    error_reason: "FCM_SERVICE_ACCOUNT_JSON not configured",
                  }),
                });
              } else if (fcmOAuthFailed || !fcmAccessToken) {
                await serviceRest("admin_broadcast_deliveries?on_conflict=broadcast_id,user_id,delivery_channel", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
                  body: JSON.stringify({
                    broadcast_id: broadcast.id,
                    user_id: uid,
                    delivery_channel: "push",
                    status: "failed",
                    error_reason: "Push authentication unavailable",
                  }),
                });
              } else {
                const allowPush = shouldDeliverByPrefs({
                  category: "announcements",
                  channel: "push",
                  isEssential: false,
                  prefs,
                });
                const tokens = tokenMap.get(uid) ?? [];
                if (!allowPush || tokens.length === 0) {
                  await serviceRest("admin_broadcast_deliveries?on_conflict=broadcast_id,user_id,delivery_channel", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
                    body: JSON.stringify({
                      broadcast_id: broadcast.id,
                      user_id: uid,
                      delivery_channel: "push",
                      status: "skipped",
                      error_reason: !allowPush ? "User opted out of push or announcements" : "No active push token",
                    }),
                  });
                } else {
                  let anyDelivered = false;
                  let attempts = 0;
                  let msgId: string | null = null;
                  let lastError = "";
                  for (const tk of tokens) {
                    const res = await executeWithRetry(() =>
                      sendFcmMessage({
                        sa: fcmSa,
                        accessToken: fcmAccessToken!,
                        deviceToken: String(tk.token),
                        title,
                        body: messageBody,
                        channelId: "echo_announcements",
                        actionUrl: actionUrl || "/app",
                        category: "announcements",
                        notificationId: broadcast.id,
                      }),
                    );
                    attempts = Math.max(attempts, res.attempts);
                    if (res.ok) {
                      anyDelivered = true;
                      msgId = res.messageId;
                    } else {
                      lastError = res.error || "Push delivery failed";
                      if (res.invalidToken && tk.id && tk.user_id) {
                        await serviceRpc("mark_push_token_invalid", {
                          p_token_id: String(tk.id),
                          p_expected_user_id: String(tk.user_id),
                          p_reason: res.invalidReason || "unregistered",
                        }).catch(() => undefined);
                      }
                    }
                  }
                  await serviceRest("admin_broadcast_deliveries?on_conflict=broadcast_id,user_id,delivery_channel", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
                    body: JSON.stringify({
                      broadcast_id: broadcast.id,
                      user_id: uid,
                      delivery_channel: "push",
                      status: anyDelivered ? "delivered" : "failed",
                      attempts,
                      provider_message_id: msgId,
                      error_reason: anyDelivered ? null : redactEmails(lastError).slice(0, 240),
                    }),
                  });
                }
              }
            }

            if (wantsEmail && brevo && !settledKeys.has(`${uid}:email`)) {
              const allowEmail = shouldDeliverByPrefs({
                category: "announcements",
                channel: "email",
                isEssential: false,
                prefs,
              });
              const toEmail = String(target.email || "").trim();
              if (!allowEmail || !toEmail) {
                await serviceRest("admin_broadcast_deliveries?on_conflict=broadcast_id,user_id,delivery_channel", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
                  body: JSON.stringify({
                    broadcast_id: broadcast.id,
                    user_id: uid,
                    delivery_channel: "email",
                    status: "skipped",
                    error_reason: !allowEmail ? "User opted out of email or announcements" : "No email address",
                  }),
                });
              } else {
                const res = await executeWithRetry(() =>
                  sendBrevoEmail({
                    brevo,
                    toEmail,
                    toName: target.full_name || undefined,
                    subject: title,
                    textContent: messageBody,
                    htmlContent: buildEchoBrandedEmailHtml({
                      headline: title,
                      message: messageBody,
                      ctaLabel: "Open ECHO SCRIBE ↗",
                      ctaUrl: actionUrl || "/app",
                    }),
                  }),
                );
                await serviceRest("admin_broadcast_deliveries?on_conflict=broadcast_id,user_id,delivery_channel", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
                  body: JSON.stringify({
                    broadcast_id: broadcast.id,
                    user_id: uid,
                    delivery_channel: "email",
                    status: res.ok ? "delivered" : "failed",
                    attempts: res.attempts,
                    provider_message_id: res.ok ? res.messageId : null,
                    error_reason: res.ok ? null : redactEmails(String(res.error || "Email failed")).slice(0, 240),
                  }),
                });
              }
            }
          }),
        );
      }
    } catch {
      fatalError = true;
      notes.push("Broadcast execution encountered an unexpected server error.");
    } finally {
      try {
        finalizedRecord = await serviceRpc("finalize_admin_broadcast", {
          p_broadcast_id: broadcast.id,
          p_total_targets: totalTargets,
          p_notes: notes.length ? notes.join(" ") : null,
          p_force_failed: fatalError,
        });
      } catch {
        // Fallback status safety if finalize RPC itself failed transiently
      }
    }

    if (fatalError) {
      return json({ error: "Unable to dispatch broadcast right now. Check broadcast history before retrying." }, 500, corsFor(req));
    }

    await serviceRest("financial_audit_logs", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        actor_id: user.id,
        action: "admin_broadcast_dispatched",
        entity_type: "admin_broadcast",
        entity_id: String(broadcast.id),
        details: {
          audience_type: audienceType,
          channel,
          total_targets: finalizedRecord?.total_targets ?? totalTargets,
          sent_count: finalizedRecord?.sent_count ?? 0,
          delivered_count: finalizedRecord?.delivered_count ?? 0,
          failed_count: finalizedRecord?.failed_count ?? 0,
          skipped_count: finalizedRecord?.skipped_count ?? 0,
          status: finalizedRecord?.status ?? "completed",
        },
      }),
    }).catch(() => undefined);

    return json(sanitizeBroadcastSummary(finalizedRecord), 200, corsFor(req));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Broadcast failed";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please sign in again." }, 401, corsFor(req));
    }
    return json({ error: "Unable to dispatch broadcast right now. Check server logs and retry." }, 500, corsFor(req));
  }
});
