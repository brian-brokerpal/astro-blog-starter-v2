import test from "node:test";
import assert from "node:assert/strict";
import { buildAttribution, initializeAttribution } from "../src/scripts/attribution.js";

test("captures first-touch and latest-touch UTM values", () => {
  const value = buildAttribution({
    search: "?utm_source=linkedin&utm_medium=social&utm_campaign=launch",
    hostname: "yourbrokerpal.com"
  });
  assert.equal(value.firstTouchSource, "linkedin");
  assert.equal(value.firstTouchMedium, "social");
  assert.equal(value.latestTouchSource, "linkedin");
  assert.equal(value.latestTouchCampaign, "launch");
});

test("preserves first touch and updates latest touch on a later campaign", () => {
  const first = buildAttribution({
    search: "?utm_source=google&utm_medium=organic&utm_campaign=first",
    hostname: "yourbrokerpal.com"
  });
  const later = buildAttribution({
    search: "?utm_source=linkedin&utm_medium=social&utm_campaign=second",
    hostname: "yourbrokerpal.com",
    stored: first
  });
  assert.equal(later.firstTouchSource, "google");
  assert.equal(later.firstTouchCampaign, "first");
  assert.equal(later.latestTouchSource, "linkedin");
  assert.equal(later.latestTouchCampaign, "second");
});

test("preserves first and latest touch on a direct return without UTM parameters", () => {
  const stored = buildAttribution({
    search: "?utm_source=partner&utm_medium=referral&utm_campaign=initial",
    hostname: "yourbrokerpal.com"
  });
  const returned = buildAttribution({ search: "", hostname: "yourbrokerpal.com", stored });
  assert.equal(returned.firstTouchSource, stored.firstTouchSource);
  assert.equal(returned.latestTouchSource, stored.latestTouchSource);
  assert.equal(returned.latestTouchCampaign, stored.latestTouchCampaign);
});

test("ignores same-domain referrers", () => {
  const value = buildAttribution({
    referrer: "https://yourbrokerpal.com/contact?private=value",
    hostname: "yourbrokerpal.com"
  });
  assert.equal(value.firstTouchSource, "direct");
  assert.equal(value.firstTouchMedium, "direct");
});

test("treats www and apex Broker Pal hosts as the same first-party site", () => {
  const fromWww = buildAttribution({
    referrer: "https://www.yourbrokerpal.com/investor-zone",
    hostname: "yourbrokerpal.com"
  });
  const fromApex = buildAttribution({
    referrer: "https://yourbrokerpal.com/contact",
    hostname: "www.yourbrokerpal.com"
  });
  assert.equal(fromWww.firstTouchSource, "direct");
  assert.equal(fromApex.firstTouchSource, "direct");
});

test("stores only an external referrer host, not its private query string", () => {
  const value = buildAttribution({
    referrer: "https://partner.example/listing?borrower=private",
    hostname: "yourbrokerpal.com"
  });
  assert.equal(value.firstTouchSource, "partner.example");
  assert.equal(JSON.stringify(value).includes("borrower=private"), false);
});

test("records referral codes as unverified attribution claims", () => {
  const value = buildAttribution({
    search: "?ref=agent_42",
    hostname: "yourbrokerpal.com"
  });
  assert.equal(value.referralCode, "agent_42");
  assert.equal(value.firstTouchSource, "partner_referral");
  assert.equal(value.firstTouchMedium, "referral");
});

test("bounds fields and removes control characters", () => {
  const value = buildAttribution({
    search: "?utm_source=google&utm_campaign=safe%0Aname",
    hostname: "yourbrokerpal.com"
  });
  assert.equal(value.latestTouchCampaign, "safename");
  const long = buildAttribution({ search: "?utm_source=" + "x".repeat(180) });
  assert.equal(long.firstTouchSource.length, 120);
});

test("initializeAttribution tolerates malformed stored JSON", () => {
  const stored = { brokerpal_attribution_v1: "{bad-json" };
  const environment = {
    window: {
      location: { search: "", hostname: "yourbrokerpal.com", href: "https://yourbrokerpal.com/" },
      sessionStorage: {
        getItem: key => stored[key] || null,
        setItem: (key, value) => { stored[key] = value; }
      }
    },
    document: { referrer: "", getElementById: () => null }
  };
  const value = initializeAttribution(environment);
  assert.equal(value.firstTouchSource, "direct");
  assert.equal(JSON.parse(stored.brokerpal_attribution_v1).firstTouchSource, "direct");
});

test("initializeAttribution tolerates unavailable session storage", () => {
  const win = {
    location: { search: "?utm_source=linkedin", hostname: "yourbrokerpal.com", href: "https://yourbrokerpal.com/" }
  };
  Object.defineProperty(win, "sessionStorage", { get() { throw new Error("storage blocked"); } });
  const value = initializeAttribution({
    window: win,
    document: { referrer: "", getElementById: () => null }
  });
  assert.equal(value.firstTouchSource, "linkedin");
});

test("initializeAttribution tolerates link-decoration failures", () => {
  const environment = {
    window: {
      location: { search: "", hostname: "yourbrokerpal.com", href: "https://yourbrokerpal.com/" },
      sessionStorage: { getItem: () => null, setItem() {} }
    },
    document: { referrer: "", getElementById() { throw new Error("DOM unavailable"); } }
  };
  assert.doesNotThrow(() => initializeAttribution(environment));
});

test("initializeAttribution safely returns when browser globals are unavailable", () => {
  assert.deepEqual(initializeAttribution({}), {});
});
