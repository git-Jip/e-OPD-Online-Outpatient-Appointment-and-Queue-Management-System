// Intentionally separate from the retired offline/LAN database. A complete
// account (snapshot, projections and action journal) is one encrypted record,
// so an accepted local action can never lose its corresponding projection.
const databaseName = "eopd-device-pwa-v1";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function createIndexedDbBackend(indexedDB = globalThis.indexedDB) {
  let opening;
  const open = () => opening ??= new Promise((resolve, reject) => {
    if (!indexedDB) { reject(new Error("Protected offline storage is unavailable in this browser.")); return; }
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      for (const name of ["keys", "accounts", "metadata"]) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { const db = request.result; db.onversionchange = () => db.close(); resolve(db); };
    request.onblocked = () => reject(new Error("Close an older e-OPD window to enable protected offline storage."));
  });
  async function transact(storeName, mode, operation) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("The offline save was interrupted."));
      operation(tx.objectStore(storeName), value => { result = value; });
    });
  }
  return {
    get: (store, key) => transact(store, "readonly", (s, done) => { const r = s.get(key); r.onsuccess = () => done(r.result); }),
    put: (store, key, value) => transact(store, "readwrite", s => s.put(value, key)),
    insertKey: key => transact("keys", "readwrite", (s, done) => {
      const r = s.get("device"); r.onsuccess = () => { if (!r.result) s.put(key, "device"); done(r.result ?? key); };
    }),
    compareAndSet: (accountId, expectedRevision, value) => transact("accounts", "readwrite", (s, done) => {
      const r = s.get(accountId); r.onsuccess = () => {
        if ((r.result?.revision ?? 0) !== expectedRevision) { done(false); return; }
        s.put(value, accountId); done(true);
      };
    }),
  };
}

export function createEncryptedVault({ backend = createIndexedDbBackend(), crypto = globalThis.crypto } = {}) {
  let deviceKey;
  let serial = Promise.resolve();
  async function key() {
    if (!crypto?.subtle) throw new Error("This browser cannot protect offline data. Use HTTPS or localhost.");
    return deviceKey ??= (async () => {
      const existing = await backend.get("keys", "device");
      if (existing) return existing;
      const created = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      return backend.insertKey(created);
    })();
  }
  async function encrypt(accountId, value, revision) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(accountId) }, await key(), encoder.encode(JSON.stringify(value)));
    return { revision, iv, ciphertext };
  }
  async function read(accountId) {
    const sealed = await backend.get("accounts", accountId);
    if (!sealed) return null;
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.iv, additionalData: encoder.encode(accountId) }, await key(), sealed.ciphertext);
    return { value: JSON.parse(decoder.decode(plaintext)), revision: sealed.revision };
  }
  function mutate(accountId, update) {
    const run = async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const before = await read(accountId);
        const value = before?.value ?? null;
        const result = await update(value);
        if (!result || !Object.hasOwn(result, "value")) return result?.result;
        const sealed = await encrypt(accountId, result.value, (before?.revision ?? 0) + 1);
        if (await backend.compareAndSet(accountId, before?.revision ?? 0, sealed)) return result.result;
      }
      throw new Error("Another e-OPD window is saving this account. Please try again.");
    };
    const lock = () => globalThis.navigator?.locks?.request
      ? globalThis.navigator.locks.request(`${databaseName}:${accountId}`, run)
      : run();
    const promise = serial.then(lock, lock);
    serial = promise.catch(() => {});
    return promise;
  }
  return {
    read: async accountId => (await read(accountId))?.value ?? null,
    mutate,
    getMetadata: key => backend.get("metadata", key),
    setMetadata: (key, value) => backend.put("metadata", key, value),
  };
}
