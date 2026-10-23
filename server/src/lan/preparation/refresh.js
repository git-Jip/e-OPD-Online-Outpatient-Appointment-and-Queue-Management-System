import { randomSecret, signEnvelope } from "../security/envelopes.js";

export function createPreparationRefresh({ access, feed, identity, clock, exchange }) {
  return async input => {
    const cap = await access.authorize(input, current => current.cap);
    const paused = await feed.pause({ scopeId: cap.scopeId, epoch: cap.epoch });
    const requestNonce = randomSecret(), at = Math.floor(clock.now().latest);
    const expected = { scopeId: cap.scopeId, epoch: cap.epoch, from: String(paused.checkpoint), requestNonce };
    const proof = signEnvelope({ kind: "CHECKPOINT_FEED_REQUEST", issuer: identity.id, audience: "eopd-cloud", serverId: identity.id,
      ...expected, issuedAt: at, expiresAt: at + 30000 }, identity.signer);
    // No local transaction/row lock crosses the cloud round trip. Failure stays BLOCKED.
    return feed.apply(await exchange({ proof }), expected);
  };
}
