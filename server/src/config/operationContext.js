import { AsyncLocalStorage } from "node:async_hooks";

// Only the explicit PWA replay boundary enters this context. Ordinary requests
// continue to use the normal Prisma client and server clock.
export const operationContext = new AsyncLocalStorage();
export function operationNow() {
  const capturedAt = operationContext.getStore()?.capturedAt;
  return capturedAt ? new Date(capturedAt) : new Date();
}
export function afterOperationCommit(callback) {
  const context = operationContext.getStore();
  if (!context) return false;
  context.afterCommit.push(callback);
  return true;
}
export function afterOperationRollback(callback) {
  const context = operationContext.getStore();
  if (!context) return false;
  context.afterRollback.push(callback);
  return true;
}
