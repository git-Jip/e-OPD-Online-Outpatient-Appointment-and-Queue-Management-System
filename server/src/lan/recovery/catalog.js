import { readFile } from "node:fs/promises";
import { canonical } from "../security/envelopes.js";
import { digest } from "./manifest.js";

const normalized = value => typeof value === "string" ? value.replaceAll(/\b(?:public|lan_recovery)\./g, "recovery_schema.") : value;

// Generate only against a disposable database with all local migrations applied.
// The checked catalog is release evidence, never inferred from the database being backed up.
export async function recoveryCatalog(client, schema = "public", requiredTables) {
  if (!["public", "lan_recovery"].includes(schema)) throw new Error("Invalid recovery catalog schema.");
  const previous = (await client.query("SELECT current_setting('search_path') AS value")).rows[0].value;
  await client.query("SELECT set_config('search_path','pg_catalog',false)");
  try {
    const selected = requiredTables ?? (await client.query("SELECT tablename FROM pg_tables WHERE schemaname=$1 AND tablename LIKE 'Local%' ORDER BY tablename", [schema])).rows.map(row => row.tablename);
    const [tableRows, columnRows, constraintRows, indexRows, functionRows, triggerRows, enumRows] = [
      await client.query("SELECT c.relname AS table, c.relkind::text AS kind, c.relrowsecurity AS rowsecurity, c.relforcerowsecurity AS force_row_security FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) ORDER BY c.relname", [schema, selected]),
      await client.query("SELECT c.relname AS table, a.attname AS name, a.attnum AS position, format_type(a.atttypid,a.atttypmod) AS type, a.attnotnull AS required, a.attidentity::text AS identity, a.attgenerated::text AS generated, pg_get_expr(d.adbin,d.adrelid) AS default FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum", [schema, selected]),
      await client.query("SELECT c.relname AS table, k.conname AS name, k.contype::text AS type, k.convalidated AS validated, k.condeferrable AS deferrable, k.condeferred AS deferred, pg_get_constraintdef(k.oid,false) AS definition FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) ORDER BY c.relname,k.conname", [schema, selected]),
      await client.query("SELECT c.relname AS table, ci.relname AS name, i.indisvalid AS valid, i.indisready AS ready, pg_get_indexdef(i.indexrelid) AS definition FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_class ci ON ci.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) ORDER BY c.relname,ci.relname", [schema, selected]),
      await client.query("SELECT p.proname AS name, oidvectortypes(p.proargtypes) AS args, format_type(p.prorettype,NULL) AS returns, p.prosrc AS body, p.prosecdef AS definer, p.provolatile::text AS volatility, l.lanname AS language, p.proconfig AS config FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang WHERE n.nspname=$1 AND p.proname LIKE 'Local%' ORDER BY p.proname,oidvectortypes(p.proargtypes)", [schema]),
      await client.query("SELECT c.relname AS table, t.tgname AS name, t.tgtype AS type, t.tgenabled::text AS enabled, t.tgdeferrable AS deferrable, t.tginitdeferred AS deferred, t.tgconstraint<>0 AS constraint, pg_get_triggerdef(t.oid,false) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) AND NOT t.tgisinternal AND ($3::boolean OR t.tgname<>'recovery_quarantine') ORDER BY c.relname,t.tgname", [schema, selected, schema === "public"]),
      await client.query("SELECT t.typname AS name,e.enumlabel AS label,e.enumsortorder AS position FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace JOIN pg_enum e ON e.enumtypid=t.oid WHERE n.nspname=$1 AND t.typname LIKE 'Local%' ORDER BY t.typname,e.enumsortorder", [schema]),
    ];
    const shape = [tableRows.rows, columnRows.rows, constraintRows.rows, indexRows.rows, functionRows.rows, triggerRows.rows, enumRows.rows]
      .map(rows => rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, key === "body" ? digest(value.replaceAll("\r\n", "\n")) : normalized(value)]))));
    return { tables: selected, shape };
  } finally { await client.query("SELECT set_config('search_path',$1,false)", [previous]); }
}

export async function assertRecoveryCatalog(client, contract, schema = "public") {
  const expected = JSON.parse(await readFile(new URL("./catalog.json", import.meta.url), "utf8"));
  if (expected.contractHash !== digest(canonical(contract))) throw new Error("Recovery release catalog is incompatible with the schema migration contract.");
  const actual = await recoveryCatalog(client, schema, expected.tables), catalogHash = digest(canonical(actual));
  // PostgreSQL reparses CHECK/partial-index expressions during pg_restore and
  // can distribute an array cast or flatten AND nodes. Accept only the exact
  // original and dump/restored reference catalogs, never lossy SQL normalization.
  if (!expected.catalogHashes.includes(catalogHash)) throw new Error("Live LAN schema or required guards are incompatible; backup/restore qualification is refused.");
  return catalogHash;
}
