import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const investor = read("../src/pages/investor-zone.astro");
const studio = read("../src/pages/realtor-studio.astro");
const profile = read("../src/pages/realtor/[slug].astro");
const baseHead = read("../src/components/BaseHead.astro");
const proxyRoute = read("../src/pages/api/public-leads.ts");

test("Investor Zone keeps its public inquiry endpoint and separate referral and marketing consent fields", () => {
  assert.match(investor, /fetch\('\/api\/public-leads'/);
  assert.match(investor, /referralConsent/);
  assert.match(investor, /emailMarketingConsent/);
  assert.match(investor, /turnstileToken/);
});

test("Realtor Studio keeps its public financing inquiry and contact validation", () => {
  assert.match(studio, /fetch\('\/api\/public-leads'/);
  assert.match(studio, /if\(!d\.get\('email'\)&&!d\.get\('phone'\)\)/);
  assert.match(studio, /turnstileToken/);
});

test("Realtor profile keeps profile-derived agent identity and public inquiry routing", () => {
  assert.match(profile, /fetch\('\/api\/public-leads'/);
  assert.match(profile, /agentName,agentEmail,agentPage/);
  assert.match(profile, /profile\.display_name/);
  assert.match(profile, /profile\.public_email/);
  assert.match(profile, /agentPage=profile \? '\/realtor\/'\+profile\.slug/);
});

test("all three inquiry forms use distinct pending submission-key storage names", () => {
  const keys = [
    investor.match(/const submissionKeyName='([^']+)'/)?.[1],
    studio.match(/const submissionKeyName='([^']+)'/)?.[1],
    profile.match(/const submissionKeyName='([^']+)'/)?.[1]
  ];
  assert.equal(keys.every(Boolean), true);
  assert.equal(new Set(keys).size, 3);
});

test("all three forms retain keys on failures and clear them only after the response success check", () => {
  for (const [name, source, failureCheck] of [
    ["Investor Zone", investor, "if(!res.ok)"],
    ["Realtor Studio", studio, "if(!res.ok)"],
    ["Realtor profile", profile, "if(!response.ok)"]
  ]) {
    assert.match(source, /getOrCreate\(submissionKeyName\)/, name);
    const checkIndex = source.indexOf(failureCheck);
    const clearIndex = source.indexOf("complete(submissionKeyName)");
    assert.ok(checkIndex >= 0 && clearIndex > checkIndex, name);
  }
});

test("all three inquiry forms include attribution in their LOS payloads", () => {
  for (const [name, source] of [["Investor Zone", investor], ["Realtor Studio", studio], ["Realtor profile", profile]]) {
    assert.match(source, /\.\.\.\(window\.BrokerPalAttribution\|\|\{\}\)/, name);
  }
});

test("Realtor profile identity fields override optional attribution metadata", () => {
  const attributionIndex = profile.indexOf("...(window.BrokerPalAttribution||{})");
  const identityIndex = profile.indexOf("agentName,agentEmail,agentPage");
  assert.ok(attributionIndex >= 0);
  assert.ok(identityIndex > attributionIndex);
});

test("BaseHead initializes attribution and submission-key helpers", () => {
  assert.match(baseHead, /initializeAttribution/);
  assert.match(baseHead, /createSubmissionKeyManager/);
  assert.match(baseHead, /BrokerPalSubmissionKeys/);
});

test("Astro public-lead route delegates to the tested proxy handler", () => {
  assert.match(proxyRoute, /handlePublicLeadRequest/);
  assert.match(proxyRoute, /return handlePublicLeadRequest\(request, env\)/);
});
