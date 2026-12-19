import { corsFor, json, serviceKey, serviceRpc } from "../_shared/notifications.ts";

const PAGE_KEY = "echo-connect";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Isolate-level burst protection complementing Postgres rate limiting
const isolateHits = new Map<string, { count: number; resetAt: number }>();

function allowIsolateRequest(tabId: string, limit = 30): boolean {
  const now = Date.now();
  const entry = isolateHits.get(tabId);
  if (!entry || entry.resetAt <= now) {
    if (isolateHits.size > 5000) isolateHits.clear();
    isolateHits.set(tabId, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= limit;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = corsFor(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405, corsHeaders);
  }

  if (!serviceKey()) {
    return json({ error: "ECHO CONNECT backend credentials not configured" }, 503, corsHeaders);
  }

  let body: Record<string, unknown> = {};
  try {
    const rawText = await req.text();
    body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
  } catch {
    return json({ error: "Invalid JSON payload" }, 400, corsHeaders);
  }

  const action = String(body.action ?? "").trim().toLowerCase();
  const pageKey = String(body.page_key ?? "").trim();
  const anonymousTabId = String(body.anonymous_tab_id ?? "").trim();
  const visitId = String(body.visit_id ?? "").trim();

  if (pageKey !== PAGE_KEY) {
    return json({ error: "Unsupported page_key" }, 400, corsHeaders);
  }

  if (action === "total" || action === "metrics") {
    try {
      const total = await serviceRpc("echo_connect_get_visit_total", { p_page_key: PAGE_KEY });
      return json({
        ok: true,
        page_key: PAGE_KEY,
        total_visits: Number(total ?? 0),
      }, 200, corsHeaders);
    } catch {
      return json({ error: "Metrics temporarily unavailable" }, 503, corsHeaders);
    }
  }

  if (!UUID_RE.test(anonymousTabId)) {
    return json({ error: "Invalid anonymous_tab_id" }, 400, corsHeaders);
  }

  if (!allowIsolateRequest(anonymousTabId)) {
    return json({ error: "Rate limit exceeded" }, 429, corsHeaders);
  }

  try {
    if (action === "visit") {
      if (!UUID_RE.test(visitId)) {
        return json({ error: "Invalid visit_id" }, 400, corsHeaders);
      }
      const [total, live] = await Promise.all([
        serviceRpc("echo_connect_register_visit", {
          p_page_key: PAGE_KEY,
          p_visit_id: visitId,
          p_anonymous_tab_id: anonymousTabId,
        }),
        serviceRpc("echo_connect_presence_heartbeat", {
          p_page_key: PAGE_KEY,
          p_anonymous_tab_id: anonymousTabId,
        }),
      ]);
      return json({
        ok: true,
        page_key: PAGE_KEY,
        total_visits: Number(total ?? 0),
        live_now: Number(live ?? 0),
      }, 200, corsHeaders);
    }

    if (action === "heartbeat") {
      const [live, total] = await Promise.all([
        serviceRpc("echo_connect_presence_heartbeat", {
          p_page_key: PAGE_KEY,
          p_anonymous_tab_id: anonymousTabId,
        }),
        serviceRpc("echo_connect_get_visit_total", { p_page_key: PAGE_KEY }),
      ]);
      return json({
        ok: true,
        page_key: PAGE_KEY,
        live_now: Number(live ?? 0),
        total_visits: Number(total ?? 0),
      }, 200, corsHeaders);
    }

    if (action === "release") {
      const live = await serviceRpc("echo_connect_presence_release", {
        p_page_key: PAGE_KEY,
        p_anonymous_tab_id: anonymousTabId,
      });
      return json({
        ok: true,
        page_key: PAGE_KEY,
        live_now: Number(live ?? 0),
      }, 200, corsHeaders);
    }

    return json({ error: "Unsupported action" }, 400, corsHeaders);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Telemetry request failed";
    if (/rate limit/i.test(msg)) {
      return json({ error: "Too many telemetry updates" }, 429, corsHeaders);
    }
    return json({ error: "Unable to process ECHO CONNECT telemetry" }, 500, corsHeaders);
  }
});
