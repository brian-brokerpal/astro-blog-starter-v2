import test from "node:test";
import assert from "node:assert/strict";
import { handlePublicLeadRequest } from "../src/lib/public-lead-proxy.js";

const origin = "https://yourbrokerpal.com";
const endpoint = "https://yourbrokerpal-los--dscr.pages.dev/api/public-leads";
const env = { LOS_PUBLIC_LEADS_URL: endpoint };
const validPayload = { firstName: "Ada", lastName: "Lovelace" };

function makeRequest(body = JSON.stringify(validPayload), extraHeaders = {}) {
  const headers = new Headers({
    Origin: origin,
    "Content-Type": "application/json; charset=utf-8"
  });
  for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);
  return new Request("https://yourbrokerpal.com/api/public-leads", {
    method: "POST",
    headers,
    body
  });
}

function okFetch(payload = { ok: true }) {
  return async () => new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}

test("rejects requests without the exact production origin", async () => {
  const request = new Request("https://yourbrokerpal.com/api/public-leads", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(validPayload)
  });
  let calls = 0;
  const response = await handlePublicLeadRequest(request, env, async () => { calls++; return okFetch()(); });
  assert.equal(response.status, 403);
  assert.equal(calls, 0);
});

test("rejects unapproved origins before contacting the LOS", async () => {
  let calls = 0;
  const response = await handlePublicLeadRequest(
    makeRequest(undefined, { Origin: "https://preview.yourbrokerpal.com" }),
    env,
    async () => { calls++; return okFetch()(); }
  );
  assert.equal(response.status, 403);
  assert.equal(calls, 0);
});

test("accepts application/json with charset parameters", async () => {
  const response = await handlePublicLeadRequest(makeRequest(), env, okFetch());
  assert.equal(response.status, 200);
});

test("rejects non-JSON content types", async () => {
  const response = await handlePublicLeadRequest(
    makeRequest(JSON.stringify(validPayload), { "content-type": "application/x-www-form-urlencoded" }),
    env,
    okFetch()
  );
  assert.equal(response.status, 415);
});

test("rejects declared bodies larger than 12 KB", async () => {
  const response = await handlePublicLeadRequest(
    makeRequest("{}", { "content-length": "12001" }),
    env,
    okFetch()
  );
  assert.equal(response.status, 413);
});

test("rejects streamed bodies larger than 12 KB without a content-length header", async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("x".repeat(12001)));
      controller.close();
    }
  });
  const request = new Request("https://yourbrokerpal.com/api/public-leads", {
    method: "POST",
    headers: { Origin: origin, "content-type": "application/json" },
    body: stream,
    duplex: "half"
  });
  const response = await handlePublicLeadRequest(request, env, okFetch());
  assert.equal(response.status, 413);
});

test("accepts a valid JSON object at the 12 KB boundary", async () => {
  const emptyBody = JSON.stringify({ value: "" });
  const body = JSON.stringify({ value: "x".repeat(12000 - new TextEncoder().encode(emptyBody).byteLength) });
  assert.equal(new TextEncoder().encode(body).byteLength, 12000);
  const response = await handlePublicLeadRequest(makeRequest(body), env, okFetch());
  assert.equal(response.status, 200);
});

test("rejects malformed JSON", async () => {
  const response = await handlePublicLeadRequest(makeRequest("{broken"), env, okFetch());
  assert.equal(response.status, 400);
});

test("rejects arrays, null, and primitive JSON values", async () => {
  for (const body of ["[]", "null", "42", '"text"']) {
    const response = await handlePublicLeadRequest(makeRequest(body), env, okFetch());
    assert.equal(response.status, 400, body);
  }
});

test("fails closed when the LOS endpoint is not configured", async () => {
  let calls = 0;
  const response = await handlePublicLeadRequest(makeRequest(), {}, async () => { calls++; return okFetch()(); });
  assert.equal(response.status, 503);
  assert.equal(calls, 0);
});

test("rejects HTTP, unapproved hosts, and unexpected paths", async () => {
  for (const value of [
    "http://yourbrokerpal-los--dscr.pages.dev/api/public-leads",
    "https://example.com/api/public-leads",
    "https://yourbrokerpal-los--dscr.pages.dev/other",
    "https://user:pass@yourbrokerpal-los--dscr.pages.dev/api/public-leads",
    "https://yourbrokerpal-los--dscr.pages.dev/api/public-leads?debug=1"
  ]) {
    let calls = 0;
    const response = await handlePublicLeadRequest(
      makeRequest(),
      { LOS_PUBLIC_LEADS_URL: value },
      async () => { calls++; return okFetch()(); }
    );
    assert.equal(response.status, 503, value);
    assert.equal(calls, 0, value);
  }
});

test("forwards valid inquiries only to the approved LOS endpoint", async () => {
  let captured;
  const response = await handlePublicLeadRequest(makeRequest(), env, async (url, options) => {
    captured = { url, options };
    return okFetch()();
  });
  assert.equal(response.status, 200);
  assert.equal(captured.url, endpoint);
  assert.equal(captured.options.method, "POST");
  assert.equal(captured.options.redirect, "manual");
  assert.deepEqual(JSON.parse(captured.options.body), validPayload);
  assert.equal(captured.options.headers.origin, origin);
});

test("does not follow upstream redirects", async () => {
  let calls = 0;
  const response = await handlePublicLeadRequest(makeRequest(), env, async () => {
    calls++;
    return new Response("", { status: 302, headers: { location: "https://example.com" } });
  });
  assert.equal(response.status, 502);
  assert.equal(calls, 1);
});

test("rejects unexpected upstream content types and malformed JSON", async () => {
  const html = await handlePublicLeadRequest(makeRequest(), env, async () =>
    new Response("<html>Access</html>", { status: 200, headers: { "content-type": "text/html" } })
  );
  assert.equal(html.status, 502);

  const malformed = await handlePublicLeadRequest(makeRequest(), env, async () =>
    new Response("{bad", { status: 200, headers: { "content-type": "application/json" } })
  );
  assert.equal(malformed.status, 502);
});

test("preserves JSON upstream error statuses", async () => {
  const response = await handlePublicLeadRequest(makeRequest(), env, async () =>
    new Response(JSON.stringify({ error: "Invalid Turnstile token." }), {
      status: 400,
      headers: { "content-type": "application/json" }
    })
  );
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "Invalid Turnstile token." });
});

test("forwards only the Cloudflare-observed client IP", async () => {
  let captured;
  await handlePublicLeadRequest(
    makeRequest(undefined, { "CF-Connecting-IP": "203.0.113.8", "X-Forwarded-For": "198.51.100.9" }),
    env,
    async (_url, options) => { captured = options; return okFetch()(); }
  );
  assert.equal(captured.headers["CF-Connecting-IP"], "203.0.113.8");
  assert.equal(Object.hasOwn(captured.headers, "X-Forwarded-For"), false);
});

test("returns no-store JSON headers", async () => {
  const response = await handlePublicLeadRequest(makeRequest(), env, okFetch());
  assert.match(response.headers.get("content-type"), /^application\/json/i);
  assert.equal(response.headers.get("cache-control"), "no-store");
});
