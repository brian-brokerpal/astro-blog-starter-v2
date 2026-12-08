const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function newUuidV4(cryptoApi = globalThis.crypto) {
  try {
    if (typeof cryptoApi?.randomUUID === "function") {
      const value = cryptoApi.randomUUID();
      return UUID_V4.test(value) ? value : null;
    }
    if (typeof cryptoApi?.getRandomValues === "function") {
      const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = [...bytes].map(value => value.toString(16).padStart(2, "0"));
      const value = [
        hex.slice(0, 4).join(""),
        hex.slice(4, 6).join(""),
        hex.slice(6, 8).join(""),
        hex.slice(8, 10).join(""),
        hex.slice(10, 16).join("")
      ].join("-");
      return UUID_V4.test(value) ? value : null;
    }
  } catch {}
  return null;
}

export function createSubmissionKeyManager(storage, cryptoApi = globalThis.crypto) {
  const pending = new Map();
  const forceNew = new Set();

  return {
    getOrCreate(storageKey) {
      if (pending.has(storageKey)) return pending.get(storageKey);

      const mustReplaceStored = forceNew.delete(storageKey);
      if (!mustReplaceStored) {
        try {
          const stored = storage?.getItem(storageKey);
          if (typeof stored === "string" && UUID_V4.test(stored)) {
            pending.set(storageKey, stored);
            return stored;
          }
        } catch {}
      }

      const value = newUuidV4(cryptoApi);
      if (!value) return null;
      pending.set(storageKey, value);
      try { storage?.setItem(storageKey, value); } catch {}
      return value;
    },

    complete(storageKey) {
      pending.delete(storageKey);
      // If removeItem is blocked, bypass the stale persisted value on the next inquiry.
      forceNew.add(storageKey);
      try { storage?.removeItem(storageKey); } catch {}
    }
  };
}

export { UUID_V4 };
