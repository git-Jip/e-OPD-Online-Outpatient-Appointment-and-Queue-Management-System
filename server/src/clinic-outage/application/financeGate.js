// Unknown provider references serialize with every scope; bound references only
// serialize with that clinic. Stage never takes a scope row lock while holding
// this gate, so an outbound request cannot deadlock its owning writer.
export async function financeGate(tx, scopeIds) {
  if (!scopeIds.length) return tx.$executeRaw`SELECT pg_advisory_xact_lock(1818324556,20)`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1818324556,20)`;
  for (const id of [...new Set(scopeIds)].sort()) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`lan-finance:${id}`},0))`;
}
