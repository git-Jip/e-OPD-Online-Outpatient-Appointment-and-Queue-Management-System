import { defineConfig } from "prisma/config";
import { localDatabaseUrl } from "./src/lan/databaseUrl.js";

export default defineConfig({
  schema: "prisma/lan/schema.prisma",
  migrations: { path: "prisma/lan/migrations" },
  datasource: { url: localDatabaseUrl(process.env.LAN_DATABASE_URL) },
});
