import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/lan-prisma/client.ts";
import { localDatabaseUrl } from "./databaseUrl.js";

export function createLocalClient(url) {
  // adapter-pg normalizes TIMESTAMPTZ text as UTC; enforce UTC on every
  // pooled session so a host's Asia/Manila default cannot shift access bounds.
  return new PrismaClient({ adapter: new PrismaPg({
    connectionString: localDatabaseUrl(url), options: "-c timezone=UTC",
  }) });
}
