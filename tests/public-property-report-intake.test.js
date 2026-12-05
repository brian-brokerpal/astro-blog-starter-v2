import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const form = await readFile(new URL('../src/pages/tools/property-report.astro', import.meta.url), 'utf8');
const proxy = await readFile(new URL('../src/pages/api/public-leads.ts', import.meta.url), 'utf8');
const contact = await readFile(new URL('../src/pages/contact.astro', import.meta.url), 'utf8');

test('public Census route does not expose diagnostic endpoints or runtime exception details', async () => {
  const census = await readFile(new URL('../src/pages/api/census.json.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(census, /diagnostic|tract-list|bodyPreview|censusApiKeyAvailable/);
  assert.doesNotMatch(census, /error instanceof Error \? error\.message/);
});

test('public valuation route does not return raw provider or database exception details', async () => {
  const valuation = await readFile(new URL('../src/pages/api/property-valuation.json.ts', import.meta.url), 'utf8');
  assert.match(valuation, /Please retry later\. No valuation was returned\./);
  assert.doesNotMatch(valuation, /error instanceof Error \? error\.message/);
});

test('Property Report retries reuse a key and successful submissions rotate it', () => {
  assert.match(form, /sessionStorage\.getItem\(reportSubmissionStorageKey\)/);
  assert.match(form, /sessionStorage\.setItem\(reportSubmissionStorageKey,key\)/);
  assert.match(form, /let reportSubmissionKey=getReportSubmissionKey\(\)/);
  assert.match(form, /submissionKey:reportSubmissionKey/);
  assert.match(form, /if\(!response\.ok\)throw[\s\S]*?reportSubmissionKey=createReportSubmissionKey\(\)/);
});

test('Property Report inquiries arrive as structured Property Report leads', () => {
  assert.match(form, /leadType:'property_report_request'/);
  for (const field of ['propertyAddress', 'propertyCity', 'propertyState', 'propertyZip', 'propertyType', 'purchasePrice', 'monthlyMarketRent']) {
    assert.match(form, new RegExp(field + ':'));
  }
  assert.match(form, /pattern="\[0-9\]\{5\}\(-\?\[0-9\]\{4\}\)\?"/);
  assert.match(form, /valid 5-digit or ZIP\+4 code/);
});

test('website proxy enforces a streamed body limit and forwards the parsed key unchanged', () => {
  assert.match(proxy, /request\.headers\.get\('Origin'\)/);
  assert.match(proxy, /origin !== 'https:\/\/yourbrokerpal\.com'/);
  assert.match(proxy, /typeof body !== 'object' \|\| Array\.isArray\(body\)/);
  assert.match(proxy, /readLimitedJson\(request, 12000\)/);
  assert.match(proxy, /total > maxBytes/);
  assert.match(proxy, /body: JSON\.stringify\(body\)/);
  assert.match(proxy, /request\.headers\.get\('CF-Connecting-IP'\)/);
  assert.match(proxy, /headers\['CF-Connecting-IP'\] = clientIp/);
  assert.doesNotMatch(proxy, /await request\.json\(\)/);
});

test('Contact form creates a Lead Center financing inquiry with consent separated', () => {
  assert.match(contact, /id="contact-form"/);
  assert.match(contact, /leadType:'financing'/);
  assert.match(contact, /campaign:'Website Contact Form'/);
  assert.match(contact, /websitePath:'\/contact'/);
  assert.match(contact, /submissionKey,turnstileToken/);
  assert.match(contact, /emailMarketingConsent:data\.get\('emailMarketingConsent'\)==='on'/);
  assert.match(contact, /data\.get\('emailMarketingConsent'\)==='on'&&!email/);
  assert.match(contact, /Please provide an email address or phone number/);
  assert.match(contact, /sessionStorage\.getItem\(storageKey\)/);
  assert.match(contact, /submissionKey=newKey\(\)/);
  assert.match(contact, /not consent to automated marketing calls or text messages/i);
  assert.match(contact, /PUBLIC_TURNSTILE_SITE_KEY/);
});



test('website inquiry permission wording matches the LOS contact-consent records', () => {
  const financingConsent = 'By submitting, you ask Broker Pal to contact you about this inquiry using the contact information you provide. This is not consent to automated marketing calls or text messages.';
  const propertyReportConsent = 'By submitting, you ask Broker Pal to contact you about this property report and related financing inquiry. This is not consent to automated marketing calls or text messages.';
  assert.ok(contact.includes(financingConsent));
  assert.ok(form.includes(propertyReportConsent));
  assert.match(contact, /emailMarketingConsent:data\.get\('emailMarketingConsent'\)==='on'/);
  assert.match(form, /emailMarketingConsent:data\.get\('emailMarketingConsent'\)==='on'/);
  assert.match(contact, /leadType:'financing'/);
  assert.match(form, /leadType:'property_report_request'/);
});


test('RentCast valuation requires a Turnstile-verified report key before cache lookup or provider quota reservation', async () => {
  const valuation = await readFile(new URL('../src/pages/api/property-valuation.json.ts', import.meta.url), 'utf8');
  const quota = await readFile(new URL('../src/pages/api/property-report-quota.json.ts', import.meta.url), 'utf8');
  const page = await readFile(new URL('../src/pages/tools/property-report.astro', import.meta.url), 'utf8');

  assert.ok(quota.includes('TURNSTILE_SECRET_KEY'));
  assert.ok(quota.includes('verifyTurnstile(token, request, secret)'));
  const verifyAt = quota.indexOf('const verified = await verifyTurnstile');
  const reportReservationAt = quota.indexOf('INSERT INTO property_report_requests');
  assert.ok(verifyAt >= 0 && reportReservationAt > verifyAt, 'Turnstile must be verified before a report slot is reserved');

  const reportKeyAt = valuation.indexOf('SELECT report_key FROM property_report_requests');
  const cacheAt = valuation.indexOf('SELECT response_json FROM rentcast_valuation_cache');
  const providerReservationAt = valuation.indexOf('INSERT INTO rentcast_monthly_usage');
  assert.ok(reportKeyAt >= 0 && cacheAt > reportKeyAt && providerReservationAt > reportKeyAt, 'an active report key must be checked before cache lookup or provider quota reservation');

  assert.ok(page.includes('id="report-quota-turnstile"'));
  assert.ok(page.includes('renderReportQuotaTurnstile()'));
  assert.ok(page.includes("'x-turnstile-token':challengeToken"));
  assert.ok(page.includes('Complete the security check above before generating your free property report.'));
});


test('public report generation is Turnstile-verified and hard-capped at 50 reports per UTC month', async () => {
  const page = await readFile(new URL('../src/pages/tools/property-report.astro', import.meta.url), 'utf8');
  const quota = await readFile(new URL('../src/pages/api/property-report-quota.json.ts', import.meta.url), 'utf8');
  const migration = await readFile(new URL('../migrations/0002_public_property_report_cap.sql', import.meta.url), 'utf8');
  const valuation = await readFile(new URL('../src/pages/api/property-valuation.json.ts', import.meta.url), 'utf8');

  assert.ok(quota.includes('TURNSTILE_SECRET_KEY'));
  assert.ok(quota.includes('verifyTurnstile(token, request, secret)'));
  assert.ok(quota.includes('WHERE (SELECT COUNT(*) FROM property_report_requests WHERE month_key = ?) < 50'));
  assert.ok(quota.includes('COUNT(*) AS used'));
  assert.ok(migration.includes('property_report_requests'));
  assert.ok(migration.includes('month_key TEXT NOT NULL'));
  assert.ok(valuation.includes('property_report_requests WHERE report_key = ? AND month_key = ?'));
  assert.ok(page.includes('/api/property-report-quota.json'));
  assert.ok(page.includes('reportKey})'));
  assert.ok(page.includes('of 50 free reports remain this month'));

  const quotaCallAt = page.indexOf("fetch('/api/property-report-quota.json'");
  const publicLookupAt = page.indexOf("getJsonp('https://geocoding.geo.census.gov");
  assert.ok(quotaCallAt >= 0 && publicLookupAt > quotaCallAt, 'quota must be reserved before public-data research begins');
});
