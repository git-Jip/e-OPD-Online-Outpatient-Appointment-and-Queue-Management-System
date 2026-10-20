export const VAULT_DATABASE = "eopd-offline-v1";
export const VAULT_DATABASE_VERSION = 2;
const stores = ["vaults", "records", "states", "acknowledgements", "probes", "deviceKeys"];
const inFlight = new Set();

export function openVaultDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error("This browser does not provide offline storage.")); return; }
    const request = indexedDB.open(VAULT_DATABASE, VAULT_DATABASE_VERSION);
    let failed = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of stores) {
        if (!db.objectStoreNames.contains(name)) {
          const store = db.createObjectStore(name, { keyPath: "key" });
          if (!["vaults", "probes", "deviceKeys"].includes(name)) store.createIndex("partition", "partition");
        }
      }
    };
    request.onblocked = () => { failed = true; reject(new Error("Close other e-OPD tabs before opening the offline vault. Stored work has been preserved.")); };
    request.onerror = () => reject(new Error("The offline vault is unavailable or needs a compatible app version. Stored work has been preserved."));
    request.onsuccess = () => {
      if (failed) { request.result.close(); return; }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}

export async function vaultTransaction(names, mode, operation) {
  const db = await openVaultDatabase();
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  inFlight.add(pending);
  try {
    return await new Promise((resolve, reject) => {
      let transaction;
      try { transaction = db.transaction(names, mode, { durability: "strict" }); }
      catch { reject(new Error("This browser cannot commit reliable offline transactions.")); return; }
      const result = {};
      transaction.oncomplete = () => resolve(result.value);
      transaction.onabort = () => reject(new Error("The offline save did not complete. Keep the form open and try again."));
      transaction.onerror = () => {}; // Abort owns the only failure acknowledgement.
      try { operation(Object.fromEntries(names.map((name) => [name, transaction.objectStore(name)])), result, transaction); }
      catch (error) { transaction.abort(); reject(error); }
    });
  } finally { db.close(); finish(); inFlight.delete(pending); }
}
export const settleVaultTransactions = () => Promise.all([...inFlight]);
export function vaultGet(store, key) {
  return vaultTransaction([store], "readonly", (stores, result) => {
    const request = stores[store].get(key); request.onsuccess = () => { result.value = request.result ?? null; };
  });
}
export function vaultRows(store, partition) {
  return vaultTransaction([store], "readonly", (stores, result) => {
    const request = partition ? stores[store].index("partition").getAll(partition) : stores[store].getAll();
    request.onsuccess = () => { result.value = request.result; };
  });
}

export function deleteVaultPartition(partition) {
  if (typeof partition !== "string" || !/^[0-9a-f-]{36}:[0-9a-f-]{36}:[0-9a-f-]{36}$/i.test(partition)) {
    throw new Error("Invalid saved workspace identity.");
  }
  return vaultTransaction(["vaults", "records", "states", "acknowledgements", "deviceKeys"], "readwrite", (tables) => {
    for (const name of ["records", "states", "acknowledgements"]) {
      const request = tables[name].index("partition").getAllKeys(partition);
      request.onsuccess = () => { for (const key of request.result) tables[name].delete(key); };
    }
    tables.vaults.delete(partition);
    tables.deviceKeys.delete(partition);
  });
}

export async function checkVaultReadiness(requiredBytes = 16 * 1024 * 1024) {
  if (!globalThis.isSecureContext || !globalThis.crypto?.subtle) throw new Error("Offline preparation requires a secure browser with WebCrypto.");
  if (!navigator.storage?.estimate) throw new Error("This browser cannot confirm enough available offline storage.");
  let persistent = false;
  if (typeof navigator.storage.persist === "function") {
    try { await navigator.storage.persist(); } catch {
      // A rejected persistence request does not prove that IndexedDB is unusable.
      // The encrypted credential and committed-write probes below still must pass.
    }
  }
  if (typeof navigator.storage.persisted === "function") {
    try { persistent = await navigator.storage.persisted() === true; } catch { /* Best effort only. */ }
  }
  const estimate = await navigator.storage.estimate();
  if (!Number.isFinite(estimate.quota) || !Number.isFinite(estimate.usage) || estimate.quota - estimate.usage < requiredBytes) throw new Error("There is not enough available storage for safe offline preparation.");
  const credentialProbe = crypto.randomUUID();
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const challenge = new TextEncoder().encode("eopd:offline:indexeddb-key-clone:v1");
  try {
    await vaultTransaction(["probes"], "readwrite", ({ probes }) => probes.add({ key: credentialProbe, credential: pair.privateKey }));
    const savedCredential = (await vaultGet("probes", credentialProbe))?.credential;
    if (!savedCredential || savedCredential.extractable || savedCredential.type !== "private") {
      throw new Error("The browser did not preserve a non-extractable offline credential.");
    }
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, savedCredential, challenge);
    if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, signature, challenge)) {
      throw new Error("The saved offline credential could not be used.");
    }
  } catch {
    throw new Error("This browser cannot safely preserve the offline recovery credential.");
  } finally {
    await vaultTransaction(["probes"], "readwrite", ({ probes }) => probes.delete(credentialProbe));
  }
  const key = crypto.randomUUID();
  await vaultTransaction(["probes"], "readwrite", ({ probes }) => probes.add({ key, value: "committed" }));
  if ((await vaultGet("probes", key))?.value !== "committed") throw new Error("The browser could not verify an offline save.");
  await vaultTransaction(["probes"], "readwrite", ({ probes }) => probes.delete(key));
  return { persistent, availableBytes: estimate.quota - estimate.usage, formatVersion: VAULT_DATABASE_VERSION };
}
