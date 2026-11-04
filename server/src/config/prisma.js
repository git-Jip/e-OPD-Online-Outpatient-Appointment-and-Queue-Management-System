import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";
import { env } from "./env.js";
import { operationContext } from "./operationContext.js";

const adapter = new PrismaPg(env.DATABASE_URL);

export const rootPrisma = new PrismaClient({ adapter });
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
