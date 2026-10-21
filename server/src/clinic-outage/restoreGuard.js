import pg from "pg";
import { randomUUID } from "node:crypto";

export async function guardedRestore(url, restore) {
  const token = randomUUID(); let admitted = false;
  async function control(begin) {
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 3000,
      options: "-c lock_timeout=5000 -c statement_timeout=10000 -c timezone=UTC" });
    try {
      await client.connect(); await client.query("SELECT pg_advisory_lock(1818324556,42)");
      const { rows } = await client.query('SELECT to_regprocedure(\'public."LanFence_restore_begin"(uuid)\') IS NOT NULL AS installed');
      if (!rows[0].installed) {
        if (begin) {
          const state = await client.query('SELECT to_regclass(\'public."LanScopeFence"\') IS NOT NULL AS protected');
          if (state.rows[0].protected) throw new Error("CLINIC_SCOPE_PAUSED: restore guard migration required");
        }
        return false;
      }
      await client.query(begin ? 'SELECT public."LanFence_restore_begin"($1::uuid)' : 'SELECT public."LanFence_restore_end"($1::uuid)', [token]);
      return true;
    } finally { await client.end().catch(() => {}); }
  }
  try {
    admitted = await control(true);
    return await restore();
  } finally { if (admitted) await control(false); }
}
