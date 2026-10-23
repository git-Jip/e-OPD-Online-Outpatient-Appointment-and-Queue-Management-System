import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";
import { env } from "./env.js";
import { configureClinicWriter } from "../clinic-outage/writerContext.js";
import { createGuardedWriterClient } from "../clinic-outage/writerClient.js";

const adapter = new PrismaPg(env.DATABASE_URL);

export const rawPrisma = new PrismaClient({ adapter });
configureClinicWriter({ database: rawPrisma, runtime: async () => {
  const { configuredCloudWriter } = await import("../clinic-outage/configuredWriter.js");
  return configuredCloudWriter(rawPrisma);
} });
export const prisma = createGuardedWriterClient(rawPrisma);
