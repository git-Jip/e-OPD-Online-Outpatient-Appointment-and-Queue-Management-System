// Versioned wire format shared by Node and the installed browser app.
export const OFFLINE_ISSUER = "eopd:offline";
export const OFFLINE_AUDIENCE = "eopd:installed";
export const OFFLINE_GRANT_MAX_BYTES = 262144;
export const OFFLINE_ACTIONS = Object.freeze({
  OPD_STAFF: ["patient.registration"],
  DOCTOR_SECRETARY: ["queue.history", "bill.draft", "cash.capture"],
  DOCTOR: ["diagnosis.draft"],
});

export function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  throw new Error("Invalid offline protocol value.");
}

export function assertPublicP256(key) {
  if (!key || Object.keys(key).sort().join(",") !== "crv,kty,x,y" || key.kty !== "EC" || key.crv !== "P-256"
      || !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(key.x) || !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(key.y)) {
    throw new Error("A public P-256 key is required.");
  }
  return key;
}

export function assertGrantPayload(p) {
  const fields = "actions,aud,claimId,clinicDate,deviceId,doctorId,expiresAt,grantId,installationId,iss,issuedAt,keyThumbprint,manifestHash,ownerUserId,preparationId,queueSessionId,role,scope,signingKeyId,v,vaultId";
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!p || Object.keys(p).sort().join(",") !== fields || p.v !== 1
      || p.iss !== OFFLINE_ISSUER || p.aud !== OFFLINE_AUDIENCE
      || !Object.hasOwn(OFFLINE_ACTIONS, p.role) || !Array.isArray(p.actions) || !p.actions.length
      || new Set(p.actions).size !== p.actions.length || p.actions.some((a) => !OFFLINE_ACTIONS[p.role].includes(a))
      || !/^[A-Za-z0-9_-]{1,100}$/.test(p.signingKeyId)
      || !/^[0-9a-f]{64}$/.test(p.manifestHash) || !/^[0-9a-f]{64}$/.test(p.keyThumbprint)
      || !p.scope || Array.isArray(p.scope) || typeof p.scope !== "object") throw new Error("Invalid offline grant.");
  for (const field of ["grantId", "preparationId", "deviceId", "ownerUserId", "installationId", "vaultId"]) {
    if (!uuid.test(p[field])) throw new Error("Invalid offline grant identity.");
  }
  for (const field of ["doctorId", "queueSessionId", "claimId"]) {
    if (p[field] !== null && !uuid.test(p[field])) throw new Error("Invalid offline grant scope.");
  }
  if ((p.role === "OPD_STAFF" && (p.doctorId !== null || p.queueSessionId !== null || p.claimId !== null))
      || (p.role !== "OPD_STAFF" && p.doctorId === null)
      || (p.role === "DOCTOR_SECRETARY" && (!p.queueSessionId || !p.claimId))
      || (p.role === "DOCTOR" && p.claimId !== null)) throw new Error("Invalid offline clinic scope.");
  const start = Date.parse(p.issuedAt);
  const end = Date.parse(p.expiresAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || new Date(start).toISOString() !== p.issuedAt
      || new Date(end).toISOString() !== p.expiresAt || end <= start || end > start + 43_200_000
      || !/^\d{4}-\d{2}-\d{2}$/.test(p.clinicDate)
      || new Date(start + 28_800_000).toISOString().slice(0, 10) !== p.clinicDate
      || end > Date.parse(`${p.clinicDate}T00:00:00+08:00`) + 86_400_000) throw new Error("Invalid offline grant window.");
  if (canonicalJson(p).length > OFFLINE_GRANT_MAX_BYTES) throw new Error("Offline grant is too large.");
  return p;
}
