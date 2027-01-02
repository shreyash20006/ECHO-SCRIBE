import {
  allowedOrigin,
  corsFor,
  env,
  json,
  publishableKey,
  secretApiKey,
  serviceRest,
} from "../_shared/cashfree.ts";

const UUID_RE = /^[0-9a-f-]{36}$/i;
const BUCKET = "order-references";
const SIGNED_TTL_SECONDS = 300; // 5 minutes

async function optionalUser(req: Request): Promise<{ id: string } | null> {
  const url = env("SUPABASE_URL");
  const apiKey = publishableKey();
  const authorization = req.headers.get("Authorization") ?? "";
  if (!url || !apiKey || !authorization.startsWith("Bearer ")) return null;
  try {
    const res = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: apiKey, Authorization: authorization },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.id === "string" ? { id: data.id } : null;
  } catch {
    return null;
  }
}

async function isLibraryAdmin(userId: string): Promise<boolean> {
  try {
    const rows = await serviceRest(
      `rpc/finance_actor_is_admin`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ p_actor_id: userId }),
      },
    );
    return rows === true;
  } catch {
    return false;
  }
}

function buildEmbedUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
    if (parsed.hostname.includes("drive.google.com") || parsed.hostname.includes("docs.google.com")) {
      const matchPath = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
      const fileId = matchPath ? matchPath[1] : parsed.searchParams.get("id") || "";
      return fileId ? `https://drive.google.com/file/d/${fileId}/preview` : url;
    }
    return null;
  } catch {
    return null;
  }
}

function encodeStoragePath(objectPath: string): string {
  return objectPath.split("/").map(encodeURIComponent).join("/");
}

async function createSignedLibraryUrl(storagePath: string): Promise<string | null> {
  // STRICT prefix enforcement: sign ONLY paths starting with "library/"
  if (!storagePath || !storagePath.startsWith("library/") || storagePath.includes("..") || storagePath.includes("\\")) {
    return null;
  }
  const url = env("SUPABASE_URL");
  const key = secretApiKey();
  if (!url || !key) return null;

  const headers = new Headers({ "Content-Type": "application/json" });
  headers.set("apikey", key);
  if (!key.startsWith("sb_secret_")) headers.set("Authorization", `Bearer ${key}`);

  const res = await fetch(`${url}/storage/v1/object/sign/${BUCKET}/${encodeStoragePath(storagePath)}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ expiresIn: SIGNED_TTL_SECONDS }),
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const signedPath = typeof data?.signedURL === "string" ? data.signedURL : typeof data?.signedUrl === "string" ? data.signedUrl : "";
  if (!signedPath) return null;
  return signedPath.startsWith("http") ? signedPath : `${url}/storage/v1${signedPath}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !allowedOrigin(req.headers.get("Origin"))) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const body = await req.json().catch(() => null);
    const action = String(body?.action ?? "get_access").trim();
    const user = await optionalUser(req);

    // Admin-only endpoint to inspect file_url / storage_path for AdminLibraryManagement
    if (action === "list_admin_links") {
      if (!user) return json({ error: "Authentication required." }, 401, corsFor(req));
      const admin = await isLibraryAdmin(user.id);
      if (!admin) return json({ error: "Admin access required." }, 403, corsFor(req));
      const rows = await serviceRest(
        "library_resources?select=id,file_url,storage_path,hosting_provider&order=created_at.desc&limit=300",
      );
      return json({ items: Array.isArray(rows) ? rows : [] }, 200, corsFor(req));
    }

    const resourceId = String(body?.resource_id ?? "").trim();
    if (!UUID_RE.test(resourceId)) {
      return json({ error: "Invalid resource ID." }, 400, corsFor(req));
    }

    const rows = await serviceRest(
      `library_resources?id=eq.${encodeURIComponent(resourceId)}&select=id,title,hosting_provider,file_url,storage_path,is_premium,price_paise,is_published,created_by&limit=1`,
    );
    const resource = Array.isArray(rows) ? rows[0] : null;
    if (!resource?.id) {
      return json({ error: "Resource not found." }, 404, corsFor(req));
    }

    const isAdmin = user ? await isLibraryAdmin(user.id) : false;
    const isUploader = Boolean(user && resource.created_by && String(resource.created_by) === user.id);

    // Unpublished resources visible only to admin or uploader
    if (!resource.is_published && !isAdmin && !isUploader) {
      return json({ error: "Resource not found." }, 404, corsFor(req));
    }

    const isPaid = Boolean(resource.is_premium && Number(resource.price_paise || 0) > 0);
    let canAccess = !isPaid || isAdmin || isUploader;
    let accessReason: string = !isPaid ? "free" : isAdmin ? "admin" : isUploader ? "uploader" : "locked";

    if (!canAccess && user) {
      const purchaseRows = await serviceRest(
        `library_resource_purchases?user_id=eq.${encodeURIComponent(user.id)}&resource_id=eq.${encodeURIComponent(resourceId)}&select=id&limit=1`,
      ).catch(() => []);
      if (Array.isArray(purchaseRows) && purchaseRows.length > 0) {
        canAccess = true;
        accessReason = "purchased";
      }
    }

    if (!canAccess) {
      return json(
        {
          can_access: false,
          requires_auth: !user,
          requires_purchase: true,
          price_paise: Number(resource.price_paise || 0),
          reason: "locked",
        },
        403,
        corsFor(req),
      );
    }

    const storagePath = String(resource.storage_path ?? "").trim();
    const rawUrl = String(resource.file_url ?? "").trim();

    if (storagePath || resource.hosting_provider === "supabase_storage") {
      if (!storagePath.startsWith("library/")) {
        return json({ error: "Invalid library storage path." }, 403, corsFor(req));
      }
      const signedUrl = await createSignedLibraryUrl(storagePath);
      if (!signedUrl) {
        return json({ error: "Unable to generate secure download link." }, 502, corsFor(req));
      }
      return json(
        {
          can_access: true,
          reason: accessReason,
          hosting_provider: "supabase_storage",
          file_url: signedUrl,
          embed_url: signedUrl,
          expires_in: SIGNED_TTL_SECONDS,
        },
        200,
        corsFor(req),
      );
    }

    if (!rawUrl.startsWith("https://")) {
      return json({ error: "Invalid resource link configuration." }, 400, corsFor(req));
    }

    return json(
      {
        can_access: true,
        reason: accessReason,
        hosting_provider: resource.hosting_provider || "external_link",
        file_url: rawUrl,
        embed_url: buildEmbedUrl(rawUrl),
        expires_in: null,
      },
      200,
      corsFor(req),
    );
  } catch {
    return json({ error: "Unable to authorize resource access right now." }, 500, corsFor(req));
  }
});
