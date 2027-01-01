import { env } from "../_shared/cashfree.ts";
import { sendWhatsAppText } from "../_shared/whatsapp.ts";

/**
 * Public-safe ECHO SCRIBE knowledge base for two-way WhatsApp AI replies.
 * STRICT SAFETY: Contains ONLY public policies, services, pricing & links.
 * Never includes admin revenue, order counts, user PII, emails, or secrets.
 */
const PUBLIC_ECHO_KNOWLEDGE = [
  "ECHO SCRIBE (https://echoscribe.shop) — Student-powered campus marketplace.",
  "- LOGIN / SIGN-UP: Google, Microsoft, Email+Password, or 8-digit Email OTP at https://echoscribe.shop/login (NO phone/SMS OTP login).",
  "- HANDWRITTEN MANUALS: Standard text ₹5/page, Diagram/Practical ₹10/page, Campus delivery ₹15 (Express <48h +25%, 30% Cashfree advance; ECHO10 gives 10% off ≥ ₹299). Submit course, pages, deadline & pickup location + upload reference PDFs (NOT blank manual). Once writer accepts & 30% advance clears, runner pickup auto-dispatches with expiring QR/OTP handovers. Order: https://echoscribe.shop/app/orders/new",
  "- ECHO WALLET: Top up ₹10 to ₹5,000 via Cashfree UPI/cards with instant email receipt at https://echoscribe.shop/app/wallet. Spend on Notes Store & Mini-Services.",
  "- MINI-SERVICES (https://echoscribe.shop/services): Viva Q&A Pack ₹99 (24 hrs), ATS Resume Review & Rewrite ₹149 (24–48 hrs), Project Report Formatting ₹199 (48 hrs), SOP/LOR Polish ₹299 (48–72 hrs), 1:1 Mock Interview ₹399 (scheduled).",
  "- DIGITAL LIBRARY & NOTES STORE (https://echoscribe.shop/library): Semester-wise B.Pharm & B.Tech free notes, PYQs & lab guides. Creators keep 70% on paid notes.",
  "- 1:1 MENTORSHIP (https://echoscribe.shop/mentorship): Book free or paid slots via Cashfree. Instant Google Meet link + email confirmation to student & mentor + 30-min reminder email.",
  "- OPPORTUNITIES & ROADMAPS: Verified internships/hackathons at https://echoscribe.shop/opportunities; B.Pharm & B.Tech roadmaps at https://echoscribe.shop/roadmap.",
  "- REFERRAL BONUS: Invite friends & get ₹25 Echo Credits each at https://echoscribe.shop/ambassador.",
  "- EARN ON CAMPUS: Become a Writer (https://echoscribe.shop/join/writer) or Runner (https://echoscribe.shop/join/delivery-partner).",
  "- TERMS & REFUNDS (https://echoscribe.shop/terms#refunds): Submitting a request is not a confirmed order. Cancellations & Cashfree refunds are reviewed by Admin based on order stage and sent back to the original payment method. Account deletion: /app/profile#account-settings.",
  "- SUPPORT: Raise a ticket at https://echoscribe.shop/app/support or email support@echoscribe.shop.",
].join("\n");

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyMetaSignature(rawBody: string, signatureHeader: string | null, appSecret: string): Promise<boolean> {
  if (!appSecret) return false; // Fail closed: never accept unsigned webhooks in production
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;

  const expectedHex = signatureHeader.slice("sha256=".length).trim().toLowerCase();
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
  const computedHex = [...new Uint8Array(sigBuf)]
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
  return timingSafeEqual(computedHex, expectedHex);
}

async function generatePublicAiReply(userMessage: string): Promise<string> {
  const groqKey = env("GROQ_API_KEY");
  const fallback =
    "Hi! Welcome to ECHO SCRIBE 👋\n\n" +
    "• Manuals & Quotes: https://echoscribe.shop/app/orders/new\n" +
    "• Free Notes & PYQs: https://echoscribe.shop/library\n" +
    "• Mini-Services (₹99+): https://echoscribe.shop/services\n" +
    "• 1:1 Mentorship: https://echoscribe.shop/mentorship\n" +
    "• Need help? https://echoscribe.shop/app/support or support@echoscribe.shop";

  if (!groqKey) return fallback;

  const model = env("GROQ_MODEL") || "openai/gpt-oss-120b";
  const prompt = [
    "You are ECHO SCRIBE's friendly WhatsApp Support Assistant.",
    "Reply ONLY using the public ECHO SCRIBE facts below. If asked about personal order status, refunds, account data, or payments, tell the student politely to check https://echoscribe.shop/app/orders or raise a ticket at https://echoscribe.shop/app/support (NEVER invent order statuses, amounts, or refund approvals).",
    "Format cleanly for WhatsApp: short, warm, max 4–5 crisp lines, plain text (NO markdown headings or tables), include 1–2 exact helpful links. Match the student's language (English or Hinglish).",
    "",
    PUBLIC_ECHO_KNOWLEDGE,
    "",
    `STUDENT WHATSAPP MESSAGE: ${userMessage.slice(0, 800)}`,
  ].join("\n");

  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${groqKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.35,
        max_tokens: 320,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return fallback;
    const data = await res.json().catch(() => null);
    const reply = String(data?.choices?.[0]?.message?.content || "").trim();
    return reply ? reply.slice(0, 1200) : fallback;
  } catch {
    return fallback;
  }
}

Deno.serve(async (req: Request) => {
  // 1) Meta webhook verification handshake (GET)
  if (req.method === "GET") {
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode") ?? "";
    const token = url.searchParams.get("hub.verify_token") ?? "";
    const challenge = url.searchParams.get("hub.challenge") ?? "";
    const expectedToken = env("WHATSAPP_VERIFY_TOKEN");

    if (mode === "subscribe" && expectedToken && timingSafeEqual(token, expectedToken)) {
      return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    return new Response("Verification failed", { status: 403 });
  }

  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  // 2) Verify Meta HMAC-SHA256 signature when WHATSAPP_APP_SECRET is configured
  const rawBody = await req.text();
  const appSecret = env("WHATSAPP_APP_SECRET");
  const sigHeader = req.headers.get("x-hub-signature-256");
  const validSig = await verifyMetaSignature(rawBody, sigHeader, appSecret);
  if (!validSig) {
    return new Response("Invalid signature", { status: 401 });
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  if (payload?.object !== "whatsapp_business_account" || !Array.isArray(payload?.entry)) {
    return new Response("EVENT_IGNORED", { status: 200 });
  }

  // Process incoming text messages safely (delivery status events return 200 immediately)
  for (const entry of payload.entry) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      if (change?.field !== "messages") continue;
      const value = change?.value;
      const messages = Array.isArray(value?.messages) ? value.messages : [];
      const incomingPhoneId = typeof value?.metadata?.phone_number_id === "string"
        ? value.metadata.phone_number_id
        : undefined;

      for (const msg of messages) {
        if (msg?.type !== "text") continue;
        const from = String(msg?.from || "").trim();
        const text = String(msg?.text?.body || "").trim();
        if (!from || !text) continue;

        const replyText = await generatePublicAiReply(text);
        await sendWhatsAppText({
          to: from,
          body: replyText,
          phoneNumberId: incomingPhoneId,
        }).catch(() => undefined);
      }
    }
  }

  // Always respond 200 quickly so Meta doesn't retry storm
  return new Response("EVENT_RECEIVED", { status: 200 });
});
