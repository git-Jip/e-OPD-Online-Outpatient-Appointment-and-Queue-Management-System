import { AppError } from "../common/utils/AppError.js";
import { canonical, hash } from "../lan/security/envelopes.js";
import { readFileSync } from "node:fs";

export const PROTECTED_WRITER_TABLES = Object.freeze([
  "User", "PatientProfile", "DoctorProfile", "DoctorSecretaryProfile", "StaffProfile", "Role", "Permission", "RolePermission",
  "UserMfaFactor", "UserMfaSession", "DoctorSchedule", "ScheduleException", "Appointment", "QueueSession", "QueueEntry", "PriorityRequest",
  "MedicalRequest", "Payment", "PaymentCheckoutSession", "PaymentLineItem", "PaymentDiscount", "DoctorServicePriceRule", "ServicePriceRule", "DiscountRule", "ArchiveRecord",
]);
const factGuards = [["LanFence_statement", 62], ["LanFence_row", 31], ["LanFence_no_truncate", 34]];
const metadataGuards = [
  ["LanApplicationWork", "LanWork_progress", 27],
  ["LanProviderResolution", "LanProviderResolution_guard", 31], ["LanProviderResolution", "LanFence_statement", 62], ["LanProviderResolution", "LanFence_no_truncate", 34],
  ["LanProviderResolution", "LanProviderResolution_complete", 5, "LanProviderResolution_complete", true],
  ["LanHandover", "LanHandover_guard", 31], ["LanHandover", "LanHandover_complete", 21, "LanHandover_complete", true],
  ["LanHandover", "LanFence_statement", 62], ["LanHandover", "LanFence_no_truncate", 34],
  ["LanClinicScope", "LanHandover_epoch", 19], ["LanScopeFence", "LanHandover_epoch", 19],
  ["LanCashSettlement", "LanCashSettlement_guard", 31], ["LanCashSettlement", "LanCashSettlement_complete", 5, "LanCashSettlement_complete", true],
  ["LanCashSettlement", "LanFence_statement", 62], ["LanCashSettlement", "LanFence_no_truncate", 34],
  ["LanReconciliationWrite", "LanReconciliation_guard", 31], ["LanReconciliationWrite", "LanReconciliation_complete", 5, "LanReconciliation_complete", true],
  ["LanReconciliationWrite", "LanFence_statement", 62], ["LanReconciliationWrite", "LanFence_no_truncate", 34],
  ["LanScopeFence", "LanFence_activation", 22, "LanFence_statement"], ["LanScopeFence", "LanFence_preserve", 27],
  ["LanWriteIntent", "LanFence_intent_statement", 30, "LanFence_statement"], ["LanClinicScope", "LanFence_scope_statement", 30, "LanFence_statement"],
  ["LanClinicScope", "LanScope_keep_identity", 27], ["LanFenceDeployment", "LanFence_generation_preserve", 27],
  ["LanWriteIntent", "LanIntent_allocate", 7], ["LanWriteIntent", "LanIntent_advance", 5], ["LanWriteIntent", "LanIntent_preserve", 27],
  ["LanWriteIntent", "LanIntent_dirty_preserve", 19], ["LanWriteIntent", "LanIntent_terminal", 21, "LanIntent_terminal", true],
  ["LanCloudCheckpoint", "LanCheckpoint_allocate", 7], ["LanCloudCheckpoint", "LanCheckpoint_advance", 5],
  ["LanCloudCheckpoint", "LanCheckpoint_immutable", 27], ["LanCloudCheckpoint", "LanCheckpoint_admitted", 7],
  ["LanCloudCheckpoint", "LanCheckpoint_terminal_intent", 5, "LanCheckpoint_terminal_intent", true],
];
const requiredGuards = [
  ...PROTECTED_WRITER_TABLES.flatMap(table => factGuards.map(([name, type]) => [table, name, type, name])), ...metadataGuards,
];
const definerFunctions = ["LanFence_shared", "LanFence_bump", "LanFence_restore_begin", "LanFence_restore_end"];
const requiredFunctions = [...new Set([...requiredGuards.map(([, name, , fn = name]) => fn), "LanAffectedScopes", ...definerFunctions])];
const expectedBodies = new Map();
for (const migration of ["20261021100000_lan_cloud_authority", "20261021110000_lan_cloud_checkpoints", "20261021160000_lan_write_intents",
  "20261021170000_lan_writer_barrier", "20261021180000_lan_domain_fences", "20261021200000_lan_restore_guard", "20261022030000_lan_clinical_application", "20261022040000_lan_financial_application", "20261022050000_lan_handover", "20261022060000_lan_provider_review"]) {
  // A missing distribution file disables qualification without breaking the
  // ordinary online application when outage preparation is disabled.
  let sql = "";
  try { sql = readFileSync(new URL(`../../prisma/migrations/${migration}/migration.sql`, import.meta.url), "utf8"); } catch { /* Refuse qualification below. */ }
  for (const match of sql.matchAll(/CREATE\s+(?:OR REPLACE\s+)?FUNCTION\s+"(Lan\w+)"\([\s\S]*?AS\s+\$\$([\s\S]*?)\$\$;/g)) expectedBodies.set(match[1], hash(match[2]));
}
export const WRITER_COVERAGE_HASH = hash(canonical({ protocol: 1, revision: "20261021-phase4-writers-v1", tables: PROTECTED_WRITER_TABLES,
  guards: requiredGuards, functions: requiredFunctions.map(name => [name, expectedBodies.get(name) ?? null]) }));

// This validates catalog evidence, not an operator assertion or a stored hash.
export function assertWriterCoverageCatalog(catalog) {
  const failures = [], role = catalog?.role;
  if (!role || role.unsafe || role.effective !== role.session || role.owns || role.create || role.truncate || role.replicationBypass) failures.push("restricted-runtime-role");
  if (catalog?.deployment?.id !== 1 || catalog.deployment.maintenance !== false) failures.push("deployment-generation");
  const functions = new Map((catalog?.functions ?? []).map(fn => [`${fn.name}:${fn.args}`, fn]));
  for (const name of requiredFunctions) {
    const args = name === "LanAffectedScopes" ? "text, jsonb" : name.startsWith("LanFence_restore_") ? "uuid" : "";
    const fn = functions.get(`${name}:${args}`), definer = definerFunctions.includes(name);
    if (!fn || !expectedBodies.has(name) || hash(fn.body) !== expectedBodies.get(name) || fn.definer !== definer ||
        (definer && !fn.config?.includes("search_path=pg_catalog"))) failures.push(`function:${name}`);
  }
  for (const [table, name, type, fn = name, deferred = false] of requiredGuards) {
    const guard = catalog?.triggers?.find(row => row.table === table && row.name === name);
    if (!guard || !["O", "A"].includes(guard.enabled) || guard.type !== type || guard.functionOid !== functions.get(`${fn}:`)?.oid ||
        guard.relationKind !== "r" || (deferred && (!guard.deferrable || !guard.initiallyDeferred || !guard.constraint))) failures.push(`trigger:${table}:${name}`);
  }
  if (failures.length) {
    const error = new AppError("Clinic writer coverage is not qualified.", 409, { code: "CLINIC_SCOPE_PAUSED" });
    error.code = "CLINIC_SCOPE_PAUSED"; error.coverageFailures = failures;
    throw error;
  }
  return WRITER_COVERAGE_HASH;
}

export async function qualifyWriterCoverage(tx) {
  const [{ catalog }] = await tx.$queryRawUnsafe(`
    SELECT jsonb_build_object(
      'role', jsonb_build_object('effective',current_user,'session',session_user,
        'unsafe',EXISTS(SELECT 1 FROM pg_catalog.pg_roles r WHERE (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
          AND (pg_catalog.pg_has_role(current_user,r.oid,'MEMBER') OR pg_catalog.pg_has_role(session_user,r.oid,'MEMBER'))),
        'owns',EXISTS(SELECT 1 FROM pg_catalog.pg_database d WHERE d.datname=current_database() AND pg_catalog.pg_has_role(current_user,d.datdba,'MEMBER'))
          OR EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspname='public' AND pg_catalog.pg_has_role(current_user,n.nspowner,'MEMBER'))
          OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname='public' AND pg_catalog.pg_has_role(current_user,c.relowner,'MEMBER'))
          OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
            WHERE n.nspname='public' AND pg_catalog.pg_has_role(current_user,p.proowner,'MEMBER')),
        'create',pg_catalog.has_database_privilege(current_user,current_database(),'CREATE') OR pg_catalog.has_schema_privilege(current_user,'public','CREATE'),
        'truncate',EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='public' AND c.relname=ANY($1::text[]) AND pg_catalog.has_table_privilege(current_user,c.oid,'TRUNCATE')),
        'replicationBypass',current_setting('session_replication_role')<>'origin' OR pg_catalog.has_parameter_privilege(current_user,'session_replication_role','SET')
          OR pg_catalog.has_parameter_privilege(current_user,'session_replication_role','ALTER SYSTEM')),
      'deployment',(SELECT jsonb_build_object('id',id,'maintenance',maintenance) FROM public."LanFenceDeployment" WHERE id=1),
      'functions',(SELECT COALESCE(jsonb_agg(jsonb_build_object('name',p.proname,'args',pg_catalog.oidvectortypes(p.proargtypes),
        'oid',p.oid::text,'definer',p.prosecdef,'config',p.proconfig,'body',p.prosrc)),'[]'::jsonb)
        FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname=ANY($2::text[])),
      'triggers',(SELECT COALESCE(jsonb_agg(jsonb_build_object('table',c.relname,'relationKind',c.relkind,'name',t.tgname,'type',t.tgtype,
        'enabled',t.tgenabled,'functionOid',t.tgfoid::text,'deferrable',t.tgdeferrable,'initiallyDeferred',t.tginitdeferred,'constraint',t.tgconstraint<>0)),'[]'::jsonb)
        FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND NOT t.tgisinternal)
    ) AS catalog`, [...PROTECTED_WRITER_TABLES], requiredFunctions);
  return assertWriterCoverageCatalog(catalog);
}
