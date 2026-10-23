import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createLanTestDatabase, installLegacySchema, applyLanMigrations } from "./lan-test-database.js";

export async function createCloudTestDatabase() {
  const db = await createLanTestDatabase();
  let prisma;
  try {
    await installLegacySchema(db.client); await applyLanMigrations(db.client);
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: db.url, options: "-c timezone=UTC" }) });
    return { ...db, prisma, async close() { await prisma.$disconnect(); await db.close(); } };
  } catch (error) { await db.client.query("ROLLBACK"); await prisma?.$disconnect(); await db.close(); throw error; }
}
