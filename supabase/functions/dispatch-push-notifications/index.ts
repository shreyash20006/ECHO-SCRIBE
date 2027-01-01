import {
  chunkArray,
  clearFcmAccessTokenCache,
  constantTimeEqual,
  corsFor,
  env,
  executeWithRetry,
  getFcmAccessToken,
  getFcmServiceAccount,
  json,
  sendFcmMessage,
  serviceKey,
  serviceRest,
  serviceRpc,
  shouldDeliverByPrefs,
  vaultSecretMatches,
} from "../_shared/notifications.ts";

async function isAuthorizedInternalCall(req: Request): Promise<boolean> {
  const internalSecret = env("PUSH_DISPATCH_SECRET");
  const headerSecret = req.headers.get("x-echo-internal-secret") ?? "";
  if (internalSecret && await constantTimeEqual(headerSecret, internalSecret)) {
    return true;
  }
  if (headerSecret && await vaultSecretMatches("push_dispatch", headerSecret)) {
    return true;
  }
  const srvKey = serviceKey();
  const auth = req.headers.get("Authorization") ?? "";
  const apiKey = req.headers.get("apikey") ?? "";
  if (srvKey && auth.startsWith("Bearer ") && await constantTimeEqual(auth.slice(7).trim(), srvKey)) {
    return true;
  }
  if (srvKey && apiKey && await constantTimeEqual(apiKey.trim(), srvKey)) {
    return true;
  }
  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));

  if (!await isAuthorizedInternalCall(req)) {
    return json({ error: "Server authorization required" }, 403, corsFor(req));
  }

  const sa = getFcmServiceAccount();
  if (!sa) {
    return json({
      status: "unconfigured",
      message: "FCM_SERVICE_ACCOUNT_JSON is not configured on the server.",
      processed: 0,
      sent: 0,
      skipped: 0,
      failed: 0,
    }, 503, corsFor(req));
  }

  try {
    const body = await req.json().catch(() => ({}));
    const batchLimit = Math.max(1, Math.min(Number(body?.limit ?? 50) || 50, 200));

    // Mint OAuth access token BEFORE claiming outbox rows so OAuth failures never orphan leased rows.
    let accessToken: string;
    try {
      accessToken = await getFcmAccessToken(sa);
    } catch {
      return json({
        status: "oauth_unavailable",
        error: "Push delivery credentials are temporarily unavailable.",
        processed: 0,
        sent: 0,
        skipped: 0,
        failed: 0,
      }, 503, corsFor(req));
    }

    const claimed = await serviceRpc("claim_pending_push_outbox", {
      p_limit: batchLimit,
      p_lease_seconds: 180,
    });
    const rows = Array.isArray(claimed) ? claimed : [];
    if (rows.length === 0) {
      return json({ status: "idle", processed: 0, sent: 0, skipped: 0, failed: 0 }, 200, corsFor(req));
    }

    const userIds = [...new Set(rows.map((r: any) => String(r.user_id)).filter(Boolean))];
    const prefsByUser = new Map<string, any>();
    const tokensByUser = new Map<string, any[]>();

    for (const idChunk of chunkArray(userIds, 50)) {
      const encodedIds = idChunk.map(id => encodeURIComponent(id)).join(",");
      const [prefsRows, tokenRows] = await Promise.all([
        serviceRest(`notification_preferences?user_id=in.(${encodedIds})&select=*`),
        serviceRest(`user_push_tokens?user_id=in.(${encodedIds})&is_active=eq.true&select=id,user_id,token,platform`),
      ]);
      for (const p of Array.isArray(prefsRows) ? prefsRows : []) {
        prefsByUser.set(String(p.user_id), p);
      }
      for (const t of Array.isArray(tokenRows) ? tokenRows : []) {
        const uid = String(t.user_id);
        tokensByUser.set(uid, [...(tokensByUser.get(uid) ?? []), t]);
      }
    }

    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const chunk of chunkArray(rows, 20)) {
      await Promise.all(
        chunk.map(async (row: any) => {
          const rowId = String(row.id);
          try {
            const prefs = prefsByUser.get(String(row.user_id)) ?? null;
            const allowed = shouldDeliverByPrefs({
              category: String(row.category || "orders"),
              channel: "push",
              isEssential: Boolean(row.is_essential),
              prefs,
            });
            const tokens = tokensByUser.get(String(row.user_id)) ?? [];

            if (!allowed || tokens.length === 0) {
              skipped += 1;
              await serviceRpc("complete_push_outbox_item", {
                p_id: rowId,
                p_status: "skipped",
                p_error: !allowed ? "User opted out of push notifications" : "No active device tokens",
              });
              return;
            }

            let anySent = false;
            let lastError = "";
            let allInvalidTokens = tokens.length > 0;
            let anyPermanentFailure = false;
            let anyRetryableFailure = false;
            for (const tk of tokens) {
              const result = await executeWithRetry(async () => {
                const attemptRes = await sendFcmMessage({
                  sa,
                  accessToken,
                  deviceToken: String(tk.token),
                  title: String(row.title),
                  body: String(row.body),
                  channelId: String(row.channel_id || "echo_orders"),
                  actionUrl: row.action_url,
                  category: String(row.category || "orders"),
                  notificationId: row.notification_id,
                  orderId: row.order_id,
                });
                if (!attemptRes.ok && attemptRes.authExpired) {
                  clearFcmAccessTokenCache();
                  accessToken = await getFcmAccessToken(sa, true);
                }
                return attemptRes;
              });
              if (result.ok) {
                anySent = true;
                allInvalidTokens = false;
              } else {
                lastError = result.error || "FCM delivery failed";
                if (result.invalidToken && tk.id && tk.user_id) {
                  await serviceRpc("mark_push_token_invalid", {
                    p_token_id: String(tk.id),
                    p_expected_user_id: String(tk.user_id),
                    p_reason: result.invalidReason || "unregistered",
                  }).catch(() => undefined);
                } else {
                  allInvalidTokens = false;
                  if (result.permanentFailure) anyPermanentFailure = true;
                  if (result.retryable) anyRetryableFailure = true;
                }
              }
            }

            if (anySent) {
              sent += 1;
              await serviceRpc("complete_push_outbox_item", {
                p_id: rowId,
                p_status: "sent",
                p_error: null,
              });
            } else if (allInvalidTokens) {
              skipped += 1;
              await serviceRpc("complete_push_outbox_item", {
                p_id: rowId,
                p_status: "skipped",
                p_error: "Device push tokens invalidated as unregistered",
              });
            } else {
              failed += 1;
              const terminalStatus = !anyRetryableFailure && anyPermanentFailure ? "dead_letter" : "failed";
              await serviceRpc("complete_push_outbox_item", {
                p_id: rowId,
                p_status: terminalStatus,
                p_error: lastError.slice(0, 300),
              });
            }
          } catch (rowErr) {
            failed += 1;
            const msg = rowErr instanceof Error ? rowErr.message : "Outbox processing failed";
            await serviceRpc("complete_push_outbox_item", {
              p_id: rowId,
              p_status: "failed",
              p_error: msg.slice(0, 300),
            }).catch(() => undefined);
          }
        }),
      );
    }

    return json({
      status: "ok",
      processed: rows.length,
      sent,
      skipped,
      failed,
    }, 200, corsFor(req));
  } catch {
    return json({ error: "Push dispatch failed" }, 500, corsFor(req));
  }
});
