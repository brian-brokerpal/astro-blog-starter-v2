const PRODUCTION_ORIGIN = "https://yourbrokerpal.com";
const MAX_BODY_BYTES = 12_000;
const ALLOWED_UPSTREAM_HOSTS = new Set([
  "los.yourbrokerpal.com",
  "yourbrokerpal-los--dscr.pages.dev"
]);

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

function approvedUpstream(value) {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      !ALLOWED_UPSTREAM_HOSTS.has(url.hostname.toLowerCase()) ||
      url.pathname !== "/api/public-leads" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.port && url.port !== "443")
    ) return null;
    return url.toString();
  } catch {
    return null;
  }
}

async function readLimitedJson(request) {
  if (!request.body) return { ok: false, status: 400 };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        try { await reader.cancel(); } catch {}
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, value: JSON.parse(text) };
  } catch {
    try { await reader.cancel(); } catch {}
    return { ok: false, status: 400 };
  } finally {
    try { reader.releaseLock(); } catch {}
  }
}

export async function handlePublicLeadRequest(request, env = {}, fetchImpl = fetch) {
  if (request.headers.get("Origin") !== PRODUCTION_ORIGIN) {
    return jsonResponse(403, { error: "Request origin is not allowed." });
  }

  const contentType = request.headers.get("content-type") || "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    return jsonResponse(415, { error: "Expected a website inquiry submission." });
  }

  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (!Number.isFinite(parsedLength) || parsedLength < 0) {
      return jsonResponse(400, { error: "Invalid submission." });
    }
    if (parsedLength > MAX_BODY_BYTES) {
      return jsonResponse(413, { error: "Submission is too large." });
    }
  }

  const parsed = await readLimitedJson(request);
  if (!parsed.ok) {
    return jsonResponse(parsed.status, {
      error: parsed.status === 413 ? "Submission is too large." : "Invalid submission."
    });
  }
  const body = parsed.value;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse(400, { error: "Invalid submission." });
  }

  const upstream = String(env.LOS_PUBLIC_LEADS_URL || "").trim();
  if (!upstream) {
    return jsonResponse(503, { error: "Secure inquiry intake is not configured yet." });
  }
  const destination = approvedUpstream(upstream);
  if (!destination) {
    return jsonResponse(503, { error: "Secure inquiry intake is not configured correctly." });
  }

  const headers = {
    "content-type": "application/json",
    "origin": PRODUCTION_ORIGIN
  };
  const clientIp = request.headers.get("CF-Connecting-IP");
  if (clientIp) headers["CF-Connecting-IP"] = clientIp;

  try {
    const response = await fetchImpl(destination, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "manual"
    });

    if (response.status >= 300 && response.status < 400) {
      return jsonResponse(502, { error: "The inquiry service returned an unexpected redirect." });
    }

    const responseType = response.headers.get("content-type") || "";
    if (!/^application\/json(?:\s*;|$)/i.test(responseType)) {
      return jsonResponse(502, { error: "The inquiry service returned an unexpected response." });
    }

    let payload;
    try {
      payload = JSON.parse(await response.text());
    } catch {
      return jsonResponse(502, { error: "The inquiry service returned an invalid response." });
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return jsonResponse(502, { error: "The inquiry service returned an invalid response." });
    }

    return jsonResponse(response.status, payload);
  } catch {
    return jsonResponse(502, { error: "The inquiry service is temporarily unavailable. Please try again." });
  }
}
