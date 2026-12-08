import test from "node:test";
import assert from "node:assert/strict";
import { createSubmissionKeyManager, UUID_V4 } from "../src/scripts/submission-key.js";

function makeStorage() {
  const values = new Map();
  return {
    values,
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, value); },
    removeItem(key) { values.delete(key); }
  };
}

function makeCrypto(...ids) {
  let index = 0;
  return { randomUUID() { return ids[index++]; } };
}

test("generates and persists a UUIDv4 for a new inquiry", () => {
  const storage = makeStorage();
  const manager = createSubmissionKeyManager(storage, makeCrypto("123e4567-e89b-42d3-a456-426614174000"));
  const key = manager.getOrCreate("investor");
  assert.match(key, UUID_V4);
  assert.equal(storage.getItem("investor"), key);
});

test("reuses the same pending key on retries", () => {
  const storage = makeStorage();
  const manager = createSubmissionKeyManager(storage, makeCrypto("123e4567-e89b-42d3-a456-426614174000"));
  const first = manager.getOrCreate("investor");
  const retry = manager.getOrCreate("investor");
  assert.equal(retry, first);
});

test("reuses a valid key already stored in session storage", () => {
  const storage = makeStorage();
  storage.setItem("investor", "123e4567-e89b-42d3-a456-426614174000");
  const manager = createSubmissionKeyManager(storage, makeCrypto("123e4567-e89b-42d3-a456-426614174001"));
  assert.equal(manager.getOrCreate("investor"), "123e4567-e89b-42d3-a456-426614174000");
});

test("replaces an invalid stored key with a new UUIDv4", () => {
  const storage = makeStorage();
  storage.setItem("investor", "not-a-uuid");
  const manager = createSubmissionKeyManager(storage, makeCrypto("123e4567-e89b-42d3-a456-426614174001"));
  assert.equal(manager.getOrCreate("investor"), "123e4567-e89b-42d3-a456-426614174001");
});

test("clears a key after confirmed success so a new inquiry gets a new key", () => {
  const storage = makeStorage();
  const manager = createSubmissionKeyManager(storage, makeCrypto(
    "123e4567-e89b-42d3-a456-426614174000",
    "123e4567-e89b-42d3-a456-426614174001"
  ));
  const first = manager.getOrCreate("investor");
  manager.complete("investor");
  assert.equal(storage.getItem("investor"), null);
  const next = manager.getOrCreate("investor");
  assert.notEqual(next, first);
});

test("keeps keys independent between forms", () => {
  const storage = makeStorage();
  const manager = createSubmissionKeyManager(storage, makeCrypto(
    "123e4567-e89b-42d3-a456-426614174000",
    "123e4567-e89b-42d3-a456-426614174001"
  ));
  const investor = manager.getOrCreate("investor");
  const realtor = manager.getOrCreate("realtor");
  assert.notEqual(investor, realtor);
  assert.equal(storage.getItem("investor"), investor);
  assert.equal(storage.getItem("realtor"), realtor);
});

test("keeps a pending key in memory when session storage is unavailable", () => {
  const manager = createSubmissionKeyManager({
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); }
  }, makeCrypto("123e4567-e89b-42d3-a456-426614174000"));
  const first = manager.getOrCreate("profile");
  assert.equal(manager.getOrCreate("profile"), first);
  manager.complete("profile");
});

test("does not throw when storage is absent", () => {
  const manager = createSubmissionKeyManager(null, makeCrypto("123e4567-e89b-42d3-a456-426614174000"));
  const first = manager.getOrCreate("profile");
  assert.equal(manager.getOrCreate("profile"), first);
});

test("fails open without generating a non-cryptographic key if crypto is unavailable", () => {
  const manager = createSubmissionKeyManager(makeStorage(), {});
  assert.equal(manager.getOrCreate("profile"), null);
});

test("creates a fresh key after success even when storage removal fails", () => {
  const values = new Map();
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, value); },
    removeItem() { throw new Error("remove blocked"); }
  };
  const manager = createSubmissionKeyManager(storage, makeCrypto(
    "123e4567-e89b-42d3-a456-426614174000",
    "123e4567-e89b-42d3-a456-426614174001"
  ));
  const first = manager.getOrCreate("investor");
  manager.complete("investor");
  const second = manager.getOrCreate("investor");
  assert.notEqual(second, first);
  assert.equal(values.get("investor"), second);
});
