import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const studio = await readFile(new URL('../src/pages/realtor-studio.astro', import.meta.url), 'utf8');
const profile = await readFile(new URL('../src/pages/realtor/[slug].astro', import.meta.url), 'utf8');
const investor = await readFile(new URL('../src/pages/investor-zone.astro', import.meta.url), 'utf8');

test('Realtor Studio submits through the shared public lead intake with agent attribution', () => {
  assert.match(studio, /id="agentLead"/);
  assert.match(studio, /data-page="\/realtor-studio"/);
  assert.match(studio, /leadType:'financing'/);
  assert.match(studio, /fetch\('\/api\/public-leads'/);
  for (const field of ['agentName', 'agentEmail', 'agentPage']) {
    assert.match(studio, new RegExp(field));
  }
  assert.match(studio, /websitePath:'\/realtor-studio'/);
  assert.match(studio, /leadType:'financing'/);
});

test('Realtor Studio requires a contact method and a completed Turnstile challenge', () => {
  assert.match(studio, /if\(!d\.get\('email'\)&&!d\.get\('phone'\)\)/);
  assert.match(studio, /Please provide an email address or phone number/);
  assert.match(studio, /if\(!turnstileToken\)/);
  assert.match(studio, /Please complete the security check/);
  assert.match(studio, /PUBLIC_TURNSTILE_SITE_KEY|siteKey/);
});

test('Realtor Studio marketing consent is optional and unchecked by default', () => {
  const consent = studio.match(/<input[^>]*name="emailMarketingConsent"[^>]*>/)?.[0];
  assert.ok(consent, 'optional marketing consent checkbox must be present');
  assert.doesNotMatch(consent, /\bchecked\b/i);
  assert.match(studio, /emailMarketingConsent:d\.get\('emailMarketingConsent'\)==='on'/);
});

test('public Realtor profiles validate slugs and resolve only through the configured LOS public-profile endpoint', () => {
  assert.match(profile, /export const prerender = false/);
  assert.match(profile, /LOS_PUBLIC_LEADS_URL/);
  assert.match(profile, /\^\[a-z0-9\]/);
  assert.match(profile, /api\/public-realtors/);
  assert.match(profile, /searchParams\.set\('slug', slug\)/);
  assert.match(profile, /if \(!profile\) Astro\.response\.status = 404/);
});

test('profile inquiries retain public agent attribution and require a contact method plus Turnstile', () => {
  assert.match(profile, /data-agent-name=\{profile\?\.display_name \|\| ''\}/);
  assert.match(profile, /data-agent-email=\{profile\?\.public_email \|\| ''\}/);
  assert.match(profile, /data-agent-page=\{profile \? '\/realtor\/'\+profile\.slug : ''\}/);
  assert.match(profile, /websitePath:agentPage,agentName,agentEmail,agentPage/);
  assert.match(profile, /if\(!d\.get\('email'\)&&!d\.get\('phone'\)\)/);
  assert.match(profile, /if\(!turnstileToken\)/);
  assert.match(profile, /emailMarketingConsent:d\.get\('emailMarketingConsent'\)==='on'/);
});

test('profile marketing consent is not preselected', () => {
  const consent = profile.match(/<input[^>]*name="emailMarketingConsent"[^>]*>/)?.[0];
  assert.ok(consent, 'profile marketing consent checkbox must be present');
  assert.doesNotMatch(consent, /\bchecked\b/i);
});

test('Investor Zone routes financing and Realtor-introduction requests into the shared Lead Center intake', () => {
  assert.match(investor, /id="investorLead"/);
  assert.match(investor, /fetch\('\/api\/public-leads'/);
  assert.match(investor, /leadType:referral\?'realtor_referral':'financing'/);
  assert.match(investor, /referralRequested:referral/);
  assert.match(investor, /referralConsent:consent\.checked/);
  assert.match(investor, /hasRealtor:hasRealtor\.value/);
  assert.match(investor, /websitePath:'\/investor-zone'/);
  assert.match(investor, /emailMarketingConsent:d\.get\('emailMarketingConsent'\)==='on'/);
});

test('Investor Zone keeps Realtor-introduction consent separate from optional email marketing consent', () => {
  assert.match(investor, /authorize Broker Pal to contact me about a Realtor introduction/);
  assert.match(investor, /I’d also like occasional email updates/);
  const consent = investor.match(/<input[^>]*name="emailMarketingConsent"[^>]*>/)?.[0];
  assert.ok(consent, 'optional marketing consent checkbox must be present');
  assert.doesNotMatch(consent, /\bchecked\b/i);
  assert.match(investor, /if\(!turnstileToken\)/);
});
