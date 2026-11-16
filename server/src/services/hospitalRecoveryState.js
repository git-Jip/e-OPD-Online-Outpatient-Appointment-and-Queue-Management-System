import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { AppError } from "../common/utils/AppError.js";
import { hospitalBackupConfigFile } from "./hospitalBackupConfig.js";

const recoveryContext = new AsyncLocalStorage();
let activeQueries = 0;
let activeTasks = 0;
let activeRequests = 0;
let stateRevision = 0;
let pendingStateWrites = 0;
let latestWrittenState;
let lastObservedState;
let journalWriteFailed = false;
const phases = new Set(["IDLE", "PREPARING", "BACKUP_VERIFICATION", "SCHEMA_VERIFICATION", "DOCUMENT_RECOVERY",
  "PICTURE_RECOVERY", "QUIESCING", "SAFETY_COPY", "CUTOVER", "VALIDATING", "REVIEW", "RECOVERY_REQUIRED",
  "ROLLING_BACK", "ROLLED_BACK", "FAILED", "COMPLETE", "ROLLBACK_COMPLETE"]);
const pausedPhases = new Set(["QUIESCING", "SAFETY_COPY", "CUTOVER", "VALIDATING", "REVIEW", "RECOVERY_REQUIRED", "ROLLING_BACK", "ROLLED_BACK"]);

export function hospitalRestoreStateFile() {
  const config = hospitalBackupConfigFile();
  return config && path.join(path.dirname(path.resolve(config)), "restore-state.json");
}

export async function readHospitalRestoreState() {
  const revision = stateRevision;
  if (pendingStateWrites || journalWriteFailed) return latestWrittenState;
  const file = hospitalRestoreStateFile();
  if (!file) return { active: false, phase: "IDLE", authNotBefore: null };
  try {
    const state = JSON.parse(await fs.readFile(file, "utf8"));
    if (state.version !== 1 || typeof state.active !== "boolean" || !phases.has(state.phase) ||
        (pausedPhases.has(state.phase) && !state.active) ||
        (state.authNotBefore != null && (typeof state.authNotBefore !== "string" || !Number.isFinite(Date.parse(state.authNotBefore))))) {
      throw new Error("Invalid recovery journal.");
    }
    if (revision !== stateRevision) return latestWrittenState;
    lastObservedState = state;
    return state;
  } catch (error) {
    if (revision !== stateRevision) return latestWrittenState;
    if (error.code === "ENOENT" && !lastObservedState && !latestWrittenState) return { active: false, phase: "IDLE", authNotBefore: null };
    return { ...(lastObservedState ?? latestWrittenState), active: true, phase: "RECOVERY_REQUIRED", unreadable: true };
  }
}

export async function writeHospitalRestoreState(state) {
  const file = hospitalRestoreStateFile();
  if (!file) throw new Error("The recovery journal requires a protected backup configuration.");
  const pending = file + ".pending";
  const next = { ...state, version: 1 };
  latestWrittenState = { ...next, active: next.active || Boolean(lastObservedState?.active) || Boolean(latestWrittenState?.active) || journalWriteFailed };
  stateRevision++;
  pendingStateWrites++;
  try {
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await fs.writeFile(pending, JSON.stringify(next, null, 2) + "\n", {
      mode: 0o600, flush: true,
    });
    await fs.rename(pending, file);
    latestWrittenState = next;
    lastObservedState = next;
    journalWriteFailed = false;
  } catch (error) {
    latestWrittenState = { ...latestWrittenState, active: true, phase: "RECOVERY_REQUIRED" };
    journalWriteFailed = true;
    throw error;
  } finally {
    pendingStateWrites--;
  }
}

export function publicHospitalRestoreState(state) {
  return {
    active: state.active,
    phase: state.phase,
    restoreId: state.restoreId ?? null,
    startedAt: state.startedAt ?? null,
    completedAt: state.completedAt ?? null,
    successful: state.successful ?? null,
    reviewRequired: state.phase === "REVIEW",
  };
}

function maintenanceError() {
  return new AppError("Hospital recovery is in progress. Please wait for the system to reopen.", 503,
    { code: "SYSTEM_MAINTENANCE" });
}

export async function assertHospitalRecoveryRole(role) {
  if (role !== "ADMIN" && (await readHospitalRestoreState()).active) throw maintenanceError();
}

function epochOf(state) {
  return state.authNotBefore ?? "";
}

export function runPrivilegedRestore(action) {
  return recoveryContext.run({ privileged: true }, action);
}

export async function assertFreshRestoreAuthentication(authenticatedAt) {
  const state = await readHospitalRestoreState();
  const time = new Date(authenticatedAt).getTime();
  if (state.authNotBefore &&
      (!Number.isFinite(time) || time <= new Date(state.authNotBefore).getTime())) {
    throw new AppError("Your session is invalid or expired.", 401);
  }
}

export function createHospitalRecoveryExtension() {
  return {
    name: "hospital-recovery-fence",
    query: {
      async $allOperations({ args, query }) {
        const context = recoveryContext.getStore();
        if (context?.privileged) return query(args);
        const state = await readHospitalRestoreState();
        if ((context && context.epoch !== epochOf(state)) || (state.active && !context?.maintenanceAccess)) {
          throw maintenanceError();
        }
        activeQueries++;
        try {
          return await query(args);
        } finally {
          activeQueries--;
        }
      },
    },
  };
}

export async function runHospitalSystemTask(action) {
  const state = await readHospitalRestoreState();
  const parent = recoveryContext.getStore();
  if (state.active || (parent && !parent.privileged && parent.epoch !== epochOf(state))) return { skipped: "maintenance" };
  activeTasks++;
  try {
    return await recoveryContext.run({ epoch: epochOf(state) }, action);
  } finally {
    activeTasks--;
  }
}

export async function waitForHospitalActivity() {
  const deadline = Date.now() + 60_000;
  while (activeQueries || activeTasks || activeRequests) {
    if (Date.now() >= deadline) throw new Error("Hospital activity did not finish before recovery.");
    await delay(50);
  }
}

export async function hospitalMaintenanceMiddleware(req, res, next) {
  const state = await readHospitalRestoreState();
  const isReview = ["REVIEW", "RECOVERY_REQUIRED", "ROLLED_BACK"].includes(state.phase);
  const control = req.path.startsWith("/api/admin/backups/hospital/restore/");
  const auth = ["/api/auth/login", "/api/auth/password-login", "/api/auth/supabase/sync", "/api/auth/me",
    "/api/auth/session/revoke", "/api/auth/mfa/status", "/api/auth/mfa/enroll", "/api/auth/mfa/confirm",
    "/api/auth/mfa/verify", "/api/auth/mfa/step-up"].includes(req.path);
  const register = req.method === "GET" && ["/api/admin/backups/hospital", "/api/admin/backups"].includes(req.path);
  const permitted = isReview && (control || auth || register);
  if (state.active && !permitted) {
    res.set("Retry-After", "5");
    next(maintenanceError());
    return;
  }
  const context = { epoch: epochOf(state), maintenanceAccess: permitted };
  const initiatingRestore = /^\/api\/admin\/backups\/hospital\/[^/]+\/restore$/.test(req.path);
  if (!control && !initiatingRestore) {
    activeRequests++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      activeRequests--;
    };
    res.once("finish", release);
    res.once("close", release);
  }
  recoveryContext.run(context, next);
}
