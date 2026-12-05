export const prerender = false;

const ALLOWED_HOSTNAMES = new Set(["yourbrokerpal.com", "www.yourbrokerpal.com"]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

async function verifyTurnstile(token, request, secret) {
  const hostname = new URL(request.url).hostname.toLowerCase();
  if (!ALLOWED_HOSTNAMES.has(hostname) || !token || token.length > 2048) return false;
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      secret,
      response: token,
      remoteip: request.headers.get("CF-Connecting-IP") || ""
    })
  });
  if (!response.ok) return null;
  const result = await response.json().catch(() => null);
  return result?.success === true &&
    ALLOWED_HOSTNAMES.has(String(result.hostname || "").toLowerCase());
}

export async function POST({ request, locals }) {
  try {
    const env = locals?.runtime?.env ?? {};
    const secret = env.TURNSTILE_SECRET_KEY;
    const db = env.PROPERTY_USAGE_DB;
    if (!secret) return json({ error: "Property Report security verification is not configured. No report was generated." }, 503);
    const token = request.headers.get("x-turnstile-token") || "";
    const verified = await verifyTurnstile(token, request, secret);
    if (verified === null) return json({ error: "Security verification is temporarily unavailable. No report was generated." }, 503);
    if (!verified) return json({ error: "Complete the security check and retry. No report was generated." }, 403);
    if (!db) return json({ error: "Property Report usage database is not configured." }, 503);

    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid report request." }, 400); }
    const reportKey = String(body?.reportKey || "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reportKey)) {
      return json({ error: "Invalid report request key." }, 400);
    }

    const monthKey = new Date().toISOString().slice(0, 7);
    const existing = await db.prepare(
      "SELECT report_key, month_key FROM property_report_requests WHERE report_key = ?"
    ).bind(reportKey).first();
    if (existing?.month_key === monthKey) {
      const count = await db.prepare("SELECT COUNT(*) AS used FROM property_report_requests WHERE month_key = ?").bind(monthKey).first();
      const used = Number(count?.used || 0);
      return json({ ok: true, duplicate: true, reportsUsed: used, limit: 50, remaining: Math.max(0, 50 - used) });
    }

    const reserved = await db.prepare(
      "INSERT INTO property_report_requests (report_key, month_key) SELECT ?, ? WHERE (SELECT COUNT(*) FROM property_report_requests WHERE month_key = ?) < 50 ON CONFLICT(report_key) DO UPDATE SET month_key = excluded.month_key, created_at = CURRENT_TIMESTAMP WHERE property_report_requests.month_key <> excluded.month_key RETURNING report_key"
    ).bind(reportKey, monthKey, monthKey).first();

    if (!reserved) {
      const duplicate = await db.prepare(
        "SELECT report_key FROM property_report_requests WHERE report_key = ? AND month_key = ?"
      ).bind(reportKey, monthKey).first();
      if (duplicate) {
        const count = await db.prepare("SELECT COUNT(*) AS used FROM property_report_requests WHERE month_key = ?").bind(monthKey).first();
        const used = Number(count?.used || 0);
        return json({ ok: true, duplicate: true, reportsUsed: used, limit: 50, remaining: Math.max(0, 50 - used) });
      }
      return json({ error: "The free monthly limit of 50 property reports has been reached. New reports will be available next month.", quotaReached: true, limit: 50 }, 429);
    }

    const count = await db.prepare("SELECT COUNT(*) AS used FROM property_report_requests WHERE month_key = ?").bind(monthKey).first();
    const used = Number(count?.used || 0);
    return json({ ok: true, duplicate: false, reportsUsed: used, limit: 50, remaining: Math.max(0, 50 - used) });
  } catch {
    return json({ error: "The Property Report quota could not be checked. No report was generated." }, 503);
  }
}
