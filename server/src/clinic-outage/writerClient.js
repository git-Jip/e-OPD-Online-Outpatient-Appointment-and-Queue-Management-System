import { clinicWriterContext, runClinicTransaction } from "./writerContext.js";

const mutations = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn", "upsert", "delete", "deleteMany"]);
export function createGuardedWriterClient(database) {
  const delegates = new Map();
  return new Proxy(database, { get(target, name) {
    if (name === "$transaction") return (operation, options) => {
      if (typeof operation !== "function") {
        if (clinicWriterContext.getStore()) throw new Error("Protected transactions require an owning callback.");
        return target.$transaction(operation, options);
      }
      return runClinicTransaction(target, operation, options);
    };
    if (["$executeRaw", "$executeRawUnsafe"].includes(name)) return (...args) => {
      const tx = clinicWriterContext.getStore()?.transaction;
      return tx ? tx[name](...args) : clinicWriterContext.getStore()
        ? runClinicTransaction(target, tx => tx[name](...args)) : target[name](...args);
    };
    if (typeof name === "string" && name.startsWith("$")) return (...args) => (clinicWriterContext.getStore()?.transaction ?? target)[name](...args);
    const value = target[name];
    if (!value || typeof value !== "object" || typeof value.findMany !== "function") return typeof value === "function" ? value.bind(target) : value;
    if (!delegates.has(name)) delegates.set(name, new Proxy(value, { get(_delegate, method) {
      return (...args) => {
        const tx = clinicWriterContext.getStore()?.transaction;
        if (tx) return tx[name][method](...args);
        return clinicWriterContext.getStore() && mutations.has(method)
          ? runClinicTransaction(target, tx => tx[name][method](...args)) : target[name][method](...args);
      };
    } }));
    return delegates.get(name);
  } });
}
