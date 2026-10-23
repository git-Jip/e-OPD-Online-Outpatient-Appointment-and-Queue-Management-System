import { createRegistrationApplication } from "./registrations.js";
import { createClinicalApplication } from "./clinical.js";
import { createFinancialApplication } from "./finance.js";

export function createCloudApplication(options) {
  const registrations = createRegistrationApplication(options), clinical = createClinicalApplication(options), finance = createFinancialApplication(options), running = new Map();
  const apply = async expected => {
    await registrations(expected);
    await clinical(expected);
    // A registration may follow a clinical operation in the global journal.
    await registrations(expected);
    await finance(expected);
  };
  return expected => {
    const key = `${expected.scopeId}:${expected.epoch}`;
    if (!running.has(key)) running.set(key, apply(expected).finally(() => running.delete(key)));
    return running.get(key);
  };
}
