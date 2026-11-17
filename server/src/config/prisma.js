import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";
import { env } from "./env.js";
import { operationContext } from "./operationContext.js";
import { auditTransactionContext } from "./auditContext.js";
import { createAuditExtension } from "../services/auditExtension.js";
import { createHospitalRecoveryExtension } from "../services/hospitalRecoveryState.js";
import { hospitalBackupConnection } from "../services/hospitalBackupConnection.js";

const adapter = new PrismaPg(env.EOPD_HOSPITAL_BACKUP_REMOTE === "enabled" || env.EOPD_MIGRATION_STAGING === "enabled"
  ? hospitalBackupConnection(env.DATABASE_URL, { allowRemote: true, supabaseUrl: env.SUPABASE_URL }).clientOptions
  : env.DATABASE_URL);

const basePrisma = new PrismaClient({ adapter });
const nameFields = { firstName: true, middleName: true, lastName: true, suffix: true };
const auditedPrisma = basePrisma.$extends(createHospitalRecoveryExtension()).$extends(createAuditExtension(userId => (auditTransactionContext.getStore() ?? basePrisma).user.findUnique({
  where: { id: userId },
  select: { email: true, role: { select: { code: true } },
    patient: { select: nameFields }, doctor: { select: nameFields }, doctorSecretary: { select: nameFields },
    opdStaff: { select: nameFields }, administrator: { select: nameFields } },
})));
export const rootPrisma = new Proxy(auditedPrisma, {
  get(target, property) {
    const value = Reflect.get(target, property, target);
    if (property === "$transaction") {
      return (operation, options) => typeof operation === "function"
        ? value.call(target, transaction => auditTransactionContext.run(transaction, () => operation(transaction)), options)
        : value.call(target, operation, options);
    }
    return typeof value === "function" ? value.bind(target) : value;
  },
});
export const prisma = new Proxy(rootPrisma, {
  get(target, property) {
    const transaction = operationContext.getStore()?.transaction;
    if (transaction && property === "$transaction") {
      return async (operation) => {
        if (typeof operation !== "function") {
          throw new Error("PWA replay requires callback transactions.");
        }
        return operation(transaction);
      };
    }
    const client = transaction ?? target;
    const value = Reflect.get(client, property, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
