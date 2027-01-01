import {
  allowedOrigin,
  corsFor,
  env,
  json,
  requireUser,
  secretApiKey,
  serviceRest,
} from "../_shared/cashfree.ts";

const ALLOWED_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const MAX_FILES_PER_SCAN = 3;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024; // 12 MB inline limit per scan
const BUCKET = "order-references";

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function normalizeMime(mime: string, path: string): string {
  const clean = mime.trim().toLowerCase();
  if (clean === "image/jpg") return "image/jpeg";
  if (ALLOWED_MIME.has(clean)) return clean;
  const lower = path.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return "";
}

function encodeStoragePath(objectPath: string): string {
  return objectPath.split("/").map(encodeURIComponent).join("/");
}

async function downloadOwnedReference(objectPath: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  const url = env("SUPABASE_URL");
  const key = secretApiKey();
  if (!url || !key) throw new Error("Supabase storage configuration missing.");

  const headers = new Headers();
  headers.set("apikey", key);
  if (!key.startsWith("sb_secret_")) headers.set("Authorization", `Bearer ${key}`);

  const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${encodeStoragePath(objectPath)}`, {
    method: "GET",
    headers,
  });
  if (!res.ok) {
    throw new Error(`Could not read reference file (${res.status}).`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  const contentType = res.headers.get("content-type") || "";
  return { bytes: buf, contentType };
}

function extractInteractionsText(data: any): string {
  if (!data) return "";
  if (typeof data.output_text === "string" && data.output_text.trim()) return data.output_text.trim();
  if (typeof data.outputText === "string" && data.outputText.trim()) return data.outputText.trim();
  if (Array.isArray(data.steps)) {
    const texts: string[] = [];
    for (const step of data.steps) {
      if (Array.isArray(step?.content)) {
        for (const block of step.content) {
          if (block?.type === "text" && typeof block?.text === "string") texts.push(block.text);
        }
      } else if (typeof step?.text === "string") {
        texts.push(step.text);
      }
    }
    if (texts.length > 0) return texts.join("\n").trim();
  }
  if (Array.isArray(data.outputs)) {
    const parts = data.outputs
      .map((o: any) => (typeof o?.text === "string" ? o.text : typeof o?.content === "string" ? o.content : ""))
      .filter(Boolean);
    if (parts.length > 0) return parts.join("\n").trim();
  }
  return "";
}

async function fetchLiveUnitRates(): Promise<{ textRateRupees: number; diagramRateRupees: number; deliveryRupees: number; advancePct: number }> {
  const defaults = { textRateRupees: 5, diagramRateRupees: 10, deliveryRupees: 15, advancePct: 30 };
  try {
    const [financeRows, ruleRows] = await Promise.all([
      serviceRest("marketplace_finance_settings?id=eq.true&select=base_rate_per_page_paise,runner_fee_paise,advance_percent&limit=1").catch(() => []),
      serviceRest("pricing_rules?active=eq.true&select=rule_key,amount_per_page").catch(() => []),
    ]);
    const fin = Array.isArray(financeRows) ? financeRows[0] : null;
    if (fin) {
      if (Number(fin.base_rate_per_page_paise) > 0) defaults.textRateRupees = Number(fin.base_rate_per_page_paise) / 100;
      if (Number(fin.runner_fee_paise) >= 0) defaults.deliveryRupees = Number(fin.runner_fee_paise) / 100;
      if (Number(fin.advance_percent) > 0) defaults.advancePct = Number(fin.advance_percent);
    }
    if (Array.isArray(ruleRows)) {
      for (const r of ruleRows) {
        if ((r.rule_key === "diagram_page" || r.rule_key === "diagram_per_page") && Number(r.amount_per_page) > 0) {
          defaults.diagramRateRupees = Number(r.amount_per_page);
        }
      }
    }
  } catch {
    // Keep clean defaults
  }
  return defaults;
}

const SCAN_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    text_pages: {
      type: "integer",
      description: "Estimated handwritten A4 pages containing mostly text, headings, code, or formulas.",
    },
    diagram_pages: {
      type: "integer",
      description: "Estimated handwritten A4 pages requiring diagrams, circuits, chemical structures, charts, or dense tables.",
    },
    estimated_handwritten_pages: {
      type: "integer",
      description: "Total recommended handwritten A4 pages (text_pages + diagram_pages).",
    },
    detected_subject: {
      type: "string",
      description: "Likely academic subject or topic title detected from the uploaded material.",
    },
    complexity: {
      type: "string",
      enum: ["Easy", "Standard", "Heavy Diagrams"],
      description: "Overall handwriting and diagram complexity level.",
    },
    summary: {
      type: "string",
      description: "One concise sentence summarizing the uploaded reference material and page estimate.",
    },
    writing_tip: {
      type: "string",
      description: "One short practical instruction the student can attach for the campus writer.",
    },
  },
  required: [
    "text_pages",
    "diagram_pages",
    "estimated_handwritten_pages",
    "detected_subject",
    "complexity",
    "summary",
    "writing_tip",
  ],
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !allowedOrigin(req.headers.get("Origin"))) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const { user } = await requireUser(req);
    const geminiKey = env("GEMINI_API_KEY");
    if (!geminiKey) {
      return json(
        { error: "Gemini API is not configured yet. Add GEMINI_API_KEY in Supabase Edge Function secrets." },
        503,
        corsFor(req),
      );
    }

    const body = await req.json().catch(() => null);
    const rawFiles = Array.isArray(body?.files) ? body.files : [];
    if (rawFiles.length === 0) {
      return json({ error: "Upload at least one PDF or image reference file first." }, 400, corsFor(req));
    }
    if (rawFiles.length > MAX_FILES_PER_SCAN) {
      return json({ error: `Select up to ${MAX_FILES_PER_SCAN} reference files per AI scan.` }, 400, corsFor(req));
    }

    // Strict ownership & path-traversal check: students may ONLY scan their own uploaded objects
    const userPrefix = `${user.id}/`;
    const targets: Array<{ path: string; mime: string; name: string }> = [];
    for (const f of rawFiles) {
      const objectPath = String(f?.path ?? "").trim();
      const name = String(f?.name ?? "reference").trim().slice(0, 120);
      if (!objectPath || !objectPath.startsWith(userPrefix) || objectPath.includes("..") || objectPath.includes("\\")) {
        return json({ error: "Unauthorized reference file path." }, 403, corsFor(req));
      }
      const mime = normalizeMime(String(f?.mime ?? ""), objectPath);
      if (!mime) {
        return json({ error: `Unsupported file type for AI scan: ${name}. Use PDF, JPG, PNG, or WEBP.` }, 400, corsFor(req));
      }
      targets.push({ path: objectPath, mime, name });
    }

    const inputParts: Array<Record<string, unknown>> = [];
    let totalBytes = 0;

    for (const t of targets) {
      const downloaded = await downloadOwnedReference(t.path);
      totalBytes += downloaded.bytes.byteLength;
      if (totalBytes > MAX_TOTAL_BYTES) {
        return json(
          { error: "Total file size exceeds 12 MB for instant AI scan. Keep fewer or smaller files selected." },
          413,
          corsFor(req),
        );
      }
      const mime = normalizeMime(downloaded.contentType, t.path) || t.mime;
      const b64 = uint8ToBase64(downloaded.bytes);
      if (mime === "application/pdf") {
        inputParts.push({ type: "document", data: b64, mime_type: "application/pdf" });
      } else {
        inputParts.push({ type: "image", data: b64, mime_type: mime });
      }
    }

    inputParts.push({
      type: "text",
      text: [
        "You are ECHO SCRIBE's academic manual estimator for Indian B.Pharm, B.Tech, and college practical manuals.",
        "Carefully inspect the uploaded PDF(s)/image(s) and estimate how many A4 handwritten pages a student writer will need to copy this material cleanly (handwriting takes ~1.1x–1.3x the space of compact printed text).",
        "Count diagram_pages for pages containing diagrams, circuits, chemical structures, flowcharts, graphs, or large tables.",
        "Ensure estimated_handwritten_pages = max(1, text_pages + diagram_pages).",
        "Return ONLY valid JSON matching the requested schema.",
      ].join(" "),
    });

    const model = env("GEMINI_MODEL") || "gemini-helium";
    const geminiRes = await fetch("https://generativelanguage.googleapis.com/v1/interactions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": geminiKey,
      },
      body: JSON.stringify({
        model,
        input: inputParts,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: SCAN_RESPONSE_SCHEMA,
        },
      }),
      signal: AbortSignal.timeout(45_000),
    });

    const geminiData = await geminiRes.json().catch(() => null);
    if (!geminiRes.ok) {
      const msg = String(geminiData?.error?.message || `Gemini API HTTP ${geminiRes.status}`).slice(0, 220);
      return json({ error: msg }, geminiRes.status === 429 ? 429 : 502, corsFor(req));
    }

    const rawText = extractInteractionsText(geminiData);
    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return json({ error: "Gemini returned an unreadable estimate. You can still enter pages manually." }, 502, corsFor(req));
    }

    const textPages = Math.max(0, Math.min(500, Math.round(Number(parsed?.text_pages ?? 0))));
    const diagramPages = Math.max(0, Math.min(500, Math.round(Number(parsed?.diagram_pages ?? 0))));
    const totalPages = Math.max(
      1,
      Math.min(500, Math.round(Number(parsed?.estimated_handwritten_pages ?? textPages + diagramPages))),
    );
    const normalizedTextPages = textPages + diagramPages > 0 ? textPages : totalPages;
    const complexity = ["Easy", "Standard", "Heavy Diagrams"].includes(String(parsed?.complexity))
      ? String(parsed.complexity)
      : diagramPages >= 3
        ? "Heavy Diagrams"
        : "Standard";

    // Deterministic server-side estimate from live ECHO SCRIBE rates (LLM never decides pricing!)
    const rates = await fetchLiveUnitRates();
    const writingSubtotalRupees = Math.max(
      25,
      Math.round(normalizedTextPages * rates.textRateRupees + diagramPages * rates.diagramRateRupees),
    );
    const estimatedTotalRupees = writingSubtotalRupees + rates.deliveryRupees;
    const estimatedAdvanceRupees = Math.ceil((estimatedTotalRupees * rates.advancePct) / 100);

    return json(
      {
        ok: true,
        model,
        scanned_files: targets.length,
        text_pages: normalizedTextPages,
        diagram_pages: diagramPages,
        estimated_handwritten_pages: totalPages,
        detected_subject: String(parsed?.detected_subject || "Academic Manual").slice(0, 120),
        complexity,
        summary: String(parsed?.summary || "Scanned uploaded reference material.").slice(0, 260),
        writing_tip: String(parsed?.writing_tip || "Keep neat headings and margins.").slice(0, 200),
        pricing: {
          text_rate_rupees: rates.textRateRupees,
          diagram_rate_rupees: rates.diagramRateRupees,
          delivery_fee_rupees: rates.deliveryRupees,
          advance_percent: rates.advancePct,
          writing_subtotal_rupees: writingSubtotalRupees,
          estimated_total_rupees: estimatedTotalRupees,
          estimated_advance_rupees: estimatedAdvanceRupees,
        },
      },
      200,
      corsFor(req),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Scan failed";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please sign in again." }, 401, corsFor(req));
    }
    return json({ error: "Unable to scan reference files right now. You can enter page count manually." }, 500, corsFor(req));
  }
});
