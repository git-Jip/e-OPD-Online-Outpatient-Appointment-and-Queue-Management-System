import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { mock } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

process.env.NODE_ENV = "test";
const parent = await fs.realpath(os.tmpdir());
const root = await fs.mkdtemp(path.join(parent, "hospital-recovery-fence-"));
process.env.EOPD_HOSPITAL_BACKUP_CONFIG = path.join(root, "backup.env");
const { createHospitalRecoveryExtension, readHospitalRestoreState, writeHospitalRestoreState,
  hospitalRestoreStateFile, runHospitalSystemTask, waitForHospitalActivity } =
  await import("../../src/services/hospitalRecoveryState.js");
const operation = createHospitalRecoveryExtension().query.$allOperations;
const initial = { active: false, phase: "IDLE", authNotBefore: null };
try {
  assert.equal((await readHospitalRestoreState()).phase, "IDLE");
  await writeHospitalRestoreState(initial);
  let releaseOldRead;
  let oldReadStarted;
  const reached = new Promise(resolve => { oldReadStarted = resolve; });
  const held = new Promise(resolve => { releaseOldRead = resolve; });
  const originalRead = fs.readFile;
  let holdRead = true;
  const read = mock.method(fs, "readFile", async (file, ...args) => {
    const result = await originalRead(file, ...args);
    if (file === hospitalRestoreStateFile() && holdRead) {
      holdRead = false;
      oldReadStarted();
      await held;
    }
    return result;
  });
  const pending = readHospitalRestoreState();
  await reached;
  await writeHospitalRestoreState({ ...initial, active: true, phase: "QUIESCING" });
  releaseOldRead();
  assert.equal((await pending).active, true, "A slow read cannot reopen an older journal generation");
  read.mock.restore();
  let ran = false;
  await assert.rejects(operation({ args: {}, query: async () => { ran = true; } }), /recovery is in progress/);
  assert.equal(ran, false);
  await writeHospitalRestoreState(initial);

  let releaseTask;
  let taskReady;
  const gate = new Promise(resolve => { releaseTask = resolve; });
  const ready = new Promise(resolve => { taskReady = resolve; });
  const oldTask = runHospitalSystemTask(async () => {
    taskReady(); await gate;
    await operation({ args: {}, query: async () => { ran = true; } });
  });
  await ready;
  await writeHospitalRestoreState({ active: true, phase: "CUTOVER", authNotBefore: new Date().toISOString() });
  await writeHospitalRestoreState({ active: false, phase: "COMPLETE", authNotBefore: new Date().toISOString() });
  releaseTask();
  await assert.rejects(oldTask, /recovery is in progress/);
  assert.equal(ran, false, "Old callbacks stay fenced after recovery has reopened");

  let releaseQuery;
  let queryReady;
  const queryGate = new Promise(resolve => { releaseQuery = resolve; });
  const queryEntered = new Promise(resolve => { queryReady = resolve; });
  const query = operation({ args: {}, query: async () => { queryReady(); await queryGate; } });
  await queryEntered;
  await writeHospitalRestoreState({ active: true, phase: "QUIESCING" });
  let drained = false;
  const drain = waitForHospitalActivity().then(() => { drained = true; });
  await delay(75);
  assert.equal(drained, false);
  releaseQuery(); await query; await drain;

  const originalWrite = fs.writeFile;
  const failedWrite = mock.method(fs, "writeFile", async (file, ...args) => {
    if (file === hospitalRestoreStateFile() + ".pending") throw Object.assign(new Error("Simulated full disk"), { code: "ENOSPC" });
    return originalWrite(file, ...args);
  });
  await assert.rejects(writeHospitalRestoreState({ active: false, phase: "COMPLETE" }), /full disk/);
  assert.equal((await readHospitalRestoreState()).active, true, "A failed journal update remains closed");
  failedWrite.mock.restore();
  await writeHospitalRestoreState({ active: true, phase: "REVIEW" });
  await fs.unlink(hospitalRestoreStateFile());
  assert.equal((await readHospitalRestoreState()).phase, "RECOVERY_REQUIRED", "A missing established journal fails closed");
  console.log("Recovery fencing passed slow journal reads, stale callbacks, query draining, disk failure and missing-journal checks.");
} finally {
  mock.restoreAll();
  const resolved = await fs.realpath(root);
  assert.equal(path.dirname(resolved), parent);
  assert(path.basename(resolved).startsWith("hospital-recovery-fence-"));
  await fs.rm(resolved, { recursive: true, force: true });
}
